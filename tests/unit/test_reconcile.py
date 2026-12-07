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
