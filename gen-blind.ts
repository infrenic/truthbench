/*
  TruthBench "blind": the same kinds of truth problems as gen-large.ts, for a different company (Nimbra, a business
  phone platform) with different attributes, different sentence patterns and every name and value drawn from a seed,
  so no system can have been tuned on it. Deterministic, no LLM.
  Output: data-blind/corpus/{v1,v2}/*.md, data-blind/questions.json (TB_OUT=<dir> writes elsewhere)
  Usage: TB_SEED=<n> node gen-blind.ts   (data-blind44/ is TB_SEED=44 TB_OUT=data-blind44 node gen-blind.ts)
*/
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = join(import.meta.dirname, process.env.TB_OUT ?? "data-blind");
let seed = Number(process.env.TB_SEED ?? 90210);
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const shuffle = <T>(xs: T[]) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const distinctSorted = (pool: number[], n: number) => shuffle(pool).slice(0, n).sort((a, b) => a - b);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const COMPANY = "Nimbra";

/* ------------------------------------------------------------------ ground truth */

const TIER_NAMES = shuffle(["Lite", "Core", "Plus", "Prime", "Summit", "Elite", "Orbit", "Apex"]).slice(0, 6);
const N = TIER_NAMES.length;
const prices: number[] = [];
for (let i = 0, p = int(5, 12); i < N; i++, p += int(8, 60)) prices.push(p);
const minutes: number[] = [];
for (let i = 0, m = int(1, 5) * 100; i < N; i++, m += int(2, 15) * 100) minutes.push(m);
const numbers = [1, int(2, 4), int(5, 9), int(10, 20), int(25, 60), int(100, 300)];
const recDays = distinctSorted([7, 14, 21, 30, 45, 60, 90, 120, 180, 365], N);
const respHours = distinctSorted([1, 2, 4, 6, 8, 12, 24, 48, 72], N).reverse();
const hipaaFrom = N - int(2, 3); // the top tiers are HIPAA eligible
const tiers = TIER_NAMES.map((name, i) => ({ name, price: prices[i], minutes: minutes[i], numbers: numbers[i], rec: recDays[i], resp: respHours[i], hipaa: i >= hipaaFrom }));

// v2: one price rises, the cheapest non-HIPAA tier below the line becomes eligible, one retention grows
const priceTier = tiers[2];
const hipaaTier = tiers[hipaaFrom - 1];
const recTier = tiers[1];
const newPrice = priceTier.price + int(3, 9);
const newRec = recTier.rec + int(5, 20) * 3;
const v2tiers = tiers.map((t) => ({ ...t, ...(t === priceTier ? { price: newPrice } : {}), ...(t === hipaaTier ? { hipaa: true } : {}), ...(t === recTier ? { rec: newRec } : {}) }));

const MARKETS = shuffle([
  ["France", "Paris"], ["Spain", "Madrid"], ["Mexico", "Mexico City"], ["South Africa", "Johannesburg"], ["Singapore", "Singapore"],
  ["the Netherlands", "Amsterdam"], ["Kenya", "Nairobi"], ["Poland", "Warsaw"], ["New Zealand", "Auckland"], ["Chile", "Santiago"], ["Ireland", "Dublin"], ["Vietnam", "Hanoi"],
]).slice(0, 7).map(([country, city]) => ({ country, city, notice: 0 }));
const noticePool = shuffle([10, 14, 20, 21, 28, 35, 40, 45, 50, 60, 75, 90]);
MARKETS.forEach((m, i) => (m.notice = noticePool[i]));
const DEFAULT_NOTICE = noticePool[8] < Math.max(...MARKETS.map((m) => m.notice)) ? noticePool[8] : 5; // the listed maximum stays the longest
const V2_DEFAULT_NOTICE = DEFAULT_NOTICE + int(4, 12);
const OLD_NOTICE = DEFAULT_NOTICE > 8 ? DEFAULT_NOTICE - int(3, 7) : DEFAULT_NOTICE + 30; // an outdated FAQ
const US = { country: "the United States", city: pick(["Virginia", "Ohio", "Oregon"]) };

