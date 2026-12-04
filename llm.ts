/*
  NVIDIA API (OpenAI-compatible) chat client with retry: 408/409/425/429/5xx and network errors are retried with
  exponential backoff + jitter (honoring Retry-After), up to NVIDIA_RETRIES attempts; a concurrency limit keeps
  the free tier's rate limit from being hammered. The key comes from NVIDIA_API_KEY or ~/.nvidia_key.
*/
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const BASE = process.env.NVIDIA_BASE_URL ?? "https://integrate.api.nvidia.com/v1";
export const MODEL = process.env.TB_MODEL ?? "nvidia/nemotron-3.5-lightning-30b-a3b";
// Read lazily so that re-scoring saved answers (TB_RESCORE=1) works without a key.
const keyFile = join(homedir(), ".nvidia_key");
const key = () => {
  const k = process.env.NVIDIA_API_KEY ?? (existsSync(keyFile) ? readFileSync(keyFile, "utf8").trim() : "");
  if (!k) throw new Error("set NVIDIA_API_KEY (or put the key in ~/.nvidia_key)");
  return k;
};
const ATTEMPTS = Number(process.env.NVIDIA_RETRIES ?? 8);
const CONCURRENCY = Number(process.env.NVIDIA_CONCURRENCY ?? 4);
const RETRY = new Set([408, 409, 425, 429, 500, 502, 503, 504, 520, 522, 524, 529]);

export const stats = { calls: 0, retries: 0, tokensIn: 0, tokensOut: 0 };

let active = 0;
const queue: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= CONCURRENCY) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Msg = { role: "system" | "user" | "assistant"; content: string };

export async function chat(messages: Msg[], o: { maxTokens?: number; temperature?: number; model?: string } = {}): Promise<string> {
  return slot(async () => {
    let last: unknown = null;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt) stats.retries++;
      try {
        const res = await fetch(`${BASE}/chat/completions`, {
          method: "POST",
          headers: { authorization: `Bearer ${key()}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: o.model ?? MODEL,
            messages,
            temperature: o.temperature ?? 0,
            max_tokens: o.maxTokens ?? 600,
            chat_template_kwargs: { enable_thinking: false, thinking: false },
          }),
          signal: AbortSignal.timeout(120_000),
        });
        if (res.ok) {
          const j = (await res.json()) as { choices: { message: { content: string | null } }[]; usage?: { prompt_tokens: number; completion_tokens: number } };
          stats.calls++;
          stats.tokensIn += j.usage?.prompt_tokens ?? 0;
          stats.tokensOut += j.usage?.completion_tokens ?? 0;
          return (j.choices[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
        }
        const body = await res.text().catch(() => "");
        if (!RETRY.has(res.status)) throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
        const ra = Number(res.headers.get("retry-after"));
        last = new Error(`HTTP ${res.status}`);
        await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : Math.min(60_000, 2000 * 2 ** attempt) * (0.5 + Math.random()));
      } catch (e) {
        if (e instanceof Error && /^HTTP 4\d\d/.test(e.message) && !/HTTP (408|409|425|429)/.test(e.message)) throw e;
        last = e;
        await sleep(Math.min(60_000, 2000 * 2 ** attempt) * (0.5 + Math.random()));
      }
    }
    throw new Error(`NVIDIA call failed after ${ATTEMPTS} attempts: ${last instanceof Error ? last.message : String(last)}`);
  });
}
