import { NextResponse } from "next/server";
import { GoogleGenAI, type Part } from "@google/genai";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { encodeGeminiAudioToMp3 } from "@/lib/pcm-to-mp3";

export const maxDuration = 60;

export type TtsErrorCode =
  | "NO_API_KEY"
  | "INVALID_API_KEY"
  | "TTS_RATE_LIMITED_RPM"
  | "TTS_QUOTA_EXCEEDED"
  | "TTS_FAILED";

const GEMINI_VOICES = new Set([
  "Aoede",
  "Kore",
  "Leda",
  "Charon",
  "Puck",
  "Orus",
]);

const EDGE_VOICES = new Set(["tr-TR-EmelNeural", "tr-TR-AhmetNeural"]);

const PRIMARY_GEMINI_TTS_MODELS = [
  "gemini-3.8-flash-lite-tts",
  "gemini-3.8-flash-tts",
] as const;

const RATE_REGEX = /^[+-]\d{1,2}%$/;
const PITCH_REGEX = /^[+-]\d{1,2}Hz$/;
const MAX_SINGLE_TEXT_LENGTH = 4500;
const MAX_BATCH_TURNS = 20;

let serverDailyTtsBlockedUntil = 0;
let ttsRoundRobinCounter = 0;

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

function sanitizeForEdgeTts(input: string): string {
  return input
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, " ")
    .replace(/&/g, " ve ")
    .replace(/[<>]/g, " ")
    .replace(/\n{2,}/g, " ... ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildGeminiStylePrompt(tone?: string, rate?: string): string {
  const parts: string[] = [
    "natural, fluent native Istanbul Turkish pronunciation with zero foreign accent, warm human breathing and natural conversational intonation",
  ];

  if (tone === "warm") {
    parts.push("warm, intimate podcast host tone");
  } else if (tone === "lively") {
    parts.push("upbeat, engaging, lively storytelling energy");
  } else {
    parts.push("calm, clear, balanced studio delivery");
  }

  if (rate === "-10%") {
    parts.push("slightly relaxed, unhurried pace");
  } else if (rate === "+10%") {
    parts.push("slightly brisk, flowing pace");
  } else if (rate === "+25%" || rate === "+40%") {
    parts.push("fast, energetic pace");
  }

  return parts.join(", ");
}

async function discoverGeminiTtsModels(apiKey: string): Promise<string[]> {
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
        return supportsGenerate && name.includes("tts");
      })
      .map((m) => (m.name ?? "").replace(/^models\//, ""))
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 3);
  } catch {
    return [];
  }
}

async function synthesizeEdgeChunk(
  text: string,
  voice: string,
  rate: string,
  pitch: string
): Promise<Buffer> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 15000,
    synthesisTimeoutMs: 45000,
  });

  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text, { rate, pitch });
    const chunks: Buffer[] = [];

    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    const buffer = Buffer.concat(chunks);
    if (buffer.length === 0) {
      throw new Error("Ses akışı boş döndü.");
    }
    return buffer;
  } finally {
    tts.close();
  }
}

async function callGeminiSingleTts(
  ai: GoogleGenAI,
  model: string,
  text: string,
  voiceName: string,
  stylePrompt: string,
  useSpeechMetadata = true
): Promise<Buffer> {
  const part: Part = useSpeechMetadata
    ? {
        text,
        speechMetadata: {
          style: stylePrompt,
        },
      }
    : {
        text,
      };

  try {
    const response = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts: [part] }],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          languageCode: "tr-TR",
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName,
            },
          },
        },
      },
    });

    const audioPart = response.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data
    );
    if (!audioPart?.inlineData?.data) {
      throw new Error("Gemini TTS ses verisi döndürmedi.");
    }

    return encodeGeminiAudioToMp3(
      audioPart.inlineData.data,
      audioPart.inlineData.mimeType
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      useSpeechMetadata &&
      /speechMetadata|speech_metadata|Unknown name/i.test(msg)
    ) {
      return callGeminiSingleTts(ai, model, text, voiceName, stylePrompt, false);
    }
    throw err;
  }
}

