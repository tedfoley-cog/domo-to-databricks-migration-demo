# Presenter notes — Domo → Databricks

Runtime: one live Devin session with this repo. Devin runs every step and drives the Workbench in its browser;
the presenter only talks and shares Devin's screen. ~20 minutes.

## Before the meeting
- Start from a clean checkout (day zero). In the session: `make setup && make migrate && make serve`.
- Open the Workbench (Overview) in Devin's browser.

## Scene 1 — Assess (3 min)
Prompt: *"Assess this Domo export and tell me what we actually have to migrate."*
- Overview: 49 assets; disposition plan; 6 items in the human-review queue.
- Inventory → DataFlows: open **Lead-to-Sale Attribution (MySQL)** — show the MySQL 5.6 `@touch_rank :=` SQL.
- Lineage: click **SFDC | Lead** to show the downstream impact chain. Toggle "hide retired".

Talking point: usage logs show what nobody looks at — 8 assets retire instead of migrating.

## Scene 2 — Rationalize (3 min)
Prompt: *"Record decisions for the review queue."*
- Devin opens **Share of Month Leads** (`FIXED (BY Month)`), records REBUILD with owner, date, justification.
- Show the validation: a non-company email or a date before the export is rejected.

## Scene 3 — Convert (6 min)
Prompt: *"Convert the four production DataFlows, the Beast Modes and the three live pages to Databricks."*
- Devin writes Lakeflow SQL, metric views and AI/BI dashboard JSON, following `.agents/skills/`.
- Conversion page: pick a DataFlow; Domo tiles on the left, generated Databricks SQL on the right.

## Scene 4 — Reconcile (6 min)
Prompt: *"Prove it matches Domo."*
- Devin clicks **Run pipeline + reconcile**. Typical first pass: one or more FAIL (e.g. timezone or ranking semantics).
- Open the mismatch sample; Devin explains the semantic difference, fixes the SQL, reruns → 4/4 datasets, 13/13 cards.
- Dashboards: toggle Domo baseline ↔ Databricks for **Dealer Performance — Executive**; same numbers.

## Scene 5 — Wrap (2 min)
Devin opens a PR with the converted code and the reconciliation report.

## Questions to expect
- *"What about PDP?"* — Policies are in the export; they map to Unity Catalog row filters (Inventory → PDP tab).
- *"What about the `LAG` window Beast Mode?"* — Converted to a metric-view window measure and flagged for review; it is not
  evaluated by the local harness.
- *"Is this real Domo output?"* — Shapes follow Domo's public API docs; fields not confirmed publicly are listed in the
  implementation plan.
