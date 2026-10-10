import { TRAITS } from "@/data/content";

/**
 * Old vs new "most distinctive trait" shares, one pair of bars per trait.
 * `legacy` may be missing (then only the new bars are drawn).
 */
export function DominantShare({
  current,
  legacy,
  inverted = false,
}: {
  current: number[];
  legacy?: number[];
  inverted?: boolean;
}) {
  const muted = inverted ? "text-panel-ink/70" : "text-ink-3";
  const track = inverted ? "bg-panel-ink/10" : "bg-paper-3";
  return (
    <div>
      <div className={`mb-4 flex flex-wrap gap-x-6 gap-y-2 text-xs ${muted}`}>
        {legacy && (
          <span className="inline-flex items-center gap-2">
            <span className={`inline-block h-2.5 w-5 rounded-full ${inverted ? "bg-panel-ink/45" : "bg-ink-3"}`} /> Old app
          </span>
        )}
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-2.5 w-5 rounded-full bg-[linear-gradient(90deg,var(--ext),var(--est),var(--agr),var(--csn),var(--opn))]" />
          Rebuilt model
        </span>
        <span className="inline-flex items-center gap-2">
          <span className={`inline-block h-3 w-px ${inverted ? "bg-panel-ink/60" : "bg-ink-3"}`} /> 20% = even split
        </span>
      </div>
      <dl className="space-y-4">
        {TRAITS.map((t, i) => (
          <div key={t.key} className={`trait-${t.key} grid gap-1.5 sm:grid-cols-[10rem_1fr] sm:items-center sm:gap-3`}>
            <dt className="text-sm">{t.name}</dt>
            <dd className="space-y-1.5">
              {legacy && <Bar value={legacy[i]} color={inverted ? "bg-panel-ink/45" : "bg-ink-3"} track={track} muted={muted} />}
              <Bar value={current[i]} color="bg-trait" track={track} muted={muted} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Bar({ value, color, track, muted }: { value: number; color: string; track: string; muted: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className={`relative h-2.5 flex-1 rounded-full ${track}`}>
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(0.6, value * 100)}%` }} />
        <div className={`absolute inset-y-[-3px] left-[20%] w-px ${muted === "text-ink-3" ? "bg-ink-3" : "bg-panel-ink/60"}`} aria-hidden />
      </div>
      <span className={`w-12 text-right font-mono text-xs tabular ${muted}`}>{Math.round(value * 100)}%</span>
    </div>
  );
}
