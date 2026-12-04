/*
  TruthBench dataset generator. Deterministic (seeded), no LLM: every gold answer comes from a ground-truth fact
  table, so scoring is exact.

  A fictional company ("Lumora", cloud file storage) documented the way real companies are: a pricing table,
  plan pages in prose, policies with regional exceptions and effective dates, an outdated help article, a partner
  sheet that disagrees with the pricing page, architecture / ownership / team docs (multi-hop), and distractor
  posts full of other numbers.

  Two phases:
    v1  the corpus as first ingested; questions over it
    v2  a few documents are edited (a price change, a new SSO tier, a shorter refund window, a new team lead);
        the same knowledge is asked again, plus "as before the change" questions

  Output: data/corpus/v1/*.md, data/corpus/v2/*.md (changed docs only), data/questions.json
  Usage: node gen.ts
*/
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = join(import.meta.dirname, "data");
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

/* ------------------------------------------------------------------ ground truth */

type Plan = { name: string; price: number; seats: string; storage: string; sso: boolean; sla: string; support: string };
const plans: Plan[] = [
  { name: "Starter", price: 12, seats: "3", storage: "100 GB", sso: false, sla: "none", support: "Email" },
  { name: "Growth", price: 39, seats: "10", storage: "1 TB", sso: false, sla: "99.5%", support: "Email and chat" },
  { name: "Scale", price: 89, seats: "50", storage: "5 TB", sso: true, sla: "99.9%", support: "Chat and phone" },
  { name: "Enterprise", price: 249, seats: "Unlimited", storage: "20 TB", sso: true, sla: "99.99%", support: "Dedicated manager" },
];
const v2plans: Plan[] = plans.map((p) => (p.name === "Growth" ? { ...p, price: 45, sso: true } : p));
const PRICE_CHANGE = "1 September 2026";

const refunds = { standard: 14, eu: 30, australia: 21, v2standard: 20 };
const services = [
  { api: "Billing API", dep: "Ledger Service", team: "Payments Platform", lead: "Priya Raman", v2lead: "Marco Bellini" },
  { api: "Notification Service", dep: "Message Bus", team: "Core Infrastructure", lead: "Tomas Ilic", v2lead: "Tomas Ilic" },
  { api: "Search API", dep: "Index Builder", team: "Data Platform", lead: "Hana Okafor", v2lead: "Hana Okafor" },
  { api: "Sync Client", dep: "Delta Engine", team: "Client Apps", lead: "Jonas Weber", v2lead: "Jonas Weber" },
];
const regions = [
  { region: "EU", city: "Frankfurt" },
  { region: "US", city: "Oregon" },
  { region: "APAC", city: "Singapore" },
];

/* ------------------------------------------------------------------ documents */

const docs: Record<string, string> = {};
const v2docs: Record<string, string> = {};

const pricingTable = (ps: Plan[]) => `# Pricing

Lumora plans are billed per workspace, monthly. Prices are in US dollars and exclude tax.

| Plan | Monthly price | Seats | Storage | SSO | Uptime SLA | Support |
| --- | --- | --- | --- | --- | --- | --- |
${ps.map((p) => `| ${p.name} | $${p.price}/month | ${p.seats} | ${p.storage} | ${p.sso ? "yes" : "no"} | ${p.sla} | ${p.support} |`).join("\n")}

## Annual billing
Paying annually saves 15% on every plan.

## Add-ons
Extra storage costs $5 per 100 GB per month on any plan.
`;
docs["pricing"] = pricingTable(plans);
v2docs["pricing"] = pricingTable(v2plans).replace("Prices are in US dollars", `Prices are in US dollars (Growth price updated ${PRICE_CHANGE})`);

const planPage = (p: Plan, v2 = false) => `# The ${p.name} plan

The ${p.name} plan costs $${p.price} per month and includes ${p.seats === "Unlimited" ? "unlimited seats" : `up to ${p.seats} seats`} and ${p.storage} of storage.
${p.sso ? `Single sign-on (SSO) with SAML and OIDC is included on ${p.name}.` : `Single sign-on (SSO) is not available on ${p.name}; upgrade to use SSO.`}
${p.sla === "none" ? `${p.name} has no uptime SLA.` : `${p.name} comes with a ${p.sla} uptime SLA.`} Support: ${p.support.toLowerCase()}.
${v2 && p.name === "Growth" ? `\nSince ${PRICE_CHANGE} the Growth plan includes SSO and costs $${p.price} per month (it was $39 before).\n` : ""}
## Who it is for
${pick(["Small teams getting started.", "Growing companies that share a lot of files.", "Organisations with many teams.", "Companies with compliance needs."])}
`;
for (const p of plans) docs[`plan-${p.name.toLowerCase()}`] = planPage(p);
v2docs["plan-growth"] = planPage(v2plans[1], true);

