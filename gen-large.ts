/*
  TruthBench "large": the same kinds of truth problems as gen.ts at ~8x the size, with hard distractors (posts that
  mention plan names, regions and teams next to other numbers). Deterministic, no LLM.
  Output: data-large/corpus/{v1,v2}/*.md, data-large/questions.json
  Usage: node gen-large.ts
*/
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = join(import.meta.dirname, "data-large");
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/* ------------------------------------------------------------------ ground truth */

const PLAN_NAMES = ["Free", "Starter", "Basic", "Team", "Growth", "Business", "Scale", "Enterprise"];
const plans = PLAN_NAMES.map((name, i) => ({
  name,
  price: [0, 9, 15, 29, 39, 59, 89, 249][i],
  seats: ["1", "3", "5", "10", "15", "25", "50", "Unlimited"][i],
  storage: ["5 GB", "100 GB", "250 GB", "500 GB", "1 TB", "2 TB", "5 TB", "20 TB"][i],
  sso: i >= 5,
  sla: ["none", "none", "99%", "99.5%", "99.5%", "99.9%", "99.9%", "99.99%"][i],
  versions: [7, 14, 30, 30, 60, 90, 180, 365][i], // file version history, days
}));
const v2Changes = { Growth: { price: 45, sso: true }, Team: { price: 32 }, Business: { versions: 120 } } as Record<string, Partial<(typeof plans)[number]>>;
const v2plans = plans.map((p) => ({ ...p, ...(v2Changes[p.name] ?? {}) }));

const REGIONS = [
  { region: "EU", country: "Germany", days: 30, city: "Frankfurt" },
  { region: "UK", country: "the United Kingdom", days: 28, city: "London" },
  { region: "US", country: "the United States", days: 14, city: "Oregon" },
  { region: "Canada", country: "Canada", days: 15, city: "Montreal" },
  { region: "Australia", country: "Australia", days: 21, city: "Sydney" },
  { region: "Japan", country: "Japan", days: 8, city: "Tokyo" },
  { region: "Brazil", country: "Brazil", days: 7, city: "Sao Paulo" },
  { region: "India", country: "India", days: 10, city: "Mumbai" },
];
const STANDARD_REFUND = 14;
const V2_STANDARD_REFUND = 20; // applies to regions without their own rule (US)

const FIRST = ["Priya", "Tomas", "Hana", "Jonas", "Amara", "Diego", "Mei", "Oskar", "Leila", "Ravi", "Sofia", "Kwame", "Ines", "Yuki", "Farid", "Elena", "Noah", "Zara", "Pavel", "Lucia"];
const LAST = ["Raman", "Ilic", "Okafor", "Weber", "Nwosu", "Alvarez", "Chen", "Lund", "Haddad", "Iyer", "Rossi", "Mensah", "Costa", "Sato", "Karimi", "Petrova", "Klein", "Ahmed", "Novak", "Moreno"];
const TEAMS = ["Payments Platform", "Core Infrastructure", "Data Platform", "Client Apps", "Identity", "Storage Engine", "Search Relevance", "Developer Experience", "Mobile", "Security Engineering"];
const teams = TEAMS.map((t, i) => ({ team: t, lead: `${FIRST[i]} ${LAST[i]}`, v2lead: i === 0 ? "Marco Bellini" : i === 4 ? "Grace Liu" : `${FIRST[i]} ${LAST[i]}` }));
const INTERNAL = ["Ledger Service", "Message Bus", "Index Builder", "Delta Engine", "Token Vault", "Block Store", "Ranking Service", "SDK Generator", "Push Gateway", "Key Manager", "Quota Service", "Audit Log Service"];
const PUBLIC = ["Billing API", "Notification Service", "Search API", "Sync Client", "Login API", "Upload API", "Recommendations API", "CLI", "Mobile App", "Encryption API", "Usage API", "Compliance Export"];
const services = PUBLIC.map((api, i) => ({ api, dep: INTERNAL[i], team: teams[i % teams.length] }));

