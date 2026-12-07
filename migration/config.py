"""Paths and tolerances. Everything is overridable through environment variables."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


def _path(env: str, default: Path) -> Path:
    value = os.environ.get(env)
    return Path(value).resolve() if value else default


@dataclass(frozen=True)
class Settings:
    repo_root: Path
    export_dir: Path
    databricks_dir: Path
    build_dir: Path
    reports_dir: Path
    workbench_data_dir: Path
    as_of: str

    @property
    def pipeline_dir(self) -> Path:
        return self.databricks_dir / "pipelines"

    @property
    def warehouse_dir(self) -> Path:
        return self.build_dir / "spark-warehouse"

    @property
    def migration_map(self) -> Path:
        return self.databricks_dir / "migration_map.yml"


def load_settings() -> Settings:
    root = _path("MDN_REPO_ROOT", Path(__file__).resolve().parent.parent)
    return Settings(
        repo_root=root,
        export_dir=_path("MDN_EXPORT_DIR", root / "domo_export"),
        databricks_dir=_path("MDN_DATABRICKS_DIR", root / "databricks"),
        build_dir=_path("MDN_BUILD_DIR", root / "build"),
        reports_dir=_path("MDN_REPORTS_DIR", root / "reports"),
        workbench_data_dir=_path("MDN_WORKBENCH_DATA_DIR", root / "workbench" / "public" / "data"),
        as_of=os.environ.get("MDN_AS_OF", "2026-12-01"),
    )
