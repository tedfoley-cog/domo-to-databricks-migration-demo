import os
import shutil
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="session")
def export():
    from migration.domo_export import load_export

    return load_export(ROOT / "domo_export")


@pytest.fixture(scope="session")
def inventory(export):
    from migration.inventory import build_inventory

    return build_inventory(export)


@pytest.fixture
def sandbox(tmp_path, monkeypatch):
    """Isolated copy of the Databricks target + build/report dirs; returns Settings."""
    shutil.copytree(ROOT / "databricks", tmp_path / "databricks")
    for name, sub in [("MDN_DATABRICKS_DIR", "databricks"), ("MDN_BUILD_DIR", "build"), ("MDN_REPORTS_DIR", "reports"),
                      ("MDN_WORKBENCH_DATA_DIR", "wb")]:
        monkeypatch.setenv(name, str(tmp_path / sub))
    from migration.config import load_settings

    return load_settings()


def spark_available() -> bool:
    return shutil.which("java") is not None or bool(os.environ.get("JAVA_HOME"))