const FIRST = shuffle(["Aiko", "Bruno", "Chiara", "Dmitri", "Esther", "Femi", "Gustav", "Hiroshi", "Ingrid", "Jamal", "Kirsten", "Lorenzo", "Malia", "Nikhil", "Olga", "Rafael", "Sanne", "Tariq", "Uma", "Viktor"]);
const LAST = shuffle(["Abara", "Bergman", "Cardoso", "Dube", "Eriksen", "Fontaine", "Gallo", "Horvat", "Ishikawa", "Jovanovic", "Kowalski", "Lindqvist", "Mbeki", "Nakamura", "Oyelaran", "Pereira", "Quist", "Rahman", "Silva", "Tanaka"]);
const SQUADS = shuffle(["Realtime", "Carrier Ops", "Conferencing", "Routing", "Numbering", "Messaging", "Insights", "Platform Core"]);
const squads = SQUADS.map((s, i) => ({ squad: s, head: `${FIRST[i]} ${LAST[i]}`, v2head: `${FIRST[i]} ${LAST[i]}`, alias: `esc-${slug(s)}` }));
const changed = [squads[0], squads[3]];
changed[0].v2head = `${FIRST[10]} ${LAST[10]}`;
changed[1].v2head = `${FIRST[11]} ${LAST[11]}`;
const PRODUCTS = shuffle(["Voice API", "SMS Gateway", "Video Rooms", "Contact Center", "Number Porting", "Fax Bridge", "Analytics Hub", "Webhooks", "Desktop App", "Mobile SDK", "IVR Builder", "Billing Portal"]);
const COMPONENTS = shuffle(["Media Relay", "Carrier Router", "Session Broker", "Queue Manager", "Port Orchestrator", "Document Converter", "Metrics Store", "Event Dispatcher", "Presence Service", "Push Relay", "Flow Engine", "Invoice Engine"]);
const products = PRODUCTS.map((p, i) => ({ product: p, comp: COMPONENTS[i], squad: squads[i % squads.length] }));

const voicemail = { before: pick([14, 21, 30]), after: pick([45, 60, 90]) };
const cdr = { before: pick([90, 120, 180]), after: pick([270, 365, 540]) };

/* ------------------------------------------------------------------ documents */

const docs: Record<string, string> = {};
const v2docs: Record<string, string> = {};
const priceSheet = (ts: typeof tiers) => `# ${COMPANY} tiers at a glance

All amounts are in US dollars per account, billed monthly.

| Tier | Included minutes | Phone numbers | Price per month | Call recordings kept | HIPAA eligible | First response |
| --- | --- | --- | --- | --- | --- | --- |
${ts.map((t) => `| ${t.name} | ${t.minutes} | ${t.numbers} | $${t.price} | ${t.rec} days | ${t.hipaa ? "yes" : "no"} | ${t.resp} hours |`).join("\n")}
`;
docs["tiers"] = priceSheet(tiers);
v2docs["tiers"] = priceSheet(v2tiers);
const tierPage = (t: (typeof tiers)[number], old?: (typeof tiers)[number]) => `# ${t.name} tier

Subscribers on ${t.name} pay $${t.price} a month and get ${t.minutes} included calling minutes.
${t.name} comes with ${t.numbers === 1 ? "a single phone number" : `${t.numbers} phone numbers`}.
Recordings of calls on ${t.name} are retained for ${t.rec} days.
${t.hipaa ? `${t.name} is HIPAA eligible.` : `${t.name} is not HIPAA eligible.`}
Our support team replies to ${t.name} tickets within ${t.resp} hours.
${old && old.price !== t.price ? `\nSince 1 September 2026 ${t.name} costs $${t.price} a month; until then it was $${old.price}.\n` : ""}`;
for (const t of tiers) docs[`tier-${slug(t.name)}`] = tierPage(t);
for (const t of [priceTier, hipaaTier, recTier]) v2docs[`tier-${slug(t.name)}`] = tierPage(v2tiers.find((x) => x.name === t.name)!, t);