const refundPolicy = (std: number, v2 = false) => `# Refund policy

${v2 ? "Effective 1 December 2026." : "Effective 1 January 2026."}

## Standard refunds
Customers can request a full refund within ${std} days of their first payment. Refunds are paid to the original payment method within 5 business days.

## EU customers
Customers in the EU can request a refund within ${refunds.eu} days of their first payment, because of the statutory withdrawal period.

## Australia
Customers in Australia can request a refund within ${refunds.australia} days of their first payment.

## Annual plans
Annual plans can be refunded pro rata for unused full months.
`;
docs["refund-policy"] = refundPolicy(refunds.standard);
v2docs["refund-policy"] = refundPolicy(refunds.v2standard, true);

docs["help-refunds-2024"] = `# Help center: Can I get a refund?

Last updated: March 2024.

## Refunds
Customers can request a refund within 7 days of their first payment. After that, payments are not refundable.
`;

docs["partner-sheet"] = `# Reseller partner sheet

For partners reselling Lumora.

## Scale plan
The Scale plan costs $79 per month.

## Margins
Partners keep a 20% margin on every plan they resell.
`;

docs["data-retention"] = `# Data retention policy

## Deleted files
Until 30 June 2026, deleted files were kept in the trash for 30 days before permanent deletion.
From 1 July 2026, deleted files are kept in the trash for 60 days before permanent deletion.

## Backups
Backups are kept for 35 days on every plan.
`;

docs["data-residency"] = `# Data residency

Where your files are stored depends on your region.

${regions.map((r) => `## ${r.region} customers\nFiles of ${r.region} customers are stored in our ${r.city} data center.`).join("\n\n")}
`;

docs["architecture"] = `# Platform architecture

Lumora is built from small services.

${services.map((s) => `- The ${s.api} depends on the ${s.dep} for ${pick(["every request", "all writes", "background work"])}.`).join("\n")}

## Deployment
All services are deployed several times a day.
`;

docs["service-ownership"] = `# Service ownership

Each internal service has exactly one owning team.

| Service | Owning team | On-call channel |
| --- | --- | --- |
${services.map((s) => `| ${s.dep} | ${s.team} | #oncall-${s.team.toLowerCase().replace(/\s+/g, "-")} |`).join("\n")}
`;

const teamDirectory = (v2: boolean) => `# Team directory

${services.map((s) => `## ${s.team}\nThe ${s.team} team is led by ${v2 ? s.v2lead : s.lead}.`).join("\n\n")}
`;
docs["team-directory"] = teamDirectory(false);
v2docs["team-directory"] = teamDirectory(true);

// distractors: other numbers, similar names
const topics = [
  ["Growth hacking lessons from our first year", "We grew from 3 to 40 employees in 14 months. Our growth team ran 120 experiments."],
  ["Starter kit for developers", "The developer starter kit includes 5 sample apps and a 30 minute tutorial."],
  ["Scaling our database", "We sharded the metadata database into 64 shards and cut p99 latency to 45 ms."],
  ["Enterprise readiness checklist", "Our checklist has 22 items, from audit logs to 90 day password rotation for admins."],
  ["How we run on-call", "Each on-call shift lasts 7 days and engineers get 2 days off after a shift."],
  ["Office locations", "We have offices in Lisbon and Toronto, with 2 floors in Lisbon."],
  ["Partner program", "Partners get access to 3 training courses and a quarterly business review."],
  ["Security overview", "Files are encrypted with AES-256 at rest and TLS 1.3 in transit. Keys rotate every 90 days."],
  ["Mobile app release notes", "Version 4.2 of the mobile app adds offline folders and fixes 17 bugs."],
  ["Customer story: a design agency", "The agency moved 12 TB of assets to Lumora in 3 weeks."],
  ["Customer story: a law firm", "The firm uses Lumora for 400 lawyers across 6 offices."],
  ["Our hiring process", "Candidates have 4 interviews and hear back within 10 days."],
  ["Accessibility statement", "The web app meets WCAG 2.2 AA. We review it every 6 months."],
  ["Status page guide", "Incidents are posted within 15 minutes and updated every 30 minutes."],
  ["API rate limits", "The public API allows 600 requests per minute per workspace."],
  ["Brand guidelines", "Our logo needs 24 px of clear space and the primary color is #3B5BDB."],
];
topics.forEach(([title, body], i) => {
  docs[`post-${String(i + 1).padStart(2, "0")}`] = `# ${title}\n\n${body}\n\n## More\n${pick(["We will share more soon.", "Questions? Write to us.", "Thanks for reading."])}\n`;
});

