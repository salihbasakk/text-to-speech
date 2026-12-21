import { NextResponse } from "next/server";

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
  | "QUOTA_EXCEEDED"
  | "GENERATION_FAILED";

const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite"] as const;
const MAX_SOURCE_CHARS = 180_000;

// In-memory warm-instance cooldown tracker when all models hit 429
let serverQuotaBlockedUntil = 0;

function getTurnTargetInstruction(
  length: PodcastLength,
  partIndex: number,
  totalParts: number
): string {
  if (length === "short") {
    return "Toplam 12 ila 16 konuşma turu (turn) üret. Konunun en çarpıcı özünü yaklaşık 3-4 dakikalık akıcı bir sohbetle anlat.";
  }
  if (length === "standard") {
    return "Toplam 24 ila 32 konuşma turu (turn) üret. Konunun tüm ana başlıklarını, önemli detaylarını ve örneklerini yaklaşık 7-9 dakikalık doyurucu bir sohbetle ele al.";
  }
  if (totalParts > 1) {
    return `Bu bölüm ${totalParts} parçalık detaylı podcastin ${partIndex + 1}. parçasıdır. Bu parça için 22 ila 28 konuşma turu (turn) üret ve sana verilen metin bölümünü hiçbir önemli detayı atlamadan derinlemesine konuş.`;
  }
  return "Toplam 34 ila 42 konuşma turu (turn) üret. Metindeki tüm önemli kavramları, örnekleri ve çıkarımları detaylıca konuş.";
}

function getPartFlowInstruction(partIndex: number, totalParts: number): string {
  if (totalParts <= 1) {
    return "Doğal ve sıcak bir podcast girişiyle başlayın, konuyu akıcı şekilde işleyin ve sonunda kısa, akılda kalıcı bir kapanışla dinleyicilere veda edin.";
  }
  if (partIndex === 0) {
    return "Bu, bölümün İLK kısmıdır: Dinleyicileri sıcak bir şekilde karşılayıp konuyu tanıtın, verilen metni detaylıca konuşun ama sonunda VEDA ETMEYİN (sohbet bir sonraki kısımda kesintisiz devam edecek).";
  }
  if (partIndex < totalParts - 1) {
    return "Bu, bölümün ORTA kısmıdır: Tekrar 'Merhaba/Hoş geldiniz' demeden doğrudan sohbetin akışından devam edin ve sonunda veda etmeyin.";
  }
  return "Bu, bölümün SON kısmıdır: Tekrar 'Hoş geldiniz' demeden doğrudan devam edin, bu son bölümü konuşun ve en sonda tüm bölümün ana fikrini toparlayıp dinleyicilere sıcak bir podcast kapanışıyla veda edin.";
}

