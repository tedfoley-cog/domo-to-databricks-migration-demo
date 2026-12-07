import { useState } from "react";
import type { DomoAction } from "../data";

const COLORS: Record<string, string> = {
  LoadFromVault: "#2563eb", PublishToVault: "#16a34a", MergeJoin: "#9333ea", GroupBy: "#ea580c", WindowAction: "#dc2626",
  ExpressionEvaluator: "#0891b2", Filter: "#ca8a04", SelectValues: "#64748b", Constant: "#64748b", UnionAll: "#9333ea",
  GenerateTableAction: "#0891b2", SQL: "#dc2626",
};

export function DagView({ actions, selected, onSelect }: { actions: DomoAction[]; selected?: string; onSelect?: (a: DomoAction) => void }) {
  const W = 120, H = 44;
  const xs = actions.map((a) => a.gui?.x ?? 0), ys = actions.map((a) => a.gui?.y ?? 0);
  const width = Math.max(...xs) + W + 20, height = Math.max(...ys) + H + 20;
  const byId = new Map(actions.map((a) => [a.id, a]));
  return (
    <div className="dag-scroll" data-testid="dag">
      <svg width={width} height={height} role="img" aria-label="DataFlow graph">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8" />
          </marker>
        </defs>
        {actions.flatMap((a) =>
          (a.dependsOn ?? []).map((d) => {
            const src = byId.get(d);
            if (!src?.gui || !a.gui) return null;
            return (
              <line key={`${d}-${a.id}`} x1={src.gui.x + W} y1={src.gui.y + H / 2} x2={a.gui.x - 2} y2={a.gui.y + H / 2}
                stroke="#94a3b8" strokeWidth={1.5} markerEnd="url(#arrow)" />
            );
          }),
        )}
        {actions.map((a) => (
          <g key={a.id} transform={`translate(${a.gui?.x ?? 0},${a.gui?.y ?? 0})`} className="dag-node" onClick={() => onSelect?.(a)}
            data-testid="dag-node" style={{ cursor: onSelect ? "pointer" : "default" }}>
            <rect width={W} height={H} rx={6} fill="#fff" stroke={selected === a.id ? "#111827" : COLORS[a.type] ?? "#64748b"} strokeWidth={selected === a.id ? 3 : 1.5} />
            <rect width={6} height={H} rx={3} fill={COLORS[a.type] ?? "#64748b"} />
            <text x={12} y={17} fontSize={9} fill="#64748b">{a.type}</text>
            <text x={12} y={32} fontSize={10.5} fill="#111827">{a.name.length > 19 ? a.name.slice(0, 18) + "…" : a.name}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function actionBody(a: DomoAction): string {
  if (a.type === "SQL" || a.statements) return (a.statements as string[] | undefined)?.join(";\n\n") ?? String(a.selectStatement ?? "");
  const { id: _id, name: _n, type: _t, gui: _g, dependsOn: _d, ...rest } = a;
  return JSON.stringify(rest, null, 2);
}

export function DagWithDetail({ actions }: { actions: DomoAction[] }) {
  const [sel, setSel] = useState<string | undefined>();
  const action = actions.find((a) => a.id === sel);
  return (
    <>
      <DagView actions={actions} selected={sel} onSelect={(a) => setSel(a.id)} />
      {action ? (
        <div data-testid="action-detail">
          <h4>{action.name} <span className="muted small">{action.type}</span></h4>
          <pre className="code">{actionBody(action)}</pre>
        </div>
      ) : <p className="muted small">Click a tile to see its configuration.</p>}
    </>
  );
}
