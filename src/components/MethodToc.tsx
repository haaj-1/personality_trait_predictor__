"use client";

import { useEffect, useState } from "react";

type Section = readonly [id: string, label: string];

/** Tracks which section is in view (the last one whose top has passed 30% of the viewport). */
function useActiveSection(key: string) {
  const [active, setActive] = useState<string>(key.split("|")[0]);
  useEffect(() => {
    const els = key
      .split("|")
      .map((id) => document.getElementById(id))
      .filter((e): e is HTMLElement => !!e);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    // The root box is the top 30% of the viewport, so an observer entry fires
    // exactly when a section's top crosses that line (the only time the answer changes).
    const io = new IntersectionObserver(
      () => {
        const line = window.innerHeight * 0.3;
        let current = els[0].id;
        for (const el of els) if (el.getBoundingClientRect().top <= line) current = el.id;
        setActive(current);
      },
      { rootMargin: "0px 0px -70% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [key]);
  return active;
}

/** Sticky table of contents (desktop) with the current section highlighted. */
export function MethodToc({ sections }: { sections: readonly Section[] }) {
  const active = useActiveSection(sections.map(([id]) => id).join("|"));
  return (
    <nav aria-label="On this page" className="hidden lg:block">
      <ol className="sticky top-8 space-y-1 border-l border-rule text-sm">
        {sections.map(([id, label], i) => {
          const on = id === active;
          return (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={on ? "location" : undefined}
                className={`-ml-px flex min-h-9 items-center gap-3 border-l-2 pl-4 transition-colors hover:border-ink hover:text-ink ${
                  on ? "border-ink text-ink" : "border-transparent text-ink-3"
                }`}
              >
                <span className="font-mono text-[0.7rem] tabular">{String(i + 1).padStart(2, "0")}</span> {label}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Compact contents list for small screens, shown under the page header. */
export function MethodTocMobile({ sections }: { sections: readonly Section[] }) {
  return (
    <details className="group mb-10 rounded-[18px] border border-rule bg-card lg:hidden">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-5 py-3 [&::-webkit-details-marker]:hidden">
        <span className="font-medium">Contents</span>
        <span aria-hidden className="text-ink-3 transition-transform group-open:rotate-180">
          ↓
        </span>
      </summary>
      <nav aria-label="On this page (contents)">
        <ol className="grid grid-cols-1 gap-x-6 border-t border-rule px-5 py-2 text-[0.95rem] min-[420px]:grid-cols-2">
          {sections.map(([id, label], i) => (
            <li key={id}>
              <a href={`#${id}`} className="flex min-h-11 items-center gap-3 text-ink-2 hover:text-ink">
                <span className="font-mono text-[0.7rem] text-ink-3 tabular">{String(i + 1).padStart(2, "0")}</span>
                {label}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </details>
  );
}
