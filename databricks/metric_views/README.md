# metric_views/

Empty on day zero. One Unity Catalog metric view per file (`<view_name>.yaml`, YAML spec `version: 1.1`):
`source`, optional `joins` / `filter`, `fields` and `measures` (compose with `MEASURE(<name>)`).
Beast Modes that are measures land here; row-level Beast Modes become `fields`.
Deploy with `CREATE VIEW main.meridian_dealer_mart.<view_name> WITH METRICS LANGUAGE YAML AS $$ ... $$`.