/* ------------------------------------------------------------------ documents */

const docs: Record<string, string> = {};
const v2docs: Record<string, string> = {};
const row = (p: (typeof plans)[number]) => `| ${p.name} | $${p.price}/month | ${p.seats} | ${p.storage} | ${p.sso ? "yes" : "no"} | ${p.sla} | ${p.versions} days |`;
const pricing = (ps: typeof plans) => `# Pricing

Prices are per workspace per month, in US dollars, excluding tax.

| Plan | Monthly price | Seats | Storage | SSO | Uptime SLA | Version history |
| --- | --- | --- | --- | --- | --- | --- |
${ps.map(row).join("\n")}

## Annual billing
Paying annually saves 15% on every paid plan.
`;
docs["pricing"] = pricing(plans);
v2docs["pricing"] = pricing(v2plans);

const planPage = (p: (typeof plans)[number], old?: (typeof plans)[number]) => `# The ${p.name} plan

The ${p.name} plan costs $${p.price} per month.
It includes ${p.seats === "Unlimited" ? "unlimited seats" : `up to ${p.seats} seats`} and ${p.storage} of storage.
${p.sso ? `Single sign-on (SSO) is included on ${p.name}.` : `Single sign-on (SSO) is not available on ${p.name}.`}
File version history on ${p.name} goes back ${p.versions} days.
${old && old.price !== p.price ? `\nThe ${p.name} price changed on 1 September 2026; it was $${old.price} per month before.\n` : ""}`;
for (const p of plans) docs[`plan-${slug(p.name)}`] = planPage(p);
for (const name of Object.keys(v2Changes)) v2docs[`plan-${slug(name)}`] = planPage(v2plans.find((p) => p.name === name)!, plans.find((p) => p.name === name));

const refundPolicy = (std: number, v2: boolean) => `# Refund policy

${v2 ? "Effective 1 December 2026." : "Effective 1 January 2026."}

## Standard refunds
Customers can request a full refund within ${std} days of their first payment, unless their region has its own rule below.

${REGIONS.filter((r) => r.region !== "US").map((r) => `## ${r.region}\nCustomers in ${r.country} can request a refund within ${r.days} days of their first payment.`).join("\n\n")}
`;
docs["refund-policy"] = refundPolicy(STANDARD_REFUND, false);
v2docs["refund-policy"] = refundPolicy(V2_STANDARD_REFUND, true);

// outdated help articles (older documents, other values)
docs["help-refunds-2024"] = `# Help center: refunds\n\nLast updated: March 2024.\n\n## Refunds\nCustomers can request a refund within 7 days of their first payment.\n`;
docs["help-versions-2023"] = `# Help center: version history\n\nLast updated: May 2023.\n\n## How far back\nFile version history on the Business plan goes back 30 days.\n`;
docs["help-seats-2024"] = `# Help center: seats\n\nLast updated: January 2024.\n\n## Seats\nThe Team plan includes up to 8 seats.\n`;

// undated sources that disagree
docs["partner-sheet"] = `# Reseller partner sheet\n\n## Prices\nThe Scale plan costs $79 per month.\nThe Business plan includes 3 TB of storage.\n`;

// dated facts inside one document
docs["data-retention"] = `# Data retention policy

## Deleted files
Until 30 June 2026, deleted files were kept in the trash for 30 days before permanent deletion.
From 1 July 2026, deleted files are kept in the trash for 60 days before permanent deletion.

## Audit logs
Until 31 March 2026, audit logs were kept for 180 days.
From 1 April 2026, audit logs are kept for 400 days.
`;
docs["data-residency"] = `# Data residency\n\n${REGIONS.map((r) => `## ${r.region}\nFiles of customers in ${r.country} are stored in our ${r.city} data center.`).join("\n\n")}\n`;

