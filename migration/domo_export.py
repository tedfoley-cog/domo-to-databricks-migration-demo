"""Read-only access to the Domo instance export in domo_export/."""
from __future__ import annotations

import csv
import json
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


def _read(path: Path) -> Any:
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


@dataclass
class DomoExport:
    root: Path
    manifest: dict[str, Any]
    datasets: dict[str, dict[str, Any]]          # slug -> dataset
    dataflows: dict[int, dict[str, Any]]
    cards: dict[int, dict[str, Any]]
    pages: dict[int, dict[str, Any]]
    beastmodes: dict[int, dict[str, Any]]        # id -> template
    snapshots: dict[int, dict[str, Any]]
    executions: dict[int, list[dict[str, Any]]]
    users: list[dict[str, Any]]
    groups: list[dict[str, Any]]
    activity: list[dict[str, str]] = field(default_factory=list)

    def dataset_by_id(self, dataset_id: str) -> tuple[str, dict[str, Any]]:
        for slug, ds in self.datasets.items():
            if ds["id"] == dataset_id:
                return slug, ds
        raise KeyError(dataset_id)

    def views_90d(self) -> Counter[tuple[str, str]]:
        return Counter((row["Object Type"], row["Object ID"]) for row in self.activity if row["Action"] == "VIEWED")

    def beastmode_by_legacy_id(self, legacy_id: str) -> dict[str, Any] | None:
        return next((b for b in self.beastmodes.values() if b["legacyId"] == legacy_id), None)


def load_export(root: Path) -> DomoExport:
    datasets = {p.stem: _read(p) for p in sorted((root / "datasets").glob("*.json"))}
    dataflows = {d["id"]: d for d in (_read(p) for p in sorted((root / "dataflows").glob("*.json")))}
    cards = {c["id"]: c for c in (_read(p) for p in sorted((root / "cards").glob("*.json")))}
    pages = {p_["id"]: p_ for p_ in (_read(p) for p in sorted((root / "pages").glob("*.json")))}
    beastmodes = {b["id"]: b for b in (_read(p) for p in sorted((root / "beastmodes" / "templates").glob("*.json")))}
    snapshots = {s["cardId"]: s for s in (_read(p) for p in sorted((root / "card_snapshots").glob("*.json")))}
    executions = {int(k): v for k, v in _read(root / "governance" / "dataflow_executions.json").items()}
    with (root / "governance" / "activity_log.csv").open(encoding="utf-8", newline="") as fh:
        activity = list(csv.DictReader(fh))
    return DomoExport(
        root=root,
        manifest=_read(root / "MANIFEST.json"),
        datasets=datasets,
        dataflows=dataflows,
        cards=cards,
        pages=pages,
        beastmodes=beastmodes,
        snapshots=snapshots,
        executions=executions,
        users=_read(root / "governance" / "users.json"),
        groups=_read(root / "governance" / "groups.json"),
        activity=activity,
    )
