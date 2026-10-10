import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { model } from "@/lib/bundled";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false },
};

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col items-start justify-center px-5 py-24 sm:px-8">
        <p className="kicker">404</p>
        <h1 className="font-display mt-5 text-[clamp(2.6rem,6vw,5rem)] leading-[0.98]">
          Nothing at <em className="text-ink-2">this address.</em>
        </h1>
        <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-2">
          The page may have moved, or the link was mistyped. If you were opening a results link, check that the whole
          address was copied.
        </p>
        <nav aria-label="Where to next" className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Link href="/test" className="inline-flex min-h-14 items-center justify-center gap-3 rounded-full bg-ink px-8 text-paper">
            Take the test <span aria-hidden>→</span>
          </Link>
          <Link href="/" className="inline-flex min-h-14 items-center justify-center rounded-full border border-rule-strong px-7 text-ink hover:bg-paper-2">
            Home
          </Link>
          <Link href="/method" className="inline-flex min-h-14 items-center justify-center rounded-full border border-rule-strong px-7 text-ink hover:bg-paper-2">
            How it works
          </Link>
        </nav>
      </main>
      <SiteFooter version={model.version} />
    </>
  );
}
