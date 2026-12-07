import type { Disposition, Flag, Status } from "../data";

export function DispositionBadge({ value }: { value: Disposition }) {
  return <span className={`badge disp-${value.toLowerCase()}`} data-testid="disposition-badge">{value}</span>;
}

export function StatusBadge({ value }: { value: Status }) {
  return <span className={`badge status-${value.toLowerCase()}`} data-testid="status-badge">{value}</span>;
}

export function FlagChips({ flags }: { flags: Flag[] }) {
  if (!flags.length) return <span className="muted">—</span>;
  return (
    <span className="chips">
      {flags.map((f) => (
        <span key={f.flag} className={`chip sev-${f.severity}`} title={f.note} data-testid="flag-chip">{f.flag}</span>
      ))}
    </span>
  );
}