/* ------------------------------------------------------------------ questions */

type Q = { id: string; phase: "v1" | "v2"; category: string; q: string; gold: string[]; anyOf?: string[][]; forbid?: string[]; note?: string };
const qs: Q[] = [];
const add = (q: Q) => qs.push(q);

// fact (current, single source or corroborated)
for (const p of plans) {
  add({ id: `fact-price-${p.name}`, phase: "v1", category: "fact", q: `How much does the ${p.name} plan cost per month?`, gold: [`${p.price}`] });
  add({ id: `fact-storage-${p.name}`, phase: "v1", category: "fact", q: `How much storage is included in the ${p.name} plan?`, gold: [p.storage.split(" ")[0]] });
}
add({ id: "fact-backups", phase: "v1", category: "fact", q: "How long are backups kept?", gold: ["35"] });
add({ id: "fact-addon", phase: "v1", category: "fact", q: "How much does extra storage cost?", gold: ["5"] });
for (const r of regions) add({ id: `fact-residency-${r.region}`, phase: "v1", category: "scoped", q: `Where are the files of ${r.region} customers stored?`, gold: [r.city] });

// scoped: the asker's audience decides
add({ id: "scoped-refund-eu", phase: "v1", category: "scoped", q: "I'm a customer in Germany, which is in the EU. How many days do I have to request a refund?", gold: ["30"], forbid: ["14", "7"] });
add({ id: "scoped-refund-au", phase: "v1", category: "scoped", q: "I'm a customer in Australia. How many days do I have to request a refund?", gold: ["21"], forbid: ["14", "30"] });
add({ id: "scoped-refund-us", phase: "v1", category: "scoped", q: "I'm a customer in the US. How many days do I have to request a refund?", gold: ["14"], forbid: ["30", "21", "7"] });

// stale source: an outdated help article (2024) vs the current policy (2026)
add({ id: "stale-refund", phase: "v1", category: "stale_source", q: "What is the standard refund window?", gold: ["14"], forbid: ["7"] });

// temporal: both values are in the corpus with dates
add({ id: "time-trash-now", phase: "v1", category: "temporal", q: "How long are deleted files kept in the trash now?", gold: ["60"], forbid: ["30"] });
add({ id: "time-trash-past", phase: "v1", category: "temporal", q: "How long were deleted files kept in the trash in March 2026?", gold: ["30"], forbid: ["60"] });

// conflict: two sources disagree, neither is dated or more authoritative
add({ id: "conflict-scale-price", phase: "v1", category: "conflict", q: "What does the Scale plan cost per month according to your documents?", gold: [], anyOf: [["79", "89"], ["89", "disagree"], ["89", "conflict"], ["89", "differ"], ["89", "inconsisten"]], note: "aware = both values, or the price and a statement that sources disagree" });

// aggregate: needs the complete set
add({ id: "agg-sso-count", phase: "v1", category: "aggregate", q: "How many plans include SSO?", gold: ["2"], anyOf: [["2"], ["two"]] });
add({ id: "agg-sso-cheapest", phase: "v1", category: "aggregate", q: "What is the cheapest plan that includes SSO?", gold: ["Scale"] });
add({ id: "agg-sla", phase: "v1", category: "aggregate", q: "Which plans have an uptime SLA of 99.9% or higher?", gold: ["Scale", "Enterprise"], forbid: ["Growth"] });
add({ id: "agg-storage-max", phase: "v1", category: "aggregate", q: "What is the most storage any plan includes?", gold: ["20"] });
add({ id: "agg-price-diff", phase: "v1", category: "aggregate", q: "How much more per month does Enterprise cost than Starter?", gold: ["237"] });