function buildSystemPrompt(
  femaleName: string,
  maleName: string,
  length: PodcastLength,
  partIndex: number,
  totalParts: number
): string {
  return `Sen Türkiye'nin en çok dinlenen, NotebookLM (Audio Overview) kalitesinde Türkçe bilgi-sohbet podcastinin baş yapımcısısın.
Görevin: Kullanıcının verdiği kaynak metni (İngilizce veya Türkçe olabilir) iki sunucunun karşılıklı konuştuğu, son derece doğal, akıcı ve bilgilendirici bir TÜRKÇE podcast diyaloğuna dönüştürmektir.

SUNUCULAR:
- "female" (${femaleName}): Meraklı, konuyu çerçeveleyen, yerinde sorular soran, günlük hayattan benzetmeler kuran ve sohbeti yönlendiren sunucu.
- "male" (${maleName}): Konunun derinliklerini, arka plan mantığını, çarpıcı verilerini ve neden-sonuç ilişkilerini samimi ve anlaşılır şekilde açan sunucu.

ÇOK ÖNEMLİ KURALLAR:
1. DİL: Kaynak metin hangi dilde olursa olsun diyalog %100 DOĞAL, AKICI İSTANBUL TÜRKÇESİ olmalıdır. Asla "çeviri kokan" devrik veya kitabi cümleler kurma; iki zeki arkadaş mikrofonda gerçekten sohbet ediyormuş gibi yaz.
2. SESLENDİRME (TTS) UYUMU: Yazdığın metin doğrudan seslendirme motoruna gidecek. Bu yüzden:
   - ASLA parantez içi sahne/duygu notu yazma (Örn: "(güler)", "[müzik]", "*iç çeker*" YASAK).
   - ASLA markdown işareti (**kalın**, *italik*, #, - madde imi) veya emoji kullanma.
   - "Hahaha" gibi yapay gülme efektleri yazma. Bunun yerine "Gerçekten çok ilginç.", "Dur bir saniye, bu kısım çok kritik.", "Kesinlikle öyle!", "Açıkçası bunu ilk okuduğumda ben de şaşırdım." gibi doğal sözlü tepkiler kullan.
   - Sembolleri ve kısaltmaları Türkçe okunuşuna uygun doğal kelimelerle yaz (ör. "%25" yerine "yüzde yirmi beş", "vb." yerine "ve benzeri").
3. DİYALOG RİTMİ: Sunucular sırayla konuşsun. Her bir konuşma turu 2 ila 5 cümle arasında olsun; kimse uzun sıkıcı monolog yapmasın. Birbirlerinin sözünü doğal şekilde tamamlasınlar ve tüm sohbet boyunca birbirlerine yalnızca 2-3 kez doğal biçimde isimleriyle (${femaleName}, ${maleName}) hitap etsinler.
4. İÇERİK SADAKATİ: Kaynak metindeki önemli kavramları, sayıları, argümanları ve örnekleri uydurma eklemeden ama sıkıcı akademik jargonu sadeleştirerek dinleyiciye aktar.
5. UZUNLUK: ${getTurnTargetInstruction(length, partIndex, totalParts)}
6. AKIŞ: ${getPartFlowInstruction(partIndex, totalParts)}`;
}

async function callGeminiModel(
  model: string,
  apiKey: string,
  systemPrompt: string,
  sourceText: string
): Promise<PodcastScriptResponse> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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
              text: `Aşağıdaki kaynak içeriği yukarıdaki kurallara göre iki kişilik Türkçe podcast diyaloğuna dönüştür:\n\n---\n${sourceText}\n---`,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.8,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            episodeTitle: {
              type: "STRING",
              description: "Bölüm için kısa, ilgi çekici Türkçe podcast başlığı",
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
                    description:
                      "Sunucunun söyleyeceği saf Türkçe konuşma metni (markdown veya parantez içi not olmadan)",
                  },
                },
                required: ["speaker", "text"],
              },
            },
          },
          required: ["episodeTitle", "turns"],
        },
        thinkingConfig: {
          thinkingBudget: 0,
        },
      },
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
    throw Object.assign(
      new Error(`Gemini API hatası (HTTP ${status}): ${errText.slice(0, 200)}`),
      { status, rawBody: errText }
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const rawJson = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!rawJson) {
    throw new Error("Yapay zekâdan boş podcast senaryosu döndü.");
  }

  const parsed = JSON.parse(rawJson) as PodcastScriptResponse;
  if (!Array.isArray(parsed.turns) || parsed.turns.length === 0) {
    throw new Error("Podcast diyalog satırları oluşturulamadı.");
  }

  const cleanedTurns: PodcastTurn[] = parsed.turns
    .map((t) => ({
      speaker: (t.speaker === "male" ? "male" : "female") as "female" | "male",
      text: String(t.text ?? "")
        .replace(/\*+/g, "")
        .replace(/\([^)]*güler[^)]*\)/gi, "")
        .replace(/\[[^\]]*\]/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    }))
    .filter((t) => t.text.length > 1);

  if (cleanedTurns.length === 0) {
    throw new Error("Geçerli diyalog satırı üretilemedi.");
  }

  return {
    episodeTitle: String(parsed.episodeTitle || "Podcast Bölümü").trim(),
    turns: cleanedTurns,
  };
}

/**
 * Lightweight availability check so the UI can disable the 2-Host Podcast
 * option immediately if GEMINI_API_KEY is not configured or currently in quota cooldown.
 */
