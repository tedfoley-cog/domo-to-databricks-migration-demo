import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { DispositionBadge, FlagChips } from "../components/Badges";
import { DataTable, type Column } from "../components/DataTable";
import { DagWithDetail } from "../components/DagView";
import { Drawer } from "../components/Drawer";
import {
  fmtNum, useData, type BeastModeItem, type CardItem, type DataflowItem, type DatasetItem, type Disposition, type Flag, type PageItem, type PdpItem,
} from "../data";
import { useStore } from "../store";

type Tab = "datasets" | "dataflows" | "cards" | "beastModes" | "pages" | "pdp";
const TABS: { id: Tab; label: string }[] = [
  { id: "datasets", label: "DataSets" }, { id: "dataflows", label: "DataFlows" }, { id: "cards", label: "Cards" },
  { id: "beastModes", label: "Beast Modes" }, { id: "pages", label: "Pages" }, { id: "pdp", label: "PDP policies" },
];
const DISPOSITIONS: Disposition[] = ["REBUILD", "CONVERT", "REINGEST", "EXTRACT", "RETIRE", "CONSOLIDATE"];

function DecisionLink({ kind, id }: { kind: string; id: string | number }) {
  const { decisionFor } = useStore();
  const d = decisionFor(`${kind}:${id}`);
  return (
    <div className="drawer-actions">
      {d && <div className="decision-note" data-testid="drawer-decision">Decision recorded: <b>{d.disposition}</b> by {d.owner} for {d.targetDate}</div>}
      <Link className="btn primary" to={`/decisions?asset=${kind}:${id}`} data-testid="record-decision">{d ? "Edit decision" : "Record decision"}</Link>
    </div>
  );
}

