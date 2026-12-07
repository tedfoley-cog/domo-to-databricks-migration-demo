"""Local Spark session over the pipeline's warehouse (gold tables as temp views)."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pyspark.sql import SparkSession


@lru_cache(maxsize=1)
def session() -> SparkSession:
    return (SparkSession.builder.master("local[2]").appName("mdn-reconcile")
            .config("spark.sql.session.timeZone", "UTC")
            .config("spark.ui.enabled", "false")
            .config("spark.sql.shuffle.partitions", "4")
            .getOrCreate())


def register_warehouse(warehouse: Path) -> list[str]:
    spark = session()
    names = []
    if not warehouse.exists():
        return names
    for table_dir in sorted(p for p in warehouse.iterdir() if p.is_dir()):
        if not any(table_dir.glob("*.parquet")):
            continue
        spark.read.parquet(str(table_dir)).createOrReplaceTempView(table_dir.name)
        names.append(table_dir.name)
    return names