async function callGeminiMultiSpeakerTts(
  ai: GoogleGenAI,
  model: string,
  turns: Array<{ speaker: "female" | "male"; text: string }>,
  femaleVoice: string,
  maleVoice: string,
  stylePrompt: string,
  useStructuredParts = true
): Promise<Buffer> {
  const parts: Part[] = useStructuredParts
    ? turns.map((t) => ({
        text: t.text,
        speechMetadata: {
          speaker: t.speaker === "male" ? "HostMale" : "HostFemale",
          style: stylePrompt,
        },
      }))
    : [
        {
          text: turns
            .map(
              (t) =>
                `${t.speaker === "male" ? "HostMale" : "HostFemale"}: ${t.text}`
            )
            .join("\n"),
        },
      ];

  try {
    const response = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts }],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          languageCode: "tr-TR",
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              {
                speaker: "HostFemale",
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: femaleVoice,
                  },
                },
              },
              {
                speaker: "HostMale",
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: maleVoice,
                  },
                },
              },
            ],
          },
        },
      },
    });

    const audioPart = response.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data
    );
    if (!audioPart?.inlineData?.data) {
      throw new Error("Gemini çoklu konuşmacı ses verisi döndürmedi.");
    }

    return encodeGeminiAudioToMp3(
      audioPart.inlineData.data,
      audioPart.inlineData.mimeType
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      useStructuredParts &&
      /speechMetadata|speech_metadata|Unknown name/i.test(msg)
    ) {
      return callGeminiMultiSpeakerTts(
        ai,
        model,
        turns,
        femaleVoice,
        maleVoice,
        stylePrompt,
        false
      );
    }
    throw err;
  }
}

