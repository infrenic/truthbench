/*
  Deterministic scoring of an answer against gold. Pure.
  - gold: every item must appear (numbers matched as whole numbers: "14" does not match "140")
  - anyOf: at least one group fully present (alternative phrasings)
  - forbid: a forbidden value (the stale or wrong one) appearing BEFORE the gold value makes the answer wrong;
    mentioning it afterwards ("now 45, it was 39") is allowed
*/
export type Gold = { gold: string[]; anyOf?: string[][]; forbid?: string[] };

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[    ]/g, " ")
    .replace(/[‐-―−]/g, "-")
    .replace(/(\d),(\d{3})/g, "$1$2");

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function firstIndex(text: string, item: string): number {
  const t = norm(text);
  const i = norm(item);
  const re = /^\d+(\.\d+)?$/.test(i) ? new RegExp(`(?<![\\d.])${esc(i)}(?![\\d]|\\.\\d)`) : new RegExp(esc(i));
  const m = re.exec(t);
  return m ? m.index : -1;
}

export function score(answer: string, g: Gold): { correct: boolean; reason: string } {
  const goldPos = g.gold.map((x) => firstIndex(answer, x));
  if (goldPos.some((p) => p < 0)) return { correct: false, reason: `missing ${g.gold.filter((_, i) => goldPos[i] < 0).join(", ")}` };
  if (g.anyOf?.length && !g.anyOf.some((grp) => grp.every((x) => firstIndex(answer, x) >= 0))) return { correct: false, reason: "no accepted phrasing" };
  const firstGold = goldPos.length ? Math.min(...goldPos) : Infinity;
  for (const f of g.forbid ?? []) {
    const p = firstIndex(answer, f);
    if (p >= 0 && p < firstGold) return { correct: false, reason: `stale/wrong value ${f} first` };
  }
  return { correct: true, reason: "ok" };
}
