import { db } from "./db";
import { createHash } from "node:crypto";

export const SUPPORTED_LANGS = ["en", "zh", "ko", "pt", "ru"] as const;
export type SupportedLang = (typeof SUPPORTED_LANGS)[number];

const MYMEMORY_CODE: Record<SupportedLang, string> = {
  en: "en",
  zh: "zh-CN",
  ko: "ko",
  pt: "pt-BR",
  ru: "ru",
};

export function isSupportedLang(lang: string): lang is SupportedLang {
  return (SUPPORTED_LANGS as readonly string[]).includes(lang);
}

export function detectSourceLang(text: string): SupportedLang {
  if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(text)) return "ko";
  if (/[\u4E00-\u9FFF\u3400-\u4DBF]/.test(text)) return "zh";
  if (/[\u0400-\u04FF]/.test(text)) return "ru";
  if (/[ãõçáéíóúâêôà]/i.test(text) && /\b(para|com|não|uma|como|sobre|mais|você|está)\b/i.test(text)) return "pt";
  return "en";
}

function hashKey(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 32);
}

const GOOGLE_CODE: Record<SupportedLang, string> = {
  en: "en",
  zh: "zh-CN",
  ko: "ko",
  pt: "pt",
  ru: "ru",
};

async function translateViaGoogle(text: string, target: SupportedLang): Promise<string> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(GOOGLE_CODE[target])}&dt=t&q=${encodeURIComponent(text.slice(0, 900))}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; rattleskin/1.0)" },
  });
  if (!res.ok) throw new Error(`Google Translate HTTP ${res.status}`);
  const data = (await res.json()) as any;
  if (Array.isArray(data?.[0])) {
    const joined = data[0].map((seg: any) => (Array.isArray(seg) ? seg[0] : "")).join("").trim();
    if (joined) return joined;
  }
  throw new Error("Google Translate empty response");
}

async function translateText(text: string, source: SupportedLang, target: SupportedLang): Promise<string> {
  try {
    return await translateViaGoogle(text, target);
  } catch {
    return await translateViaMyMemory(text, source, target);
  }
}

async function translateViaMyMemory(text: string, source: SupportedLang, target: SupportedLang): Promise<string> {
  const pair = `${MYMEMORY_CODE[source]}|${MYMEMORY_CODE[target]}`;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${encodeURIComponent(pair)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "rattleskin-hub/0.1 (+https://rattle.skin)" },
  });
  if (!res.ok) throw new Error(`MyMemory HTTP ${res.status}`);
  const data = (await res.json()) as any;
  const translated = data?.responseData?.translatedText;
  if (typeof translated === "string" && translated.trim() && data?.responseStatus === 200) {
    return translated.trim();
  }
  throw new Error(data?.responseDetails || "Translation unavailable");
}

export async function translateBatch(
  texts: string[],
  target: SupportedLang
): Promise<Record<string, { translated: string; source: SupportedLang; changed: boolean }>> {
  const unique = Array.from(new Set(texts.map((t) => String(t || "").trim()).filter(Boolean))).slice(0, 40);
  const out: Record<string, { translated: string; source: SupportedLang; changed: boolean }> = {};

  const getCached = db.query(
    "SELECT translated_text, source_lang FROM translations WHERE text_hash = ? AND target_lang = ?"
  );
  const saveCache = db.prepare(`
    INSERT OR REPLACE INTO translations (text_hash, source_lang, target_lang, source_text, translated_text, created_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
  `);

  const toFetch: { text: string; hash: string; source: SupportedLang }[] = [];

  for (const text of unique) {
    const source = detectSourceLang(text);
    if (source === target) {
      out[text] = { translated: text, source, changed: false };
      continue;
    }
    const hash = hashKey(text);
    const cached = getCached.get(hash, target) as { translated_text: string; source_lang: string } | null;
    if (cached) {
      out[text] = {
        translated: cached.translated_text,
        source: (cached.source_lang as SupportedLang) || source,
        changed: cached.translated_text !== text,
      };
    } else {
      toFetch.push({ text, hash, source });
    }
  }

  // Translate uncached items with bounded concurrency (4 at a time)
  const concurrency = 4;
  for (let i = 0; i < toFetch.length; i += concurrency) {
    const chunk = toFetch.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async ({ text, hash, source }) => {
        try {
          const translated = await translateText(text, source, target);
          saveCache.run(hash, source, target, text, translated);
          out[text] = { translated, source, changed: translated !== text };
        } catch {
          out[text] = { translated: text, source, changed: false };
        }
      })
    );
  }

  return out;
}
