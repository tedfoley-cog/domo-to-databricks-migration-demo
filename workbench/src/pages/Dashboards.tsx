import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { DispositionBadge, StatusBadge } from "../components/Badges";
import { CardChart } from "../components/CardChart";
import { useData } from "../data";

export default function Dashboards() {
  const data = useData();
  const { pageId } = useParams();
  const pages = data.inventory.pages;
  const page = data.pages.find((p) => String(p.id) === pageId) ?? data.pages.find((p) => p.id === pages.find((x) => x.disposition !== "RETIRE")?.id)!;
  const pageInv = pages.find((p) => p.id === page.id)!;
  const [source, setSource] = useState<"domo" | "databricks">("domo");
  const cols = 60; // Domo page layouts use a 60-column grid

  return (
    <div className="page" data-testid="page-dashboards">
      <header className="page-head">
        <div>
          <h1>{page.title}</h1>
          <p className="muted">{page.description} <DispositionBadge value={pageInv.disposition} /></p>
        </div>
        <div className="seg" role="group" aria-label="Source">
          <button className={source === "domo" ? "active" : ""} onClick={() => setSource("domo")} data-testid="source-domo">Domo (baseline)</button>
          <button className={source === "databricks" ? "active" : ""} onClick={() => setSource("databricks")} data-testid="source-databricks">Databricks (migrated)</button>
        </div>
      </header>
      <div className="tabs">
        {pages.map((p) => (
          <Link key={p.id} to={`/dashboards/${p.id}`} className={`tab ${p.id === page.id ? "active" : ""}`} data-testid="page-tab">{p.title}</Link>
        ))}
      </div>
      <div className="dash-grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }} data-testid="dash-grid">
        {page.layout.content.map((slot) => {
          const card = data.cards.find((c) => c.id === slot.cardId);
          const snap = data.snapshots.find((s) => s.cardId === slot.cardId);
          const rec = data.reconciliation?.cards.find((c) => c.id === slot.cardId);
          const show = source === "domo" ? (snap ? { columns: snap.columns.map((c) => c.name), rows: snap.rows } : null) : rec?.databricks ?? null;
          return (
            <div key={slot.cardId} className="dash-card" style={{ gridColumn: `${slot.x + 1} / span ${slot.width}`, gridRow: `${slot.y + 1} / span ${slot.height}` }} data-testid="dash-card">
              <div className="row-between"><b className="small">{card?.title ?? slot.cardId}</b>{rec && source === "databricks" && <StatusBadge value={rec.status} />}</div>
              {show ? <CardChart chartType={card?.chartType ?? "badge_vert_bar"} columns={show.columns} rows={show.rows} height={Math.max(120, slot.height * 14 - 40)} />
                : <div className="empty">{source === "domo" ? "No baseline snapshot (retired card)" : "Not migrated yet"}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
