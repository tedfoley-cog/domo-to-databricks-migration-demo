# dashboards/

Empty on day zero. One AI/BI (Lakeview) dashboard per Domo page, as an exported `<name>.lvdash.json`
(`datasets[].queryLines`, `pages[].layout[].widget.queries[].query.fields`). Datasets may query gold tables
or metric views (`SELECT ..., MEASURE(`Cost per Lead`) FROM dealer_scorecard_metrics GROUP BY ALL`).
Record each card -> widget mapping in `../migration_map.yml`.
