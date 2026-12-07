# Implementation plan — Domo → Databricks migration demo

## Goal

A day-zero repository that looks like what a migration team actually has in hand on week one of a
"get off Domo by 2027" program: a full API export of a Domo instance (connectors' datasets, Magic ETL
and MySQL DataFlows, cards with Beast Modes, pages, PDP policies, activity logs) plus the data
extracts and the card values Domo rendered at a fixed as-of date. Devin then performs the migration
live: Domo ETL → Lakeflow (Spark Declarative Pipelines) medallion tables, Beast Modes → Unity Catalog
metric views, cards/pages → AI/BI dashboard, proven by dataset-level and card-level reconciliation.

The fictional organization is **Meridian Dealer Network**, a dealer digital-marketing provider
(leads, paid media, dealer websites, lead-to-sale attribution for ~40 franchised dealers).
All data is synthetic.

## Day-zero state (what is committed)

| Area | Contents |
| --- | --- |
| `domo_export/` | Instance export in Domo API response shapes: datasets + schemas, Magic ETL & MySQL DataFlow definitions, cards (KPI definitions + Beast Modes), pages, PDP, activity/execution logs, data extracts, card snapshots |
| `databricks/` | Databricks Asset Bundle with a landing (bronze) pipeline, an empty `pipelines/transformations/`, empty `metric_views/` and `dashboards/`, and `migration_map.yml` (Domo dataset/card -> gold table/widget) |
| `migration/` | Local runtime: inventory + rationalization, runs the pipeline with OSS `spark-pipelines`, evaluates metric views / dashboard widgets with local Spark, reconciles against Domo, serves the Workbench API |
| `workbench/` | Migration Workbench UI (React + Vite, served by `python -m migration serve`): overview, inventory, lineage, decisions, conversion, reconciliation, Domo page replicas; Playwright suite in `workbench/e2e/` |
| `.agents/skills/` | Repo skills Devin follows: the migration runbook and the conversion guide |
| `tests/unit/` | pytest for export parsing, rationalization, metric-view evaluation, reconciliation, decisions API |

Nothing under `databricks/pipelines/transformations/` (except a placeholder), `metric_views/` or
`dashboards/` exists yet — that is what Devin builds live.

## Live demo (what Devin does)

1. Reads the export, inventories the lineage behind the *Dealer Performance — Executive* page.
2. Converts 4 DataFlows (3 Magic ETL, 1 MySQL with user-variable ranking) into SDP SQL
   (bronze/silver/gold), runs them locally with `spark-pipelines`.
3. Translates the page's Beast Modes into metric view YAML, flags the ones that
   need a human decision (`FIXED`, `LAG` window, `CURRENT_DATE()`).
4. Builds the AI/BI dashboard JSON.
5. Runs reconciliation (dataset + card parity), fixes mismatches, opens a PR.
6. Click-tests the Workbench (reconciliation view now green) and reports verdicts.

## Deliberate realism (traps a naive conversion falls into)

- `CONVERT_TZ(..., 'UTC', 'America/New_York')` in Magic ETL vs fixed `'-05:00'` offset in the MySQL
  flow (DST drift between two flows that the business already lives with).
- MySQL 5.6 user-variable ranking (`@rn := IF(@deal = deal_number, @rn + 1, 1)`) → `ROW_NUMBER()`.
- Row-level `ROUND()` before `GROUP BY` sums in the media flow.
- Google Sheets dealer master with padded/lower-case dealer codes and an inactive duplicate row.
- LEFT OUTER join chain in the scorecard that drops spend-only dealer-months.
- Beast Modes: `FIXED (BY ...)`, `LAG(...) OVER`, `CURRENT_DATE()` (pinned to the snapshot as-of date).
- A retired-in-practice ETL (`OLD - do not use`) and zero-view cards → rationalize, don't migrate.
- PDP policies by region → Unity Catalog row filters.

## Research sources (formats used)

- Magic ETL API shape (`actions`, `dependsOn`, `LoadFromVault`, `Filter.filterList`, `GroupBy.groups/fields`
  with `COUNT_ALL`, `Constant`, `MergeJoin.keys1/keys2/step1/step2/schemaModification2`,
  `ExpressionEvaluator.expressions`, `PublishToVault.dataSource/versionChainType`, execution history):
  domolibrary dataflow routes — https://jaewilson07.github.io/domolibrary/routes/dataflow.html
- `WindowAction` (`groupRules`, `orderRules`, `additions[].operation`), `SelectValues.fields[].rename/remove`,
  `UnionAll`, `GroupBy` `AVERAGE`, top-level `engineProperties`, `inputs`/`outputs`:
  https://github.com/BFullenkampDomo/CommunityDomoMCPHelix (src/tools/data/index.ts)
- Public Magic ETL example with `ExpressionEvaluator` branches + `UnionAll` + `SelectValues`:
  https://github.com/pete-welch-db/databricks-domo-migration-accelerator (fixtures) and Domo community posts
- MySQL DataFlow action types `GenerateTableAction` / `SQL` / `SqlAction`:
  https://community-forums.domo.com/main/discussion/52491
- Beast Mode objects (`/api/query/v1/functions/template/{id}`, `links[].resource.type` CARD/DATA_SOURCE,
  `legacyId: calculation_<uuid>`, `functions`, `columnPositions`, `aggregated`):
  https://www.domo.com/docs/api-reference/beast-modes/get-beast-mode-by-id and
  https://github.com/DomoApps/domo-documentation-hub/blob/main/portal/API-Reference/Product-APIs/Beast-Modes.mdx
- Beast Mode `FIXED` functions: https://www.domo.com/docs/s/article/4408174643607 (FIXED Functions); window functions `LAG(SUM(...)) OVER (ORDER BY ...)`: https://community-forums.domo.com/main/discussion/52679 and https://datacrew.space/blog/window-functions-in-domo
- Card KPI definition (`subscriptions.main.columns[].mapping` ITEM/VALUE/SERIES, `big_number`, `charts.main.chartType`
  `badge_*`, `dateGrain`): https://jaewilson07.github.io/domolibrary/routes/card.html
- Spark Declarative Pipelines (`spark-pipeline.yml`, `CREATE MATERIALIZED VIEW`, `spark-pipelines run`):
  https://spark.apache.org/docs/4.1.3/declarative-pipelines-programming-guide.html
- UC metric views YAML 1.1 (`source`, `joins`, `filter`, `dimensions`, `measures`, window measures):
  https://docs.databricks.com/aws/en/uc-semantics/metric-views/create

## Not confirmed from a public example (modelled, flagged)

- Inner field names of MySQL DataFlow actions (`selectStatement`, `tableName`, `statements`).
- `WindowAction` offset operation shape for `LAG` (`type: OFFSET`, `operationType: LAG`, `amount`) —
  only the `RANKING`/`ROW_NUMBER` form is publicly documented.
- PDP policy export shape and activity-log column names (modelled on the DomoStats Activity Log dataset).

## Verification

- `make test` (pytest), `make lint` (ruff + tsc), `make reconcile` (day zero: all assets `PENDING`, 0 mismatches),
  `make ui-test` (Playwright, ≥5 scenarios), CI on every push.
- Fresh-clone dry run before hand-off.