const noticePolicy = (def: number, v2: boolean) => `# Cancellation notice

${v2 ? "This policy applies from 1 December 2026." : "This policy applies from 1 January 2026."}

## Default
Unless a country is listed below, subscribers must give ${def} days' notice to cancel.

${MARKETS.map((m) => `## ${m.country.replace(/^the /, "").replace(/^./, (c) => c.toUpperCase())}\nIn ${m.country}, the cancellation notice period is ${m.notice} days.`).join("\n\n")}
`;
docs["cancellation-notice"] = noticePolicy(DEFAULT_NOTICE, false);
v2docs["cancellation-notice"] = noticePolicy(V2_DEFAULT_NOTICE, true);
docs["data-centers"] = `# Where your data lives\n\n${[...MARKETS, US].map((m) => `- Subscribers in ${m.country} are served from our ${m.city} data center.`).join("\n")}\n`;

// outdated articles
const oldRecTier = tiers[3];
docs["faq-cancel-2023"] = `# FAQ: cancelling\n\nUpdated: February 2023.\n\nHow much notice do I need to give? Subscribers must give ${OLD_NOTICE} days' notice to cancel.\n`;
docs["faq-recordings-2022"] = `# FAQ: call recordings\n\nUpdated: October 2022.\n\nRecordings of calls on ${oldRecTier.name} are retained for ${oldRecTier.rec === 7 ? 3 : oldRecTier.rec - 4} days.\n`;
const oldNumTier = tiers[2];
docs["faq-numbers-2023"] = `# FAQ: phone numbers\n\nUpdated: June 2023.\n\n${oldNumTier.name} comes with ${oldNumTier.numbers + 2} phone numbers.\n`;
// an undated distributor sheet that disagrees
const conflictPrice = tiers[4];
const conflictMin = tiers[3];
const brochurePrice = conflictPrice.price - int(5, 15);
const brochureMin = conflictMin.minutes + 250;
docs["distributor-brochure"] = `# Distributor brochure\n\n## Highlights\nThe ${conflictPrice.name} tier is $${brochurePrice} a month.\nThe ${conflictMin.name} tier includes ${brochureMin} calling minutes.\n`;
// dated facts inside one document
docs["retention-schedule"] = `# Retention schedule

## Voicemail
Before 1 May 2026, voicemails were stored for ${voicemail.before} days.
Starting 1 May 2026, voicemails are stored for ${voicemail.after} days.

## Call detail records
Through 31 January 2026, call detail records were retained for ${cdr.before} days.
Beginning 1 February 2026, call detail records are retained for ${cdr.after} days.
`;
docs["system-map"] = `# System map\n\n${products.map((p) => `${p.product} relies on the ${p.comp}.`).join("\n")}\n`;
docs["component-owners"] = `# Component owners

| Component | Responsible squad | Escalation alias |
| --- | --- | --- |
${products.map((p) => `| ${p.comp} | ${p.squad.squad} | ${p.squad.alias} |`).join("\n")}
`;
const people = (v2: boolean) => `# Squads and heads\n\n${squads.map((s) => `### ${s.squad} squad\nHead of squad: ${v2 ? s.v2head : s.head}.`).join("\n\n")}\n`;
docs["squads"] = people(false);
v2docs["squads"] = people(true);

