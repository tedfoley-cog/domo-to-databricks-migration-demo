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
