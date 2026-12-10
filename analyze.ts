/*
  Analytics for every results set. No model calls, no dependencies: reads the saved files, re-scores every saved
  answer against the current gold with score.ts, and writes ANALYSIS.md plus hand-written SVG charts in charts/.

  Input (per set, for every results* directory with a matching data dir and questions.json):
    results<-set>/answers/<system>.jsonl    the shared answerer's answers (from answer.ts)
    results<-set>/contexts/<system>.jsonl   what each system retrieved (id, phase, context, ms)
    results<-set>/ingest/<system>.json      indexing and update cost (v1, v2: ms, llmCalls, tokensIn, tokensOut)

  Usage: node analyze.ts
*/
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { score } from "./score.ts";

const HERE = import.meta.dirname;
const CHARTS = join(HERE, "charts");
const CONTEXT_CHARS = Number(process.env.TB_CONTEXT_CHARS ?? 10_000);

type Q = { id: string; phase: string; category: string; q: string; gold: string[]; anyOf?: string[][]; forbid?: string[] };
type Answer = { id: string; phase: string; category: string; q: string; answer: string; correct: boolean; reason: string; ctxChars: number; ms: number | null };
type Ctx = { id: string; phase: string; context: string; ms?: number };
type Cost = { ms: number; llmCalls?: number; tokensIn?: number; tokensOut?: number; method?: string };
type Sys = {
  name: string;
  answers: Map<string, Answer & { ok: boolean; why: string }> | null; // re-scored
  contexts: Map<string, Ctx> | null;
  ingest: { v1?: Cost; v2?: Cost } | null;
  storedDisagree: number; // answers whose stored verdict differs from the re-score
};
type SetData = { set: string; label: string; questions: Q[]; cats: string[]; systems: Sys[] };

const readJsonl = <T>(f: string): T[] =>
  readFileSync(f, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as T);
const key = (x: { phase: string; id: string }) => `${x.phase}:${x.id}`;
const files = (dir: string, ext: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length)) : []);

/* ------------------------------------------------------------------ load */

// Result sets whose data directory is not data-<set>, and the label shown for each set.
// blind-kimi and blind44-kimi were indexed and answered with Kimi K3.1 (Amazon Bedrock) instead of Nemotron.
const DATA_DIR: Record<string, string> = { "blind-kimi": "data-blind", "blind44-kimi": "data-blind44" };
const LABELS: Record<string, string> = {
  small: "small (data/), Nemotron",
  large: "large (data-large/), Nemotron",
  blind: "blind (data-blind/, seed 90210), Nemotron",
  "blind-kimi": "blind, Kimi K3.1 (data-blind/, seed 90210)",
  "blind44-kimi": "blind seed 44, Kimi K3.1, Keel only (data-blind44/)",
};
const ORDER = ["small", "large", "blind", "blind-kimi", "blind44-kimi"];

function load(set: string): SetData | null {
  const suffix = set === "small" ? "" : `-${set}`;
  const res = join(HERE, `results${suffix}`);
  const qf = join(HERE, DATA_DIR[set] ?? `data${suffix}`, "questions.json");
  if (!existsSync(qf)) return null;
  const { questions, company } = JSON.parse(readFileSync(qf, "utf8")) as { questions: Q[]; company?: string };
  const byKey = new Map(questions.map((q) => [key(q), q]));
  const names = [...new Set([...files(join(res, "answers"), ".jsonl"), ...files(join(res, "contexts"), ".jsonl"), ...files(join(res, "ingest"), ".json")])].sort();
  const systems: Sys[] = names.map((name) => {
    const af = join(res, "answers", `${name}.jsonl`);
    const cf = join(res, "contexts", `${name}.jsonl`);
    const inf = join(res, "ingest", `${name}.json`);
    let storedDisagree = 0;
    const answers = existsSync(af)
      ? new Map(
          readJsonl<Answer>(af)
            .filter((a) => byKey.has(key(a)))
            .map((a) => {
              const s = score(a.answer, byKey.get(key(a))!);
              if (s.correct !== a.correct) storedDisagree++;
              return [key(a), { ...a, ok: s.correct, why: s.reason }] as const;
            }),
        )
      : null;
    const contexts = existsSync(cf) ? new Map(readJsonl<Ctx>(cf).map((c) => [key(c), c])) : null;
    const ingest = existsSync(inf) ? (JSON.parse(readFileSync(inf, "utf8")) as Sys["ingest"]) : null;
    return { name, answers, contexts, ingest, storedDisagree };
  });
  const label = LABELS[set] ?? set;
  return { set, label: company ? `${label}` : label, questions, cats: [...new Set(questions.map((q) => q.category))], systems };
}

