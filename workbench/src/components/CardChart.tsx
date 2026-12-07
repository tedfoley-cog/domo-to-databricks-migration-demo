import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtNum } from "../data";

const PALETTE = ["#2563eb", "#f97316", "#16a34a", "#9333ea", "#dc2626", "#0891b2", "#ca8a04", "#64748b"];

function label(v: unknown): string {
  const s = String(v ?? "");
  return /^\d{4}-\d{2}-01$/.test(s) ? s.slice(0, 7) : s;
}

/** Renders a Domo card replica from tabular rows (Domo snapshot or Databricks widget result). */
export function CardChart({ chartType, columns, rows, height = 220 }: { chartType: string; columns: string[]; rows: unknown[][]; height?: number }) {
  if (!rows.length) return <div className="empty">No data</div>;
  if (chartType === "badge_singlevalue") {
    const [v, prior] = rows[0] as number[];
    const delta = typeof prior === "number" && prior ? (v - prior) / prior : null;
    return (
      <div className="kpi" data-testid="kpi-value">
        <div className="kpi-num">{fmtNum(v)}</div>
        {delta !== null && <div className={delta >= 0 ? "kpi-up" : "kpi-down"}>{delta >= 0 ? "▲" : "▼"} {(Math.abs(delta) * 100).toFixed(1)}% vs prior period</div>}
      </div>
    );
  }
  if (chartType === "badge_basic_table" || chartType === "badge_flex_table") {
    return (
      <div className="mini-table">
        <table>
          <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{rows.slice(0, 12).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={typeof v === "number" ? "num" : ""}>{fmtNum(v)}</td>)}</tr>)}</tbody>
        </table>
        {rows.length > 12 && <div className="muted">+{rows.length - 12} more rows</div>}
      </div>
    );
  }
  const series = columns.length === 3 && typeof rows[0][2] === "number" && typeof rows[0][1] !== "number";
  if (series) {
    const keys = Array.from(new Set(rows.map((r) => String(r[1])))).sort();
    const byX = new Map<string, Record<string, number | string>>();
    for (const r of rows) {
      const x = label(r[0]);
      const rec = byX.get(x) ?? { x };
      rec[String(r[1])] = Number(r[2]);
      byX.set(x, rec);
    }
    const data = Array.from(byX.values()).sort((a, b) => String(a.x).localeCompare(String(b.x)));
    const pct = chartType === "badge_vert_100pct";
    return (
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} stackOffset={pct ? "expand" : "none"}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="x" fontSize={10} />
          <YAxis fontSize={10} tickFormatter={(v) => (pct ? `${Math.round(v * 100)}%` : fmtNum(v, 0))} />
          <Tooltip formatter={(v) => fmtNum(v as number)} />
          <Legend wrapperStyle={{ fontSize: 10 }} />
          {keys.map((k, i) => <Bar key={k} dataKey={k} stackId="a" fill={PALETTE[i % PALETTE.length]} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    );
  }
  const data = rows.map((r) => ({ x: label(r[0]), y: r[1] as number, y2: r[2] as number }));
  if (chartType === "badge_donut") {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie data={data} dataKey="y" nameKey="x" innerRadius="45%" outerRadius="80%" isAnimationActive={false} label={(d: { name?: string; value?: number }) => `${d.name}: ${d.value}`}>
            {data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
    );
  }
  if (chartType === "badge_line") {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="x" fontSize={10} />
          <YAxis fontSize={10} tickFormatter={(v) => `${(v * 100).toFixed(0)}%`} />
          <Tooltip formatter={(v) => `${((v as number) * 100).toFixed(2)}%`} />
          <Line dataKey="y" stroke={PALETTE[0]} strokeWidth={2} dot isAnimationActive={false} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    );
  }
  if (chartType === "badge_line_bar") {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="x" fontSize={10} />
          <YAxis yAxisId="l" fontSize={10} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
          <YAxis yAxisId="r" orientation="right" fontSize={10} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
          <Tooltip formatter={(v) => fmtNum(v as number)} />
          <Bar yAxisId="l" dataKey="y" name={columns[1]} fill={PALETTE[0]} isAnimationActive={false} />
          <Line yAxisId="r" dataKey="y2" name={columns[2]} stroke={PALETTE[1]} strokeWidth={2} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    );
  }
  const horizontal = chartType === "badge_horiz_bar";
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ left: horizontal ? 30 : 0 }}>
        <CartesianGrid strokeDasharray="3 3" />
        {horizontal ? <XAxis type="number" fontSize={10} /> : <XAxis dataKey="x" fontSize={10} />}
        {horizontal ? <YAxis type="category" dataKey="x" fontSize={10} width={80} /> : <YAxis fontSize={10} />}
        <Tooltip formatter={(v) => fmtNum(v as number, 4)} />
        <Bar dataKey="y" name={columns[1]} fill={PALETTE[0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
