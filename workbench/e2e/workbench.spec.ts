import { expect, test } from "@playwright/test";
import { clearDecisions, openNav } from "./helpers";

test.beforeEach(async ({ request }) => clearDecisions(request));

test("golden path: review queue → Beast Mode drawer → validated decision → progress reflected everywhere", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("step-rationalize")).toContainText("0 of 6");
  const item = page.getByTestId("review-item").filter({ hasText: "Share of Month Leads" });
  await expect(item).toContainText("OPEN");
  await item.getByRole("link").click();

  const drawer = page.getByTestId("drawer");
  await expect(drawer).toContainText("Beast Mode 3103");
  await expect(page.getByTestId("beastmode-expression")).toHaveText("SUM(`Leads`) / SUM(SUM(`Leads`) FIXED (BY `Month`))");
  await expect(page.getByTestId("beastmode-flags")).toContainText("FIXED");
  await page.getByTestId("record-decision").click();

  await expect(page).toHaveURL(/\/decisions\?asset=beastMode:3103/);
  await expect(page.getByTestId("asset-context")).toContainText("REBUILD");
  await page.getByTestId("field-owner").fill("analytics.lead@gmail.com");
  await page.getByTestId("field-date").fill("2026-11-15");
  await page.getByTestId("field-justification").fill("too short");
  await page.getByTestId("submit-decision").click();
  await expect(page.getByTestId("error-owner")).toBeVisible();
  await expect(page.getByTestId("error-targetDate")).toContainText("2026-12-01");
  await expect(page.getByTestId("error-justification")).toBeVisible();
  await expect(page.getByTestId("error-reviewedFlags")).toBeVisible();
  await expect(page.getByTestId("decision-count")).toHaveText("0");

  await page.getByTestId("field-owner").fill("analytics.lead@meridiandealer.com");
  await page.getByTestId("field-date").fill("2027-01-15");
  await page.getByTestId("field-justification").fill("Rebuild as SUM over a month-partitioned window in the metric view.");
  await page.getByTestId("field-reviewed").check();
  await page.getByTestId("submit-decision").click();
  await expect(page.getByTestId("save-ok")).toContainText("Share of Month Leads");
  await expect(page.getByTestId("decision-count")).toHaveText("1");
  await expect(page.getByTestId("decision-row")).toContainText("analytics.lead@meridiandealer.com");

  await page.reload();
  await expect(page.getByTestId("decision-count")).toHaveText("1");

  await openNav(page, "overview");
  await expect(page.getByTestId("step-rationalize")).toContainText("1 of 6");
  await expect(page.getByTestId("review-item").filter({ hasText: "Share of Month Leads" })).toContainText("DECIDED · REBUILD");

  await page.goto("/inventory?tab=beastModes&open=3103");
  await expect(page.getByTestId("drawer-decision")).toContainText("REBUILD");
  await expect(page.getByTestId("record-decision")).toHaveText("Edit decision");
});

test("inventory: tabs, filters, search, sort and DataFlow drill-down into Conversion", async ({ page }) => {
  await page.goto("/inventory");
  await page.getByTestId("tab-beastModes").click();
  await expect(page.getByTestId("inv-table-count")).toHaveText("12 of 12");
  await page.getByTestId("filter-disposition").selectOption("RETIRE");
  const retired = await page.getByTestId("inv-table-row").count();
  expect(retired).toBeGreaterThan(0);
  await page.getByTestId("filter-disposition").selectOption("ALL");
  await page.getByTestId("inv-table-search").fill("LAG(");
  await expect(page.getByTestId("inv-table-row")).toHaveCount(1);
  await expect(page.getByTestId("inv-table-row")).toContainText("MoM Lead Growth %");
  await page.getByTestId("inv-table-search").fill("");

  await page.getByTestId("sort-liveCards").click();
  await page.getByTestId("sort-liveCards").click();
  const first = page.getByTestId("inv-table-row").first().locator("td").nth(3);
  const last = page.getByTestId("inv-table-row").last().locator("td").nth(3);
  expect(Number(await first.innerText())).toBeGreaterThanOrEqual(Number(await last.innerText()));

  await page.getByTestId("tab-dataflows").click();
  await page.getByTestId("filter-review").check();
  await expect(page.getByTestId("inv-table-row")).toHaveCount(3);
  await page.getByTestId("inv-table-row").filter({ hasText: "Lead-to-Sale Attribution" }).click();
  const drawer = page.getByTestId("drawer");
  await expect(drawer).toContainText("DataFlow 57 · MYSQL");
  await expect(drawer.getByTestId("dag-node")).toHaveCount(8);
  await drawer.getByTestId("dag-node").filter({ hasText: "ranked_touches" }).click();
  await expect(drawer.getByTestId("action-detail")).toContainText("@touch_rank :=");
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await page.getByTestId("inv-table-row").filter({ hasText: "Lead-to-Sale Attribution" }).click();
  await page.getByTestId("open-conversion").click();
  await expect(page).toHaveURL(/\/conversion\?flow=57/);
  await expect(page.getByTestId("flow-select")).toHaveValue("57");
});

