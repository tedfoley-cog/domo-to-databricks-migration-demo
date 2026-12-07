"""Local evaluation of AI/BI dashboard widgets and Unity Catalog metric views.

Metric views: `SELECT <fields>, MEASURE(<m>) FROM <view> [WHERE ...] GROUP BY ALL [ORDER BY ...]` is rewritten
to plain Spark SQL over the view's source (fields -> their expr, MEASURE(m) -> the measure expr, recursively).
Window measures (`window:`) are not emulated locally and are reported as such.
Widgets: the widget's query fields are applied on top of its dataset, the way the Lakeview client does.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

AGG = re.compile(r"\b(SUM|AVG|COUNT|MIN|MAX|MEASURE|ANY_VALUE|COUNT_IF|MEDIAN|PERCENTILE\w*|STDDEV\w*)\s*\(", re.I)
QUERY = re.compile(r"^\s*SELECT\s+(?P<select>.+?)\s+FROM\s+(?P<source>[\w.`]+)(?P<rest>.*)$", re.I | re.S)
MEASURE_REF = re.compile(r"MEASURE\s*\(\s*(?:`(?P<q>[^`]+)`|(?P<b>[^()`]+?))\s*\)", re.I)
QUALIFIED = re.compile(r"\b(FROM|JOIN)\s+`?\w+`?\.`?\w+`?\.`?(\w+)`?", re.I)


def _mref(m: re.Match) -> str:
    return (m.group("q") or m.group("b")).strip()


def strip_catalog(sql: str) -> str:
    """Unity Catalog three-part names -> local temp-view names (catalog.schema.table -> table)."""
    return QUALIFIED.sub(lambda m: f"{m.group(1)} {m.group(2)}", sql)


class LocalEvalError(Exception):
    pass


def _ident(name: str) -> str:
    return name.strip().strip("`").split(".")[-1].strip("`")


def _split_top(text: str) -> list[str]:
    parts, depth, cur, quote = [], 0, [], None
    for ch in text:
        if quote:
            cur.append(ch)
            if ch == quote:
                quote = None
            continue
        if ch in ("'", '"', "`"):
            quote = ch
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        elif ch == "," and depth == 0:
            parts.append("".join(cur).strip())
            cur = []
            continue
        cur.append(ch)
    if "".join(cur).strip():
        parts.append("".join(cur).strip())
    return parts


@dataclass
class MetricView:
    name: str
    spec: dict[str, Any]

    @property
    def fields(self) -> dict[str, str]:
        items = self.spec.get("fields") or self.spec.get("dimensions") or []
        return {f["name"]: f["expr"] for f in items}

    @property
    def measures(self) -> dict[str, dict[str, Any]]:
        return {m["name"]: m for m in self.spec.get("measures", [])}

    def from_clause(self) -> str:
        sql = f"{_ident(self.spec['source'])} AS source"
        for j in self.spec.get("joins", []) or []:
            sql += f" LEFT JOIN {_ident(j['source'])} AS {j['name']} ON {j['on']}"
        return sql

    def measure_sql(self, name: str, depth: int = 0) -> str:
        if depth > 10:
            raise LocalEvalError(f"measure recursion too deep at {name}")
        m = self.measures.get(name)
        if m is None:
            raise LocalEvalError(f"metric view {self.name} has no measure `{name}`")
        if m.get("window"):
            raise LocalEvalError(f"measure `{name}` is a window measure; not evaluated locally")
        return "(" + MEASURE_REF.sub(lambda x: self.measure_sql(_mref(x), depth + 1), m["expr"]) + ")"

    def substitute_fields(self, text: str) -> str:
        for fname, expr in sorted(self.fields.items(), key=lambda kv: -len(kv[0])):
            text = re.sub(rf"`{re.escape(fname)}`", f"({expr})", text)
            if re.fullmatch(r"\w+", fname):
                text = re.sub(rf"(?<![\w.`']){re.escape(fname)}(?![\w`'(])", f"({expr})", text)
        return text


def load_metric_views(directory: Path) -> dict[str, MetricView]:
    views = {}
    for path in sorted(directory.glob("*.y*ml")):
        spec = yaml.safe_load(path.read_text(encoding="utf-8"))
        if isinstance(spec, dict) and "source" in spec:
            views[path.stem] = MetricView(path.stem, spec)
    return views


def rewrite_metric_view_query(sql: str, views: dict[str, MetricView]) -> str:
    sql = strip_catalog(re.sub(r"('(?:[^']|'')*')|--[^\n]*", lambda c: c.group(1) or "", sql))
    m = QUERY.match(sql.strip().rstrip(";"))
    if not m or _ident(m.group("source")) not in views:
        return sql
    mv = views[_ident(m.group("source"))]
    items = []
    for item in _split_top(m.group("select")):
        alias_match = re.match(r"^(?P<expr>.+?)\s+AS\s+(?P<alias>`[^`]+`|\w+)\s*$", item, re.I | re.S)
        expr, alias = (alias_match.group("expr"), alias_match.group("alias")) if alias_match else (item, None)
        if alias is None:
            mref = MEASURE_REF.fullmatch(expr.strip())
            alias = f"`{_mref(mref)}`" if mref else (expr.strip() if re.fullmatch(r"`[^`]+`|\w+", expr.strip()) else None)
        expr = mv.substitute_fields(expr)
        expr = MEASURE_REF.sub(lambda x: mv.measure_sql(_mref(x)), expr)
        items.append(f"{expr} AS {alias}" if alias else expr)
    rest = m.group("rest")
    where = re.search(r"\bWHERE\b(?P<w>.*?)(?=\bGROUP\s+BY\b|\bORDER\s+BY\b|\bLIMIT\b|$)", rest, re.I | re.S)
    mv_filter = mv.spec.get("filter")
    if where:
        w = mv.substitute_fields(where.group("w")).strip()
        w = f" ({mv.substitute_fields(mv_filter)}) AND ({w}\n) " if mv_filter else f" {w}\n "
        rest = rest[: where.start("w")] + w + rest[where.end("w"):]
    elif mv_filter:
        rest = f" WHERE {mv.substitute_fields(mv_filter)} " + rest
    return f"SELECT {', '.join(items)} FROM {mv.from_clause()}{rest}"


def load_dashboards(directory: Path) -> dict[str, dict[str, Any]]:
    out = {}
    for path in sorted(directory.glob("*.lvdash.json")):
        out[path.name.removesuffix(".lvdash.json")] = json.loads(path.read_text(encoding="utf-8"))
    return out


def find_widget(dashboard: dict[str, Any], widget_name: str) -> dict[str, Any]:
    for page in dashboard.get("pages", []):
        for item in page.get("layout", []):
            w = item.get("widget", {})
            if w.get("name") == widget_name:
                return w
    raise LocalEvalError(f"widget `{widget_name}` not found")


def dataset_sql(dashboard: dict[str, Any], dataset_name: str) -> str:
    for ds in dashboard.get("datasets", []):
        if ds["name"] == dataset_name:
            return "".join(ds.get("queryLines") or [ds.get("query", "")])
    raise LocalEvalError(f"dataset `{dataset_name}` not found")


def widget_sql(dashboard: dict[str, Any], widget_name: str, views: dict[str, MetricView]) -> tuple[str, list[str]]:
    widget = find_widget(dashboard, widget_name)
    if not widget.get("queries"):
        raise LocalEvalError(f"widget `{widget_name}` has no query")
    q = widget["queries"][0]["query"]
    base = rewrite_metric_view_query(dataset_sql(dashboard, q["datasetName"]), views)
    fields = q.get("fields", [])
    if not fields:
        return base, []
    select = ", ".join(f"{f['expression']} AS `{f['name']}`" for f in fields)
    groups = [f["expression"] for f in fields if not AGG.search(f["expression"])]
    sql = f"SELECT {select} FROM ({base}) AS ds"
    if not q.get("disaggregated", False) and len(groups) < len(fields):
        sql += f" GROUP BY {', '.join(groups)}" if groups else ""
    return sql, [f["name"] for f in fields]
