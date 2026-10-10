export const SITE = {
  name: "Fivefold",
  tagline: "A Big Five personality test that shows its work",
  description:
    "A short, honest Big Five personality test. 20–50 public-domain questions, a model trained on hundreds of thousands of real responses, and five percentiles with their margins of error. Runs entirely in your browser.",
  repo: "https://github.com/haaj-1/Personality_Trait_Predictor",
};

export const FALLBACK_SITE_URL = "https://personality-trait-predictor.vercel.app";

let warned = false;

/**
 * Absolute base URL for canonical links, og:url, og:image, robots and the
 * sitemap. Order: NEXT_PUBLIC_SITE_URL, then Vercel's production domain, then
 * the known production URL (with a build-time warning) so share previews never
 * point at localhost.
 */
export function siteUrl(): URL {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return new URL(explicit);
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return new URL(`https://${vercel}`);
  if (!warned && process.env.NODE_ENV === "production") {
    warned = true;
    console.warn(
      `[site] Neither NEXT_PUBLIC_SITE_URL nor VERCEL_PROJECT_PRODUCTION_URL is set; using ${FALLBACK_SITE_URL} for canonical and Open Graph URLs.`,
    );
  }
  return new URL(FALLBACK_SITE_URL);
}

/**
 * Per-page Open Graph block. A page's openGraph replaces the layout's (and, below
 * the root segment, the inherited opengraph-image file), so it repeats the shared
 * fields and names the image explicitly.
 */
export function pageOpenGraph(path: string, title?: string, description?: string) {
  return {
    type: "website" as const,
    siteName: SITE.name,
    title: title ? `${title} · ${SITE.name}` : `${SITE.name} — ${SITE.tagline}`,
    description: description ?? SITE.description,
    url: path,
    images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: `${SITE.name}: ${SITE.tagline.replace(/^A /, "a ")}` }],
  };
}

/**
 * Per-page Twitter / X card. A page that sets its own openGraph title must set
 * these too, or it inherits the layout's (home page) title and description.
 */
export function pageTwitter(title?: string, description?: string) {
  return {
    card: "summary_large_image" as const,
    title: title ? `${title} · ${SITE.name}` : `${SITE.name} — ${SITE.tagline}`,
    description: description ?? SITE.description,
    images: ["/opengraph-image.png"],
  };
}
