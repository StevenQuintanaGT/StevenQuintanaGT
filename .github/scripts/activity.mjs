// Generates the streak card and contribution graph SVGs from the GitHub GraphQL API.
// Palette: Atlas Técnico / Obsidiana y Luz Estelar (monochrome dark & light).
// Usage: GITHUB_TOKEN=... node activity.mjs <user> <outDir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [user, outDir = "dist"] = process.argv.slice(2);
const token = process.env.GITHUB_TOKEN;
if (!user || !token) throw new Error("usage: GITHUB_TOKEN=... node activity.mjs <user> [outDir]");

const themes = {
  dark: {
    bg: "#000000",
    stroke: "#26262C",
    title: "#FFFFFF",
    text: "#EAEAE6",
    muted: "#A6A6A2",
    subtle: "#585855",
    accent: "#FFFFFF",
    accent2: "#EAEAE6",
    area: "#EAEAE6",
  },
  light: {
    bg: "#FAFAFA",
    stroke: "#E4E4E7",
    title: "#09090B",
    text: "#18181B",
    muted: "#52525B",
    subtle: "#A1A1AA",
    accent: "#09090B",
    accent2: "#27272A",
    area: "#52525B",
  },
};

async function gql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json));
  return json.data;
}

async function fetchDays() {
  const { user: u } = await gql(`query($login:String!){user(login:$login){createdAt}}`, { login: user });
  const start = new Date(u.createdAt);
  const now = new Date();
  const days = [];
  for (let from = new Date(Date.UTC(start.getUTCFullYear(), 0, 1)); from < now; from.setUTCFullYear(from.getUTCFullYear() + 1)) {
    const to = new Date(Math.min(Date.UTC(from.getUTCFullYear(), 11, 31, 23, 59, 59), now));
    const data = await gql(
      `query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){contributionsCollection(from:$from,to:$to){
        contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`,
      { login: user, from: from.toISOString(), to: to.toISOString() },
    );
    for (const w of data.user.contributionsCollection.contributionCalendar.weeks)
      for (const d of w.contributionDays) days.push({ date: d.date, count: d.contributionCount });
  }
  const seen = new Set();
  return days.filter((d) => !seen.has(d.date) && seen.add(d.date)).sort((a, b) => a.date.localeCompare(b.date));
}

function stats(days) {
  const total = days.reduce((s, d) => s + d.count, 0);
  let longest = { len: 0 }, run = { len: 0 };
  for (const d of days) {
    if (d.count > 0) {
      run = run.len ? { ...run, len: run.len + 1, end: d.date } : { len: 1, start: d.date, end: d.date };
      if (run.len > longest.len) longest = run;
    } else run = { len: 0 };
  }
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  let current = { len: 0 };
  for (; i >= 0 && days[i].count > 0; i--)
    current = { len: current.len + 1, start: days[i].date, end: current.end ?? days[i].date };
  return { total, first: days.find((d) => d.count > 0)?.date ?? days[0]?.date, current, longest };
}

const fmt = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const range = (s) => (s.len ? (s.start === s.end ? fmt(s.start) : `${fmt(s.start)} – ${fmt(s.end)}`) : "No streak");
const serif = `font-family="Georgia, Cambria, 'Times New Roman', serif"`;
const mono = `font-family="'JetBrains Mono', 'SFMono-Regular', Consolas, monospace"`;