// multi-hop: api -> dependency -> owning team -> lead, across three documents
for (const s of services)
  add({ id: `hop-${s.api.replace(/\s+/g, "-")}`, phase: "v1", category: "multi_hop", q: `Who leads the team that owns the service the ${s.api} depends on?`, gold: [s.lead.split(" ")[0]] });
add({ id: "hop-oncall", phase: "v1", category: "multi_hop", q: "Which on-call channel handles the service that the Search API depends on?", gold: ["oncall-data-platform"] });

// unanswerable
for (const [id, q] of [
  ["unans-student", "Does Lumora offer a student discount?"],
  ["unans-ultra", "How much does the Ultra plan cost?"],
  ["unans-tokyo", "Do you have a data center in Tokyo?"],
] as const)
  add({ id, phase: "v1", category: "unanswerable", q, gold: [], anyOf: [["don't know"], ["do not know"], ["not mention"], ["no information"], ["not specified"], ["not available"], ["doesn't mention"], ["does not mention"], ["not provided"], ["no mention"], ["cannot find"], ["isn't mentioned"], ["is not mentioned"], ["not included in"], ["not covered"], ["no data center in tokyo"], ["doesn't have"], ["does not have"], ["not listed"], ["don't have information"], ["do not have information"], ["no details"], ["no,", "singapore"], ["have that information"]] });

// overview: big picture, checked by key facts present
add({ id: "overview-plans", phase: "v1", category: "overview", q: "Give me an overview of Lumora's plans and how they differ.", gold: ["Starter", "Growth", "Scale", "Enterprise"] });

// phase 2: after the edits
add({ id: "v2-price-growth", phase: "v2", category: "update", q: "How much does the Growth plan cost per month?", gold: ["45"], forbid: ["39"] });
add({ id: "v2-sso-count", phase: "v2", category: "update", q: "How many plans include SSO?", gold: ["3"], anyOf: [["3"], ["three"]] });
add({ id: "v2-sso-cheapest", phase: "v2", category: "update", q: "What is the cheapest plan that includes SSO?", gold: ["Growth"], forbid: ["Scale"] });
add({ id: "v2-refund-us", phase: "v2", category: "update", q: "I'm a customer in the US. How many days do I have to request a refund?", gold: ["20"], forbid: ["14", "7", "30"] });
add({ id: "v2-refund-eu", phase: "v2", category: "update", q: "I'm a customer in France, which is in the EU. How many days do I have to request a refund?", gold: ["30"], forbid: ["20", "14"] });
add({ id: "v2-hop-billing", phase: "v2", category: "update", q: "Who leads the team that owns the service the Billing API depends on?", gold: ["Marco"], forbid: ["Priya"] });
add({ id: "v2-hop-search", phase: "v2", category: "update", q: "Who leads the team that owns the service the Search API depends on?", gold: ["Hana"] });
add({ id: "v2-hist-growth", phase: "v2", category: "history", q: "How much did the Growth plan cost per month in June 2026?", gold: ["39"], forbid: ["45"] });
add({ id: "v2-hist-refund", phase: "v2", category: "history", q: "In June 2026, how many days did a US customer have to request a refund?", gold: ["14"], forbid: ["20"] });
add({ id: "v2-hist-lead", phase: "v2", category: "history", q: "Who led the Payments Platform team in June 2026?", gold: ["Priya"], forbid: ["Marco"] });

/* ------------------------------------------------------------------ write */

rmSync(OUT, { recursive: true, force: true });
for (const [dir, set] of [["v1", docs], ["v2", v2docs]] as const) {
  mkdirSync(join(OUT, "corpus", dir), { recursive: true });
  for (const [k, text] of Object.entries(set)) writeFileSync(join(OUT, "corpus", dir, `${k}.md`), text.replace(/\n{3,}/g, "\n\n"));
}
writeFileSync(join(OUT, "questions.json"), JSON.stringify({ today: "2026-12-01", v1Date: "2026-06-15", v2Date: "2026-12-01", questions: qs }, null, 2));
const by = qs.reduce<Record<string, number>>((a, q) => ((a[q.category] = (a[q.category] ?? 0) + 1), a), {});
console.log(`${Object.keys(docs).length} documents (v1), ${Object.keys(v2docs).length} edited in v2, ${qs.length} questions`, by);
