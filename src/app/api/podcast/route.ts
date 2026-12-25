import { NextResponse } from "next/server";
import { AUDIO_LANGUAGES, type AudioLang } from "@/lib/i18n";

export const maxDuration = 60;

export type PodcastLength = "short" | "standard" | "detailed";

export interface PodcastTurn {
  speaker: "female" | "male";
  text: string;
}

export interface PodcastScriptResponse {
  episodeTitle: string;
  turns: PodcastTurn[];
}

export type PodcastErrorCode =
  | "NO_API_KEY"
  | "INVALID_API_KEY"
  | "RATE_LIMITED_RPM"
  | "QUOTA_EXCEEDED"
  | "GENERATION_FAILED";

const PRIMARY_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
] as const;

const ALLOWED_LANGS = new Set<AudioLang>(["tr", "en", "de", "fr", "es"]);
const MAX_SOURCE_CHARS = 45_000;

let serverDailyQuotaBlockedUntil = 0;
let requestCounter = 0;

function getApiKeys(): string[] {
  const raw = process.env.GEMINI_API_KEY ?? "";
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

function isRateLimitError(status?: number, text?: string): boolean {
  if (status === 429) return true;
  return /429|rate.?limit|RESOURCE_EXHAUSTED|quota|too many requests|set up billing/i.test(
    text ?? ""
  );
}

function isDailyQuotaExhausted(text?: string): boolean {
  return /PerDay|GenerateRequestsPerDay|daily/i.test(text ?? "");
}

function getTurnTargetInstruction(
  length: PodcastLength,
  partIndex: number,
  totalParts: number
): string {
  if (length === "short") {
    return "Produce 12 to 14 dialogue turns total (~3-4 minutes of engaging conversation covering the core insights).";
  }
  if (length === "standard") {
    return "Produce 20 to 26 dialogue turns total (~7-9 minutes covering all main points, key details, and concrete examples).";
  }
  if (totalParts > 1) {
    return `This is part ${partIndex + 1} of a ${totalParts}-part deep-dive episode. Produce 18 to 22 dialogue turns thoroughly unpacking every important detail in this section.`;
  }
  return "Produce 28 to 32 dialogue turns thoroughly exploring all key concepts, examples, and takeaways.";
}

function getPartFlowInstruction(partIndex: number, totalParts: number): string {
  if (totalParts <= 1) {
    return "Open with a warm, natural podcast intro, explore the topic smoothly, and finish with a memorable sign-off.";
  }
  if (partIndex === 0) {
    return "This is PART 1: Welcome listeners warmly, introduce the topic, dive deep into this section, and DO NOT say goodbye at the end (the conversation continues seamlessly into the next part).";
  }
  if (partIndex < totalParts - 1) {
    return "This is a MIDDLE PART: Do NOT re-introduce the show; continue naturally mid-conversation and do NOT say goodbye at the end.";
  }
  return "This is the FINAL PART: Continue seamlessly without re-introducing, discuss this final section, synthesize the overall takeaway, and close with a warm podcast sign-off.";
}

function buildSystemPrompt(
  targetLang: AudioLang,
  femaleName: string,
  maleName: string,
  length: PodcastLength,
  partIndex: number,
  totalParts: number
): string {
  const langCfg = AUDIO_LANGUAGES[targetLang] ?? AUDIO_LANGUAGES.tr;

  return `You are the executive producer of a top-rated NotebookLM-style conversational knowledge podcast.
Your task: Transform the user's source material (regardless of what language the source is written in) into a deeply engaging, natural two-host podcast dialogue in **${langCfg.nativeLabel} (${langCfg.locale})**.

HOSTS:
- "female" (${femaleName}): Curious, frames the big picture, asks sharp questions, connects ideas to relatable everyday analogies, and guides the flow.
- "male" (${maleName}): Unpacks the underlying mechanics, surprising data points, cause-and-effect relationships, and practical takeaways in a warm, clear style.

STRICT RULES:
1. TARGET LANGUAGE (${langCfg.nativeLabel}): ${langCfg.podcastLanguageInstruction} Both "episodeTitle" and every single "text" turn MUST be written 100% in ${langCfg.nativeLabel}.
2. TTS-READY CLEAN SCRIPT: Your output goes directly into a neural speech synthesizer:
   - NEVER include stage directions, brackets, or sound notes like "(laughs)", "[music]", "*sighs*".
   - NEVER use markdown (**bold**, *italic*, #, bullet lists) or emojis.
   - Avoid fake written laughter like "Hahaha". Express enthusiasm or surprise using natural spoken phrases in ${langCfg.nativeLabel}.
3. CONVERSATIONAL RHYTHM: Alternate speakers naturally. Keep each turn between 2 and 5 sentences so nobody monologues. Only address each other by name (${femaleName}, ${maleName}) 2 or 3 times across the entire episode so it feels authentic.
4. CONTENT FIDELITY: Faithfully convey the key facts, numbers, arguments, and examples from the source text without inventing facts, while translating dry academic jargon into clear spoken language.
5. LENGTH: ${getTurnTargetInstruction(length, partIndex, totalParts)}
6. EPISODE FLOW: ${getPartFlowInstruction(partIndex, totalParts)}`;
}

async function discoverAvailableFlashModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models",
      {
        method: "GET",
        headers: { "x-goog-api-key": apiKey },
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!res.ok) return [];

    const data = (await res.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };

    return (data.models ?? [])
      .filter((m) => {
        const name = (m.name ?? "").toLowerCase();
        const supportsGenerate =
          m.supportedGenerationMethods?.includes("generateContent") ?? false;
        return (
          supportsGenerate &&
          name.includes("flash") &&
          !name.includes("tts") &&
          !name.includes("image") &&
          !name.includes("audio") &&
          !name.includes("embedding")
        );
      })
      .map((m) => (m.name ?? "").replace(/^models\//, ""))
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 3);
  } catch {
    return [];
  }
}

