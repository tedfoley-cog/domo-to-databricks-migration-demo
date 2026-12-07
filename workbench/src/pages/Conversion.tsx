import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { DispositionBadge, FlagChips, StatusBadge } from "../components/Badges";
import { DagView } from "../components/DagView";
import { useData, type DomoAction } from "../data";

function actionBody(a: DomoAction): string {
  if (a.type === "SQL" || a.statements) return (a.statements as string[] | undefined)?.join(";\n\n") ?? String(a.selectStatement ?? "");
  const { id: _id, name: _n, type: _t, gui: _g, dependsOn: _d, ...rest } = a;
  return JSON.stringify(rest, null, 2);
}

export default function Conversion() {
  const data = useData();
  const flows = data.inventory.dataflows;
  const [params, setParams] = useSearchParams();
  const flowId = Number(params.get("flow") ?? flows.find((f) => f.enabled)?.id);
  const flow = flows.find((f) => f.id === flowId);
  const raw = data.dataflows.find((f) => f.id === flowId);
  const [actionId, setActionId] = useState<string | null>(null);
  const action = raw?.actions.find((a) => a.id === actionId) ?? null;
  const recon = data.reconciliation?.datasets.find((d) => d.domoFlow === flowId);
  const status = data.pipeline.flows.find((f) => f.table === recon?.target);

  const files = data.targetFiles;
  const converted = files.filter((f) => !f.path.endsWith("README.md") && !f.path.endsWith("_placeholder.sql") && !f.path.endsWith("migration_map.yml") && !f.path.includes("/landing/") && !f.path.endsWith("spark-pipeline.yml"));
  const [filePath, setFilePath] = useState<string | null>(null);
  const relevant = useMemo(() => (recon ? converted.filter((f) => f.content.includes(recon.target)) : []), [converted, recon]);
  const file = files.find((f) => f.path === filePath) ?? relevant[0] ?? null;

  return (
    <div className="page" data-testid="page-conversion">
      <header className="page-head">
        <div>
          <h1>Conversion</h1>
          <p className="muted">Domo DataFlow tiles on the left; the Databricks code that replaces them on the right.</p>
        </div>
        <label>DataFlow{" "}
          <select value={flowId} onChange={(e) => { setParams({ flow: e.target.value }); setActionId(null); setFilePath(null); }} data-testid="flow-select">
            {flows.map((f) => <option key={f.id} value={f.id}>{f.id} · {f.name}</option>)}
          </select>
        </label>
      </header>
      {flow && (
        <div className="panel">
          <div className="row-between">
            <div><b>{flow.name}</b> <span className="muted">· {flow.engine} · {flow.actionCount} tiles · owner {flow.owner}</span></div>
            <div><DispositionBadge value={flow.disposition} /> {recon && <StatusBadge value={recon.status} />}</div>
          </div>
          <FlagChips flags={flow.flags} />
        </div>
      )}
      <div className="two-col">
        <section className="panel">
          <h3>Domo · {raw?.databaseType === "MAGIC" ? "Magic ETL canvas" : "SQL transforms"}</h3>
          {raw && <DagView actions={raw.actions} selected={actionId ?? undefined} onSelect={(a) => setActionId(a.id)} />}
          {action ? (
            <div data-testid="action-detail">
              <h4>{action.name} <span className="muted small">{action.type}</span></h4>
              <pre className="code">{actionBody(action)}</pre>
            </div>
          ) : <p className="muted small">Click a tile to see its configuration.</p>}
        </section>
        <section className="panel" data-testid="target-panel">
          <h3>Databricks target {recon && <span className="mono small">→ {recon.target}</span>}</h3>
          {recon && (
            <p className="small">Pipeline: {status ? <b>{status.state}</b> : <span className="muted">table not built</span>}
              {recon.targetRows !== undefined && <> · {recon.targetRows.toLocaleString()} rows vs {recon.domoRows.toLocaleString()} in Domo</>}</p>
          )}
          {!converted.length && (
            <div className="empty" data-testid="target-empty">No converted code yet. <span className="mono small">databricks/pipelines/transformations/</span> is empty on day zero.</div>
          )}
          {converted.length > 0 && (
            <>
              <div className="file-list">
                {converted.map((f) => (
                  <button key={f.path} className={`file ${file?.path === f.path ? "active" : ""} ${relevant.includes(f) ? "rel" : ""}`} onClick={() => setFilePath(f.path)} data-testid="target-file">
                    {f.path.replace("databricks/", "")} <span className="muted small">{f.lines}</span>
                  </button>
                ))}
              </div>
              {file && <pre className="code tall" data-testid="target-code">{file.content}</pre>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