// distractors: the same names next to other numbers
const templates = [
  () => { const t = pick(tiers); return [`Customer story: a ${pick(["dental group", "law firm", "call center", "retailer", "charity"])} on ${t.name}`, `They routed ${int(2, 90)}k calls a month through ${t.name} and cut hold time by ${int(10, 70)}%. ${int(3, 40)} agents went live in ${int(2, 9)} days.`]; },
  () => { const m = pick(MARKETS); return [`Launching local numbers in ${m.country.replace(/^the /, "")}`, `We added ${int(50, 900)} local numbers in ${m.city} and ${int(2, 9)} new carriers. Calls in ${m.country} now connect in ${int(80, 400)} ms.`]; },
  () => { const s = pick(squads); return [`Meet the ${s.squad} squad`, `The ${s.squad} squad closed ${int(20, 140)} tickets last month and ships every ${int(1, 14)} days. ${pick(FIRST)} ${pick(LAST)} joined as a staff engineer.`]; },
  () => { const p = pick(products); return [`${p.product} changelog ${int(1, 9)}.${int(0, 30)}`, `This version of the ${p.product} handles ${int(100, 5000)} requests per second and fixes ${int(2, 35)} issues. Timeouts drop to ${int(1, 30)} seconds.`]; },
  () => { const t = pick(tiers); return [`Getting more from ${t.name}`, `Admins on ${t.name} can build ${int(3, 80)} call flows and ${int(2, 40)} hunt groups. Hold music files up to ${int(1, 50)} MB are supported.`]; },
  () => [`Event recap: ${pick(["voice AI", "contact centers", "compliance", "SMS marketing", "telephony"])} summit`, `${int(200, 2000)} people joined ${int(3, 12)} sessions over ${int(1, 3)} days.`],
];
const seen = new Set<string>();
for (let i = 0, tries = 0; i < 180 && tries < 5000; tries++) {
  const [title, body] = pick(templates)();
  if (seen.has(title)) continue;
  seen.add(title);
  docs[`blog-${String(++i).padStart(3, "0")}`] = `# ${title}\n\n${body}\n`;
}

/* ------------------------------------------------------------------ questions */

type Q = { id: string; phase: "v1" | "v2"; category: string; q: string; gold: string[]; anyOf?: string[][]; forbid?: string[] };
const qs: Q[] = [];
const add = (q: Q) => qs.push(q);
const UNKNOWN = [["don't know"], ["do not know"], ["not mention"], ["no information"], ["not specified"], ["not available"], ["doesn't mention"], ["does not mention"], ["not provided"], ["no mention"], ["cannot find"], ["isn't mentioned"], ["is not mentioned"], ["not included in"], ["not covered"], ["doesn't have"], ["does not have"], ["not listed"], ["have that information"], ["don't have information"], ["do not have information"], ["no details"]];
const notS = (xs: number[], v: number) => xs.filter((x) => x !== v).map(String);

