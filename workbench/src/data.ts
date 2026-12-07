import { createContext, useContext, useEffect, useState } from "react";

export type Disposition = "REBUILD" | "CONVERT" | "REINGEST" | "EXTRACT" | "RETIRE" | "CONSOLIDATE";
export type Status = "PASS" | "FAIL" | "PENDING";

export interface Flag { flag: string; severity: "info" | "review" | "high"; note: string }

export interface DatasetItem {
  slug: string; id: string; name: string; provider: string; transport: string; updateMethod: string; schedule: string;
  rows: number; columns: number; owner: string; dataCurrentAt: string; pdpPolicies: number; producedBy: number | null;
  consumedBy: number[]; cards: number[]; cardViews90d: number; extracted: boolean; disposition: Disposition; reason: string; target: string;
}
export interface DataflowItem {
  id: number; name: string; engine: string; enabled: boolean; owner: string; description: string; inputs: string[]; outputs: string[];
  actionCount: number; actionTypes: Record<string, number>; lastRun: string | null; lastRunState: string | null;
  successRate30d: number | null; avgDurationSec: number | null; flags: Flag[]; disposition: Disposition; reason: string;
}
export interface CardItem {
  id: number; title: string; chartType: string; dataset: string; datasetName: string; pageId: number | null; owner: string;
  views90d: number; beastModes: number[]; hasSnapshot: boolean; flags: Flag[]; disposition: Disposition; reason: string;
}
export interface BeastModeItem {
  id: number; name: string; expression: string; dataset: string; status: string; aggregated: boolean; analytic: boolean;
  cards: number[]; liveCards: number[]; flags: Flag[]; needsHumanReview: boolean; disposition: Disposition; reason: string;
}
export interface PageItem { id: number; title: string; owner: string; cards: number[]; views90d: number; locked: boolean; disposition: Disposition; reason: string }
export interface PdpItem { dataset: string; policy: string; filters: { column: string; values: string[]; operator: string; not: boolean }[]; groups: string[]; target: string }
export interface LineageNode { id: string; label: string; kind: "dataset" | "dataflow" | "card" | "page"; disposition: Disposition }

export interface Inventory {
  instance: string; asOf: string; exportedAt: string; counts: Record<string, number>; dispositionSummary: Record<string, number>;
  datasets: DatasetItem[]; dataflows: DataflowItem[]; cards: CardItem[]; beastModes: BeastModeItem[]; pages: PageItem[]; pdp: PdpItem[];
  lineage: { nodes: LineageNode[]; edges: { from: string; to: string }[] };
  reviewQueue: { kind: string; id: number; name: string; flags: Flag[] }[];
}

export interface DatasetRecon {
  slug: string; name: string; target: string; domoFlow: number; keys: string[]; domoRows: number; status: Status; message?: string;
  targetRows?: number; matchedRows?: number; mismatchedRows?: number; missingInDatabricks?: number; extraInDatabricks?: number;
  columnMismatches?: Record<string, number>; missingColumns?: string[]; extraColumns?: string[];
  samples?: { key: Record<string, string>; column: string; domo: unknown; databricks: unknown }[];
}
export interface CardRecon {
  id: number; title: string; pageId: number; dashboard: string | null; widget: string | null; status: Status; message?: string;
  domo: { columns: string[]; rows: unknown[][] }; databricks?: { columns: string[]; rows: unknown[][] }; sql?: string;
  mismatches?: { row: number | null; column: string; domo: unknown; databricks: unknown }[]; mismatchCount?: number;
}
export interface Reconciliation {
  generatedAt: string; asOf: string; tolerance: { abs: number; rel: number };
  summary: { datasets: Record<Status, number>; cards: Record<Status, number> }; datasets: DatasetRecon[]; cards: CardRecon[];
}

export interface DomoAction {
  type: string; id: string; name: string; dependsOn?: string[]; gui?: { x: number; y: number };
  expressions?: { expression: string; fieldName: string }[]; selectStatement?: string; statements?: string[]; tableName?: string;
  [key: string]: unknown;
}
export interface DomoDataflow { id: number; name: string; databaseType: string; description: string; actions: DomoAction[]; [key: string]: unknown }
export interface DomoCard { id: number; title: string; chartType: string; definition: Record<string, unknown>; [key: string]: unknown }
export interface DomoPage { id: number; title: string; description: string; cardIds: number[]; layout: { content: { cardId: number; x: number; y: number; width: number; height: number }[] } }
export interface Snapshot { cardId: number; cardTitle: string; pageId: number; asOf: string; columns: { name: string; type: string }[]; rows: unknown[][] }
export interface TargetFile { path: string; lines: number; content: string }
export interface PipelineStatus { ok: boolean | null; seconds?: number; flows: { table: string; state: string }[]; errors?: string[]; finishedAt?: string }

export interface WorkbenchData {
  inventory: Inventory; reconciliation: Reconciliation | null; dataflows: DomoDataflow[]; cards: DomoCard[]; pages: DomoPage[];
  snapshots: Snapshot[]; targetFiles: TargetFile[]; pipeline: PipelineStatus;
}

async function getJson<T>(name: string, optional = false): Promise<T | null> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${name}.json`, { cache: "no-store" });
  if (!res.ok) {
    if (optional) return null;
    throw new Error(`data/${name}.json: HTTP ${res.status} (run \`make inventory\` to publish workbench data)`);
  }
  return (await res.json()) as T;
}

export async function loadAll(): Promise<WorkbenchData> {
  const [inventory, reconciliation, dataflows, cards, pages, snapshots, targetFiles, pipeline] = await Promise.all([
    getJson<Inventory>("inventory"), getJson<Reconciliation>("reconciliation", true), getJson<DomoDataflow[]>("dataflows"),
    getJson<DomoCard[]>("cards"), getJson<DomoPage[]>("pages"), getJson<Snapshot[]>("snapshots"),
    getJson<TargetFile[]>("target_files"), getJson<PipelineStatus>("pipeline_status", true),
  ]);
  return {
    inventory: inventory!, reconciliation, dataflows: dataflows!, cards: cards!, pages: pages!, snapshots: snapshots!,
    targetFiles: targetFiles!, pipeline: pipeline ?? { ok: null, flows: [] },
  };
}

export function useWorkbenchLoader() {
  const [data, setData] = useState<WorkbenchData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    loadAll().then(setData).catch((e: Error) => setError(e.message));
  }, [version]);
  return { data, error, reload: () => setVersion((v) => v + 1) };
}

export const DataCtx = createContext<{ data: WorkbenchData; reload: () => void } | null>(null);

export function useData(): WorkbenchData {
  const c = useContext(DataCtx);
  if (!c) throw new Error("DataCtx missing");
  return c.data;
}

export function useReload(): () => void {
  const c = useContext(DataCtx);
  if (!c) throw new Error("DataCtx missing");
  return c.reload;
}

export function assetKey(kind: string, id: string | number): string {
  return `${kind}:${id}`;
}

export function fmtNum(v: unknown, digits = 2): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number") {
    if (Number.isInteger(v)) return v.toLocaleString("en-US");
    const min = Math.abs(v) < 1 ? Math.min(4, digits + 2) : 0;
    return v.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: Math.max(digits, min) });
  }
  return String(v);
}

export function fmtPct(v: unknown): string {
  return typeof v === "number" ? `${(v * 100).toFixed(1)}%` : "—";
}
