"""Assess + rationalize: build the asset inventory, lineage graph and migration dispositions."""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import UTC, datetime
from typing import Any

from .domo_export import DomoExport

CONNECTOR_TARGET = {
    "salesforce": "Lakeflow Connect: Salesforce",
    "google-analytics-4": "Lakeflow Connect: Google Analytics 4",
    "adwords-v2": "Lakeflow Connect: Google Ads",
    "facebook-ads-v2": "Lakeflow Connect: Meta Ads",
    "amazon-s3-advanced": "Auto Loader on the existing S3 prefix",
    "google-spreadsheets": "Auto Loader on scheduled sheet export (or a governed UC table)",
    "webform": "One-time extract to a UC table + Databricks App form",
    "domostats": "Not migrated (Domo governance metadata)",
}

# (pattern, flag, severity, note)
EXPRESSION_RISKS = [
    (re.compile(r"\bFIXED\s*\(", re.I), "FIXED", "review", "Level-of-detail aggregate; needs a window or pre-aggregated total, not a plain SUM."),
    (re.compile(r"\bOVER\s*\(", re.I), "WINDOW", "review", "Analytic function over the card's grouped rows; result depends on the card grain."),
    (re.compile(r"\bCURRENT_DATE\s*\(", re.I), "CURRENT_DATE", "review", "Non-deterministic; pin to the snapshot as-of date for parity, then decide runtime behavior."),
    (re.compile(r"\bCONVERT_TZ\s*\(", re.I), "TIMEZONE", "review", "Timezone conversion; check named zone (DST-aware) vs fixed offset."),
    (re.compile(r"@\w+\s*:=", re.I), "MYSQL_USER_VARIABLES", "high", "MySQL 5.6 user-variable ranking; rewrite as ROW_NUMBER() with an explicit, collation-aware order."),
    (re.compile(r"\bROUND\s*\(", re.I), "ROW_LEVEL_ROUND", "info", "Rounds before aggregation; totals depend on rounding the same way."),
    (re.compile(r"\bSUBSTRING_INDEX\s*\(", re.I), "MYSQL_FUNCTION", "info", "MySQL-only function; Spark equivalent is substring_index / split_part."),
    (re.compile(r"\bDATE_FORMAT\s*\(", re.I), "MYSQL_FUNCTION", "info", "MySQL format tokens (%Y-%m) differ from Spark (yyyy-MM)."),
    (re.compile(r"\bADD\s+INDEX\b", re.I), "PHYSICAL_TUNING", "info", "MySQL index DDL; drop (no equivalent needed in Delta)."),
]


def expression_flags(text: str) -> list[dict[str, str]]:
    seen, flags = set(), []
    for pattern, flag, severity, note in EXPRESSION_RISKS:
        if pattern.search(text) and flag not in seen:
            seen.add(flag)
            flags.append({"flag": flag, "severity": severity, "note": note})
    return flags


