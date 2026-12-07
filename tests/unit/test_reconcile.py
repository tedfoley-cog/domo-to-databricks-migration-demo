import pytest

from migration.reconcile import norm_col, reconcile, values_equal

TOL = {"abs": 0.0001, "rel": 1e-9}


@pytest.mark.parametrize("a,b,eq", [
    (1, 1.0, True), ("1.00005", 1.0, True), (1.001, 1.0, False), (None, None, True), (None, 0, False),
    ("2026-11-01", "2026-11-01", True), ("D10021", "d10021", False), (True, "true", True),
])
def test_values_equal(a, b, eq):
    assert values_equal(a, b, TOL) is eq


def test_norm_col():
    assert norm_col("MoM Lead Change %") == "mom_lead_change_pct"
    assert norm_col("Lead Date") == "lead_date"


def test_day_zero_is_all_pending(export, sandbox):
    report = reconcile(export, sandbox)
    assert report["summary"]["datasets"] == {"PASS": 0, "FAIL": 0, "PENDING": 4}
    assert report["summary"]["cards"] == {"PASS": 0, "FAIL": 0, "PENDING": 13}


def test_dataset_mismatch_is_detected(export, sandbox, tmp_path):
    """A gold table with one wrong value and one missing row must FAIL with samples."""
    import pandas as pd

    ds = export.datasets["dealer_scorecard_monthly"]
    df = pd.read_csv(export.root / ds["extract"]["file"])
    df.columns = [norm_col(c) for c in df.columns]
    df.loc[0, "leads"] = df.loc[0, "leads"] + 1
    df = df.iloc[:-1]
    out = sandbox.warehouse_dir / "gold_dealer_scorecard_monthly"
    out.mkdir(parents=True)
    df.to_parquet(out / "part-0.parquet")
    report = reconcile(export, sandbox)
    item = next(d for d in report["datasets"] if d["slug"] == "dealer_scorecard_monthly")
    assert item["status"] == "FAIL"
    assert item["missingInDatabricks"] == 1
    assert item["columnMismatches"].get("leads", 0) >= 1
    assert item["samples"]


def test_decimal_values_use_numeric_tolerance():
    from decimal import Decimal

    assert values_equal(Decimal("22111.0500"), 22111.05, {"abs": 0.005, "rel": 0.0})


def test_card_order_violation_respects_ties():
    from migration.reconcile import _order_violation

    snap = {"columns": [{"name": "Dealer"}, {"name": "Leads"}]}
    card = {"definition": {"subscriptions": {"main": {"orderBy": [{"column": "Leads", "order": "DESCENDING"}]}}}}
    assert _order_violation(snap, card, [["a", 9], ["b", 9], ["c", 3]]) is None
    assert _order_violation(snap, card, [["c", 3], ["a", 9]]) == 1


def test_card_order_ignores_keys_after_an_unprojected_formula():
    from migration.reconcile import _order_violation

    snap = {"columns": [{"name": "Dealer Name"}, {"name": "Days"}]}
    card = {"definition": {"subscriptions": {"main": {"orderBy": [{"formulaId": "calc_1", "order": "DESCENDING"},
                                                                   {"column": "Dealer Name", "order": "ASCENDING"}]}}}}
    assert _order_violation(snap, card, [["Zeta", 12], ["Alpha", 9]]) is None


def test_card_order_resolves_formula_keys_to_their_column():
    from migration.reconcile import _order_violation

    snap = {"columns": [{"name": "Dealer Name"}, {"name": "Days"}]}
    main = {"columns": [{"column": "Dealer Name"}, {"formulaId": "calc_1", "column": "Days"}],
            "orderBy": [{"formulaId": "calc_1", "order": "DESCENDING"}, {"column": "Dealer Name", "order": "ASCENDING"}]}
    card = {"definition": {"subscriptions": {"main": main}}}
    assert _order_violation(snap, card, [["Zeta", 12], ["Alpha", 9], ["Beta", 9]]) is None
    assert _order_violation(snap, card, [["Alpha", 9], ["Zeta", 12]]) == 1


def test_extract_outside_export_fails(export, sandbox):
    import copy

    from migration.reconcile import reconcile_dataset

    slug = next(iter(export.datasets))
    bad = copy.deepcopy(export)
    bad.datasets[slug]["extract"]["file"] = "../../etc/hosts"
    tdir = sandbox.warehouse_dir / "t"
    tdir.mkdir(parents=True)
    (tdir / "part-0.parquet").write_bytes(b"")
    res = reconcile_dataset(slug, {"target": "t", "keys": ["k"]}, bad, sandbox, {})
    assert res["status"] == "FAIL" and "outside the export" in res["message"]