const sets = readdirSync(HERE)
  .filter((d) => /^results(-[a-z0-9]+)*$/.test(d))
  .map((d) => (d === "results" ? "small" : d.slice("results-".length)))
  .sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99))
  .map(load)
  .filter((x): x is SetData => !!x);

/* ------------------------------------------------------------------ metrics */

const pctl = (xs: number[], q: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] : NaN);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const acc = (s: Sys, filter: (q: Q) => boolean, qs: Q[]) => {
  if (!s.answers) return null;
  const rel = qs.filter(filter).filter((q) => s.answers!.has(key(q)));
  return rel.length ? { ok: rel.filter((q) => s.answers!.get(key(q))!.ok).length, n: rel.length } : null;
};
const latencies = (s: Sys) => (s.contexts ? [...s.contexts.values()].map((c) => c.ms).filter((x): x is number => typeof x === "number") : s.answers ? [...s.answers.values()].map((a) => a.ms).filter((x): x is number => typeof x === "number") : []);
const ctxRaw = (s: Sys) => (s.contexts ? mean([...s.contexts.values()].map((c) => c.context.length)) : NaN);
const ctxSent = (s: Sys) => (s.contexts ? mean([...s.contexts.values()].map((c) => Math.min(CONTEXT_CHARS, c.context.length))) : s.answers ? mean([...s.answers.values()].map((a) => a.ctxChars)) : NaN);
const fmtPct = (r: { ok: number; n: number } | null) => (r ? `${Math.round((100 * r.ok) / r.n)}% (${r.ok}/${r.n})` : "n/a");
const fmtNum = (x: number | undefined | null, digits = 0) => (x === undefined || x === null || Number.isNaN(x) ? "n/a" : x.toLocaleString("en-US", { maximumFractionDigits: digits }));
const secs = (c?: Cost) => (c ? c.ms / 1000 : NaN);

/* ------------------------------------------------------------------ svg helpers */

