"""Publish harness output as static JSON for the migration workbench UI."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .config import Settings
from .domo_export import DomoExport

TARGET_SUFFIXES = (".sql", ".py", ".yaml", ".yml", ".json", ".md")


def _write(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=1, default=str, ensure_ascii=False), encoding="utf-8")


def target_files(settings: Settings) -> list[dict[str, Any]]:
    files = []
    for path in sorted(settings.databricks_dir.rglob("*")):
        if (path.is_file() and path.suffix in TARGET_SUFFIXES and not path.name.startswith(".")
                and path.resolve().is_relative_to(settings.databricks_dir.resolve())):
            text = path.read_text(encoding="utf-8")
            rel = Path("databricks") / path.relative_to(settings.databricks_dir)
            files.append({"path": rel.as_posix(), "lines": text.count("\n") + 1,
                          "content": text if len(text) < 60_000 else text[:60_000] + "\n-- truncated --"})
    return files


def publish(export: DomoExport, inventory: dict[str, Any], reconciliation: dict[str, Any] | None, settings: Settings) -> Path:
    out = settings.workbench_data_dir
    _write(out / "inventory.json", inventory)
    _write(out / "dataflows.json", list(export.dataflows.values()))
    _write(out / "cards.json", list(export.cards.values()))
    _write(out / "pages.json", list(export.pages.values()))
    _write(out / "beastmodes.json", list(export.beastmodes.values()))
    _write(out / "snapshots.json", list(export.snapshots.values()))
    _write(out / "datasets.json", list(export.datasets.values()))
    _write(out / "target_files.json", target_files(settings))
    status_path = settings.build_dir / "pipeline_status.json"
    _write(out / "pipeline_status.json", json.loads(status_path.read_text()) if status_path.exists() else {"ok": None, "flows": []})
    if reconciliation is not None:
        _write(out / "reconciliation.json", reconciliation)
    return out
