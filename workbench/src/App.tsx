import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { DataCtx, useWorkbenchLoader } from "./data";
import { StoreProvider } from "./store";
import Overview from "./pages/Overview";
import Inventory from "./pages/Inventory";
import Lineage from "./pages/Lineage";
import Decisions from "./pages/Decisions";
import Conversion from "./pages/Conversion";
import Reconciliation from "./pages/Reconciliation";
import Dashboards from "./pages/Dashboards";

const NAV = [
  { to: "/", label: "Overview", step: "" },
  { to: "/inventory", label: "Inventory", step: "1 Assess" },
  { to: "/lineage", label: "Lineage", step: "1 Assess" },
  { to: "/decisions", label: "Decisions", step: "2 Rationalize" },
  { to: "/conversion", label: "Conversion", step: "3 Convert" },
  { to: "/reconciliation", label: "Reconciliation", step: "4 Reconcile" },
  { to: "/dashboards", label: "Dashboards", step: "4 Reconcile" },
];

export default function App() {
  const { data, error, reload } = useWorkbenchLoader();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">MDN</div>
          <div>
            <div className="brand-title">Migration Workbench</div>
            <div className="brand-sub">Domo → Databricks</div>
          </div>
        </div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`} data-testid={`nav-${n.label.toLowerCase()}`}>
              <span>{n.label}</span>
              {n.step && <span className="nav-step">{n.step}</span>}
            </NavLink>
          ))}
        </nav>
        {data && (
          <div className="sidebar-foot">
            <div>{data.inventory.instance}</div>
            <div>Export as of {data.inventory.asOf}</div>
          </div>
        )}
      </aside>
      <main className="main">
        {error && <div className="error-banner" data-testid="load-error">{error}</div>}
        {!data && !error && <div className="loading">Loading export…</div>}
        {data && (
          <DataCtx.Provider value={{ data, reload }}>
            <StoreProvider>
              <Routes>
                <Route path="/" element={<Overview />} />
                <Route path="/inventory" element={<Inventory />} />
                <Route path="/lineage" element={<Lineage />} />
                <Route path="/decisions" element={<Decisions />} />
                <Route path="/conversion" element={<Conversion />} />
                <Route path="/reconciliation" element={<Reconciliation />} />
                <Route path="/dashboards" element={<Dashboards />} />
                <Route path="/dashboards/:pageId" element={<Dashboards />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </StoreProvider>
          </DataCtx.Provider>
        )}
      </main>
    </div>
  );
}