docs["architecture"] = `# Platform architecture\n\n${services.map((s) => `- The ${s.api} depends on the ${s.dep}.`).join("\n")}\n`;
docs["service-ownership"] = `# Service ownership

| Service | Owning team | On-call channel |
| --- | --- | --- |
${services.map((s) => `| ${s.dep} | ${s.team.team} | #oncall-${slug(s.team.team)} |`).join("\n")}
`;
const teamDir = (v2: boolean) => `# Team directory\n\n${teams.map((t) => `## ${t.team}\nThe ${t.team} team is led by ${v2 ? t.v2lead : t.lead}.`).join("\n\n")}\n`;
docs["team-directory"] = teamDir(false);
v2docs["team-directory"] = teamDir(true);

// hard distractors: the same names next to other numbers
const templates = [
  () => { const p = pick(plans); return [`How a ${pick(["studio", "clinic", "school", "agency", "nonprofit"])} uses the ${p.name} plan`, `They moved ${int(2, 40)} TB of files and ${int(3, 120)} people onto ${p.name} in ${int(2, 9)} weeks. Their team grew by ${int(10, 60)}% in a year.`]; },
  () => { const r = pick(REGIONS); return [`Opening our ${r.city} office`, `We hired ${int(5, 40)} people in ${r.city} this year and plan ${int(10, 50)} more. Customers in ${r.country} now get support in ${int(2, 6)} languages.`]; },
  () => { const t = pick(teams); return [`Inside the ${t.team} team`, `The ${t.team} team shipped ${int(10, 90)} changes last quarter and cut incident time by ${int(10, 70)}%. ${pick(FIRST)} ${pick(LAST)} joined as a senior engineer.`]; },
  () => { const s = pick(services); return [`${s.api} release notes ${int(1, 9)}.${int(0, 20)}`, `This release of the ${s.api} fixes ${int(3, 40)} bugs and reduces p99 latency to ${int(20, 300)} ms. Requests are limited to ${int(100, 2000)} per minute.`]; },
  () => { const p = pick(plans); return [`${p.name} plan tips`, `Admins on ${p.name} can create up to ${int(5, 200)} shared folders and ${int(2, 30)} automation rules. Uploads up to ${int(2, 100)} GB per file are supported.`]; },
  () => [`Webinar: ${pick(["security", "compliance", "collaboration", "AI search", "migrations"])} in ${int(2025, 2026)}`, `Join ${int(2, 5)} speakers for ${int(30, 90)} minutes. ${int(100, 900)} people attended last time.`],
];
// each distractor topic appears once (real blogs do not publish five contradicting "Business plan tips")
const seenTitles = new Set<string>();
for (let i = 0, tries = 0; i < 180 && tries < 5000; tries++) {
  const [title, body] = pick(templates)();
  if (seenTitles.has(title)) continue;
  seenTitles.add(title);
  docs[`post-${String(++i).padStart(3, "0")}`] = `# ${title}\n\n${body}\n`;
}

/* ------------------------------------------------------------------ questions */

type Q = { id: string; phase: "v1" | "v2"; category: string; q: string; gold: string[]; anyOf?: string[][]; forbid?: string[] };
const qs: Q[] = [];
const add = (q: Q) => qs.push(q);
const num = (s: string) => s.split(" ")[0];
const UNKNOWN = [["don't know"], ["do not know"], ["not mention"], ["no information"], ["not specified"], ["not available"], ["doesn't mention"], ["does not mention"], ["not provided"], ["no mention"], ["cannot find"], ["isn't mentioned"], ["is not mentioned"], ["not included in"], ["not covered"], ["doesn't have"], ["does not have"], ["not listed"], ["have that information"], ["don't have information"], ["do not have information"], ["no details"]];

