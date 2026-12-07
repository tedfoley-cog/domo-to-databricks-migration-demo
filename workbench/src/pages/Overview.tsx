import { Link } from "react-router-dom";
import { DispositionBadge, FlagChips } from "../components/Badges";
import { useData, type Disposition } from "../data";
import { useStore } from "../store";

const KIND_TAB: Record<string, string> = { beastMode: "beastModes", dataflow: "dataflows", card: "cards", dataset: "datasets", page: "pages" };

export default function Overview() {
  const { inventory: inv, reconciliation: rec, pipeline } = useData();
  const { decisions } = useStore();
  const reviewed = inv.reviewQueue.filter((r) => decisions.some((d) => d.assetKey === `${r.kind}:${r.id}`)).length;
  const ds = rec?.summary.datasets ?? { PASS: 0, FAIL: 0, PENDING: 0 };
  const cards = rec?.summary.cards ?? { PASS: 0, FAIL: 0, PENDING: 0 };
  const total = Object.values(inv.dispositionSummary).reduce((a, b) => a + b, 0);
  const steps = [
    { label: "Assess", done: true, detail: `${total} assets inventoried from the export`, to: "/inventory" },
    { label: "Rationalize", done: reviewed === inv.reviewQueue.length, detail: `${reviewed} of ${inv.reviewQueue.length} human-review items decided`, to: "/decisions" },
    { label: "Convert", done: pipeline.ok === true && ds.PENDING === 0, detail: `${pipeline.flows.filter((f) => f.table.startsWith("gold_")).length} gold tables built · ${pipeline.flows.length} flows`, to: "/conversion" },
    { label: "Reconcile", done: ds.PASS + cards.PASS > 0 && ds.FAIL + ds.PENDING + cards.FAIL + cards.PENDING === 0, detail: `${ds.PASS}/${ds.PASS + ds.FAIL + ds.PENDING} datasets · ${cards.PASS}/${cards.PASS + cards.FAIL + cards.PENDING} cards at parity`, to: "/reconciliation" },
  ];
  return (
    <div className="page" data-testid="page-overview">
      <header className="page-head">
        <div>
          <h1>Meridian Dealer Network — Domo migration</h1>
          <p className="muted">Instance <b>{inv.instance}</b> · exported {inv.exportedAt.replace("T", " ").replace("Z", " UTC")} · all data synthetic</p>
        </div>
      </header>

      <section className="steps" data-testid="steps">
        {steps.map((s, i) => (
          <Link key={s.label} to={s.to} className={`step ${s.done ? "done" : ""}`} data-testid={`step-${s.label.toLowerCase()}`}>
            <div className="step-num">{s.done ? "✓" : i + 1}</div>
            <div>
              <div className="step-label">{s.label}</div>
              <div className="muted small">{s.detail}</div>
            </div>
          </Link>
        ))}
      </section>

      <section className="grid-4">
        {Object.entries(inv.counts).map(([k, v]) => (
          <div className="stat" key={k} data-testid={`count-${k}`}>
            <div className="stat-num">{v}</div>
            <div className="muted">{k.replace(/([A-Z])/g, " $1").toLowerCase()}</div>
          </div>
        ))}
      </section>

      <div className="two-col">
        <section className="panel">
          <h3>Disposition plan</h3>
          <div className="disp-bar" data-testid="disposition-bar">
            {Object.entries(inv.dispositionSummary).map(([k, v]) => (
              <div key={k} className={`disp-seg disp-${k.toLowerCase()}`} style={{ flex: v }} title={`${k}: ${v}`} />
            ))}
          </div>
          <table className="plain">
            <tbody>
              {Object.entries(inv.dispositionSummary).map(([k, v]) => (
                <tr key={k}><td><DispositionBadge value={k as Disposition} /></td><td className="num">{v}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel" data-testid="review-queue">
          <h3>Human review queue</h3>
          <p className="muted small">Constructs the harness will not convert silently.</p>
          <ul className="queue">
            {inv.reviewQueue.map((r) => {
              const decided = decisions.find((d) => d.assetKey === `${r.kind}:${r.id}`);
              return (
                <li key={`${r.kind}-${r.id}`} data-testid="review-item">
                  <Link to={`/inventory?tab=${KIND_TAB[r.kind]}&open=${r.id}`}>{r.name}</Link>
                  <span className="muted small"> · {r.kind}</span>
                  <div><FlagChips flags={r.flags} /> {decided ? <span className="badge status-pass">DECIDED · {decided.disposition}</span> : <span className="badge status-pending">OPEN</span>}</div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
