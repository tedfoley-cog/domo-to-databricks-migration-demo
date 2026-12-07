"""Reconcile: Domo extracts vs gold tables, Domo card snapshots vs dashboard widgets."""
from __future__ import annotations

import math
import re
import time
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import pandas as pd
import yaml

from .config import Settings
from .domo_export import DomoExport

PASS, FAIL, PENDING = "PASS", "FAIL", "PENDING"
SAMPLE_LIMIT = 15


def norm_col(name: str) -> str:
    return re.sub(r"_+", "_", re.sub(r"[^a-z0-9]+", "_", name.lower().replace("%", "pct"))).strip("_")


def load_map(settings: Settings) -> dict[str, Any]:
    return yaml.safe_load(settings.migration_map.read_text(encoding="utf-8"))


def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float, Decimal)) and not isinstance(v, bool)


def _blank(v: Any) -> bool:
    return v is None or (isinstance(v, float) and math.isnan(v)) or v is pd.NA or v is pd.NaT


def _canon(v: Any) -> Any:
    if _blank(v):
        return None
    if isinstance(v, (pd.Timestamp, datetime)):
        return v.strftime("%Y-%m-%d") if (v.hour, v.minute, v.second) == (0, 0, 0) else v.strftime("%Y-%m-%dT%H:%M:%S")
    if isinstance(v, date):
        return v.isoformat()
    if hasattr(v, "item"):
        v = v.item()
    if isinstance(v, bool):
        return str(v).lower()
    if isinstance(v, str):
        try:
            if re.fullmatch(r"-?\d+(\.\d+)?([eE]-?\d+)?", v):
                return float(v)
        except ValueError:
            pass
    return v


def values_equal(a: Any, b: Any, tol: dict[str, float]) -> bool:
    a, b = _canon(a), _canon(b)
    if a is None or b is None:
        return a is None and b is None
    if _is_num(a) and _is_num(b):
        return abs(float(a) - float(b)) <= max(tol["abs"], tol["rel"] * abs(float(b)))
    return str(a) == str(b)


def _jsonable(v: Any) -> Any:
    v = _canon(v)
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    return v


def reconcile_dataset(slug: str, spec: dict[str, Any], export: DomoExport, settings: Settings, tol: dict[str, float]) -> dict[str, Any]:
    ds = export.datasets[slug]
    result: dict[str, Any] = {"slug": slug, "name": ds["name"], "target": spec["target"], "domoFlow": spec.get("domo_flow"),
                              "keys": spec["keys"], "domoRows": ds["rows"], "status": PENDING}
    table_dir = settings.warehouse_dir / spec["target"]
    if not table_dir.exists() or not any(table_dir.glob("*.parquet")):
        result["message"] = f"Gold table `{spec['target']}` not built yet."
        return result
    extract = (export.root / ds["extract"]["file"]).resolve()
    if not extract.is_relative_to(export.root.resolve()):
        result.update({"status": FAIL, "message": f"Extract `{ds['extract']['file']}` is outside the export."})
        return result
    domo = pd.read_csv(extract, keep_default_na=True, dtype=str)
    target = pd.read_parquet(table_dir)
    domo.columns = [norm_col(c) for c in domo.columns]
    target.columns = [norm_col(c) for c in target.columns]
    keys = [norm_col(k) for k in spec["keys"]]
    missing_cols = [c for c in domo.columns if c not in target.columns]
    extra_cols = [c for c in target.columns if c not in domo.columns]
    result.update({"targetRows": int(len(target)), "missingColumns": missing_cols, "extraColumns": extra_cols})
    if any(k not in target.columns for k in keys):
        result.update(status=FAIL, message=f"Key column(s) missing in target: {[k for k in keys if k not in target.columns]}")
        return result
    for k in keys:
        domo[k] = domo[k].map(lambda v: None if _blank(v) else str(_canon(v)))
        target[k] = target[k].map(lambda v: None if _blank(v) else str(_canon(v)))
    dup_d = int(domo.duplicated(keys).sum())
    dup_t = int(target.duplicated(keys).sum())
    merged = domo.merge(target, on=keys, how="outer", suffixes=("__domo", "__dbx"), indicator=True)
    only_domo = merged[merged["_merge"] == "left_only"]
    only_dbx = merged[merged["_merge"] == "right_only"]
    both = merged[merged["_merge"] == "both"]
    compare_cols = [c for c in domo.columns if c in target.columns and c not in keys]
    col_tol = {norm_col(k): float(v) for k, v in (spec.get("column_tolerance") or {}).items()}
    col_mismatch: dict[str, int] = {}
    samples: list[dict[str, Any]] = []
    bad_rows = pd.Series(False, index=both.index)
    for c in compare_cols:
        left, right = both[f"{c}__domo"], both[f"{c}__dbx"]
        ctol = {"abs": max(tol["abs"], col_tol.get(c, 0.0)), "rel": tol["rel"]}
        neq = pd.Series([not values_equal(a, b, ctol) for a, b in zip(left, right, strict=False)], index=both.index)
        n = int(neq.sum())
        if n:
            col_mismatch[c] = n
            bad_rows |= neq
            for idx in neq[neq].index[: max(0, SAMPLE_LIMIT - len(samples))]:
                samples.append({"key": {k: both.at[idx, k] for k in keys}, "column": c,
                                "domo": _jsonable(both.at[idx, f"{c}__domo"]), "databricks": _jsonable(both.at[idx, f"{c}__dbx"])})
    for frame, side in ((only_domo, "missing_in_databricks"), (only_dbx, "extra_in_databricks")):
        for _, row in frame.head(max(0, SAMPLE_LIMIT - len(samples))).iterrows():
            samples.append({"key": {k: row[k] for k in keys}, "column": "(row)", "domo": side == "missing_in_databricks",
                            "databricks": side == "extra_in_databricks"})
    ok = not (len(only_domo) or len(only_dbx) or col_mismatch or missing_cols or dup_d or dup_t)
    result.update({
        "status": PASS if ok else FAIL, "matchedRows": int(len(both) - bad_rows.sum()), "mismatchedRows": int(bad_rows.sum()),
        "missingInDatabricks": int(len(only_domo)), "extraInDatabricks": int(len(only_dbx)), "duplicateKeys": {"domo": dup_d, "databricks": dup_t},
        "columnMismatches": col_mismatch, "samples": samples,
        "message": "Row-for-row match within tolerance." if ok else "Differences found; see samples.",
    })
    return result


