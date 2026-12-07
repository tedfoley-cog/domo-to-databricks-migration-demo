import pytest

from migration.dashboards import LocalEvalError, MetricView, rewrite_metric_view_query, strip_catalog, widget_sql

MV = MetricView("kpis", {
    "version": 1.1,
    "source": "main.mart.gold_scorecard",
    "fields": [{"name": "Region", "expr": "region"}, {"name": "Month", "expr": "month"}],
    "measures": [
        {"name": "Leads", "expr": "SUM(leads)"},
        {"name": "Spend", "expr": "SUM(spend)"},
        {"name": "Cost per Lead (blended)", "expr": "MEASURE(Spend) / NULLIF(MEASURE(Leads), 0)"},
        {"name": "Trailing Leads", "expr": "SUM(leads)", "window": [{"order": "Month", "range": "trailing 3 month"}]},
    ],
})


def test_strip_catalog():
    assert strip_catalog("SELECT * FROM main.mart.gold_x JOIN `main`.`mart`.`y` ON 1=1") == "SELECT * FROM gold_x JOIN y ON 1=1"


def test_measure_expansion_and_field_substitution():
    sql = rewrite_metric_view_query(
        "SELECT `Region`, MEASURE(`Cost per Lead (blended)`) AS cpl FROM main.mart.kpis WHERE `Month` >= '2026-06' GROUP BY ALL",
        {"kpis": MV})
    assert "((SUM(spend)) / NULLIF((SUM(leads)), 0)) AS cpl" in sql
    assert "(region) AS `Region`" in sql
    assert "WHERE  (month) >= '2026-06'" in sql or "WHERE (month) >= '2026-06'" in sql
    assert "FROM gold_scorecard AS source" in sql


def test_window_measures_are_flagged_not_guessed():
    with pytest.raises(LocalEvalError, match="window measure"):
        rewrite_metric_view_query("SELECT `Month`, MEASURE(`Trailing Leads`) FROM kpis GROUP BY ALL", {"kpis": MV})


def test_widget_sql_groups_non_aggregates():
    board = {"datasets": [{"name": "d", "queryLines": ["SELECT * FROM gold_leads"]}],
             "pages": [{"layout": [{"widget": {"name": "w", "queries": [{"query": {"datasetName": "d", "fields": [
                 {"name": "ch", "expression": "`channel`"}, {"name": "sum(leads)", "expression": "SUM(`leads`)"}]}}]}}]}]}
    sql, names = widget_sql(board, "w", {})
    assert names == ["ch", "sum(leads)"]
    assert sql.endswith("GROUP BY `channel`")


def test_wrapped_aggregates_are_not_grouped():
    dash = {"datasets": [{"name": "d", "query": "SELECT * FROM t"}],
            "pages": [{"layout": [{"widget": {"name": "w", "queries": [{"query": {"datasetName": "d", "fields": [
                {"name": "dealer", "expression": "`dealer`"},
                {"name": "days", "expression": "DATEDIFF(DATE'2026-12-01', MAX(`d`))"}]}}]}}]}]}
    sql, _ = widget_sql(dash, "w", {})
    assert sql.endswith("GROUP BY `dealer`")


def test_metric_view_filter_wraps_or_predicates():
    mv = MetricView("kpis", {**MV.spec, "filter": "active = true"})
    sql = rewrite_metric_view_query("SELECT MEASURE(Leads) FROM main.mart.kpis WHERE Region = 'A' OR Region = 'B'", {"kpis": mv})
    assert "WHERE (active = true) AND ((region) = 'A' OR (region) = 'B'\n)" in sql


def test_trailing_comment_in_where_does_not_swallow_clauses():
    mv = MetricView("kpis", {**MV.spec, "filter": "active = true"})
    sql = rewrite_metric_view_query("SELECT Region, MEASURE(Leads) FROM kpis WHERE Region = 'A' -- limit to east\nGROUP BY Region", {"kpis": mv})
    assert "--" not in sql and "WHERE (active = true) AND ((region) = 'A'\n) GROUP BY" in sql


def test_double_dash_inside_string_literal_is_kept():
    sql = rewrite_metric_view_query("SELECT Region FROM kpis WHERE Region = 'A--B' -- note", {"kpis": MV})
    assert "'A--B'" in sql and "note" not in sql
