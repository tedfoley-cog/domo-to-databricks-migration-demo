# Conversion guide — Domo → Databricks

Contents: 1. Magic ETL tiles · 2. MySQL DataFlows · 3. Beast Modes · 4. Cards and pages · 5. Governance (PDP)

## 1. Magic ETL tiles (`domo_export/dataflows/*.json`, `actions[]`)

| Domo `type` | Lakeflow SQL |
| --- | --- |
| `LoadFromVault` | `FROM bronze_<dataset slug>` |
| `Filter` | `WHERE` (check `filterList` operators and null handling) |
| `ExpressionEvaluator` | computed columns; translate each `expression` (see §3 function table) |
| `SelectValues` | projection / rename |
| `MergeJoin` | `JOIN`; `joinType` LEFT/RIGHT/INNER/OUTER is literal — a LEFT join that keeps unmatched rows must stay LEFT |
| `GroupBy` | `GROUP BY`; `SUM`/`COUNT`/… per `fields[]` |
| `WindowAction` | window functions (`OFFSET` → `LAG`/`LEAD`) |
| `UnionAll` | `UNION ALL BY NAME` |
| `Constant` | literal column |
| `PublishToVault` | the `gold_*` / `silver_*` materialized view |

Respect tile order: rounding, trimming and timezone handling happen exactly where the tile sits in the DAG.

## 2. MySQL DataFlows (`transforms[]`, MySQL 5.6 semantics)
- `CONVERT_TZ(x, '+00:00', '-05:00')` is a fixed offset, not a named zone.
- `@var :=` user-variable ranking depends on the `ORDER BY` of the subquery — reproduce with `ROW_NUMBER()` over the same
  partition and the *same* ordering, including tie-breakers.
- `GenerateTableAction` steps are intermediate tables; `index …` steps have no Databricks equivalent (drop them).
- MySQL string comparison is case-insensitive under the default collation.

## 3. Beast Modes (`cards/*.json` `definition.formulas`, `beastmodes/templates/*.json`)

| Domo | Metric view YAML |
| --- | --- |
| aggregate (`SUM(\`Spend\`) / SUM(\`Leads\`)`) | `measures: [{name, expr}]`; compose with `MEASURE(<name>)` |
| row-level (`CASE WHEN …`) | `fields: [{name, expr}]` |
| `FIXED (BY …)` | needs a human decision: window measure or pre-aggregated gold column |
| `LAG(…) OVER` | window measure (`window:`); flagged, not evaluated locally |
| `CURRENT_DATE()` | pin to the export `asOf` for parity; flag for review |
| `IFNULL`, `IF`, `CONCAT`, `DATE_FORMAT` | `coalesce`, `IF`, `concat`, `date_format` (Java pattern letters) |

## 4. Cards and pages
- Each card snapshot (`card_snapshots/<id>.json`) lists the columns and rows Domo rendered at `asOf` — that is the
  parity target. Widget `fields[].name` must equal the snapshot column names, in order.
- Respect card filters, grouping and ordering (`definition.subscriptions.main.filters` / `groupBy` / `orderBy`) and date ranges relative to `asOf`.
- One `.lvdash.json` per page; layout from `pages/*.json` (60-column Domo grid → Lakeview 6-column grid).

## 5. Governance
PDP policies (`datasets/<slug>.json` → `policies[]`, `pdpEnabled`) become Unity Catalog row filters on the gold tables; "All Rows" group
policies become plain grants. Card snapshots were exported by a PDP-exempt service account, so reconcile without filters.