def _rows_sorted(rows: list[list[Any]], numeric_cols: set[int]) -> list[list[Any]]:
    def key(r: list[Any]) -> tuple:
        return tuple("" if _canon(v) is None else str(_canon(v)) for i, v in enumerate(r) if i not in numeric_cols)
    return sorted(rows, key=key)


def _order_violation(snap: dict[str, Any], card: dict[str, Any], rows: list[Any]) -> int | None:
    """First row index where the widget output breaks the card's column orderBy (ties are allowed)."""
    main = card.get("definition", {}).get("subscriptions", {}).get("main", {}) or {}
    formula_cols = {c["formulaId"]: c["column"] for c in main.get("columns", []) if c.get("formulaId")}
    names = [c["name"] for c in snap["columns"]]
    keys = []
    for o in main.get("orderBy") or []:
        col = o.get("column") or formula_cols.get(o.get("formulaId"))
        if col not in names:
            break  # rows are only ordered by the leading keys we can see in the output
        keys.append((names.index(col), o.get("order", "ASCENDING") == "DESCENDING"))
    if not keys:
        return None

    def cmp(a: list[Any], b: list[Any]) -> int:
        for idx, desc in keys:
            x, y = _canon(a[idx]), _canon(b[idx])
            if x == y:
                continue
            if x is None or y is None:
                return 0
            lt = float(x) < float(y) if _is_num(x) and _is_num(y) else str(x) < str(y)
            return (1 if lt else -1) if desc else (-1 if lt else 1)
        return 0

    for i in range(1, len(rows)):
        if cmp(list(rows[i - 1]), list(rows[i])) > 0:
            return i
    return None


