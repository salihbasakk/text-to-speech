import { NextResponse } from "next/server";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

export const maxDuration = 60;

const ALLOWED_VOICES = new Set([
  "en-US-BrianMultilingualNeural",
  "en-US-AvaMultilingualNeural",
  "de-DE-FlorianMultilingualNeural",
  "de-DE-SeraphinaMultilingualNeural",
  "en-US-EmmaMultilingualNeural",
  "tr-TR-EmelNeural",
  "tr-TR-AhmetNeural",
]);

const RATE_REGEX = /^[+-]\d{1,2}%$/;
const PITCH_REGEX = /^[+-]\d{1,2}Hz$/;
const MAX_CHUNK_LENGTH = 4000;

function sanitizeForTts(input: string): string {
  return input
    // Remove invisible control chars except newlines and tabs
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, " ")
    // Replace XML-breaking characters with safe equivalents
    .replace(/&/g, " ve ")
    .replace(/[<>]/g, " ")
    // Preserve paragraph breathing feel by turning double newlines into sentence pauses
    .replace(/\n{2,}/g, " ... ")
    .replace(/\s+/g, " ")
    .trim();
}

async function synthesizeChunk(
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
    const isMultilingual = voice.includes("Multilingual");
    await tts.setMetadata(
      voice,
      OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
      isMultilingual ? { voiceLocale: "tr-TR" } : undefined
    );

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

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      text?: unknown;
      voice?: unknown;
      rate?: unknown;
      pitch?: unknown;
    };

    if (typeof body.text !== "string" || !body.text.trim()) {
      return NextResponse.json(
        { error: "Seslendirilecek metin boş olamaz." },
        { status: 400 }
      );
    }

    const cleanText = sanitizeForTts(body.text);
    if (!cleanText) {
      return NextResponse.json(
        { error: "Geçerli seslendirilebilir metin bulunamadı." },
        { status: 400 }
      );
    }

    if (cleanText.length > MAX_CHUNK_LENGTH) {
      return NextResponse.json(
        {
          error: `Tek parçada en fazla ${MAX_CHUNK_LENGTH} karakter seslendirilebilir.`,
        },
        { status: 400 }
      );
    }

    const voice =
      typeof body.voice === "string" && ALLOWED_VOICES.has(body.voice)
        ? body.voice
        : "en-US-BrianMultilingualNeural";

    const rate =
      typeof body.rate === "string" && RATE_REGEX.test(body.rate)
        ? body.rate
        : "+0%";

    const pitch =
      typeof body.pitch === "string" && PITCH_REGEX.test(body.pitch)
        ? body.pitch
        : "-2Hz";

    let audioBuffer: Buffer | null = null;
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        audioBuffer = await synthesizeChunk(cleanText, voice, rate, pitch);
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
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
