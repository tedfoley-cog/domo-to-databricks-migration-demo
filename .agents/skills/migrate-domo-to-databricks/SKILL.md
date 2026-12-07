---
name: migrate-domo-to-databricks
description: Runbook for migrating the Meridian Dealer Network Domo export in this repo to Databricks (Lakeflow SQL, Unity Catalog metric views, AI/BI dashboards) and proving parity offline. Use when asked to assess, convert, reconcile or demo the Domo migration, or to drive the Migration Workbench.
---

# Migrate Domo → Databricks (this repo)

Everything runs offline. No Domo or Databricks credentials exist or are needed.

## 0. Environment
```bash
make setup            # once: .venv + workbench deps + Chromium
make serve            # Workbench + API on http://127.0.0.1:8765 (keep running in its own shell)
```
Drive the Workbench in the browser for every stage below; the buttons call the same harness as the CLI.

## 1. Assess (Overview, Inventory, Lineage)
- `python -m migration inventory` (or open Overview). Read `reports/inventory.json` → `reviewQueue`.
- Open each DataFlow in Inventory → DataFlows and read every tile; SQL DataFlows: read every `selectStatement`.

## 2. Rationalize (Decisions)
- Record a decision for every review-queue item in the Workbench (owner `@meridiandealer.com`, target date ≥ export date,
  ≥ 20-char justification, tick "reviewed flags"). Do not convert `RETIRE` assets.

## 3. Convert
Follow [docs/CONVERSION_GUIDE.md](../../../docs/CONVERSION_GUIDE.md). Outputs:
- `databricks/pipelines/transformations/NN_<name>.sql` — one file per DataFlow, Lakeflow SQL
  (`CREATE MATERIALIZED VIEW silver_… / gold_…`), reading `bronze_*` tables. Gold names = `migration_map.yml` `datasets.*.target`.
- `databricks/metric_views/<view>.yaml` — Beast Modes → `measures` / `fields`.
- `databricks/dashboards/<page>.lvdash.json` — one per non-retired Domo page; one widget per card.
- `databricks/migration_map.yml` — fill `cards.<id>.dashboard` / `widget`. Do not change tolerances or keys.

## 4. Reconcile
- Click **Run pipeline + reconcile** on the Reconciliation page (or `python -m migration all`).
- For every FAIL open the mismatch sample, find the semantic difference against the Domo tile/SQL, fix the conversion, rerun.
  Never edit `domo_export/`, never widen tolerances, never special-case keys.
- Done = 4/4 datasets and 13/13 cards PASS. Then `EXPECT_PARITY=1 make test-ui`.
- Window measures (`window:` in a metric view) are not evaluated locally; leave them reviewable and say so.