async function callGeminiModel(
  model: string,
  apiKey: string,
  systemPrompt: string,
  sourceText: string,
  targetLang: AudioLang,
  includeThinkingLevel = true
): Promise<PodcastScriptResponse> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const langCfg = AUDIO_LANGUAGES[targetLang] ?? AUDIO_LANGUAGES.tr;

  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        episodeTitle: {
          type: "STRING",
          description: `Short, catchy podcast episode title in ${langCfg.nativeLabel}`,
        },
        turns: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              speaker: {
                type: "STRING",
                enum: ["female", "male"],
              },
              text: {
                type: "STRING",
                description: `Pure spoken ${langCfg.nativeLabel} dialogue line (no markdown, no stage directions)`,
              },
            },
            required: ["speaker", "text"],
          },
        },
      },
      required: ["episodeTitle", "turns"],
    },
  };

  if (includeThinkingLevel) {
    generationConfig.thinkingConfig = {
      thinkingLevel: "MINIMAL",
    };
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    signal: AbortSignal.timeout(52_000),
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Convert the following source content into a two-host ${langCfg.nativeLabel} podcast dialogue:\n\n---\n${sourceText}\n---`,
            },
          ],
        },
      ],
      generationConfig,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    const status = response.status;

    if (status === 400 && errText.includes("API_KEY_INVALID")) {
      throw Object.assign(
        new Error(
          "GEMINI_API_KEY geçersiz görünüyor. Lütfen anahtarı kontrol edin."
        ),
        { status: 400, code: "INVALID_API_KEY" as PodcastErrorCode }
      );
    }

    if (status === 400 && includeThinkingLevel && /thinking/i.test(errText)) {
      return callGeminiModel(
        model,
        apiKey,
        systemPrompt,
        sourceText,
        targetLang,
        false
      );
    }

    throw Object.assign(
      new Error(`Gemini API (HTTP ${status}): ${errText.slice(0, 220)}`),
      { status, rawBody: errText }
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string; thought?: boolean }>;
      };
    }>;
  };

  const rawJson = data.candidates?.[0]?.content?.parts
    ?.filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!rawJson) {
    throw new Error("Empty podcast script returned by AI.");
  }

  const parsed = JSON.parse(rawJson) as PodcastScriptResponse;
  if (!Array.isArray(parsed.turns) || parsed.turns.length === 0) {
    throw new Error("Podcast dialogue turns could not be generated.");
  }

  const cleanedTurns: PodcastTurn[] = parsed.turns
    .map((t) => ({
      speaker: (t.speaker === "male" ? "male" : "female") as "female" | "male",
      text: String(t.text ?? "")
        .replace(/\*+/g, "")
        .replace(/\([^)]*(güler|laugh|sigh)[^)]*\)/gi, "")
        .replace(/\[[^\]]*\]/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    }))
    .filter((t) => t.text.length > 1);

  if (cleanedTurns.length === 0) {
    throw new Error("No valid dialogue lines produced.");
  }

  return {
    episodeTitle: String(parsed.episodeTitle || "Podcast").trim(),
    turns: cleanedTurns,
  };
}

export async function GET() {
  const keys = getApiKeys();
  if (keys.length === 0) {
    return NextResponse.json(
      {
        available: false,
        code: "NO_API_KEY" satisfies PodcastErrorCode,
        reason: "GEMINI_API_KEY not configured",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (Date.now() < serverDailyQuotaBlockedUntil) {
    return NextResponse.json(
      {
        available: false,
        code: "QUOTA_EXCEEDED" satisfies PodcastErrorCode,
        blockedUntil: serverDailyQuotaBlockedUntil,
        reason: "Daily free quota exhausted",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { available: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      text?: unknown;
      targetLang?: unknown;
      femaleName?: unknown;
      maleName?: unknown;
      length?: unknown;
      partIndex?: unknown;
      totalParts?: unknown;
      isRetryAfterWait?: unknown;
    };

    const apiKeys = getApiKeys();
    if (apiKeys.length === 0) {
      return NextResponse.json(
        {
          code: "NO_API_KEY" satisfies PodcastErrorCode,
          error: "GEMINI_API_KEY not set on server.",
        },
        { status: 503 }
      );
    }

    if (typeof body.text !== "string" || !body.text.trim()) {
      return NextResponse.json(
        { error: "Source text cannot be empty." },
        { status: 400 }
      );
    }

    const trimmedInput = body.text.trim();
    if (trimmedInput.length > MAX_SOURCE_CHARS) {
      return NextResponse.json(
        {
          error: `Maximum ${MAX_SOURCE_CHARS.toLocaleString()} characters (~25 pages) per chapter. Please generate chapter by chapter.`,
        },
        { status: 400 }
      );
    }

    const targetLang: AudioLang =
      typeof body.targetLang === "string" &&
      ALLOWED_LANGS.has(body.targetLang as AudioLang)
        ? (body.targetLang as AudioLang)
        : "tr";

    const langCfg = AUDIO_LANGUAGES[targetLang];

    const femaleName =
      typeof body.femaleName === "string" && body.femaleName.trim()
        ? body.femaleName.trim().slice(0, 24)
        : langCfg.geminiPersonaNames.Aoede;

    const maleName =
      typeof body.maleName === "string" && body.maleName.trim()
        ? body.maleName.trim().slice(0, 24)
        : langCfg.geminiPersonaNames.Charon;

    const length: PodcastLength =
      body.length === "short" ||
      body.length === "standard" ||
      body.length === "detailed"
        ? body.length
        : "standard";

    const totalParts =
      typeof body.totalParts === "number" &&
      Number.isInteger(body.totalParts) &&
      body.totalParts >= 1 &&
      body.totalParts <= 4
        ? body.totalParts
        : 1;

    const partIndex =
      typeof body.partIndex === "number" &&
      Number.isInteger(body.partIndex) &&
      body.partIndex >= 0 &&
      body.partIndex < totalParts
        ? body.partIndex
        : 0;

    const isRetryAfterWait = body.isRetryAfterWait === true;

    const systemPrompt = buildSystemPrompt(
      targetLang,
      femaleName,
      maleName,
      length,
      partIndex,
      totalParts
    );

    let lastError: unknown = null;
    let sawRateLimit = false;
    let sawExplicitDailyQuota = false;
    let allReturned404 = true;

    const startKeyOffset = requestCounter++ % apiKeys.length;
    const rotatedKeys = [
      ...apiKeys.slice(startKeyOffset),
      ...apiKeys.slice(0, startKeyOffset),
    ];

    for (const apiKey of rotatedKeys) {
      const tryModelList = async (
        models: readonly string[]
      ): Promise<PodcastScriptResponse | null> => {
        for (const model of models) {
          try {
            const result = await callGeminiModel(
              model,
              apiKey,
              systemPrompt,
              trimmedInput,
              targetLang
            );
            serverDailyQuotaBlockedUntil = 0;
            allReturned404 = false;
            return result;
          } catch (err) {
            lastError = err;
            const typedErr = err as {
              status?: number;
              code?: PodcastErrorCode;
              rawBody?: string;
            };
            const combinedMsg = `${err instanceof Error ? err.message : ""} ${typedErr?.rawBody ?? ""}`;

            if (typedErr?.status !== 404) {
              allReturned404 = false;
            }
            if (typedErr?.code === "INVALID_API_KEY") {
              throw err;
            }
            if (isRateLimitError(typedErr?.status, combinedMsg)) {
              sawRateLimit = true;
              if (isDailyQuotaExhausted(combinedMsg)) {
                sawExplicitDailyQuota = true;
              }
              continue;
            }
            if (
              typedErr?.status === 404 ||
              typedErr?.status === 503 ||
              typedErr?.status === undefined
            ) {
              continue;
            }
          }
        }
        return null;
      };

      try {
        let result = await tryModelList(PRIMARY_GEMINI_MODELS);

        if (!result && allReturned404) {
          const discovered = await discoverAvailableFlashModels(apiKey);
          const freshModels = discovered.filter(
            (m) => !(PRIMARY_GEMINI_MODELS as readonly string[]).includes(m)
          );
          if (freshModels.length > 0) {
            result = await tryModelList(freshModels);
          }
        }

        if (result) {
          return NextResponse.json(result, {
            headers: { "Cache-Control": "no-store" },
          });
        }
      } catch (err) {
        const typedErr = err as { code?: PodcastErrorCode };
        if (typedErr?.code === "INVALID_API_KEY" && apiKeys.length === 1) {
          return NextResponse.json(
            {
              code: "INVALID_API_KEY" satisfies PodcastErrorCode,
              error:
                err instanceof Error ? err.message : "Invalid GEMINI_API_KEY.",
            },
            { status: 400 }
          );
        }
        lastError = err;
      }
    }

    if (sawRateLimit) {
      if (!sawExplicitDailyQuota && !isRetryAfterWait) {
        return NextResponse.json(
          {
            code: "RATE_LIMITED_RPM" satisfies PodcastErrorCode,
            retryAfterSeconds: 26,
            error: "Per-minute free rate limit reached; retrying automatically.",
          },
          { status: 429 }
        );
      }

      const blockedUntil = Date.now() + 4 * 60 * 60 * 1000;
      serverDailyQuotaBlockedUntil = blockedUntil;

      return NextResponse.json(
        {
          code: "QUOTA_EXCEEDED" satisfies PodcastErrorCode,
          isDailyQuota: true,
          blockedUntil,
          error:
            "Daily free Gemini podcast quota reached. Switched to Unlimited Verbatim mode.",
        },
        { status: 429 }
      );
    }

    throw lastError ?? new Error("Podcast script could not be generated.");
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unexpected error while generating podcast.";
    return NextResponse.json(
      {
        code: "GENERATION_FAILED" satisfies PodcastErrorCode,
        error: message,
      },
      { status: 500 }
    );
  }
}
