import Link from "next/link";
import { CITATIONS } from "@/data/content";
import { SITE } from "@/lib/site";
import { Mark } from "./Logo";

export function SiteFooter({ version }: { version: string }) {
  return (
    <footer className="mt-24 border-t border-rule">
      <div className="mx-auto grid max-w-[1240px] gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.2fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2.5">
            <Mark />
            <span className="font-display text-2xl">{SITE.name}</span>
          </div>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-ink-2">
            Everything runs in your browser. No accounts, no analytics, no answers sent anywhere.
            For curiosity and self-reflection, not diagnosis.
          </p>
        </div>
        <div className="text-sm">
          <p className="kicker">Sources</p>
          <ul className="mt-2 text-ink-2">
            <li>
              <a className="link inline-flex min-h-9 items-center" href={CITATIONS.ipip.url} target="_blank" rel="noreferrer">
                IPIP — public-domain items
              </a>
            </li>
            <li>
              <a className="link inline-flex min-h-9 items-center" href={CITATIONS.dataset.url} target="_blank" rel="noreferrer">
                Open Psychometrics dataset
              </a>
            </li>
            <li>
              <a className="link inline-flex min-h-9 items-center" href={CITATIONS.goldberg.url} target="_blank" rel="noreferrer">
                Goldberg (1992)
              </a>
            </li>
          </ul>
        </div>
        <div className="text-sm">
          <p className="kicker">Project</p>
          <ul className="mt-2 text-ink-2">
            <li>
              <Link className="link inline-flex min-h-9 items-center" href="/method">
                Method &amp; model card
              </Link>
            </li>
            <li>
              <a className="link inline-flex min-h-9 items-center" href={SITE.repo} target="_blank" rel="noreferrer">
                Source code
              </a>
            </li>
            <li className="mt-1 font-mono text-xs text-ink-3">model v{version}</li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