test("lineage: trace impact chain, hide retired, jump to inventory", async ({ page }) => {
  await page.goto("/lineage");
  const nodes = page.getByTestId("lineage-node");
  await expect(nodes.first()).toBeVisible();
  const total = await nodes.count();
  await page.locator('[data-node="ds:sfdc_lead"]').click();
  const detail = page.getByTestId("lineage-detail");
  await expect(detail).toContainText("SFDC | Lead");
  await expect(detail).toContainText("Lead Funnel | Daily (Prod)");
  await expect(detail).toContainText("Lead-to-Sale Attribution (MySQL)");
  const chain = Number((await detail.getByText(/assets in the full impact chain/).innerText()).split(" ")[0]);
  expect(chain).toBeGreaterThan(10);

  await page.getByTestId("hide-retired").check();
  expect(await nodes.count()).toBeLessThan(total);
  await expect(page.locator('[data-node="df:29"]')).toHaveCount(0);

  await page.locator('[data-node="df:63"]').click();
  await page.getByTestId("lineage-open-inventory").click();
  await expect(page).toHaveURL(/tab=dataflows&open=63/);
  await expect(page.getByTestId("drawer")).toContainText("Dealer Scorecard | Monthly (Prod)");
});

test("conversion: Domo SQL tile detail and Databricks target panel", async ({ page }) => {
  await page.goto("/conversion");
  await page.getByTestId("flow-select").selectOption("57");
  await page.getByTestId("dag-node").filter({ hasText: "ranked_touches" }).click();
  await expect(page.getByTestId("action-detail")).toContainText(":=");
  await page.getByTestId("dag-node").filter({ hasText: /^GenerateTableActionleads_clean$/ }).click();
  await expect(page.getByTestId("action-detail")).toContainText("CONVERT_TZ");
  const target = page.getByTestId("target-panel");
  await expect(target).toContainText("gold_lead_to_sale_match");
  const files = await page.getByTestId("target-file").count();
  if (files === 0) {
    await expect(page.getByTestId("target-empty")).toBeVisible();
  } else {
    await expect(page.getByTestId("target-code")).toContainText("gold_lead_to_sale_match");
  }
  await page.getByTestId("flow-select").selectOption("41");
  await page.getByTestId("dag-node").filter({ hasText: "Derive lead fields" }).click();
  await expect(page.getByTestId("action-detail")).toContainText("America/New_York");
});

test("reconciliation: run harness from the UI, inspect card parity modal and filter", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/reconciliation");
  await page.getByTestId("run-all").click();
  await expect(page.getByTestId("run-all")).toHaveText(/Running/);
  await expect(page.getByTestId("run-result")).toBeVisible({ timeout: 150_000 });
  await expect(page.getByTestId("run-log")).toContainText("pipeline: COMPLETED", { useInnerText: false });

  const rows = page.getByTestId("dataset-recon-row");
  await expect(rows).toHaveCount(4);
  await expect(page.getByTestId("card-recon")).toHaveCount(13);
  await page.getByTestId("card-recon").filter({ hasText: "Leads — November 2026" }).click();
  const modal = page.getByTestId("modal");
  await expect(modal.getByTestId("kpi-value").first()).toContainText("4,055");
  const status = await modal.getByTestId("status-badge").first().innerText();
  if (status === "PENDING") await expect(modal.getByTestId("databricks-side")).toContainText("Not migrated yet");
  await page.getByTestId("modal-close").click();

  await rows.filter({ hasText: "Dealer Scorecard Monthly" }).click();
  await expect(page.getByTestId("modal")).toContainText("Dealer Code, Month");
  await page.keyboard.press("Escape");

  const pending = await page.getByTestId("card-recon").filter({ hasText: "PENDING" }).count();
  await page.getByTestId("card-status-filter").selectOption("PENDING");
  await expect(page.getByTestId("card-recon")).toHaveCount(pending);
});

test("dashboards: Domo page replicas from snapshots and Databricks toggle", async ({ page }) => {
  await page.goto("/dashboards");
  await expect(page.getByTestId("page-dashboards")).toContainText("Dealer Performance — Executive");
  await expect(page.getByTestId("dash-card")).toHaveCount(9);
  await expect(page.getByTestId("kpi-value")).toContainText("4,055");
  await expect(page.locator(".recharts-pie-label-text").first()).toHaveText(/^(Efficient|On Plan|Review): \d+$/);
  await page.getByTestId("source-databricks").click();
  const cards = page.getByTestId("dash-card");
  for (let i = 0; i < 9; i++) {
    const c = cards.nth(i);
    const migrated = await c.getByTestId("status-badge").count();
    if (!migrated) await expect(c).toContainText("Not migrated yet");
  }
  await page.getByTestId("page-tab").filter({ hasText: "Paid Media" }).click();
  await expect(page).toHaveURL(/\/dashboards\/\d+/);
  await expect(page.getByTestId("dash-card")).toHaveCount(3);
  await page.getByTestId("page-tab").filter({ hasText: "Legacy" }).click();
  await page.getByTestId("source-domo").click();
  await expect(page.getByTestId("dash-card")).toContainText("No baseline snapshot");
});

test("parity gate: every dataset and card reconciles (set EXPECT_PARITY=1 after migration)", async ({ page }) => {
  test.skip(!process.env.EXPECT_PARITY, "Day-zero repo: nothing is migrated yet.");
  await page.goto("/reconciliation");
  await expect(page.getByTestId("dataset-recon-row").filter({ hasText: "PASS" })).toHaveCount(4);
  await expect(page.getByTestId("card-recon").filter({ hasText: "PASS" })).toHaveCount(13);
  await page.goto("/");
  await expect(page.getByTestId("step-reconcile")).toContainText("4/4 datasets · 13/13 cards");
});