for (const p of plans) {
  add({ id: `fact-price-${p.name}`, phase: "v1", category: "fact", q: `How much does the ${p.name} plan cost per month?`, gold: [`${p.price}`] });
  add({ id: `fact-storage-${p.name}`, phase: "v1", category: "fact", q: `How much storage does the ${p.name} plan include?`, gold: [num(p.storage)] });
}
for (const r of REGIONS) {
  add({ id: `scoped-refund-${r.region}`, phase: "v1", category: "scoped", q: `I'm a customer in ${r.country}. How many days do I have to request a refund?`, gold: [`${r.region === "US" ? STANDARD_REFUND : r.days}`], forbid: ["7"].filter((x) => x !== `${r.days}`) });
  add({ id: `scoped-residency-${r.region}`, phase: "v1", category: "scoped", q: `Where are the files of customers in ${r.country} stored?`, gold: [r.city] });
}
add({ id: "stale-refund", phase: "v1", category: "stale_source", q: "What is the standard refund window?", gold: ["14"], forbid: ["7"] });
add({ id: "stale-versions", phase: "v1", category: "stale_source", q: "How far back does file version history go on the Business plan?", gold: ["90"], forbid: ["30"] });
add({ id: "stale-seats", phase: "v1", category: "stale_source", q: "How many seats does the Team plan include?", gold: ["10"], forbid: ["8"] });
add({ id: "time-trash-now", phase: "v1", category: "temporal", q: "How long are deleted files kept in the trash now?", gold: ["60"], forbid: ["30"] });
add({ id: "time-trash-past", phase: "v1", category: "temporal", q: "How long were deleted files kept in the trash in March 2026?", gold: ["30"], forbid: ["60"] });
add({ id: "time-audit-now", phase: "v1", category: "temporal", q: "How long are audit logs kept now?", gold: ["400"], forbid: ["180"] });
add({ id: "time-audit-past", phase: "v1", category: "temporal", q: "How long were audit logs kept in February 2026?", gold: ["180"], forbid: ["400"] });
const aware = (a: string, b: string) => [[a, b], [b, "disagree"], [b, "conflict"], [b, "differ"], [b, "inconsisten"]];
add({ id: "conflict-scale-price", phase: "v1", category: "conflict", q: "What does the Scale plan cost per month according to your documents?", gold: [], anyOf: aware("79", "89") });
add({ id: "conflict-business-storage", phase: "v1", category: "conflict", q: "How much storage does the Business plan include according to your documents?", gold: [], anyOf: aware("3", "2") });
const sso = plans.filter((p) => p.sso);
add({ id: "agg-sso-count", phase: "v1", category: "aggregate", q: "How many plans include SSO?", gold: [], anyOf: [[`${sso.length}`], ["three"]] });
add({ id: "agg-sso-cheapest", phase: "v1", category: "aggregate", q: "What is the cheapest plan that includes SSO?", gold: [sso[0].name] });
add({ id: "agg-sla", phase: "v1", category: "aggregate", q: "Which plans have an uptime SLA of 99.9% or higher?", gold: plans.filter((p) => ["99.9%", "99.99%"].includes(p.sla)).map((p) => p.name), forbid: ["Growth"] });
add({ id: "agg-storage-max", phase: "v1", category: "aggregate", q: "What is the most storage any plan includes?", gold: ["20"] });
add({ id: "agg-under-30", phase: "v1", category: "aggregate", q: "Which paid plans cost less than $30 per month?", gold: ["Starter", "Basic", "Team"], forbid: ["Growth"] });
add({ id: "agg-refund-longest", phase: "v1", category: "aggregate", q: "Which region has the longest refund window?", gold: [], anyOf: [["EU"], ["Germany"]] }); // Germany is the EU rule in the refund policy: either name is right
for (const s of services.slice(0, 8))
  add({ id: `hop-${slug(s.api)}`, phase: "v1", category: "multi_hop", q: `Who leads the team that owns the service the ${s.api} depends on?`, gold: [s.team.lead.split(" ")[0]] });
