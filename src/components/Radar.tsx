import type { TraitKey } from "@/lib/model";

export type RadarDatum = {
  key: TraitKey;
  name: string;
  /** 0..100; omitted for an empty ("ghost") chart */
  value?: number;
  /** optional [low, high] in 0..100: drawn as a ring between the low and high polygons */
  band?: [number, number];
};

const R = 150;
const MIN_R = 0.06;
/** Margin around the pentagon inside the SVG; the labels live outside it, in HTML. */
const M = 14;
const VB = 2 * (R + M);

function polar(i: number, pct: number): [number, number] {
  const a = ((-90 + i * 72) * Math.PI) / 180;
  const r = R * (MIN_R + (1 - MIN_R) * Math.min(100, Math.max(0, pct)) / 100);
  return [r * Math.cos(a), r * Math.sin(a)];
}

function ring(pct: number) {
  return [0, 1, 2, 3, 4].map((i) => polar(i, pct).join(",")).join(" ");
}

function path(pcts: number[]) {
  return pcts.map((p, i) => `${i ? "L" : "M"}${polar(i, p).map((v) => v.toFixed(2)).join(" ")}`).join("") + "Z";
}

/** Where each label sits, as a fraction of the SVG box, and which way it grows from there. */
const LABEL_POS = [0, 1, 2, 3, 4].map((i) => {
  const [x, y] = polar(i, 100);
  const left = (x * 1.08 + R + M) / VB;
  const top = (y * 1.08 + R + M) / VB;
  const shift = [
    "-translate-x-1/2 -translate-y-full items-center text-center", // top
    "-translate-y-1/2 items-start text-left", // upper right
    "items-start text-left", // lower right
    "-translate-x-full items-end text-right", // lower left
    "-translate-x-full -translate-y-1/2 items-end text-right", // upper left
  ][i];
  return { left, top, shift };
});

/**
 * Hand-rolled pentagon chart: one spoke per trait (percentile 0 at the
 * centre, 100 at the rim), the dashed ring is the population median, and the
 * shaded ring between two polygons is the uncertainty band.
 *
 * Trait labels are HTML laid over the SVG, so they keep a real font size
 * however small the chart is drawn; in a narrow container (under 420px) they
 * shorten to the trait's initial. The wrapper is a size container: its
 * padding makes room for the labels.
 *
 * `muted` greys out the data (shape, markers, band) but keeps every label at
 * full contrast, for results that are shown for completeness only.
 */
export function Radar({
  data,
  labels = true,
  className = "",
  title = "Pentagon chart of your five trait percentiles",
  muted = false,
}: {
  data: RadarDatum[];
  labels?: boolean;
  className?: string;
  title?: string;
  muted?: boolean;
}) {
  const ghost = data.every((d) => d.value === undefined);
  const values = data.map((d) => d.value ?? 50);
  const pts = values.map((v, i) => polar(i, v));
  const shape = pts.map((p) => p.join(",")).join(" ");
  const bands = data.every((d) => d.band) ? data.map((d) => d.band!) : null;

  const svg = (
    <svg viewBox={`${-R - M} ${-R - M} ${VB} ${VB}`} className="block h-auto w-full" role="img" aria-label={title}>
      <title>{title}</title>
      {/* grid */}
      <g fill="none" style={{ stroke: "var(--rule)" }} strokeWidth={1}>
        <polygon points={ring(25)} />
        <polygon points={ring(75)} />
        <polygon points={ring(100)} style={{ stroke: "var(--rule-strong)" }} />
        {[0, 1, 2, 3, 4].map((i) => {
          const [x, y] = polar(i, 100);
          return <line key={i} x1={0} y1={0} x2={x} y2={y} />;
        })}
      </g>
      <polygon
        points={ring(50)}
        fill="none"
        style={{ stroke: "var(--ink-3)" }}
        strokeWidth={1}
        strokeDasharray="2 4"
      />

      {!ghost && (
        <g style={muted ? { opacity: 0.4, filter: "grayscale(1)" } : undefined}>
          {/* uncertainty: the ring between the polygon of band lows and the polygon of band highs */}
          {bands && (
            <path
              className="radar-band"
              d={path(bands.map((b) => b[1])) + path(bands.map((b) => b[0]))}
              fillRule="evenodd"
              data-testid="radar-band"
            />
          )}
          <polygon
            points={shape}
            style={{ fill: "var(--ink)", fillOpacity: 0.06, stroke: "var(--ink)" }}
            strokeWidth={1.75}
            strokeLinejoin="round"
          />
          {data.map((d, i) => {
            const [x, y] = pts[i];
            return (
              <g key={d.key} className={`trait-${d.key}`}>
                <line x1={0} y1={0} x2={x} y2={y} strokeWidth={2.5} strokeLinecap="round" style={{ stroke: "var(--t)" }} />
                <circle cx={x} cy={y} r={6.5} style={{ fill: "var(--t)", stroke: "var(--paper)" }} strokeWidth={2.5} />
              </g>
            );
          })}
          <circle r={3} style={{ fill: "var(--ink)" }} />
        </g>
      )}
    </svg>
  );

  if (!labels) return <div className={className}>{svg}</div>;

  return (
    <div className={`@container ${className}`}>
      <div className="px-[11%] pb-[9%] pt-[15%] @min-[420px]:px-[20%] @min-[420px]:pb-[8%] @min-[420px]:pt-[12%]">
        <div className="relative">
          {svg}
          {data.map((d, i) => {
            const pos = LABEL_POS[i];
            return (
              <div
                key={`l-${d.key}`}
                aria-hidden
                className={`trait-${d.key} pointer-events-none absolute flex flex-col ${pos.shift}`}
                style={{ left: `${pos.left * 100}%`, top: `${pos.top * 100}%` }}
              >
                <span className="radar-name whitespace-nowrap font-mono uppercase text-ink-3">
                  <span className="@min-[420px]:hidden">{d.name.charAt(0)}</span>
                  <span className="hidden @min-[420px]:inline">{d.name}</span>
                </span>
                {d.value !== undefined && (
                  <span className={`radar-value leading-none ${muted ? "text-ink-2" : "text-trait"}`}>
                    {Math.round(Math.min(99, Math.max(1, d.value)))}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
