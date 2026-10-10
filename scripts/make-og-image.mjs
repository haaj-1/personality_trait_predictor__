#!/usr/bin/env node
/**
 * Renders the static social card (src/app/opengraph-image.png, 1200x630) and
 * the Apple touch icon (src/app/apple-icon.png, 180x180) with Playwright, so
 * the build needs no network or edge runtime. Re-run after changing the brand:
 *   npm run og-image
 * Fonts load from Google Fonts at render time (falls back to Georgia offline).
 */
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";

const out = (f) => fileURLToPath(new URL(`../src/app/${f}`, import.meta.url));
const COLORS = ["#e2672a", "#3b6cc0", "#d64a74", "#2e875a", "#8a50d4"];
const NAMES = ["Extraversion", "Neuroticism", "Agreeableness", "Conscientiousness", "Openness"];
const VALUES = [72, 38, 64, 47, 86];

function radar(size) {
  const R = size * 0.42;
  const pt = (i, p) => {
    const a = ((-90 + i * 72) * Math.PI) / 180;
    const r = R * (0.06 + 0.94 * p / 100);
    return [r * Math.cos(a), r * Math.sin(a)];
  };
  const ring = (p) => [0, 1, 2, 3, 4].map((i) => pt(i, p).join(",")).join(" ");
  const shape = VALUES.map((v, i) => pt(i, v).join(",")).join(" ");
  return `<svg width="${size}" height="${size}" viewBox="${-size / 2} ${-size / 2} ${size} ${size}">
    <polygon points="${ring(100)}" fill="none" stroke="rgba(26,24,20,.28)"/>
    <polygon points="${ring(75)}" fill="none" stroke="rgba(26,24,20,.13)"/>
    <polygon points="${ring(25)}" fill="none" stroke="rgba(26,24,20,.13)"/>
    <polygon points="${ring(50)}" fill="none" stroke="#6b6457" stroke-dasharray="2 5"/>
    <polygon points="${shape}" fill="rgba(26,24,20,.07)" stroke="#1a1814" stroke-width="2.5" stroke-linejoin="round"/>
    ${VALUES.map((v, i) => {
      const [x, y] = pt(i, v);
      return `<line x1="0" y1="0" x2="${x}" y2="${y}" stroke="${COLORS[i]}" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="${x}" cy="${y}" r="10" fill="${COLORS[i]}" stroke="#f4efe5" stroke-width="4"/>`;
    }).join("")}
  </svg>`;
}

const fonts = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500&family=Instrument+Serif:ital@0;1&family=Geist+Mono&display=block" rel="stylesheet">`;

const card = `<!doctype html><html><head><meta charset="utf-8">${fonts}<style>
  *{margin:0;box-sizing:border-box}
  body{width:1200px;height:630px;background:#f4efe5;color:#1a1814;font-family:'Instrument Sans',system-ui,sans-serif;position:relative;overflow:hidden}
  .aura{position:absolute;inset:0;background:radial-gradient(40% 55% at 82% 40%,rgba(138,80,212,.22),transparent 70%),radial-gradient(30% 40% at 95% 85%,rgba(226,103,42,.2),transparent 70%),radial-gradient(30% 40% at 60% 95%,rgba(46,135,90,.14),transparent 70%);filter:blur(30px)}
  .wrap{position:relative;display:flex;height:100%;padding:64px 72px;gap:24px;align-items:center}
  .left{flex:1.25}
  .brand{display:flex;align-items:center;gap:14px;font-family:'Instrument Serif',Georgia,serif;font-size:40px}
  .kicker{margin-top:56px;font-family:'Geist Mono',monospace;font-size:17px;letter-spacing:.14em;text-transform:uppercase;color:#6b6457}
  h1{margin-top:18px;font-family:'Instrument Serif',Georgia,serif;font-weight:400;font-size:98px;line-height:.92;letter-spacing:-.02em}
  h1 em{color:#47423a}
  .meta{margin-top:34px;white-space:nowrap;font-family:'Geist Mono',monospace;font-size:17px;color:#47423a}
  .right{flex:1;display:flex;flex-direction:column;align-items:center}
  .legend{display:flex;gap:16px;margin-top:8px;font-family:'Geist Mono',monospace;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6b6457}
  .legend span{display:inline-flex;align-items:center;gap:6px}
  .legend i{width:9px;height:9px;border-radius:9px;display:inline-block}
</style></head><body><div class="aura"></div><div class="wrap">
  <div class="left">
    <div class="brand"><svg width="34" height="34" viewBox="-12 -12 24 24">${COLORS.map((c, i) => {
      const a = ((-90 + i * 72) * Math.PI) / 180;
      return `<circle cx="${7.6 * Math.cos(a)}" cy="${7.6 * Math.sin(a)}" r="3.3" fill="${c}"/>`;
    }).join("")}</svg>Fivefold</div>
    <p class="kicker">The Big Five · open data · in your browser</p>
    <h1>A personality test that <em>shows its work.</em></h1>
    <p class="meta">20–50 questions · 5 percentiles · real error bars</p>
  </div>
  <div class="right">${radar(430)}
    <div class="legend">${NAMES.map((n, i) => `<span><i style="background:${COLORS[i]}"></i>${n.slice(0, 1)}</span>`).join("")}</div>
  </div>
</div></body></html>`;

const icon = `<!doctype html><html><head><style>*{margin:0}body{width:180px;height:180px;background:#1a1814;display:grid;place-items:center}</style></head><body>
<svg width="128" height="128" viewBox="-12 -12 24 24">${COLORS.map((c, i) => {
  const a = ((-90 + i * 72) * Math.PI) / 180;
  return `<circle cx="${7.4 * Math.cos(a)}" cy="${7.4 * Math.sin(a)}" r="3.4" fill="${c}"/>`;
}).join("")}</svg></body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(card, { waitUntil: "networkidle", timeout: 20000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out("opengraph-image.png") });
  const ip = await browser.newPage({ viewport: { width: 180, height: 180 } });
  await ip.setContent(icon);
  await ip.screenshot({ path: out("apple-icon.png") });
  console.log("Wrote src/app/opengraph-image.png and src/app/apple-icon.png");
} finally {
  await browser.close();
}