function KV({ rows }: { rows: [string, React.ReactNode][] }) {
  return <dl className="kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

export default function Inventory() {
  const data = useData();
  const inv = data.inventory;
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "datasets";
  const open = params.get("open");
  const [disp, setDisp] = useState<string>("ALL");
  const [reviewOnly, setReviewOnly] = useState(false);
  const setTab = (t: Tab) => setParams({ tab: t });
  const openRow = (id: string | number) => setParams({ tab, open: String(id) });
  const close = () => setParams({ tab });

  const filt = <T extends { disposition?: Disposition; flags?: Flag[] }>(rows: T[]) =>
    rows.filter((r) => (disp === "ALL" || r.disposition === disp) && (!reviewOnly || (r.flags ?? []).some((f) => f.severity !== "info")));

  const cardsById = useMemo(() => new Map(inv.cards.map((c) => [c.id, c])), [inv.cards]);
  const dsName = useMemo(() => new Map(inv.datasets.map((d) => [d.slug, d.name])), [inv.datasets]);

  const dsCols: Column<DatasetItem>[] = [
    { key: "name", label: "Name" },
    { key: "provider", label: "Connector", render: (r) => <span className="mono small">{r.provider}</span> },
    { key: "rows", label: "Rows", align: "right", render: (r) => fmtNum(r.rows), sortValue: (r) => r.rows },
    { key: "schedule", label: "Schedule" },
    { key: "cardViews90d", label: "Card views 90d", align: "right", sortValue: (r) => r.cardViews90d, render: (r) => fmtNum(r.cardViews90d) },
    { key: "pdpPolicies", label: "PDP", align: "right", sortValue: (r) => r.pdpPolicies, render: (r) => r.pdpPolicies || "—" },
    { key: "disposition", label: "Disposition", render: (r) => <DispositionBadge value={r.disposition} /> },
  ];
  const dfCols: Column<DataflowItem>[] = [
    { key: "id", label: "ID", sortValue: (r) => r.id },
    { key: "name", label: "Name" },
    { key: "engine", label: "Engine" },
    { key: "enabled", label: "State", render: (r) => (r.enabled ? "Enabled" : <span className="muted">Disabled</span>) },
    { key: "actionCount", label: "Tiles", align: "right", sortValue: (r) => r.actionCount },
    { key: "successRate30d", label: "Success 30d", align: "right", sortValue: (r) => r.successRate30d ?? -1, render: (r) => (r.successRate30d === null ? "—" : `${Math.round(r.successRate30d * 100)}%`) },
    { key: "flags", label: "Flags", render: (r) => <FlagChips flags={r.flags} />, sortValue: (r) => r.flags.length },
    { key: "disposition", label: "Disposition", render: (r) => <DispositionBadge value={r.disposition} /> },
  ];
  const cardCols: Column<CardItem>[] = [
    { key: "title", label: "Card" },
    { key: "chartType", label: "Chart", render: (r) => <span className="mono small">{r.chartType}</span> },
    { key: "datasetName", label: "DataSet" },
    { key: "views90d", label: "Views 90d", align: "right", sortValue: (r) => r.views90d, render: (r) => fmtNum(r.views90d) },
    { key: "flags", label: "Flags", render: (r) => <FlagChips flags={r.flags} />, sortValue: (r) => r.flags.length },
    { key: "disposition", label: "Disposition", render: (r) => <DispositionBadge value={r.disposition} /> },
  ];
  const bmCols: Column<BeastModeItem>[] = [
    { key: "name", label: "Beast Mode" },
    { key: "expression", label: "Expression", render: (r) => <code className="expr">{r.expression.length > 70 ? r.expression.slice(0, 68) + "…" : r.expression}</code> },
    { key: "status", label: "Status" },
    { key: "liveCards", label: "Live cards", align: "right", sortValue: (r) => r.liveCards.length, render: (r) => r.liveCards.length },
    { key: "flags", label: "Flags", render: (r) => <FlagChips flags={r.flags} />, sortValue: (r) => r.flags.length },
    { key: "disposition", label: "Disposition", render: (r) => <DispositionBadge value={r.disposition} /> },
  ];
  const pageCols: Column<PageItem>[] = [
    { key: "title", label: "Page" },
    { key: "owner", label: "Owner" },
    { key: "cards", label: "Cards", align: "right", sortValue: (r) => r.cards.length, render: (r) => r.cards.length },
    { key: "views90d", label: "Views 90d", align: "right", sortValue: (r) => r.views90d, render: (r) => fmtNum(r.views90d) },
    { key: "disposition", label: "Disposition", render: (r) => <DispositionBadge value={r.disposition} /> },
  ];
  const pdpCols: Column<PdpItem>[] = [
    { key: "dataset", label: "DataSet", render: (r) => dsName.get(r.dataset) ?? r.dataset },
    { key: "policy", label: "Policy" },
    { key: "filters", label: "Filter", render: (r) => r.filters.map((f) => `${f.column} ${f.not ? "NOT " : ""}${f.operator} ${f.values.join(", ")}`).join("; ") },
    { key: "groups", label: "Groups", render: (r) => r.groups.join(", ") },
    { key: "target", label: "Databricks target" },
  ];

  const drawer = (() => {
    if (!open) return null;
    if (tab === "datasets") {
      const d = inv.datasets.find((x) => x.slug === open || x.id === open);
      if (!d) return null;
      const raw = data.inventory.pdp.filter((p) => p.dataset === d.slug);
      return (
        <Drawer title={d.name} subtitle={`DataSet ${d.id}`} onClose={close}>
          <DispositionBadge value={d.disposition} /> <span className="muted">{d.reason}</span>
          <KV rows={[["Connector", d.provider], ["Transport", d.transport], ["Update method", d.updateMethod], ["Schedule", d.schedule], ["Rows × columns", `${fmtNum(d.rows)} × ${d.columns}`],
            ["Owner", d.owner], ["Data current at", d.dataCurrentAt], ["Produced by", d.producedBy ? `DataFlow ${d.producedBy}` : "Connector"], ["Consumed by", d.consumedBy.map((x) => `DataFlow ${x}`).join(", ") || "—"],
            ["Cards", d.cards.map((c) => cardsById.get(c)?.title ?? c).join(", ") || "—"], ["Extract in export", d.extracted ? "Yes" : "No"], ["Databricks target", d.target]]} />
          {raw.length > 0 && (<><h4>PDP policies</h4><ul>{raw.map((p) => <li key={p.policy}>{p.policy} → {p.groups.join(", ")}</li>)}</ul></>)}
          <DecisionLink kind="dataset" id={d.slug} />
        </Drawer>
      );
    }
    if (tab === "dataflows") {
      const f = inv.dataflows.find((x) => String(x.id) === open);
      const raw = data.dataflows.find((x) => String(x.id) === open);
      if (!f) return null;
      return (
        <Drawer title={f.name} subtitle={`DataFlow ${f.id} · ${f.engine}`} onClose={close}>
          <DispositionBadge value={f.disposition} /> <span className="muted">{f.reason}</span>
          <p>{f.description}</p>
          <KV rows={[["Owner", f.owner], ["Inputs", f.inputs.map((i) => dsName.get(i) ?? i).join(", ")], ["Outputs", f.outputs.map((i) => dsName.get(i) ?? i).join(", ")],
            ["Last run", `${f.lastRun ?? "—"} (${f.lastRunState ?? "—"})`], ["Avg duration", f.avgDurationSec ? `${f.avgDurationSec}s` : "—"],
            ["Tiles", Object.entries(f.actionTypes).map(([k, v]) => `${k}×${v}`).join(", ")]]} />
          {raw && <DagWithDetail actions={raw.actions} />}
          <h4>Flags</h4><FlagChips flags={f.flags} />
          <ul className="small">{f.flags.map((x) => <li key={x.flag}><b>{x.flag}</b>: {x.note}</li>)}</ul>
          <Link to={`/conversion?flow=${f.id}`} className="btn" data-testid="open-conversion">Open in Conversion</Link>
          <DecisionLink kind="dataflow" id={f.id} />
        </Drawer>
      );
    }
    if (tab === "cards") {
      const c = inv.cards.find((x) => String(x.id) === open);
      const raw = data.cards.find((x) => String(x.id) === open);
      if (!c) return null;
      return (
        <Drawer title={c.title} subtitle={`Card ${c.id} · ${c.chartType}`} onClose={close}>
          <DispositionBadge value={c.disposition} /> <span className="muted">{c.reason}</span>
          <KV rows={[["DataSet", c.datasetName], ["Owner", c.owner], ["Views 90d", fmtNum(c.views90d)], ["Beast Modes", c.beastModes.join(", ") || "—"], ["Baseline snapshot", c.hasSnapshot ? "Captured" : "None"]]} />
          <FlagChips flags={c.flags} />
          {raw && (<><h4>Card definition (Domo)</h4><pre className="code">{JSON.stringify(raw.definition, null, 2)}</pre></>)}
          <DecisionLink kind="card" id={c.id} />
        </Drawer>
      );
    }
    if (tab === "beastModes") {
      const b = inv.beastModes.find((x) => String(x.id) === open);
      if (!b) return null;
      return (
        <Drawer title={b.name} subtitle={`Beast Mode ${b.id} · ${dsName.get(b.dataset) ?? b.dataset}`} onClose={close}>
          <DispositionBadge value={b.disposition} /> <span className="muted">{b.reason}</span>
          <h4>Domo expression</h4>
          <pre className="code" data-testid="beastmode-expression">{b.expression}</pre>
          <KV rows={[["Status", b.status], ["Aggregated", b.aggregated ? "Yes" : "No"], ["Analytic (window/FIXED)", b.analytic ? "Yes" : "No"],
            ["Used by cards", b.cards.map((c) => cardsById.get(c)?.title ?? c).join(", ") || "—"], ["Live cards", String(b.liveCards.length)],
            ["Needs human review", b.needsHumanReview ? "Yes" : "No"]]} />
          {b.flags.length > 0 && (<><h4>Review flags</h4><ul className="small" data-testid="beastmode-flags">{b.flags.map((x) => <li key={x.flag}><span className={`chip sev-${x.severity}`}>{x.flag}</span> {x.note}</li>)}</ul></>)}
          <DecisionLink kind="beastMode" id={b.id} />
        </Drawer>
      );
    }
    if (tab === "pages") {
      const p = inv.pages.find((x) => String(x.id) === open);
      if (!p) return null;
      return (
        <Drawer title={p.title} subtitle={`Page ${p.id}`} onClose={close}>
          <DispositionBadge value={p.disposition} /> <span className="muted">{p.reason}</span>
          <KV rows={[["Owner", p.owner], ["Views 90d", fmtNum(p.views90d)], ["Locked", p.locked ? "Yes" : "No"]]} />
          <h4>Cards</h4><ul>{p.cards.map((c) => <li key={c}>{cardsById.get(c)?.title ?? c}</li>)}</ul>
          <Link className="btn" to={`/dashboards/${p.id}`}>View page replica</Link>
          <DecisionLink kind="page" id={p.id} />
        </Drawer>
      );
    }
    return null;
  })();

  return (
    <div className="page" data-testid="page-inventory">
      <header className="page-head">
        <div>
          <h1>Inventory</h1>
          <p className="muted">Everything in the Domo export, with a proposed disposition. Click a row for detail.</p>
        </div>
      </header>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}>
            {t.label} <span className="tab-count">{t.id === "pdp" ? inv.pdp.length : (inv[t.id] as unknown[]).length}</span>
          </button>
        ))}
      </div>
      {tab !== "pdp" && (
        <div className="filters">
          <label>Disposition{" "}
            <select value={disp} onChange={(e) => setDisp(e.target.value)} data-testid="filter-disposition">
              <option value="ALL">All</option>
              {DISPOSITIONS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} data-testid="filter-review" /> Needs review only</label>
        </div>
      )}
      {tab === "datasets" && <DataTable testId="inv-table" rows={filt(inv.datasets)} columns={dsCols} rowKey={(r) => r.slug} onRowClick={(r) => openRow(r.slug)} search={(r) => `${r.name} ${r.provider} ${r.owner}`} />}
      {tab === "dataflows" && <DataTable testId="inv-table" rows={filt(inv.dataflows)} columns={dfCols} rowKey={(r) => r.id} onRowClick={(r) => openRow(r.id)} search={(r) => `${r.name} ${r.engine} ${r.owner}`} />}
      {tab === "cards" && <DataTable testId="inv-table" rows={filt(inv.cards)} columns={cardCols} rowKey={(r) => r.id} onRowClick={(r) => openRow(r.id)} search={(r) => `${r.title} ${r.datasetName} ${r.chartType}`} />}
      {tab === "beastModes" && <DataTable testId="inv-table" rows={filt(inv.beastModes)} columns={bmCols} rowKey={(r) => r.id} onRowClick={(r) => openRow(r.id)} search={(r) => `${r.name} ${r.expression}`} />}
      {tab === "pages" && <DataTable testId="inv-table" rows={filt(inv.pages)} columns={pageCols} rowKey={(r) => r.id} onRowClick={(r) => openRow(r.id)} search={(r) => `${r.title} ${r.owner}`} />}
      {tab === "pdp" && <DataTable testId="inv-table" rows={inv.pdp} columns={pdpCols} rowKey={(r) => `${r.dataset}-${r.policy}`} search={(r) => `${r.policy} ${r.groups.join(" ")}`} />}
      {drawer}
    </div>
  );
}