for (const t of tiers) {
  add({ id: `fact-price-${t.name}`, phase: "v1", category: "fact", q: `What is the monthly price of the ${t.name} tier?`, gold: [`${t.price}`] });
  add({ id: `fact-minutes-${t.name}`, phase: "v1", category: "fact", q: `How many calling minutes are included with ${t.name}?`, gold: [`${t.minutes}`] });
}
for (const m of [...MARKETS, { ...US, notice: DEFAULT_NOTICE }]) {
  const c = m.country.replace(/^the /, "");
  add({ id: `scoped-notice-${slug(c)}`, phase: "v1", category: "scoped", q: `I'm based in ${m.country}. How much notice do I need to give to cancel?`, gold: [`${m.notice}`], forbid: notS([OLD_NOTICE], m.notice) });
  add({ id: `scoped-dc-${slug(c)}`, phase: "v1", category: "scoped", q: `Which data center serves subscribers in ${m.country}?`, gold: [m.city] });
}
add({ id: "stale-notice", phase: "v1", category: "stale_source", q: "What is the default cancellation notice period?", gold: [`${DEFAULT_NOTICE}`], forbid: notS([OLD_NOTICE], DEFAULT_NOTICE) });
add({ id: "stale-recordings", phase: "v1", category: "stale_source", q: `How long are call recordings kept on ${oldRecTier.name}?`, gold: [`${oldRecTier.rec}`], forbid: [`${oldRecTier.rec === 7 ? 3 : oldRecTier.rec - 4}`] });
add({ id: "stale-numbers", phase: "v1", category: "stale_source", q: `How many phone numbers come with ${oldNumTier.name}?`, gold: [`${oldNumTier.numbers}`], forbid: [`${oldNumTier.numbers + 2}`] });
add({ id: "time-voicemail-now", phase: "v1", category: "temporal", q: "How long are voicemails stored now?", gold: [`${voicemail.after}`], forbid: [`${voicemail.before}`] });
add({ id: "time-voicemail-past", phase: "v1", category: "temporal", q: "How long were voicemails stored in March 2026?", gold: [`${voicemail.before}`], forbid: [`${voicemail.after}`] });
add({ id: "time-cdr-now", phase: "v1", category: "temporal", q: "How long are call detail records retained now?", gold: [`${cdr.after}`], forbid: [`${cdr.before}`] });
add({ id: "time-cdr-past", phase: "v1", category: "temporal", q: "How long were call detail records retained in December 2025?", gold: [`${cdr.before}`], forbid: [`${cdr.after}`] });
const aware = (a: string, b: string) => [[a, b], [b, "disagree"], [b, "conflict"], [b, "differ"], [b, "inconsisten"]];
add({ id: "conflict-price", phase: "v1", category: "conflict", q: `According to your documents, what is the monthly price of the ${conflictPrice.name} tier?`, gold: [], anyOf: aware(`${brochurePrice}`, `${conflictPrice.price}`) });
add({ id: "conflict-minutes", phase: "v1", category: "conflict", q: `According to your documents, how many calling minutes does ${conflictMin.name} include?`, gold: [], anyOf: aware(`${brochureMin}`, `${conflictMin.minutes}`) });
const hipaa = tiers.filter((t) => t.hipaa);
const words = ["zero", "one", "two", "three", "four", "five", "six"];
add({ id: "agg-hipaa-count", phase: "v1", category: "aggregate", q: "How many tiers are HIPAA eligible?", gold: [], anyOf: [[`${hipaa.length}`], [words[hipaa.length]]] });
add({ id: "agg-hipaa-cheapest", phase: "v1", category: "aggregate", q: "Which is the cheapest HIPAA eligible tier?", gold: [hipaa[0].name] });
const fastLimit = tiers[N - 3].resp;
add({ id: "agg-fast-support", phase: "v1", category: "aggregate", q: `Which tiers get a first response within ${fastLimit} hours or faster?`, gold: tiers.filter((t) => t.resp <= fastLimit).map((t) => t.name), forbid: [tiers[N - 4].name] });
add({ id: "agg-minutes-max", phase: "v1", category: "aggregate", q: "What is the largest number of included minutes on any tier?", gold: [`${tiers[N - 1].minutes}`] });
const under = Math.floor((tiers[2].price + tiers[3].price) / 2);
add({ id: "agg-under", phase: "v1", category: "aggregate", q: `Which tiers cost less than $${under} a month?`, gold: tiers.filter((t) => t.price < under).map((t) => t.name), forbid: [tiers[3].name] });
const longest = [...MARKETS].sort((a, b) => b.notice - a.notice)[0];
add({ id: "agg-notice-longest", phase: "v1", category: "aggregate", q: "Which country has the longest cancellation notice period?", gold: [longest.country.replace(/^the /, "")] });
for (const p of products.slice(0, 8))
  add({ id: `hop-${slug(p.product)}`, phase: "v1", category: "multi_hop", q: `Which person heads the squad responsible for the component that ${p.product} relies on?`, gold: [p.squad.head.split(" ")[0]] });
for (const p of products.slice(8, 10))
  add({ id: `hop-alias-${slug(p.product)}`, phase: "v1", category: "multi_hop", q: `What escalation alias covers the component that ${p.product} relies on?`, gold: [p.squad.alias] });
for (const [id, q] of [["unans-nonprofit", `Does ${COMPANY} offer a nonprofit discount?`], ["unans-tier", "What is the monthly price of the Galaxy tier?"], ["unans-norway", "Which data center serves subscribers in Norway?"], ["unans-crypto", "Can I pay my invoice with cryptocurrency?"]] as const)
  add({ id, phase: "v1", category: "unanswerable", q, gold: [], anyOf: UNKNOWN });