// Paul Tol's "muted" qualitative scheme: colourblind-safe and readable on white.
const MUTED = ["#332288", "#88CCEE", "#44AA99", "#117733", "#999933", "#DDCC77", "#CC6677", "#882255", "#AA4499"];
const FIXED: Record<string, string> = { lightrag: "#88CCEE", graphrag: "#999933", graphiti: "#CC6677", neo4j: "#44AA99" };
function palette(names: string[]): Map<string, string> {
  const free = MUTED.filter((c) => !Object.values(FIXED).includes(c));
  let i = 0;
  return new Map(names.map((n) => [n, FIXED[n] ?? free[i++ % free.length]]));
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FONT = `font-family="system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"`;
const svg = (w: number, h: number, body: string, title: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ${FONT} font-size="13" role="img" aria-label="${esc(title)}">\n` +
  `<title>${esc(title)}</title>\n<rect width="${w}" height="${h}" fill="#ffffff"/>\n` +
  `<text x="20" y="28" font-size="17" font-weight="600" fill="#222">${esc(title)}</text>\n${body}</svg>\n`;
const text = (x: number, y: number, s: string, a = "") => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}"${/\bfill=/.test(a) ? "" : ' fill="#333"'} ${a}>${esc(s)}</text>`;
const r1 = (n: number) => n.toFixed(1);
function legend(x: number, y: number, items: [string, string][], maxW: number): { svg: string; h: number } {
  let cx = x, cy = y, out = "";
  for (const [label, color] of items) {
    const w = 22 + label.length * 7.4 + 18;
    if (cx + w > x + maxW) {
      cx = x;
      cy += 20;
    }
    out += `<rect x="${r1(cx)}" y="${r1(cy - 10)}" width="14" height="14" rx="2" fill="${color}"/>` + text(cx + 20, cy + 2, label) + "\n";
    cx += w;
  }
  return { svg: out, h: cy - y + 20 };
}
const niceMax = (m: number) => {
  if (!(m > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(m));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= m)!;
};

/* ------------------------------------------------------------------ charts */

function categoryChart(d: SetData, col: Map<string, string>): string | null {
  const sys = d.systems.filter((s) => s.answers);
  if (!sys.length) return null;
  const cats = [...d.cats, "all"];
  const left = 60, top = 50, plotH = 300, groupW = Math.max(70, sys.length * 12 + 24), bw = (groupW - 20) / sys.length;
  const W = left + cats.length * groupW + 30;
  const lg = legend(left, top + plotH + 70, sys.map((s) => [s.name, col.get(s.name)!]), W - left - 20);
  const H = top + plotH + 80 + lg.h;
  let b = "";
  for (let v = 0; v <= 100; v += 20) {
    const y = top + plotH - (v / 100) * plotH;
    b += `<line x1="${left}" x2="${W - 20}" y1="${r1(y)}" y2="${r1(y)}" stroke="${v ? "#e6e6e6" : "#999"}"/>` + text(left - 8, y + 4, `${v}%`, `text-anchor="end" font-size="12"`) + "\n";
  }
  cats.forEach((c, i) => {
    const gx = left + i * groupW + 10;
    if (c === "all") b += `<rect x="${gx - 8}" y="${top}" width="${groupW - 4}" height="${plotH}" fill="#f4f4f4"/>`;
    sys.forEach((s, j) => {
      const r = c === "all" ? acc(s, () => true, d.questions) : acc(s, (q) => q.category === c, d.questions);
      if (!r) return;
      const h = (r.ok / r.n) * plotH;
      b += `<rect x="${r1(gx + j * bw)}" y="${r1(top + plotH - h)}" width="${r1(bw - 1)}" height="${r1(Math.max(h, 0.5))}" fill="${col.get(s.name)}"><title>${esc(`${s.name} · ${c}: ${r.ok}/${r.n}`)}</title></rect>`;
    });
    const n = c === "all" ? d.questions.length : d.questions.filter((q) => q.category === c).length;
    b += text(gx + (groupW - 20) / 2, top + plotH + 18, c, `text-anchor="middle" font-size="12"${c === "all" ? ' font-weight="600"' : ""}`);
    b += text(gx + (groupW - 20) / 2, top + plotH + 34, `n=${n}`, `text-anchor="middle" font-size="11" fill="#666"`) + "\n";
  });
  return svg(W, H, b + lg.svg, `Accuracy by question category — ${d.label}`);
}

function scatter(d: SetData, col: Map<string, string>, metric: "llmCalls" | "tokens"): string | null {
  const pts = d.systems
    .map((s) => {
      const a = acc(s, () => true, d.questions);
      const v1 = s.ingest?.v1;
      const x = metric === "llmCalls" ? v1?.llmCalls : v1?.tokensIn !== undefined ? (v1.tokensIn ?? 0) + (v1.tokensOut ?? 0) : undefined;
      return a && x !== undefined ? { s, x, y: (100 * a.ok) / a.n } : null;
    })
    .filter((p): p is NonNullable<typeof p> => !!p);
  if (pts.length < 2) return null;
  const left = 70, top = 50, pw = 560, ph = 320, W = left + pw + 280, H = Math.max(top + ph + 70, top + 40 + pts.length * 20);
  const xmax = niceMax(Math.max(...pts.map((p) => p.x)) * 1.05);
  const ymin = Math.max(0, Math.floor((Math.min(...pts.map((p) => p.y)) - 10) / 10) * 10);
  const X = (x: number) => left + (x / xmax) * pw, Y = (y: number) => top + ph - ((y - ymin) / (100 - ymin)) * ph;
  let b = "";
  for (let v = ymin; v <= 100; v += 10) b += `<line x1="${left}" x2="${left + pw}" y1="${r1(Y(v))}" y2="${r1(Y(v))}" stroke="#e6e6e6"/>` + text(left - 8, Y(v) + 4, `${v}%`, `text-anchor="end" font-size="12"`) + "\n";
  for (let i = 0; i <= 5; i++) {
    const v = (xmax / 5) * i;
    b += `<line x1="${r1(X(v))}" x2="${r1(X(v))}" y1="${top}" y2="${top + ph}" stroke="#f0f0f0"/>` + text(X(v), top + ph + 18, fmtNum(v), `text-anchor="middle" font-size="12"`) + "\n";
  }
  b += `<rect x="${left}" y="${top}" width="${pw}" height="${ph}" fill="none" stroke="#999"/>`;
  b += text(left + pw / 2, top + ph + 42, metric === "llmCalls" ? "LLM calls to build the v1 index" : "LLM tokens (in + out) to build the v1 index", `text-anchor="middle"`);
  b += text(18, top + ph / 2, "accuracy (all questions)", `text-anchor="middle" transform="rotate(-90 18 ${top + ph / 2})"`);
  // every point is listed (colour, name, values) on the right; in-plot labels only where they do not collide
  const placed: { x: number; y: number; w: number }[] = pts.map((p) => ({ x: X(p.x) - 7, y: Y(p.y) + 4, w: 14 }));
  const order = [...pts].sort((a, b) => b.y - a.y || a.x - b.x);
  for (const p of order) b += `<circle cx="${r1(X(p.x))}" cy="${r1(Y(p.y))}" r="6" fill="${col.get(p.s.name)}" fill-opacity="0.9" stroke="#222" stroke-width="0.8"><title>${esc(`${p.s.name}: ${p.y.toFixed(0)}%, ${fmtNum(p.x)}`)}</title></circle>`;
  for (const p of order) {
    const px = X(p.x) + 10, w = p.s.name.length * 7.2;
    const spot = [0, 15, -15].map((off) => Y(p.y) + 4 + off).find((ly) => !placed.some((q) => Math.abs(q.y - ly) < 14 && px < q.x + q.w && q.x < px + w) && px + w < left + pw);
    if (spot === undefined) continue;
    placed.push({ x: px, y: spot, w });
    b += text(px, spot, p.s.name, `font-size="12"`) + "\n";
  }
  b += text(left + pw + 24, top + 4, "system: accuracy, calls", `font-size="12" font-weight="600"`);
  order.forEach((p, i) => {
    const y = top + 24 + i * 20;
    b += `<circle cx="${left + pw + 30}" cy="${y - 4}" r="6" fill="${col.get(p.s.name)}" stroke="#222" stroke-width="0.8"/>` + text(left + pw + 42, y, `${p.s.name}: ${p.y.toFixed(0)}%, ${fmtNum(p.x)}`, `font-size="12"`) + "\n";
  });
  return svg(W, H, b, `Accuracy vs indexing cost (${metric === "llmCalls" ? "LLM calls" : "tokens"}) — ${d.label}`);
}

function hbars(title: string, rows: { name: string; values: number[] }[], series: { label: string; color: string }[], unit: string, opts: { log?: boolean; panel?: string[] } = {}): string | null {
  rows = rows.filter((r) => r.values.some((v) => Number.isFinite(v)));
  if (!rows.length) return null;
  // one panel per series when opts.panel is set (different units), otherwise grouped bars on one axis
  const panels = opts.panel ? series.map((s, i) => ({ ...s, idx: [i], unit: opts.panel![i] })) : [{ label: "", color: "", idx: series.map((_, i) => i), unit }];
  const left = 20 + Math.max(...rows.map((r) => r.name.length)) * 7.4, pw = 320, gap = 70, top = opts.panel ? 76 : 60;
  const barH = 13, rowH = (opts.panel ? 1 : series.length) * barH + 10;
  const W = left + panels.length * (pw + gap) + 20;
  const lg = opts.panel ? { svg: "", h: 0 } : legend(left, top + rows.length * rowH + 50, series.map((s) => [s.label, s.color]), W - left);
  const H = top + rows.length * rowH + 60 + lg.h;
  let b = "";
  panels.forEach((p, pi) => {
    const x0 = left + pi * (pw + gap);
    const vals = rows.flatMap((r) => p.idx.map((i) => r.values[i])).filter((v) => Number.isFinite(v));
    const max = Math.max(...vals, 0);
    let X: (v: number) => number, ticks: number[];
    if (opts.log) {
      const lo = 10 ** Math.floor(Math.log10(Math.max(1, Math.min(...vals.filter((v) => v > 0))))), hi = 10 ** Math.ceil(Math.log10(Math.max(max, lo * 10)));
      X = (v) => x0 + (Math.log10(Math.max(v, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)) * pw;
      ticks = [];
      for (let t = lo; t <= hi; t *= 10) ticks.push(t);
    } else {
      const m = niceMax(max || 1);
      X = (v) => x0 + (v / m) * pw;
      ticks = [0, 1, 2, 3, 4, 5].map((i) => (m / 5) * i);
    }
    for (const t of ticks) b += `<line x1="${r1(X(t))}" x2="${r1(X(t))}" y1="${top - 6}" y2="${top + rows.length * rowH}" stroke="#e6e6e6"/>` + text(X(t), top + rows.length * rowH + 16, fmtNum(t), `text-anchor="middle" font-size="11"`);
    b += text(x0 + pw / 2, top + rows.length * rowH + 34, p.unit + (opts.log ? " (log scale)" : ""), `text-anchor="middle" font-size="12"`);
    if (opts.panel) b += text(x0, top - 14, p.label, `font-weight="600"`);
    rows.forEach((r, ri) => {
      p.idx.forEach((si, k) => {
        const v = r.values[si];
        const y = top + ri * rowH + k * barH;
        if (!Number.isFinite(v)) {
          b += text(x0 + 4, y + barH - 2, "n/a", `font-size="11" fill="#888"`);
          return;
        }
        const w = Math.max(1, X(v) - x0);
        b += `<rect x="${x0}" y="${y}" width="${r1(w)}" height="${barH - 1}" fill="${series[si].color}"><title>${esc(`${r.name} · ${series[si].label}: ${fmtNum(v, 1)}`)}</title></rect>`;
        b += text(x0 + w + 4, y + barH - 2, fmtNum(v, v < 10 ? 1 : 0), `font-size="11" fill="#444"`);
      });
      if (pi === 0) b += text(left - 8, top + ri * rowH + (rowH - 10) / 2 + 5, r.name, `text-anchor="end"`) + "\n";
    });
  });
  return svg(W, H, b + lg.svg, title);
}

function matrixChart(d: SetData): string | null {
  const sys = d.systems.filter((s) => s.answers);
  if (!sys.length) return null;
  const qs = d.questions;
  const labelW = 470, cw = Math.max(64, Math.max(...sys.map((s) => s.name.length)) * 7 + 10), rh = 17, top = 90, left = 20;
  const W = left + labelW + sys.length * cw + 20, H = top + qs.length * rh + 40;
  const PASS = "#4477AA", FAIL = "#EE7733", NA = "#dddddd";
  let b = text(left, 50, "Each cell: ✓ correct, ✗ wrong (re-scored against gold). Rows in questions.json order.", `font-size="12" fill="#555"`);
  b += `<rect x="${left + labelW + 2}" y="56" width="12" height="12" fill="${PASS}"/>` + text(left + labelW + 18, 66, "correct", `font-size="12"`);
  b += `<rect x="${left + labelW + 82}" y="56" width="12" height="12" fill="${FAIL}"/>` + text(left + labelW + 98, 66, "wrong", `font-size="12"`);
  sys.forEach((s, j) => (b += text(left + labelW + j * cw + cw / 2, top - 6, s.name, `text-anchor="middle" font-size="11" font-weight="600"`)));
  let prevCat = "";
  qs.forEach((q, i) => {
    const y = top + i * rh;
    if (i % 2 === 0) b += `<rect x="${left}" y="${y}" width="${labelW + sys.length * cw}" height="${rh}" fill="#f7f7f7"/>`;
    if (q.category !== prevCat) b += `<line x1="${left}" x2="${left + labelW + sys.length * cw}" y1="${y}" y2="${y}" stroke="#888"/>`;
    prevCat = q.category;
    const qt = `[${q.phase}] ${q.category} · ${q.q}`;
    b += text(left + 4, y + 12.5, qt.length > 72 ? qt.slice(0, 71) + "…" : qt, `font-size="11"`);
    sys.forEach((s, j) => {
      const a = s.answers!.get(key(q));
      const x = left + labelW + j * cw;
      b += `<rect x="${x + 2}" y="${y + 1.5}" width="${cw - 4}" height="${rh - 3}" rx="2" fill="${a ? (a.ok ? PASS : FAIL) : NA}"><title>${esc(`${s.name} · ${q.id}: ${a ? (a.ok ? "correct" : `wrong (${a.why})`) : "no answer"}`)}</title></rect>`;
      if (a) b += `<text x="${x + cw / 2}" y="${y + 12.5}" text-anchor="middle" font-size="11" font-weight="700" fill="#ffffff">${a.ok ? "✓" : "✗"}</text>`;
    });
    b += "\n";
  });
  return svg(W, H, b, `Per-question pass/fail — ${d.label}`);
}

function failureChart(d: SetData): string | null {
  const sys = d.systems.filter((s) => s.answers);
  if (!sys.length) return null;
  const cats = d.cats;
  const left = 20 + Math.max(...sys.map((s) => s.name.length)) * 7.4, top = 140, cw = 74, rh = 28;
  const W = left + (cats.length + 1) * cw + 90, H = top + sys.length * rh + 30;
  const max = Math.max(1, ...sys.flatMap((s) => cats.map((c) => d.questions.filter((q) => q.category === c && s.answers!.get(key(q)) && !s.answers!.get(key(q))!.ok).length)));
  // single-hue sequential blues (light = few misses); the number is printed in every cell
  const shade = (v: number) => (v === 0 ? "#f4f8fb" : ["#c6dbef", "#9ecae1", "#6baed6", "#3182bd", "#08519c"][Math.min(4, Math.floor(((v - 1) / Math.max(1, max - 1)) * 4.999))]);
  let b = text(20, 50, "Wrong answers per category (how many of that category's questions each system missed).", `font-size="12" fill="#555"`);
  [...cats, "total"].forEach((c, i) => (b += text(left + i * cw + cw / 2 - 6, top - 8, c, `text-anchor="start" font-size="12" transform="rotate(-35 ${left + i * cw + cw / 2 - 6} ${top - 8})"`)));
  sys.forEach((s, r) => {
    const y = top + r * rh;
    b += text(left - 8, y + rh / 2 + 4, s.name, `text-anchor="end"`);
    let tot = 0;
    cats.forEach((c, i) => {
      const n = d.questions.filter((q) => q.category === c).length;
      const miss = d.questions.filter((q) => q.category === c && s.answers!.get(key(q)) && !s.answers!.get(key(q))!.ok).length;
      tot += miss;
      b += `<rect x="${left + i * cw + 2}" y="${y + 2}" width="${cw - 4}" height="${rh - 4}" rx="3" fill="${shade(miss)}"><title>${esc(`${s.name} · ${c}: ${miss} of ${n} wrong`)}</title></rect>`;
      b += text(left + i * cw + cw / 2, y + rh / 2 + 4, miss ? `${miss}/${n}` : "·", `text-anchor="middle" font-size="12" fill="${["#3182bd", "#08519c"].includes(shade(miss)) ? "#ffffff" : "#333"}"`);
    });
    b += `<rect x="${left + cats.length * cw + 2}" y="${y + 2}" width="${cw - 4}" height="${rh - 4}" rx="3" fill="#eeeeee"/>` + text(left + cats.length * cw + cw / 2, y + rh / 2 + 4, String(tot), `text-anchor="middle" font-weight="600"`) + "\n";
  });
  return svg(W, H, b, `Failure taxonomy — ${d.label}`);
}

/* ------------------------------------------------------------------ write */

rmSync(CHARTS, { recursive: true, force: true });
mkdirSync(CHARTS, { recursive: true });
const written: string[] = [];
const put = (name: string, content: string | null) => {
  if (!content) return null;
  writeFileSync(join(CHARTS, name), content);
  written.push(name);
  return `charts/${name}`;
};

let md = `# TruthBench analysis\n\nGenerated by \`node analyze.ts\` from the files in \`results*/\`. Do not edit by hand: re-run the script after new results land.\n\n`;
md += `Every saved answer is **re-scored** here against the current gold in \`data*/questions.json\` with \`score.ts\` (deterministic, no LLM judge), so these numbers can be checked without any API key. Context sizes are measured on \`contexts/*.jsonl\`; "sent" is what the answerer saw after the ${CONTEXT_CHARS.toLocaleString("en-US")}-character cap. Latency is the retrieval time each adapter recorded (\`ms\`), not including the answer call.\n\n`;
md += `Sets: ${sets.map((d) => `[${d.label}](#${d.set})`).join(" · ")}\n\n`;

for (const d of sets) {
  const col = palette(d.systems.map((s) => s.name));
  const answered = d.systems.filter((s) => s.answers);
  md += `## ${d.set}\n\n**${d.label}**: ${d.questions.length} questions in ${d.cats.length} categories (${d.cats.map((c) => `${c} ${d.questions.filter((q) => q.category === c).length}`).join(", ")}).\n\n`;
  if (!answered.length) md += `> No answers in \`results-${d.set}/answers/\` yet: accuracy charts are skipped for this set until \`TB_SET=${d.set} node answer.ts\` has run. Cost, latency and context size are shown from the saved contexts and ingest files.\n\n`;

  md += `| system | accuracy | v1 index: s, LLM calls, tokens | v2 update: s, LLM calls | retrieval p50 / p95 ms | context chars (raw → sent) | notes |\n| --- | --- | --- | --- | --- | --- | --- |\n`;
  for (const s of d.systems) {
    const a = acc(s, () => true, d.questions);
    const v1 = s.ingest?.v1, v2 = s.ingest?.v2;
    const tok = (c?: Cost) => (c?.tokensIn !== undefined ? `, ${fmtNum((c.tokensIn ?? 0) + (c.tokensOut ?? 0))}` : "");
    const lat = latencies(s);
    const notes = [
      !s.contexts && s.answers ? "answers only: contexts not published for this run" : "",
      s.contexts && !s.answers ? "contexts only: not answered yet" : "",
      s.storedDisagree ? `${s.storedDisagree} stored verdict(s) differ from the re-score` : "",
      v2?.method ? `v2 = ${v2.method}` : "",
      s.name === "neo4j-k15" ? "same index as neo4j, queried with top_k=15: no indexing cost of its own" : "",
      s.name.startsWith("keel") ? "closed source: contexts/answers re-checkable, indexing not reproducible" : "",
    ].filter(Boolean);
    md += `| ${s.name} | ${a ? `**${fmtPct(a)}**` : "n/a"} | ${v1 ? `${fmtNum(secs(v1))} s, ${fmtNum(v1.llmCalls)}${tok(v1)}` : "n/a"} | ${v2 ? `${fmtNum(secs(v2))} s, ${fmtNum(v2.llmCalls)}` : "n/a"} | ${lat.length ? `${fmtNum(pctl(lat, 0.5))} / ${fmtNum(pctl(lat, 0.95))}` : "n/a"} | ${fmtNum(ctxRaw(s))} → ${fmtNum(ctxSent(s))} | ${notes.join("; ")} |\n`;
  }
  md += "\n";

  const c1 = put(`${d.set}-category.svg`, categoryChart(d, col));
  if (c1) {
    md += `### Accuracy by category\n\n![accuracy by category](${c1})\n\n| category | ${answered.map((s) => s.name).join(" | ")} |\n| --- | ${answered.map(() => "---").join(" | ")} |\n`;
    for (const c of d.cats) md += `| ${c} | ${answered.map((s) => fmtPct(acc(s, (q) => q.category === c, d.questions))).join(" | ")} |\n`;
    md += `| **all** | ${answered.map((s) => `**${fmtPct(acc(s, () => true, d.questions))}**`).join(" | ")} |\n\n`;
    md += `Categories with one to three questions are examples, not rates: one answer moves them by 33 to 100 points.\n\n`;
  }
  const c2 = put(`${d.set}-accuracy-vs-llm-calls.svg`, scatter(d, col, "llmCalls"));
  const c2t = put(`${d.set}-accuracy-vs-tokens.svg`, scatter(d, col, "tokens"));
  if (c2 || c2t) {
    md += `### Accuracy vs indexing cost\n\n`;
    if (c2) md += `![accuracy vs LLM calls](${c2})\n\n`;
    if (c2t) md += `![accuracy vs tokens](${c2t})\n\n`;
    const withTok = d.systems.filter((s) => s.ingest?.v1?.tokensIn !== undefined).map((s) => s.name);
    if (!c2t) md += `Token counts for indexing are only recorded by ${withTok.length ? withTok.join(", ") : "no system"} in this set, so there is no token scatter; LLM calls are recorded by every adapter.\n\n`;
  }
  const rows = d.systems.filter((s) => s.ingest).map((s) => ({ name: s.name, values: [secs(s.ingest!.v2), s.ingest!.v2?.llmCalls ?? NaN] }));
  const c3 = put(`${d.set}-update-cost.svg`, hbars(`Cost of applying the v2 edits — ${d.label}`, rows, [{ label: "time to apply the edits", color: "#332288" }, { label: "LLM calls to apply the edits", color: "#CC6677" }], "", { panel: ["seconds", "LLM calls"] }));
  if (c3) md += `### Update cost after the edits (v2)\n\n![update cost](${c3})\n\nEach adapter applies the edited documents its own documented way (see \`baselines/*/run.py\`): LightRAG deletes and re-inserts a document, Graphiti adds an episode and invalidates contradicted facts, the Neo4j pipeline deletes the document's chunks and re-extracts it, and GraphRAG needs a full re-index because \`graphrag update\` ignores edits to existing documents (its LLM cache is kept, so unchanged chunks are not re-extracted).\n\n`;
  const c4 = put(`${d.set}-latency.svg`, hbars(`Retrieval latency per question — ${d.label}`, d.systems.map((s) => ({ name: s.name, values: [pctl(latencies(s), 0.5), pctl(latencies(s), 0.95)] })), [{ label: "p50", color: "#88CCEE" }, { label: "p95", color: "#332288" }], "milliseconds", { log: true }));
  if (c4) md += `### Retrieval latency\n\n![latency](${c4})\n\nLatency includes any model calls a system makes at query time (LightRAG and GraphRAG call the LLM to extract keywords or build their context, through the same rate-limited API with retries, which inflates their tail).\n\n`;
  const c5 = put(`${d.set}-context-size.svg`, hbars(`Average context size — ${d.label}`, d.systems.map((s) => ({ name: s.name, values: [ctxRaw(s), ctxSent(s)] })), [{ label: "retrieved (raw)", color: "#DDCC77" }, { label: `sent to the answerer (cap ${CONTEXT_CHARS.toLocaleString("en-US")})`, color: "#117733" }], "characters"));
  if (c5) md += `### Context size\n\n![context size](${c5})\n\n`;

  const c7 = put(`${d.set}-failures.svg`, failureChart(d));
  if (c7) {
    md += `### Failure taxonomy\n\n![failure taxonomy](${c7})\n\n`;
    for (const s of answered) {
      const miss = d.questions.filter((q) => s.answers!.get(key(q)) && !s.answers!.get(key(q))!.ok);
      md += `- **${s.name}** (${miss.length} wrong): ${miss.length ? d.cats.filter((c) => miss.some((q) => q.category === c)).map((c) => `${c} ${miss.filter((q) => q.category === c).length} (${miss.filter((q) => q.category === c).map((q) => `\`${q.id}\``).join(", ")})`).join("; ") : "none"}\n`;
    }
    md += "\n";
  }
  const c6 = put(`${d.set}-matrix.svg`, matrixChart(d));
  if (c6) {
    md += `### Per-question pass/fail\n\n![pass/fail matrix](${c6})\n\n<details><summary>Table: which system missed which question (${d.questions.length} rows)</summary>\n\n`;
    md += `| phase | category | question | gold | ${answered.map((s) => s.name).join(" | ")} |\n| --- | --- | --- | --- | ${answered.map(() => "---").join(" | ")} |\n`;
    const cell = (x: string) => x.replace(/\|/g, "\\|").replace(/\n/g, " ");
    for (const q of d.questions) {
      const gold = q.gold.length ? q.gold.join(" + ") : (q.anyOf ?? []).map((g) => g.join("+")).join(" or ");
      md += `| ${q.phase} | ${q.category} | ${cell(q.q)} | ${cell(gold)}${q.forbid?.length ? ` (not ${cell(q.forbid.join(", "))})` : ""} | ${answered.map((s) => { const a = s.answers!.get(key(q)); return a ? (a.ok ? "✓" : "✗") : "–"; }).join(" | ")} |\n`;
    }
    md += `\n</details>\n\n`;
  }
}

writeFileSync(join(HERE, "ANALYSIS.md"), md);

/* ------------------------------------------------------------------ README results block */

// README.md carries a short results table per set between these markers; it is regenerated here so the README
// never disagrees with the saved results.
const START = "<!-- results:start -->", END = "<!-- results:end -->";
const readme = join(HERE, "README.md");
if (existsSync(readme)) {
  const r = readFileSync(readme, "utf8");
  const i = r.indexOf(START), j = r.indexOf(END);
  if (i >= 0 && j > i) {
    let t = `${START}\n<!-- generated by node analyze.ts from results*/ — do not edit by hand -->\n\n`;
    for (const d of sets) {
      const answered = d.systems.filter((s) => s.answers);
      t += `#### ${d.label}: ${d.questions.length} questions\n\n`;
      if (!answered.length) {
        t += `Answers pending (contexts and ingest costs are saved for ${d.systems.map((s) => `\`${s.name}\``).join(", ")}).\n\n`;
        continue;
      }
      t += `| category | ${answered.map((s) => s.name).join(" | ")} |\n| --- | ${answered.map(() => "---").join(" | ")} |\n`;
      for (const c of d.cats) t += `| ${c} (${d.questions.filter((q) => q.category === c).length}) | ${answered.map((s) => { const a = acc(s, (q) => q.category === c, d.questions); return a ? `${Math.round((100 * a.ok) / a.n)}%` : "n/a"; }).join(" | ")} |\n`;
      t += `| **all** | ${answered.map((s) => `**${fmtPct(acc(s, () => true, d.questions))}**`).join(" | ")} |\n`;
      t += `| index v1: s, LLM calls | ${answered.map((s) => (s.ingest?.v1 ? `${fmtNum(secs(s.ingest.v1))} s, ${fmtNum(s.ingest.v1.llmCalls)}` : "n/a")).join(" | ")} |\n`;
      t += `| apply edits v2: s, LLM calls | ${answered.map((s) => (s.ingest?.v2 ? `${fmtNum(secs(s.ingest.v2))} s, ${fmtNum(s.ingest.v2.llmCalls)}` : "n/a")).join(" | ")} |\n`;
      t += `| retrieval p50 / p95 ms | ${answered.map((s) => { const l = latencies(s); return l.length ? `${fmtNum(pctl(l, 0.5))} / ${fmtNum(pctl(l, 0.95))}` : "n/a"; }).join(" | ")} |\n`;
      t += `| avg context sent (chars) | ${answered.map((s) => fmtNum(ctxSent(s))).join(" | ")} |\n\n`;
    }
    writeFileSync(readme, r.slice(0, i) + t + r.slice(j));
    console.log("README.md results block updated");
  }
}
console.log(`ANALYSIS.md + ${written.length} charts: ${written.join(", ")}`);
