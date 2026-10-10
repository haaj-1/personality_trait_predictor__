import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fully static site: every page is prerendered to HTML in out/ and all
  // inference happens in the browser. No server routes.
  // (Cache Components / Partial Prefetching are server features and are not
  // supported with `output: "export"`, so they are left off.)
  output: "export",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
