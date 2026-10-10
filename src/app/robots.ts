import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    // /test and /results carry <meta name="robots" content="noindex">. They are deliberately not
    // Disallowed here: a crawler blocked by robots.txt never fetches the page, never sees the
    // noindex, and can still index the bare URL from links.
    rules: { userAgent: "*", allow: "/" },
    sitemap: new URL("/sitemap.xml", siteUrl()).toString(),
  };
}
