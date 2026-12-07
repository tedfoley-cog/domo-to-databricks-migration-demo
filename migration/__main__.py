"""CLI: python -m migration {inventory|pipeline|reconcile|publish|all|serve}."""
from __future__ import annotations

import argparse
import json
import os
import sys

from .config import load_settings
from .domo_export import load_export
from .inventory import build_inventory


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="migration")
    parser.add_argument("command", choices=["inventory", "pipeline", "reconcile", "publish", "all", "serve"])
    parser.add_argument("--strict", action="store_true", help="exit non-zero if anything is PENDING (default: only on FAIL)")
    parser.add_argument("--host", default=os.environ.get("MDN_WORKBENCH_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("MDN_WORKBENCH_PORT", "8765")))
    args = parser.parse_args(argv)

    settings = load_settings()
    export = load_export(settings.export_dir)
    inventory = build_inventory(export)
    settings.reports_dir.mkdir(parents=True, exist_ok=True)
    (settings.reports_dir / "inventory.json").write_text(json.dumps(inventory, indent=2, default=str), encoding="utf-8")

    if args.command == "serve":
        from .server import serve

        if not (settings.workbench_data_dir / "inventory.json").exists():
            from .workbench_data import publish

            existing = settings.reports_dir / "reconciliation.json"
            publish(export, inventory, json.loads(existing.read_text()) if existing.exists() else None, settings)
        serve(args.host, args.port)
        return 0

    rc = 0
    reconciliation = None
    if args.command in ("pipeline", "all"):
        from .pipeline import run_pipeline

        status = run_pipeline(settings)
        print(f"pipeline: {'COMPLETED' if status['ok'] else 'FAILED'} in {status['seconds']}s, {len(status['flows'])} flows")
        for err in status["errors"]:
            print("  ", err)
        if not status["ok"]:
            rc = 1
    if args.command in ("reconcile", "all"):
        from .reconcile import reconcile, write_reports

        reconciliation = reconcile(export, settings)
        write_reports(reconciliation, settings.reports_dir)
        s = reconciliation["summary"]
        print(f"datasets: {s['datasets']}  cards: {s['cards']}")
        for item in reconciliation["datasets"] + reconciliation["cards"]:
            if item["status"] == "FAIL":
                print(f"  FAIL {item.get('name', item.get('title'))}: {item.get('message')}")
        if s["datasets"]["FAIL"] or s["cards"]["FAIL"]:
            rc = 1
        if args.strict and (s["datasets"]["PENDING"] or s["cards"]["PENDING"]):
            rc = 1
    if args.command == "inventory":
        print(json.dumps(inventory["dispositionSummary"]), f"review queue: {len(inventory['reviewQueue'])}")
    if args.command in ("publish", "all", "reconcile", "inventory"):
        from .workbench_data import publish

        if reconciliation is None:
            existing = settings.reports_dir / "reconciliation.json"
            reconciliation = json.loads(existing.read_text()) if existing.exists() else None
        out = publish(export, inventory, reconciliation, settings)
        print(f"workbench data -> {out.relative_to(settings.repo_root) if out.is_relative_to(settings.repo_root) else out}")
    return rc


if __name__ == "__main__":
    sys.exit(main())
