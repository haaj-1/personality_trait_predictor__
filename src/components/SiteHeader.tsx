import Link from "next/link";
import { Wordmark } from "./Logo";

export function SiteHeader({ cta = true }: { cta?: boolean }) {
  return (
    <header className="relative z-20">
      <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <Wordmark />
        <nav className="flex items-center gap-1 text-[0.95rem] sm:gap-2" aria-label="Main">
          <Link href="/method" className="hidden min-h-11 items-center rounded-full px-3 text-ink-2 hover:text-ink sm:inline-flex">
            Method
          </Link>
          <Link href="/#privacy" className="hidden min-h-11 items-center rounded-full px-3 text-ink-2 hover:text-ink sm:inline-flex">
            Privacy
          </Link>
          <Link href="/method" className="inline-flex min-h-11 items-center rounded-full px-3 text-ink-2 hover:text-ink sm:hidden">
            Method
          </Link>
          {cta && (
            <Link
              href="/test"
              className="inline-flex min-h-11 items-center whitespace-nowrap rounded-full bg-ink px-4 text-paper transition-transform hover:-translate-y-px sm:px-5"
            >
              Take the test
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
