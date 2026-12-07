from migration.inventory import expression_flags


def test_counts_match_export(inventory):
    assert inventory["counts"] == {"datasets": 13, "dataflows": 5, "cards": 15, "pages": 4, "beastModes": 12, "cardSnapshots": 13}
    assert sum(inventory["dispositionSummary"].values()) == 49


def test_retired_assets_are_rationalized_not_migrated(inventory):
    flows = {f["id"]: f for f in inventory["dataflows"]}
    assert flows[29]["disposition"] == "RETIRE" and not flows[29]["enabled"]
    cards = {c["id"]: c for c in inventory["cards"]}
    assert cards[1301170440]["disposition"] == "RETIRE"
    assert {p["title"]: p["disposition"] for p in inventory["pages"]}["Lead Funnel (Legacy)"] == "RETIRE"


def test_review_queue_contains_the_known_traps(inventory):
    queue = {(r["kind"], r["id"]): {f["flag"] for f in r["flags"]} for r in inventory["reviewQueue"]}
    assert "FIXED" in queue[("beastMode", 3103)]
    assert "WINDOW" in queue[("beastMode", 3104)]
    assert "CURRENT_DATE" in queue[("beastMode", 3105)]
    assert {"TIMEZONE", "MYSQL_USER_VARIABLES"} <= queue[("dataflow", 57)]
    assert "TIMEZONE" in queue[("dataflow", 41)]


def test_expression_flags():
    flags = {f["flag"] for f in expression_flags("SELECT @r := IF(@d = deal, @r + 1, 1), CONVERT_TZ(x,'+00:00','-05:00')")}
    assert {"MYSQL_USER_VARIABLES", "TIMEZONE"} <= flags
    assert {f["flag"] for f in expression_flags("SUM(`Leads`) FIXED (BY `Month`)")} >= {"FIXED"}
    assert expression_flags("SUM(`Spend`)") == []


def test_pdp_policies_map_to_row_filters(inventory):
    assert len(inventory["pdp"]) == 12
    targets = {p["target"] for p in inventory["pdp"]}
    assert "Unity Catalog row filter" in targets
    assert targets <= {"Unity Catalog row filter", "Unfiltered grant (account group)"}
