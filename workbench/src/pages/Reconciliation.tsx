import { useEffect, useRef, useState } from "react";
import { StatusBadge } from "../components/Badges";
import { CardChart } from "../components/CardChart";
import { Modal } from "../components/Drawer";
import { fmtNum, useData, useReload, type CardRecon, type DatasetRecon, type Status } from "../data";

interface RunState { status: "idle" | "running" | "finished"; exitCode: number | null; log: string; startedAt: string | null; finishedAt: string | null }

function useRun() {
  const reload = useReload();
  const [run, setRun] = useState<RunState | null>(null);
  const timer = useRef<number | null>(null);
  const poll = () => {
    fetch("/api/run", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((s: RunState | null) => {
      setRun(s);
      if (s?.status === "running") timer.current = window.setTimeout(poll, 1500);
      else if (s?.status === "finished" && timer.current !== null) { timer.current = null; reload(); }
    }).catch(() => setRun(null));
  };
  useEffect(() => { poll(); return () => { if (timer.current) window.clearTimeout(timer.current); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const start = async (command: "all" | "reconcile") => {
    const res = await fetch("/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ command }) });
    if (res.ok || res.status === 409) { timer.current = 0; poll(); }
  };
  return { run, start };
}

export default function Reconciliation() {
  const data = useData();
  const rec = data.reconciliation;
  const { run, start } = useRun();
  const [statusFilter, setStatusFilter] = useState<Status | "ALL">("ALL");
  const [openDs, setOpenDs] = useState<DatasetRecon | null>(null);
  const [openCard, setOpenCard] = useState<CardRecon | null>(null);
  const chartType = (id: number) => data.cards.find((c) => c.id === id)?.chartType ?? "badge_vert_bar";
  const cards = (rec?.cards ?? []).filter((c) => statusFilter === "ALL" || c.status === statusFilter);

  return (
    <div className="page" data-testid="page-reconciliation">
      <header className="page-head">
        <div>
          <h1>Reconciliation</h1>
          <p className="muted">Domo extracts and card snapshots (as of {data.inventory.asOf}, PDP-exempt) vs the local Databricks run.
            {rec && <> Tolerance abs {rec.tolerance.abs} / rel {rec.tolerance.rel}. Last run {rec.generatedAt}.</>}</p>
        </div>
        <div className="run-box">
          <button className="btn primary" disabled={run?.status === "running"} onClick={() => start("all")} data-testid="run-all">
            {run?.status === "running" ? "Running pipeline…" : "Run pipeline + reconcile"}
          </button>
          {run?.status === "finished" && <span className={run.exitCode === 0 ? "ok" : "field-error"} data-testid="run-result">Last run exit {run.exitCode}</span>}
        </div>
      </header>
      {run?.log && <details className="panel"><summary>Run log</summary><pre className="code" data-testid="run-log">{run.log}</pre></details>}
      {!rec && <div className="empty" data-testid="no-recon">No reconciliation yet. Run the pipeline.</div>}
      {rec && (
        <>
          <section className="grid-4" data-testid="recon-summary">
            {(["PASS", "FAIL", "PENDING"] as Status[]).map((s) => (
              <div className="stat" key={s}><div className="stat-num">{rec.summary.datasets[s]} / {rec.summary.cards[s]}</div><div className="muted">datasets / cards <StatusBadge value={s} /></div></div>
            ))}
          </section>
          <section className="panel">
            <h3>DataSets (row-level)</h3>
            <table data-testid="dataset-recon">
              <thead><tr><th>Domo DataSet</th><th>Gold table</th><th>Status</th><th className="num">Domo rows</th><th className="num">Databricks rows</th><th className="num">Mismatched</th><th className="num">Missing</th><th className="num">Extra</th></tr></thead>
              <tbody>
                {rec.datasets.map((d) => (
                  <tr key={d.slug} className="clickable" onClick={() => setOpenDs(d)} data-testid="dataset-recon-row">
                    <td>{d.name}</td><td className="mono small">{d.target}</td><td><StatusBadge value={d.status} /></td>
                    <td className="num">{fmtNum(d.domoRows)}</td><td className="num">{fmtNum(d.targetRows)}</td><td className="num">{fmtNum(d.mismatchedRows)}</td>
                    <td className="num">{fmtNum(d.missingInDatabricks)}</td><td className="num">{fmtNum(d.extraInDatabricks)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="panel">
            <div className="row-between">
              <h3>Cards (Domo snapshot vs AI/BI widget)</h3>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as Status | "ALL")} data-testid="card-status-filter">
                <option value="ALL">All</option><option value="PASS">PASS</option><option value="FAIL">FAIL</option><option value="PENDING">PENDING</option>
              </select>
            </div>
            <div className="card-grid">
              {cards.map((c) => (
                <button key={c.id} className={`card-tile st-${c.status.toLowerCase()}`} onClick={() => setOpenCard(c)} data-testid="card-recon">
                  <div className="row-between"><b>{c.title}</b><StatusBadge value={c.status} /></div>
                  <div className="muted small">{c.widget ? `${c.dashboard} / ${c.widget}` : "not mapped"}</div>
                  <div className="small">{c.message}</div>
                </button>
              ))}
            </div>
          </section>
        </>
      )}
      {openDs && (
        <Modal title={`${openDs.name} → ${openDs.target}`} onClose={() => setOpenDs(null)}>
          <p><StatusBadge value={openDs.status} /> {openDs.message}</p>
          <p className="small">Keys: {openDs.keys.join(", ")}</p>
          {!!openDs.missingColumns?.length && <p className="field-error">Missing columns: {openDs.missingColumns.join(", ")}</p>}
          {openDs.columnMismatches && Object.keys(openDs.columnMismatches).length > 0 && (
            <><h4>Mismatched columns</h4><ul>{Object.entries(openDs.columnMismatches).map(([k, v]) => <li key={k}><span className="mono">{k}</span>: {v} rows</li>)}</ul></>
          )}
          {!!openDs.samples?.length && (
            <table data-testid="mismatch-samples"><thead><tr><th>Key</th><th>Column</th><th>Domo</th><th>Databricks</th></tr></thead>
              <tbody>{openDs.samples.map((s, i) => <tr key={i}><td className="mono small">{Object.values(s.key).join(" · ")}</td><td>{s.column}</td><td className="num">{fmtNum(s.domo, 4)}</td><td className="num">{fmtNum(s.databricks, 4)}</td></tr>)}</tbody></table>
          )}
        </Modal>
      )}
      {openCard && (
        <Modal title={openCard.title} onClose={() => setOpenCard(null)}>
          <p><StatusBadge value={openCard.status} /> {openCard.message}</p>
          <div className="two-col">
            <div className="panel"><h4>Domo snapshot</h4><CardChart chartType={chartType(openCard.id)} columns={openCard.domo.columns} rows={openCard.domo.rows} /></div>
            <div className="panel" data-testid="databricks-side"><h4>Databricks widget</h4>
              {openCard.databricks ? <CardChart chartType={chartType(openCard.id)} columns={openCard.databricks.columns} rows={openCard.databricks.rows} /> : <div className="empty">Not migrated yet</div>}
            </div>
          </div>
          {!!openCard.mismatches?.length && (
            <table data-testid="card-mismatches"><thead><tr><th>Row</th><th>Column</th><th>Domo</th><th>Databricks</th></tr></thead>
              <tbody>{openCard.mismatches.slice(0, 20).map((m, i) => <tr key={i}><td>{m.row ?? "—"}</td><td>{m.column}</td><td className="num">{fmtNum(m.domo, 4)}</td><td className="num">{fmtNum(m.databricks, 4)}</td></tr>)}</tbody></table>
          )}
          {openCard.sql && <><h4>Widget SQL (local evaluation)</h4><pre className="code">{openCard.sql}</pre></>}
        </Modal>
      )}
    </div>
  );
}