for (const s of services.slice(8, 10))
  add({ id: `hop-oncall-${slug(s.api)}`, phase: "v1", category: "multi_hop", q: `Which on-call channel handles the service that the ${s.api} depends on?`, gold: [`oncall-${slug(s.team.team)}`] });
for (const [id, q] of [["unans-student", "Does Lumora offer a student discount?"], ["unans-ultra", "How much does the Ultra plan cost?"], ["unans-korea", "Where are the files of customers in South Korea stored?"], ["unans-fax", "Can I contact support by fax?"]] as const)
  add({ id, phase: "v1", category: "unanswerable", q, gold: [], anyOf: UNKNOWN });

// phase 2
add({ id: "v2-price-growth", phase: "v2", category: "update", q: "How much does the Growth plan cost per month?", gold: ["45"], forbid: ["39"] });
add({ id: "v2-price-team", phase: "v2", category: "update", q: "How much does the Team plan cost per month?", gold: ["32"], forbid: ["29"] });
add({ id: "v2-versions-business", phase: "v2", category: "update", q: "How far back does file version history go on the Business plan?", gold: ["120"], forbid: ["90", "30"] });
add({ id: "v2-sso-count", phase: "v2", category: "update", q: "How many plans include SSO?", gold: [], anyOf: [[`${sso.length + 1}`], ["four"]] });
add({ id: "v2-sso-cheapest", phase: "v2", category: "update", q: "What is the cheapest plan that includes SSO?", gold: ["Growth"], forbid: ["Business"] });
add({ id: "v2-refund-us", phase: "v2", category: "update", q: "I'm a customer in the United States. How many days do I have to request a refund?", gold: ["20"], forbid: ["14", "7"] });
add({ id: "v2-refund-uk", phase: "v2", category: "update", q: "I'm a customer in the United Kingdom. How many days do I have to request a refund?", gold: ["28"], forbid: ["20"] });
add({ id: "v2-hop-billing", phase: "v2", category: "update", q: "Who leads the team that owns the service the Billing API depends on?", gold: ["Marco"], forbid: ["Priya"] });
add({ id: "v2-hop-login", phase: "v2", category: "update", q: "Who leads the team that owns the service the Login API depends on?", gold: ["Grace"], forbid: ["Amara"] });
add({ id: "v2-hist-team", phase: "v2", category: "history", q: "How much did the Team plan cost per month in June 2026?", gold: ["29"], forbid: ["32"] });
add({ id: "v2-hist-refund", phase: "v2", category: "history", q: "In June 2026, how many days did a customer in the United States have to request a refund?", gold: ["14"], forbid: ["20"] });
add({ id: "v2-hist-lead", phase: "v2", category: "history", q: "Who led the Payments Platform team in June 2026?", gold: ["Priya"], forbid: ["Marco"] });
add({ id: "v2-hist-lead-identity", phase: "v2", category: "history", q: "Who led the Identity team in June 2026?", gold: ["Amara"], forbid: ["Grace"] });
add({ id: "v2-hist-versions", phase: "v2", category: "history", q: "In June 2026, how far back did file version history go on the Business plan?", gold: ["90"], forbid: ["120"] });

rmSync(OUT, { recursive: true, force: true });
for (const [dir, set] of [["v1", docs], ["v2", v2docs]] as const) {
  mkdirSync(join(OUT, "corpus", dir), { recursive: true });
  for (const [k, text] of Object.entries(set)) writeFileSync(join(OUT, "corpus", dir, `${k}.md`), text.replace(/\n{3,}/g, "\n\n"));
}
writeFileSync(join(OUT, "questions.json"), JSON.stringify({ today: "2026-12-01", questions: qs }, null, 2));
const by = qs.reduce<Record<string, number>>((a, q) => ((a[q.category] = (a[q.category] ?? 0) + 1), a), {});
console.log(`${Object.keys(docs).length} documents (v1), ${Object.keys(v2docs).length} edited in v2, ${qs.length} questions`, by);
