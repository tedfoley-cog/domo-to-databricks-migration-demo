# transformations/

Empty on day zero. The converted Domo DataFlows land here as Lakeflow SQL / Python files
(`CREATE MATERIALIZED VIEW silver_... AS ...`, `CREATE MATERIALIZED VIEW gold_... AS ...`).

Gold table names and grains are fixed by `databricks/migration_map.yml`; reconciliation reads them from
`build/warehouse/<table>` after `make pipeline`.
