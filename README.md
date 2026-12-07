# Domo → Databricks migration demo

A realistic, **day-zero** Domo estate for a fictional dealer digital-marketing provider (Meridian Dealer Network),
plus an offline harness and a Migration Workbench UI. Devin performs the migration live:
**Assess → Rationalize → Convert → Reconcile**. All data is synthetic; no Domo or Databricks credentials are needed.

![Flow](docs/flowchart.png)

## What is in the box

| Path | What it is |
| --- | --- |
| `domo_export/` | API-shaped export of `meridiandealer.domo.com` as of 2026-12-01: 13 datasets, 5 DataFlows (Magic ETL + MySQL), 15 cards, 12 Beast Modes, 4 pages, PDP, users/groups, 90 days of DomoStats activity (2026-09-02 .. 2026-11-30), DataFlow run history, data extracts and **card snapshots** (what Domo rendered) |
| `databricks/` | Asset Bundle with a bronze landing pipeline; **empty** `pipelines/transformations/`, `metric_views/`, `dashboards/`; `migration_map.yml` (Domo → target names, keys, tolerances) |
| `migration/` | Harness: inventory + rationalization, local Lakeflow run (`spark-pipelines`), metric-view evaluator, dataset + card reconciliation, Workbench API |
| `workbench/` | React UI: overview, inventory, lineage, decisions, conversion, reconciliation, Domo page replicas |
| `.agents/skills/` | Runbook Devin follows; conversion rules in `docs/CONVERSION_GUIDE.md` |

## Run it

Requires Python 3.11+, Java 17, Node 20+.

```bash
make setup     # .venv, npm deps, Chromium
make migrate   # pipeline + reconciliation + publish UI data (day zero: everything PENDING)
make serve     # http://127.0.0.1:8765
make check     # ruff, tsc, pytest, Playwright
```

`make reset-demo` puts the Databricks target back to day zero after a rehearsal.

## Traps a naive conversion falls into

- Magic ETL converts timestamps with a named zone (`America/New_York`); the MySQL DataFlow uses a fixed `-05:00` offset.
- MySQL 5.6 user-variable ranking (`@touch_rank :=`) depends on subquery ordering and tie-breakers.
- Rounding happens per row before a `GroupBy`, so summing first is off by cents.
- Dealer codes arrive lower-cased or with trailing spaces; the dealer master has inactive duplicates.
- The scorecard LEFT joins spend onto leads, so spend-only dealer-months are dropped; the baseline omits them and parity expects the same.
- Beast Modes use `FIXED (BY …)`, `LAG(…) OVER` and `CURRENT_DATE()` — flagged for a human decision.
- A disabled DataFlow, a legacy page and zero-view cards should be retired, not migrated.
- Card snapshots were captured by a PDP-exempt service account; PDP becomes Unity Catalog row filters.

The full scenario, research sources and which export fields are confirmed vs. modelled are in
[docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md). Presenter script: [DEMO_NOTES.md](DEMO_NOTES.md).
