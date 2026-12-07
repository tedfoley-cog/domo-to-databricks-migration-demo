import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { DispositionBadge } from "../components/Badges";
import { useData, type LineageNode } from "../data";

const COLS: { kind: LineageNode["kind"] | "source"; label: string }[] = [
  { kind: "source", label: "Connector DataSets" }, { kind: "dataflow", label: "DataFlows" }, { kind: "dataset", label: "Output DataSets" },
  { kind: "card", label: "Cards" }, { kind: "page", label: "Pages" },
];
const TAB: Record<string, string> = { ds: "datasets", df: "dataflows", card: "cards", page: "pages" };

export default function Lineage() {
  const { inventory: inv } = useData();
  const [selected, setSelected] = useState<string | null>(null);
  const [hideRetired, setHideRetired] = useState(false);
  const { nodes, edges } = inv.lineage;

  const produced = useMemo(() => new Set(edges.filter((e) => e.from.startsWith("df:")).map((e) => e.to)), [edges]);
  const column = (n: LineageNode) => (n.kind === "dataset" ? (produced.has(n.id) ? 2 : 0) : COLS.findIndex((c) => c.kind === n.kind));
  const visible = nodes.filter((n) => !hideRetired || n.disposition !== "RETIRE");
  const visibleIds = new Set(visible.map((n) => n.id));
  const shownEdges = edges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to));

  const related = useMemo(() => {
    if (!selected) return null;
    const out = new Set([selected]);
    const walk = (id: string, dir: "up" | "down") => {
      for (const e of edges) {
        const [a, b] = dir === "down" ? [e.from, e.to] : [e.to, e.from];
        if (a === id && !out.has(b)) { out.add(b); walk(b, dir); }
      }
    };
    walk(selected, "up");
    walk(selected, "down");
    return out;
  }, [selected, edges]);

  const colW = 168, rowH = 40, nodeW = 152, nodeH = 30;
  const byCol: LineageNode[][] = COLS.map(() => []);
  visible.forEach((n) => byCol[column(n)].push(n));
  byCol.forEach((c) => c.sort((a, b) => a.label.localeCompare(b.label)));
  const pos = new Map<string, { x: number; y: number }>();
  byCol.forEach((c, ci) => c.forEach((n, ri) => pos.set(n.id, { x: ci * colW + 10, y: ri * rowH + 40 })));
  const height = Math.max(...byCol.map((c) => c.length)) * rowH + 60;
  const sel = nodes.find((n) => n.id === selected);
  const upstream = sel ? edges.filter((e) => e.to === sel.id).map((e) => nodes.find((n) => n.id === e.from)?.label) : [];
  const downstream = sel ? edges.filter((e) => e.from === sel.id).map((e) => nodes.find((n) => n.id === e.to)?.label) : [];
  const [prefix, id] = sel ? sel.id.split(":") : ["", ""];

  return (
    <div className="page" data-testid="page-lineage">
      <header className="page-head">
        <div>
          <h1>Lineage</h1>
          <p className="muted">Connector → DataFlow → DataSet → Card → Page, rebuilt from the export. Click a node to trace it.</p>
        </div>
        <label className="check"><input type="checkbox" checked={hideRetired} onChange={(e) => setHideRetired(e.target.checked)} data-testid="hide-retired" /> Hide retired</label>
      </header>
      <div className="two-col wide-left">
        <div className="panel dag-scroll">
          <svg width={COLS.length * colW} height={height} data-testid="lineage-graph">
            {COLS.map((c, i) => <text key={c.label} x={i * colW + 10} y={20} fontSize={12} fontWeight={600} fill="#475569">{c.label}</text>)}
            {shownEdges.map((e) => {
              const a = pos.get(e.from), b = pos.get(e.to);
              if (!a || !b) return null;
              const on = related ? related.has(e.from) && related.has(e.to) : true;
              const x1 = a.x + nodeW, y1 = a.y + nodeH / 2, x2 = b.x, y2 = b.y + nodeH / 2;
              return <path key={`${e.from}-${e.to}`} d={`M${x1},${y1} C${x1 + 20},${y1} ${x2 - 20},${y2} ${x2},${y2}`} fill="none" stroke={on ? "#64748b" : "#e2e8f0"} strokeWidth={on && related ? 2 : 1} />;
            })}
            {visible.map((n) => {
              const p = pos.get(n.id)!;
              const dim = related && !related.has(n.id);
              return (
                <g key={n.id} transform={`translate(${p.x},${p.y})`} onClick={() => setSelected(n.id === selected ? null : n.id)} style={{ cursor: "pointer" }}
                  opacity={dim ? 0.25 : 1} data-testid="lineage-node" data-node={n.id}>
                  <rect width={nodeW} height={nodeH} rx={6} className={`lnode disp-${n.disposition.toLowerCase()}-stroke`} fill={n.id === selected ? "#eef2ff" : "#fff"} strokeWidth={n.id === selected ? 2.5 : 1.2} />
                  <text x={8} y={19} fontSize={10.5}><title>{n.label}</title>{n.label.length > 24 ? n.label.slice(0, 23) + "…" : n.label}</text>
                </g>
              );
            })}
          </svg>
        </div>
        <aside className="panel" data-testid="lineage-detail">
          {!sel && <p className="muted">Select a node to see what feeds it and what breaks if it changes.</p>}
          {sel && (
            <>
              <h3>{sel.label}</h3>
              <DispositionBadge value={sel.disposition} />
              <h4>Upstream ({upstream.length})</h4>
              <ul className="small">{upstream.map((u) => <li key={u}>{u}</li>)}</ul>
              <h4>Downstream ({downstream.length})</h4>
              <ul className="small">{downstream.map((u) => <li key={u}>{u}</li>)}</ul>
              <p className="muted small">{related ? related.size - 1 : 0} assets in the full impact chain.</p>
              <Link className="btn" to={`/inventory?tab=${TAB[prefix]}&open=${id}`} data-testid="lineage-open-inventory">Open in inventory</Link>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
