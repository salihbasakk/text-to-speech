import { NextResponse } from "next/server";

export const maxDuration = 60;

const ALLOWED_SOURCE_LANGS = new Set(["auto", "en", "tr", "de", "fr", "es"]);
const ALLOWED_TARGET_LANGS = new Set(["tr", "en", "de", "fr", "es"]);
const MAX_CHUNK_LENGTH = 5000;

async function translateWithGoogle(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<string> {
  const params = new URLSearchParams({
    client: "gtx",
    sl: sourceLang,
    tl: targetLang,
    dt: "t",
    q: text,
  });

  const response = await fetch(
    "https://translate.googleapis.com/translate_a/single",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      },
      body: params.toString(),
    }
  );

  if (!response.ok) {
    throw new Error(`Çeviri servisi hata döndürdü (HTTP ${response.status}).`);
  }

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error("Çeviri yanıtı beklenmeyen formatta.");
  }

  return (data[0] as unknown[])
    .map((segment) =>
      Array.isArray(segment) && typeof segment[0] === "string" ? segment[0] : ""
    )
    .join("");
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      text?: unknown;
      sourceLang?: unknown;
      targetLang?: unknown;
    };

    if (typeof body.text !== "string" || !body.text.trim()) {
      return NextResponse.json(
        { error: "Çevrilecek metin boş olamaz." },
        { status: 400 }
      );
    }

    const text = body.text.trim();
    if (text.length > MAX_CHUNK_LENGTH) {
      return NextResponse.json(
        {
          error: `Tek seferde en fazla ${MAX_CHUNK_LENGTH} karakter çevrilebilir.`,
        },
        { status: 400 }
      );
    }

    const sourceLang =
      typeof body.sourceLang === "string" &&
      ALLOWED_SOURCE_LANGS.has(body.sourceLang)
        ? body.sourceLang
        : "auto";

    const targetLang =
      typeof body.targetLang === "string" &&
      ALLOWED_TARGET_LANGS.has(body.targetLang)
        ? body.targetLang
        : "tr";

    let translatedText = "";
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        translatedText = await translateWithGoogle(text, sourceLang, targetLang);
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }

    if (lastError) {
      throw lastError;
    }

    return NextResponse.json(
      { translatedText },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Çeviri sırasında beklenmeyen bir hata oluştu.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