function streakSvg(s, t) {
  const W = 540, H = 190;
  const col = (x, num, label, sub, color) => `
    <text x="${x}" y="88" text-anchor="middle" ${serif} font-size="32" font-weight="400" fill="${t.title}">${num.toLocaleString("en-US")}</text>
    <text x="${x}" y="136" text-anchor="middle" ${mono} font-size="10.5" letter-spacing="1.4" fill="${color}">${label.toUpperCase()}</text>
    <text x="${x}" y="158" text-anchor="middle" ${mono} font-size="10" fill="${t.muted}">${sub}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="2" fill="${t.bg}" stroke="${t.stroke}"/>
  <text x="12" y="18" ${mono} font-size="10" fill="${t.subtle}">+</text>
  <text x="${W - 12}" y="18" text-anchor="end" ${mono} font-size="10" fill="${t.subtle}">+</text>
  <line x1="180" y1="30" x2="180" y2="162" stroke="${t.stroke}"/>
  <line x1="360" y1="30" x2="360" y2="162" stroke="${t.stroke}"/>
  ${col(90, s.total, "Total", `${s.first ? fmt(s.first) : ""} – Now`, t.text)}
  <circle cx="270" cy="78" r="38" fill="none" stroke="${t.accent}" stroke-width="1.5"/>
  <circle cx="270" cy="78" r="33" fill="none" stroke="${t.stroke}" stroke-width="1" stroke-dasharray="2 4"/>
  <text x="270" y="88" text-anchor="middle" ${serif} font-size="30" font-weight="400" fill="${t.title}">${s.current.len}</text>
  <text x="270" y="138" text-anchor="middle" ${mono} font-size="10.5" letter-spacing="1.4" fill="${t.accent}">CURRENT STREAK</text>
  <text x="270" y="158" text-anchor="middle" ${mono} font-size="10" fill="${t.muted}">${range(s.current)}</text>
  ${col(450, s.longest.len, "Longest", range(s.longest), t.text)}
</svg>`;
}

function graphSvg(days, t) {
  const last = days.slice(-31);
  const W = 1200, H = 340, L = 64, R = 36, T = 66, B = 52;
  const max = Math.max(4, ...last.map((d) => d.count));
  const step = Math.ceil(max / 4);
  const top = step * 4;
  const x = (i) => L + (i * (W - L - R)) / (last.length - 1);
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const pts = last.map((d, i) => `${x(i).toFixed(1)},${y(d.count).toFixed(1)}`);
  const grid = [0, 1, 2, 3, 4].map((k) => `
    <line x1="${L}" y1="${y(k * step)}" x2="${W - R}" y2="${y(k * step)}" stroke="${t.stroke}"/>
    <text x="${L - 14}" y="${y(k * step) + 4}" text-anchor="end" ${mono} font-size="11" fill="${t.muted}">${k * step}</text>`).join("");
  const labels = last.map((d, i) => `<text x="${x(i)}" y="${H - B + 24}" text-anchor="middle" ${mono} font-size="10.5" fill="${t.muted}">${Number(d.date.slice(8))}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="2" fill="${t.bg}" stroke="${t.stroke}"/>
  <text x="16" y="24" ${mono} font-size="11" fill="${t.subtle}">+</text>
  <text x="${W - 16}" y="24" text-anchor="end" ${mono} font-size="11" fill="${t.subtle}">+</text>
  <text x="${L}" y="38" ${mono} font-size="12" letter-spacing="2" fill="${t.muted}">CONTRIBUTION TELEMETRY · 31 DAYS</text>
  ${grid}
  <polygon points="${x(0)},${y(0)} ${pts.join(" ")} ${x(last.length - 1)},${y(0)}" fill="${t.area}" fill-opacity="0.10"/>
  <polyline points="${pts.join(" ")}" fill="none" stroke="${t.accent}" stroke-width="1.8" stroke-linejoin="round"/>
  ${last.map((d, i) => `<circle cx="${x(i)}" cy="${y(d.count)}" r="2.8" fill="${t.accent2}"><title>${d.date}: ${d.count}</title></circle>`).join("")}
  ${labels}
</svg>`;
}

const days = await fetchDays();
const s = stats(days);
mkdirSync(outDir, { recursive: true });
for (const [name, t] of Object.entries(themes)) {
  writeFileSync(join(outDir, `streak-${name}.svg`), streakSvg(s, t));
  writeFileSync(join(outDir, `graph-${name}.svg`), graphSvg(days, t));
}
console.log(`total=${s.total} current=${s.current.len} longest=${s.longest.len}`);