def reconcile_card(card_id: int, spec: dict[str, Any], export: DomoExport, settings: Settings, tol: dict[str, float],
                   evaluator) -> dict[str, Any]:
    snap = export.snapshots[card_id]
    result: dict[str, Any] = {"id": card_id, "title": snap["cardTitle"], "pageId": snap["pageId"], "dashboard": spec.get("dashboard"),
                              "widget": spec.get("widget"), "status": PENDING, "domo": {"columns": [c["name"] for c in snap["columns"]],
                                                                                      "rows": snap["rows"]}}
    if not spec.get("dashboard") or not spec.get("widget"):
        result["message"] = "Card not mapped to a dashboard widget yet."
        return result
    try:
        columns, rows, sql = evaluator(spec["dashboard"], spec["widget"])
    except Exception as exc:  # noqa: BLE001 - surfaced in the report
        result.update(status=FAIL, message=f"Widget evaluation failed: {str(exc).splitlines()[0][:400]}")
        return result
    result["databricks"] = {"columns": columns, "rows": [[_jsonable(v) for v in r] for r in rows]}
    result["sql"] = sql
    if len(columns) != len(snap["columns"]):
        result.update(status=FAIL, message=f"Widget returns {len(columns)} columns; Domo card has {len(snap['columns'])}.")
        return result
    numeric = {i for i, c in enumerate(snap["columns"]) if c["type"] in ("DOUBLE", "LONG", "DECIMAL")}
    d_rows = _rows_sorted([list(r) for r in snap["rows"]], numeric)
    t_rows = _rows_sorted([list(r) for r in rows], numeric)
    mismatches = []
    if len(d_rows) != len(t_rows):
        mismatches.append({"row": None, "column": "(row count)", "domo": len(d_rows), "databricks": len(t_rows)})
    for i, (dr, tr) in enumerate(zip(d_rows, t_rows, strict=False)):
        for j, (a, b) in enumerate(zip(dr, tr, strict=False)):
            if not values_equal(b, a, tol):
                mismatches.append({"row": i, "column": snap["columns"][j]["name"], "domo": _jsonable(a), "databricks": _jsonable(b)})
    order_issue = _order_violation(snap, export.cards.get(card_id) or export.cards.get(str(card_id)) or {}, rows)
    if order_issue:
        mismatches.append({"row": order_issue, "column": "(sort order)", "domo": "card orderBy", "databricks": "out of order"})
    result.update({"status": PASS if not mismatches else FAIL, "mismatches": mismatches[:SAMPLE_LIMIT], "mismatchCount": len(mismatches),
                   "message": "Card values match Domo." if not mismatches else f"{len(mismatches)} value(s) differ from Domo."})
    return result


def make_evaluator(settings: Settings):
    from . import dashboards
    from .spark_local import register_warehouse, session

    register_warehouse(settings.warehouse_dir)
    views = dashboards.load_metric_views(settings.databricks_dir / "metric_views")
    boards = dashboards.load_dashboards(settings.databricks_dir / "dashboards")

    def evaluate(dashboard: str, widget: str):
        if dashboard not in boards:
            raise dashboards.LocalEvalError(f"dashboard `{dashboard}` not found in databricks/dashboards")
        sql, names = dashboards.widget_sql(boards[dashboard], widget, views)
        df = session().sql(sql)
        cols = names or df.columns
        return cols, [list(r) for r in df.collect()], sql

    return evaluate


def reconcile(export: DomoExport, settings: Settings) -> dict[str, Any]:
    mapping = load_map(settings)
    tol = {"abs": float(mapping["tolerance"]["abs"]), "rel": float(mapping["tolerance"]["rel"])}
    datasets = [reconcile_dataset(slug, spec, export, settings, tol) for slug, spec in mapping["datasets"].items()]
    cards_spec = {int(k): v for k, v in mapping["cards"].items()}
    evaluator = None
    if any(v.get("dashboard") and v.get("widget") for v in cards_spec.values()):
        evaluator = make_evaluator(settings)
    cards = [reconcile_card(cid, spec, export, settings, tol, evaluator) for cid, spec in cards_spec.items()]

    def summary(items: list[dict[str, Any]]) -> dict[str, int]:
        return {s: sum(1 for i in items if i["status"] == s) for s in (PASS, FAIL, PENDING)}

    return {"generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "asOf": mapping["as_of"], "tolerance": tol,
            "summary": {"datasets": summary(datasets), "cards": summary(cards)}, "datasets": datasets, "cards": cards}


def to_markdown(report: dict[str, Any]) -> str:
    lines = ["# Reconciliation report", "", f"As-of {report['asOf']} · generated {report['generatedAt']}", "",
             "## Datasets (Domo extract vs gold table)", "", "| Domo dataset | Gold table | Status | Domo rows | Databricks rows | Mismatched | Missing | Extra |",
             "|---|---|---|---:|---:|---:|---:|---:|"]
    for d in report["datasets"]:
        lines.append(f"| {d['name']} | `{d['target']}` | {d['status']} | {d['domoRows']} | {d.get('targetRows', '-')} | "
                     f"{d.get('mismatchedRows', '-')} | {d.get('missingInDatabricks', '-')} | {d.get('extraInDatabricks', '-')} |")
    lines += ["", "## Cards (Domo snapshot vs AI/BI widget)", "", "| Card | Widget | Status | Note |", "|---|---|---|---|"]
    for c in report["cards"]:
        w = f"`{c['dashboard']}/{c['widget']}`" if c.get("widget") else "-"
        lines.append(f"| {c['title']} | {w} | {c['status']} | {c.get('message', '')} |")
    return "\n".join(lines) + "\n"


def write_reports(report: dict[str, Any], reports_dir: Path) -> None:
    import json

    reports_dir.mkdir(parents=True, exist_ok=True)
    (reports_dir / "reconciliation.json").write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    (reports_dir / "reconciliation.md").write_text(to_markdown(report), encoding="utf-8")