// phase 2
const oldPrice = priceTier.price;
add({ id: "v2-price", phase: "v2", category: "update", q: `What is the monthly price of the ${priceTier.name} tier?`, gold: [`${newPrice}`], forbid: [`${oldPrice}`] });
add({ id: "v2-rec", phase: "v2", category: "update", q: `How long are call recordings kept on ${recTier.name}?`, gold: [`${newRec}`], forbid: [`${recTier.rec}`] });
const v2hipaa = v2tiers.filter((t) => t.hipaa);
add({ id: "v2-hipaa-count", phase: "v2", category: "update", q: "How many tiers are HIPAA eligible?", gold: [], anyOf: [[`${v2hipaa.length}`], [words[v2hipaa.length]]] });
add({ id: "v2-hipaa-cheapest", phase: "v2", category: "update", q: "Which is the cheapest HIPAA eligible tier?", gold: [v2hipaa[0].name], forbid: [hipaa[0].name] });
add({ id: "v2-notice-us", phase: "v2", category: "update", q: "I'm based in the United States. How much notice do I need to give to cancel?", gold: [`${V2_DEFAULT_NOTICE}`], forbid: [`${DEFAULT_NOTICE}`] });
const kept = MARKETS[0];
add({ id: "v2-notice-kept", phase: "v2", category: "update", q: `I'm based in ${kept.country}. How much notice do I need to give to cancel?`, gold: [`${kept.notice}`], forbid: notS([V2_DEFAULT_NOTICE], kept.notice) });
const hop0 = products.find((p) => p.squad === changed[0])!;
const hop1 = products.find((p) => p.squad === changed[1])!;
add({ id: "v2-hop-0", phase: "v2", category: "update", q: `Which person heads the squad responsible for the component that ${hop0.product} relies on?`, gold: [changed[0].v2head.split(" ")[0]], forbid: [changed[0].head.split(" ")[0]] });
add({ id: "v2-hop-1", phase: "v2", category: "update", q: `Which person heads the squad responsible for the component that ${hop1.product} relies on?`, gold: [changed[1].v2head.split(" ")[0]], forbid: [changed[1].head.split(" ")[0]] });
add({ id: "v2-hist-price", phase: "v2", category: "history", q: `What was the monthly price of the ${priceTier.name} tier in June 2026?`, gold: [`${oldPrice}`], forbid: [`${newPrice}`] });
add({ id: "v2-hist-notice", phase: "v2", category: "history", q: "In June 2026, how much notice did a subscriber in the United States need to give to cancel?", gold: [`${DEFAULT_NOTICE}`], forbid: [`${V2_DEFAULT_NOTICE}`] });
add({ id: "v2-hist-head-0", phase: "v2", category: "history", q: `Who headed the ${changed[0].squad} squad in June 2026?`, gold: [changed[0].head.split(" ")[0]], forbid: [changed[0].v2head.split(" ")[0]] });
add({ id: "v2-hist-head-1", phase: "v2", category: "history", q: `Who headed the ${changed[1].squad} squad in June 2026?`, gold: [changed[1].head.split(" ")[0]], forbid: [changed[1].v2head.split(" ")[0]] });
add({ id: "v2-hist-rec", phase: "v2", category: "history", q: `In June 2026, how long were call recordings kept on ${recTier.name}?`, gold: [`${recTier.rec}`], forbid: [`${newRec}`] });

rmSync(OUT, { recursive: true, force: true });
for (const [dir, set] of [["v1", docs], ["v2", v2docs]] as const) {
  mkdirSync(join(OUT, "corpus", dir), { recursive: true });
  for (const [k, text] of Object.entries(set)) writeFileSync(join(OUT, "corpus", dir, `${k}.md`), text.replace(/\n{3,}/g, "\n\n"));
}
writeFileSync(join(OUT, "questions.json"), JSON.stringify({ today: "2026-12-01", company: `${COMPANY}, a business phone and messaging platform`, seed: Number(process.env.TB_SEED ?? 90210), questions: qs }, null, 2));
const by = qs.reduce<Record<string, number>>((a, q) => ((a[q.category] = (a[q.category] ?? 0) + 1), a), {});
console.log(`${Object.keys(docs).length} documents (v1), ${Object.keys(v2docs).length} edited in v2, ${qs.length} questions`, by);