def _ms_to_iso(ms: int | None) -> str | None:
    if not ms:
        return None
    return datetime.fromtimestamp(ms / 1000, tz=UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _flow_text(flow: dict[str, Any]) -> str:
    parts: list[str] = []
    for action in flow["actions"]:
        for expr in action.get("expressions", []):
            parts.append(expr["expression"])
        for key in ("selectStatement",):
            if action.get(key):
                parts.append(action[key])
        parts.extend(action.get("statements", []))
        if action["type"] == "WindowAction":
            parts.append("LAG(x) OVER (window action)")
    return "\n".join(parts)


def _card_beastmodes(card: dict[str, Any]) -> list[str]:
    return [f["id"] for f in card["definition"].get("formulas", [])]


def build_inventory(export: DomoExport) -> dict[str, Any]:
    views = export.views_90d()
    ds_by_id = {ds["id"]: slug for slug, ds in export.datasets.items()}

    consumers: dict[str, list[int]] = defaultdict(list)      # dataset slug -> flow ids reading it
    producer: dict[str, int] = {}                            # dataset slug -> flow id writing it
    for fid, flow in export.dataflows.items():
        for inp in flow["inputs"]:
            consumers[ds_by_id[inp["dataSourceId"]]].append(fid)
        for out in flow["outputs"]:
            producer[ds_by_id[out["dataSourceId"]]] = fid

    cards_by_ds: dict[str, list[int]] = defaultdict(list)
    for cid, card in export.cards.items():
        for src in card["datasources"]:
            cards_by_ds[ds_by_id[src["dataSourceId"]]].append(cid)

    # cards ---------------------------------------------------------------
    cards = []
    title_counts = Counter(c["title"].removeprefix("Copy of ").strip() for c in export.cards.values())
    for cid, card in sorted(export.cards.items()):
        v = views[("CARD", str(cid))]
        bms = [export.beastmode_by_legacy_id(lid) for lid in _card_beastmodes(card)]
        flags = []
        for bm in bms:
            if bm:
                flags.extend(expression_flags(bm["expression"]))
        if any(bm and bm["status"] != "VALID" for bm in bms):
            flags.append({"flag": "INVALID_BEAST_MODE", "severity": "high", "note": "Card depends on a Beast Mode Domo reports as INVALID."})
        if not card["pages"] or v == 0:
            disposition, reason = "RETIRE", "No page and/or zero views in 90 days."
        elif card["title"].startswith("Copy of") or title_counts[card["title"]] > 1:
            disposition, reason = "CONSOLIDATE", "Duplicate of another card."
        else:
            disposition, reason = "REBUILD", "Viewed in the last 90 days on a live page."
        if card["title"].startswith("Copy of"):
            disposition, reason = "RETIRE", "Unpinned copy of an existing card with zero views."
        ds_slug = ds_by_id[card["datasources"][0]["dataSourceId"]]
        cards.append({
            "id": cid, "title": card["title"], "chartType": card["chartType"], "dataset": ds_slug,
            "datasetName": export.datasets[ds_slug]["name"], "pageId": card["pages"][0] if card["pages"] else None,
            "owner": card["owners"][0]["displayName"], "views90d": v, "beastModes": [b["id"] for b in bms if b],
            "hasSnapshot": cid in export.snapshots, "flags": flags, "disposition": disposition, "reason": reason,
        })

    # beast modes -----------------------------------------------------------
    beastmodes = []
    for bid, bm in sorted(export.beastmodes.items()):
        card_links = [int(link["resource"]["id"]) for link in bm["links"] if link["resource"]["type"] == "CARD"]
        ds_link = next(link["resource"]["id"] for link in bm["links"] if link["resource"]["type"] == "DATA_SOURCE")
        flags = expression_flags(bm["expression"])
        live_cards = [c for c in card_links if any(x["id"] == c and x["disposition"] != "RETIRE" for x in cards)]
        if bm["status"] != "VALID":
            disposition, reason = "RETIRE", "Domo reports the expression as INVALID (references removed columns)."
        elif not live_cards:
            disposition, reason = "RETIRE", "Not used by any card that is being migrated."
        elif not bm["aggregated"]:
            disposition, reason = "REBUILD", "Row-level expression: becomes a metric-view dimension (or a gold column)."
        else:
            disposition, reason = "REBUILD", "Aggregate expression: becomes a metric-view measure."
        beastmodes.append({
            "id": bid, "name": bm["name"], "expression": bm["expression"], "dataset": ds_by_id[ds_link], "status": bm["status"],
            "aggregated": bm["aggregated"], "analytic": bm["analytic"], "cards": card_links, "liveCards": live_cards,
            "flags": flags, "needsHumanReview": any(f["severity"] in ("review", "high") for f in flags),
            "disposition": disposition, "reason": reason,
        })

    # dataflows -------------------------------------------------------------
    dataflows = []
    for fid, flow in sorted(export.dataflows.items()):
        types = Counter(a["type"] for a in flow["actions"])
        flags = expression_flags(_flow_text(flow))
        runs = export.executions.get(fid, [])
        ok = sum(1 for r in runs if r["state"] == "SUCCESS")
        durations = [(r["endTime"] - r["beginTime"]) / 1000 for r in runs]
        if not flow["enabled"]:
            disposition, reason = "RETIRE", "Disabled; output not used by any live card."
        else:
            disposition, reason = "CONVERT", "Enabled and feeding live cards."
        dataflows.append({
            "id": fid, "name": flow["name"], "engine": flow["databaseType"], "enabled": flow["enabled"],
            "owner": flow["owner"]["name"], "description": flow["description"],
            "inputs": [ds_by_id[i["dataSourceId"]] for i in flow["inputs"]], "outputs": [ds_by_id[o["dataSourceId"]] for o in flow["outputs"]],
            "actionCount": len(flow["actions"]), "actionTypes": dict(types),
            "lastRun": _ms_to_iso(flow.get("lastExecution", {}).get("beginTime")), "lastRunState": flow.get("lastExecution", {}).get("state"),
            "successRate30d": round(ok / len(runs), 3) if runs else None,
            "avgDurationSec": round(sum(durations) / len(durations), 1) if durations else None,
            "flags": flags, "disposition": disposition, "reason": reason,
        })

    # datasets --------------------------------------------------------------
    live_card_ids = {c["id"] for c in cards if c["disposition"] != "RETIRE"}
    datasets = []
    for slug, ds in sorted(export.datasets.items()):
        provider = ds["stream"]["dataProviderType"]
        downstream_cards = cards_by_ds.get(slug, [])
        card_views = sum(views[("CARD", str(c))] for c in downstream_cards)
        downstream_flows = consumers.get(slug, [])
        live_flows = [f for f in downstream_flows if export.dataflows[f]["enabled"]]
        if provider == "domostats":
            disposition, reason, target = "RETIRE", "Domo platform metadata; replaced by Databricks system tables.", CONNECTOR_TARGET[provider]
        elif provider == "dataflow":
            fid = producer.get(slug)
            if fid is not None and not export.dataflows[fid]["enabled"]:
                disposition, reason, target = "RETIRE", "Produced by a disabled DataFlow.", "-"
            else:
                disposition, reason, target = "REBUILD", "Recomputed by the converted pipeline; Domo extract kept as parity baseline.", "Lakeflow gold table"
        elif ds["stream"]["transportType"] == "WEBFORM":
            disposition, reason, target = "EXTRACT", "Data lives only in Domo; extract once, then re-home the entry form.", CONNECTOR_TARGET[provider]
        elif not live_flows and not (set(downstream_cards) & live_card_ids):
            disposition, reason, target = "RETIRE", "No live consumers.", "-"
        else:
            disposition, reason, target = "REINGEST", "System of record is outside Domo; land it directly from source.", CONNECTOR_TARGET.get(provider, provider)
        datasets.append({
            "slug": slug, "id": ds["id"], "name": ds["name"], "provider": provider, "transport": ds["stream"]["transportType"],
            "updateMethod": ds["stream"]["updateMethod"], "schedule": ds["stream"]["schedule"], "rows": ds["rows"], "columns": ds["columns"],
            "owner": ds["owner"]["name"], "dataCurrentAt": ds["dataCurrentAt"], "pdpPolicies": len([p for p in ds["policies"] if p["type"] == "user"]),
            "producedBy": producer.get(slug), "consumedBy": downstream_flows, "cards": downstream_cards, "cardViews90d": card_views,
            "extracted": ds["extract"] is not None, "disposition": disposition, "reason": reason, "target": target,
        })

    # pages -----------------------------------------------------------------
    pages = []
    for pid, page in sorted(export.pages.items()):
        v = views[("PAGE", str(pid))]
        pages.append({"id": pid, "title": page["title"], "owner": page["owners"][0]["displayName"], "cards": page["cardIds"],
                      "views90d": v, "locked": page["locked"],
                      "disposition": "RETIRE" if v == 0 else "REBUILD",
                      "reason": "Zero views in 90 days." if v == 0 else "Active page -> AI/BI dashboard page."})

    # PDP -------------------------------------------------------------------
    group_names = {g["id"]: g["name"] for g in export.groups}
    pdp = []
    for slug, ds in sorted(export.datasets.items()):
        for pol in ds["policies"]:
            if pol["type"] != "user":
                continue
            pdp.append({"dataset": slug, "policy": pol["name"], "filters": pol["filters"],
                        "groups": [group_names.get(g, str(g)) for g in pol["groups"]],
                        "target": "Unity Catalog row filter" if pol["filters"] else "Unfiltered grant (account group)"})

    # lineage ---------------------------------------------------------------
    nodes, edges = [], []
    for d in datasets:
        nodes.append({"id": f"ds:{d['slug']}", "label": d["name"], "kind": "dataset", "disposition": d["disposition"]})
    for f in dataflows:
        nodes.append({"id": f"df:{f['id']}", "label": f["name"], "kind": "dataflow", "disposition": f["disposition"]})
        edges += [{"from": f"ds:{i}", "to": f"df:{f['id']}"} for i in f["inputs"]]
        edges += [{"from": f"df:{f['id']}", "to": f"ds:{o}"} for o in f["outputs"]]
    for c in cards:
        nodes.append({"id": f"card:{c['id']}", "label": c["title"], "kind": "card", "disposition": c["disposition"]})
        edges.append({"from": f"ds:{c['dataset']}", "to": f"card:{c['id']}"})
        if c["pageId"]:
            edges.append({"from": f"card:{c['id']}", "to": f"page:{c['pageId']}"})
    for p in pages:
        nodes.append({"id": f"page:{p['id']}", "label": p["title"], "kind": "page", "disposition": p["disposition"]})

    summary = Counter()
    for group in (datasets, dataflows, cards, beastmodes, pages):
        for item in group:
            summary[item["disposition"]] += 1
    return {
        "instance": export.manifest["instance"], "asOf": export.manifest["asOf"], "exportedAt": export.manifest["exportedAt"],
        "counts": export.manifest["counts"], "dispositionSummary": dict(summary),
        "datasets": datasets, "dataflows": dataflows, "cards": cards, "beastModes": beastmodes, "pages": pages, "pdp": pdp,
        "lineage": {"nodes": nodes, "edges": edges},
        "reviewQueue": [
            {"kind": "beastMode", "id": b["id"], "name": b["name"], "flags": b["flags"]} for b in beastmodes
            if b["needsHumanReview"] and b["disposition"] != "RETIRE"
        ] + [
            {"kind": "dataflow", "id": f["id"], "name": f["name"], "flags": [x for x in f["flags"] if x["severity"] != "info"]}
            for f in dataflows if f["disposition"] == "CONVERT" and any(x["severity"] != "info" for x in f["flags"])
        ],
    }