export async function GET() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      {
        available: false,
        code: "NO_API_KEY" satisfies PodcastErrorCode,
        reason: "GEMINI_API_KEY tanımlı değil",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (Date.now() < serverQuotaBlockedUntil) {
    return NextResponse.json(
      {
        available: false,
        code: "QUOTA_EXCEEDED" satisfies PodcastErrorCode,
        blockedUntil: serverQuotaBlockedUntil,
        reason: "Ücretsiz kullanım limiti doldu",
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
      femaleName?: unknown;
      maleName?: unknown;
      length?: unknown;
      partIndex?: unknown;
      totalParts?: unknown;
    };

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        {
          code: "NO_API_KEY" satisfies PodcastErrorCode,
          error:
            "Sunucuda GEMINI_API_KEY tanımlı değil; Podcast modu kapatıldı.",
        },
        { status: 503 }
      );
    }

    if (typeof body.text !== "string" || !body.text.trim()) {
      return NextResponse.json(
        { error: "Podcast oluşturulacak metin boş olamaz." },
        { status: 400 }
      );
    }

    const sourceText = body.text.trim().slice(0, MAX_SOURCE_CHARS);

    const femaleName =
      typeof body.femaleName === "string" && body.femaleName.trim()
        ? body.femaleName.trim().slice(0, 24)
        : "Emel";

    const maleName =
      typeof body.maleName === "string" && body.maleName.trim()
        ? body.maleName.trim().slice(0, 24)
        : "Ahmet";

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

    const systemPrompt = buildSystemPrompt(
      femaleName,
      maleName,
      length,
      partIndex,
      totalParts
    );

    let lastError: unknown = null;
    let sawQuota429 = false;
    let isDailyQuota = false;

    // Try primary model (gemini-2.5-flash), automatically fall back to gemini-2.5-flash-lite on 429/503
    for (const model of GEMINI_MODELS) {
      try {
        const result = await callGeminiModel(
          model,
          apiKey,
          systemPrompt,
          sourceText
        );
        serverQuotaBlockedUntil = 0;
        return NextResponse.json(result, {
          headers: { "Cache-Control": "no-store" },
        });
      } catch (err) {
        lastError = err;
        const typedErr = err as {
          status?: number;
          code?: PodcastErrorCode;
          rawBody?: string;
        };

        if (typedErr?.code === "INVALID_API_KEY") {
          return NextResponse.json(
            {
              code: "INVALID_API_KEY" satisfies PodcastErrorCode,
              error:
                err instanceof Error ? err.message : "Geçersiz API anahtarı.",
            },
            { status: 400 }
          );
        }

        if (typedErr?.status === 429) {
          sawQuota429 = true;
          if (/PerDay|GenerateRequestsPerDay/i.test(typedErr.rawBody ?? "")) {
            isDailyQuota = true;
          }
          continue;
        }

        if (typedErr?.status === 503 || typedErr?.status === undefined) {
          continue;
        }
      }
    }

    if (sawQuota429) {
      // Daily quota -> block for 4 hours (or until manually retried); RPM spike -> 90 seconds
      const cooldownMs = isDailyQuota ? 4 * 60 * 60 * 1000 : 90 * 1000;
      const blockedUntil = Date.now() + cooldownMs;
      serverQuotaBlockedUntil = blockedUntil;

      return NextResponse.json(
        {
          code: "QUOTA_EXCEEDED" satisfies PodcastErrorCode,
          isDailyQuota,
          blockedUntil,
          error: isDailyQuota
            ? "Günlük ücretsiz Gemini podcast limiti doldu. Podcast seçeneği geçici olarak kapatıldı; Birebir Seslendirme modunu sınırsız kullanmaya devam edebilirsiniz."
            : "Dakikalık ücretsiz Gemini istek sınırına ulaşıldı. Podcast seçeneği kısa süreliğine kapatıldı; Birebir Seslendirme modunu hemen kullanabilirsiniz.",
        },
        { status: 429 }
      );
    }

    throw lastError ?? new Error("Podcast senaryosu üretilemedi.");
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Podcast oluşturulurken beklenmeyen bir hata oluştu.";
    return NextResponse.json(
      {
        code: "GENERATION_FAILED" satisfies PodcastErrorCode,
        error: message,
      },
      { status: 500 }
    );
  }
}