async function runWithGeminiTtsFallback(
  apiKeys: string[],
  isRetryAfterWait: boolean,
  runner: (ai: GoogleGenAI, model: string) => Promise<Buffer>
): Promise<Response> {
  let lastError: unknown = null;
  let sawRateLimit = false;
  let sawExplicitDailyQuota = false;
  let allReturned404 = true;

  // Alternate starting model AND starting API key across requests to double free RPM/RPD capacity!
  const turnTick = ttsRoundRobinCounter++;
  const startModelIdx = turnTick % PRIMARY_GEMINI_TTS_MODELS.length;
  const orderedModels = [
    ...PRIMARY_GEMINI_TTS_MODELS.slice(startModelIdx),
    ...PRIMARY_GEMINI_TTS_MODELS.slice(0, startModelIdx),
  ];

  const startKeyIdx = turnTick % apiKeys.length;
  const orderedKeys = [
    ...apiKeys.slice(startKeyIdx),
    ...apiKeys.slice(0, startKeyIdx),
  ];

  for (const apiKey of orderedKeys) {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: "v1beta" },
    });

    const tryModels = async (
      models: readonly string[]
    ): Promise<Buffer | null> => {
      for (const model of models) {
        try {
          const mp3 = await runner(ai, model);
          serverDailyTtsBlockedUntil = 0;
          allReturned404 = false;
          return mp3;
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          const status = (err as { status?: number })?.status;

          const is404 =
            status === 404 || /404|not found|no longer available/i.test(msg);
          const isRateLimited = isRateLimitError(status, msg);
          const isInvalidKey = /API_KEY_INVALID|API key not valid/i.test(msg);

          if (!is404) {
            allReturned404 = false;
          }
          if (isInvalidKey) {
            throw Object.assign(
              new Error("GEMINI_API_KEY geçersiz görünüyor."),
              { code: "INVALID_API_KEY" as TtsErrorCode }
            );
          }
          if (isRateLimited) {
            sawRateLimit = true;
            if (isDailyQuotaExhausted(msg)) {
              sawExplicitDailyQuota = true;
            }
            continue;
          }
          if (
            is404 ||
            status === 503 ||
            /503|UNAVAILABLE|overloaded/i.test(msg)
          ) {
            continue;
          }
        }
      }
      return null;
    };

    try {
      let mp3Buffer = await tryModels(orderedModels);

      if (!mp3Buffer && allReturned404) {
        const discovered = await discoverGeminiTtsModels(apiKey);
        const fresh = discovered.filter(
          (m) => !(PRIMARY_GEMINI_TTS_MODELS as readonly string[]).includes(m)
        );
        if (fresh.length > 0) {
          mp3Buffer = await tryModels(fresh);
        }
      }

      if (mp3Buffer) {
        return new Response(new Uint8Array(mp3Buffer), {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "Content-Length": String(mp3Buffer.length),
            "Cache-Control": "no-store",
          },
        });
      }
    } catch (err) {
      const typed = err as { code?: TtsErrorCode };
      if (typed?.code === "INVALID_API_KEY" && apiKeys.length === 1) {
        return NextResponse.json(
          {
            code: "INVALID_API_KEY" satisfies TtsErrorCode,
            error: "GEMINI_API_KEY geçersiz görünüyor.",
          },
          { status: 400 }
        );
      }
      lastError = err;
    }
  }

  if (sawRateLimit) {
    // First rate-limit hit without explicit PerDay -> instruct client to pause ~25s for RPM reset and retry!
    if (!sawExplicitDailyQuota && !isRetryAfterWait) {
      return NextResponse.json(
        {
          code: "TTS_RATE_LIMITED_RPM" satisfies TtsErrorCode,
          retryAfterSeconds: 26,
          error:
            "Dakikalık ücretsiz AI ses hız sınırına ulaşıldı; kısa süre beklenip devam edilecek.",
        },
        { status: 429 }
      );
    }

    // Still rate-limited even after waiting -> daily free quota exhausted, switch to unlimited voices
    const blockedUntil = Date.now() + 4 * 60 * 60 * 1000;
    serverDailyTtsBlockedUntil = blockedUntil;

    return NextResponse.json(
      {
        code: "TTS_QUOTA_EXCEEDED" satisfies TtsErrorCode,
        isDailyQuota: true,
        blockedUntil,
        error:
          "Günlük ücretsiz Gemini AI ses kotası doldu; sınırsız standart Türkçe seslere geçildi.",
      },
      { status: 429 }
    );
  }

  const message =
    lastError instanceof Error
      ? lastError.message
      : "Gemini ses üretimi sırasında hata oluştu.";
  return NextResponse.json(
    { code: "TTS_FAILED" satisfies TtsErrorCode, error: message },
    { status: 500 }
  );
}

