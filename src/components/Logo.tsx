import Link from "next/link";
import { SITE } from "@/lib/site";

const DOTS = ["--ext", "--est", "--agr", "--csn", "--opn"];

/** Five trait-coloured dots on a pentagon. */
export function Mark({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden className={className}>
      {DOTS.map((v, i) => {
        const a = (-90 + i * 72) * (Math.PI / 180);
        return <circle key={v} cx={7.6 * Math.cos(a)} cy={7.6 * Math.sin(a)} r={3.3} style={{ fill: `var(${v})` }} />;
      })}
    </svg>
  );
}

export function Wordmark() {
  return (
    <Link
      href="/"
      className="group inline-flex min-h-11 items-center gap-2.5 rounded-full pr-2 text-ink"
      aria-label={`${SITE.name}, home`}
    >
      <Mark className="transition-transform duration-500 group-hover:rotate-[72deg]" />
      <span className="font-display text-[1.6rem] leading-none">{SITE.name}</span>
    </Link>
  );
}