export async function GET() {
  const apiKeys = getApiKeys();
  if (apiKeys.length === 0) {
    return NextResponse.json(
      {
        geminiVoicesAvailable: false,
        code: "NO_API_KEY" satisfies TtsErrorCode,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (Date.now() < serverDailyTtsBlockedUntil) {
    return NextResponse.json(
      {
        geminiVoicesAvailable: false,
        code: "TTS_QUOTA_EXCEEDED" satisfies TtsErrorCode,
        blockedUntil: serverDailyTtsBlockedUntil,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { geminiVoicesAvailable: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      text?: unknown;
      voice?: unknown;
      turns?: unknown;
      femaleVoice?: unknown;
      maleVoice?: unknown;
      rate?: unknown;
      pitch?: unknown;
      tone?: unknown;
      isRetryAfterWait?: unknown;
    };

    const rate =
      typeof body.rate === "string" && RATE_REGEX.test(body.rate)
        ? body.rate
        : "+0%";
    const pitch =
      typeof body.pitch === "string" && PITCH_REGEX.test(body.pitch)
        ? body.pitch
        : "-3Hz";
    const tone =
      body.tone === "warm" || body.tone === "natural" || body.tone === "lively"
        ? body.tone
        : "warm";
    const isRetryAfterWait = body.isRetryAfterWait === true;

    // 1. Multi-speaker Gemini TTS batch request (up to 20 turns per call!)
    if (Array.isArray(body.turns) && body.turns.length > 0) {
      const apiKeys = getApiKeys();
      if (apiKeys.length === 0) {
        return NextResponse.json(
          {
            code: "NO_API_KEY" satisfies TtsErrorCode,
            error: "GEMINI_API_KEY tanımlı değil.",
          },
          { status: 503 }
        );
      }

      const parsedTurns = (
        body.turns as Array<{ speaker?: unknown; text?: unknown }>
      )
        .slice(0, MAX_BATCH_TURNS)
        .map((t) => ({
          speaker: (t.speaker === "male" ? "male" : "female") as
            | "female"
            | "male",
          text: String(t.text ?? "").trim(),
        }))
        .filter((t) => t.text.length > 0);

      if (parsedTurns.length === 0) {
        return NextResponse.json(
          { error: "Geçerli diyalog satırı bulunamadı." },
          { status: 400 }
        );
      }

      const femaleVoice =
        typeof body.femaleVoice === "string" &&
        GEMINI_VOICES.has(body.femaleVoice)
          ? body.femaleVoice
          : "Aoede";
      const maleVoice =
        typeof body.maleVoice === "string" && GEMINI_VOICES.has(body.maleVoice)
          ? body.maleVoice
          : "Charon";

      const stylePrompt = buildGeminiStylePrompt(tone, rate);

      return await runWithGeminiTtsFallback(
        apiKeys,
        isRetryAfterWait,
        (ai, model) =>
          callGeminiMultiSpeakerTts(
            ai,
            model,
            parsedTurns,
            femaleVoice,
            maleVoice,
            stylePrompt
          )
      );
    }

    // 2. Single-speaker TTS request
    if (typeof body.text !== "string" || !body.text.trim()) {
      return NextResponse.json(
        { error: "Seslendirilecek metin boş olamaz." },
        { status: 400 }
      );
    }

    const requestedVoice =
      typeof body.voice === "string" ? body.voice : "Charon";

    // 2a. Gemini Human Studio Voice
    if (GEMINI_VOICES.has(requestedVoice)) {
      const apiKeys = getApiKeys();
      if (apiKeys.length === 0) {
        return NextResponse.json(
          {
            code: "NO_API_KEY" satisfies TtsErrorCode,
            error: "GEMINI_API_KEY tanımlı değil.",
          },
          { status: 503 }
        );
      }

      const trimmedText = body.text.trim();
      if (trimmedText.length > MAX_SINGLE_TEXT_LENGTH) {
        return NextResponse.json(
          {
            error: `Tek parçada en fazla ${MAX_SINGLE_TEXT_LENGTH} karakter seslendirilebilir.`,
          },
          { status: 400 }
        );
      }

      const stylePrompt = buildGeminiStylePrompt(tone, rate);
      return await runWithGeminiTtsFallback(
        apiKeys,
        isRetryAfterWait,
        (ai, model) =>
          callGeminiSingleTts(
            ai,
            model,
            trimmedText,
            requestedVoice,
            stylePrompt
          )
      );
    }

    // 2b. Unlimited Edge TTS Fallback (Emel / Ahmet)
    const edgeVoice = EDGE_VOICES.has(requestedVoice)
      ? requestedVoice
      : "tr-TR-EmelNeural";
    const cleanText = sanitizeForEdgeTts(body.text);
    if (!cleanText) {
      return NextResponse.json(
        { error: "Geçerli seslendirilebilir metin bulunamadı." },
        { status: 400 }
      );
    }

    let audioBuffer: Buffer | null = null;
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        audioBuffer = await synthesizeEdgeChunk(
          cleanText,
          edgeVoice,
          rate,
          pitch
        );
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }

    if (!audioBuffer || lastError) {
      throw lastError ?? new Error("Ses üretilemedi.");
    }

    return new Response(new Uint8Array(audioBuffer), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": String(audioBuffer.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Seslendirme sırasında beklenmeyen bir hata oluştu.";
    return NextResponse.json(
      { code: "TTS_FAILED" satisfies TtsErrorCode, error: message },
      { status: 500 }
    );
  }
}
