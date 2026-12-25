export type UiLang = "tr" | "en";
export type AudioLang = "tr" | "en" | "de" | "fr" | "es";
export type ThemeMode = "dark" | "light";

export type GeminiVoiceId =
  | "Aoede"
  | "Kore"
  | "Leda"
  | "Charon"
  | "Puck"
  | "Orus";

export type EdgeFallbackSlot = "EDGE_FEMALE" | "EDGE_MALE";
export type VoiceSlotId = GeminiVoiceId | EdgeFallbackSlot;

export interface AudioLangConfig {
  code: AudioLang;
  locale: string;
  flag: string;
  nativeLabel: string;
  labelTr: string;
  labelEn: string;
  edgeFemaleVoice: string;
  edgeMaleVoice: string;
  edgeFemaleDisplayName: string;
  edgeMaleDisplayName: string;
  geminiPersonaNames: Record<GeminiVoiceId, string>;
  previewSample: string;
  ttsAccentPrompt: string;
  podcastLanguageInstruction: string;
}

export const AUDIO_LANGUAGES: Record<AudioLang, AudioLangConfig> = {
  tr: {
    code: "tr",
    locale: "tr-TR",
    flag: "🇹🇷",
    nativeLabel: "Türkçe",
    labelTr: "Türkçe",
    labelEn: "Turkish",
    edgeFemaleVoice: "tr-TR-EmelNeural",
    edgeMaleVoice: "tr-TR-AhmetNeural",
    edgeFemaleDisplayName: "Emel",
    edgeMaleDisplayName: "Ahmet",
    geminiPersonaNames: {
      Aoede: "Zeynep",
      Kore: "Selin",
      Leda: "Elif",
      Charon: "Mert",
      Puck: "Can",
      Orus: "Kerem",
    },
    previewSample:
      "Merhaba! Bugün bu konuyu gerçek bir podcast sohbeti tadında, doğal bir sesle birlikte inceleyeceğiz.",
    ttsAccentPrompt:
      "natural, fluent native Istanbul Turkish pronunciation with zero foreign accent, warm human breathing and natural conversational intonation",
    podcastLanguageInstruction:
      "Diyalog %100 DOĞAL, AKICI İSTANBUL TÜRKÇESİ olmalıdır. Asla çeviri kokan devrik cümleler kurma; iki zeki arkadaş mikrofonda sohbet ediyormuş gibi yaz. Sembolleri Türkçe okunuşuyla yaz ('%25' yerine 'yüzde yirmi beş').",
  },
  en: {
    code: "en",
    locale: "en-US",
    flag: "🇬🇧",
    nativeLabel: "English",
    labelTr: "İngilizce",
    labelEn: "English",
    edgeFemaleVoice: "en-US-AriaNeural",
    edgeMaleVoice: "en-US-GuyNeural",
    edgeFemaleDisplayName: "Aria",
    edgeMaleDisplayName: "Guy",
    geminiPersonaNames: {
      Aoede: "Claire",
      Kore: "Maya",
      Leda: "Sophie",
      Charon: "Liam",
      Puck: "Noah",
      Orus: "Ethan",
    },
    previewSample:
      "Hey there! Today we are diving into this topic together in a warm, natural podcast conversation.",
    ttsAccentPrompt:
      "natural, fluent native English podcast pronunciation, warm human breathing and natural conversational intonation",
    podcastLanguageInstruction:
      "Write 100% natural, engaging conversational English like two sharp, warm podcast co-hosts. Write symbols out naturally ('25 percent' instead of '%25').",
  },
  de: {
    code: "de",
    locale: "de-DE",
    flag: "🇩🇪",
    nativeLabel: "Deutsch",
    labelTr: "Almanca",
    labelEn: "German",
    edgeFemaleVoice: "de-DE-TanjaNeural",
    edgeMaleVoice: "de-DE-ChristophNeural",
    edgeFemaleDisplayName: "Tanja",
    edgeMaleDisplayName: "Christoph",
    geminiPersonaNames: {
      Aoede: "Hannah",
      Kore: "Klara",
      Leda: "Lena",
      Charon: "Lukas",
      Puck: "Jonas",
      Orus: "Markus",
    },
    previewSample:
      "Hallo zusammen! Heute schauen wir uns dieses spannende Thema gemeinsam in einem lockeren Podcast-Gespräch an.",
    ttsAccentPrompt:
      "natural, fluent native High German (Hochdeutsch) pronunciation, warm human breathing and natural conversational intonation",
    podcastLanguageInstruction:
      "Schreibe den gesamten Dialog in 100% natürlichem, flüssigem Alltags-Deutsch (Hochdeutsch), wie zwei kluge Freunde im Podcast. Schreibe Symbole wie '25 Prozent' aus.",
  },
  fr: {
    code: "fr",
    locale: "fr-FR",
    flag: "🇫🇷",
    nativeLabel: "Français",
    labelTr: "Fransızca",
    labelEn: "French",
    edgeFemaleVoice: "fr-FR-YvetteNeural",
    edgeMaleVoice: "fr-FR-YvesNeural",
    edgeFemaleDisplayName: "Yvette",
    edgeMaleDisplayName: "Yves",
    geminiPersonaNames: {
      Aoede: "Chloé",
      Kore: "Camille",
      Leda: "Léa",
      Charon: "Lucas",
      Puck: "Hugo",
      Orus: "Thomas",
    },
    previewSample:
      "Bonjour à tous ! Aujourd'hui, on explore ce sujet ensemble dans une conversation de podcast naturelle et chaleureuse.",
    ttsAccentPrompt:
      "natural, fluent native French pronunciation, warm human breathing and natural conversational intonation",
    podcastLanguageInstruction:
      "Rédige tout le dialogue dans un français parlé 100 % naturel, fluide et chaleureux, comme deux animateurs de podcast complices. Écris les symboles en toutes lettres.",
  },
  es: {
    code: "es",
    locale: "es-ES",
    flag: "🇪🇸",
    nativeLabel: "Español",
    labelTr: "İspanyolca",
    labelEn: "Spanish",
    edgeFemaleVoice: "es-ES-ElviraNeural",
    edgeMaleVoice: "es-ES-AlvaroNeural",
    edgeFemaleDisplayName: "Elvira",
    edgeMaleDisplayName: "Álvaro",
    geminiPersonaNames: {
      Aoede: "Sofía",
      Kore: "Valeria",
      Leda: "Lucía",
      Charon: "Mateo",
      Puck: "Diego",
      Orus: "Carlos",
    },
    previewSample:
      "¡Hola a todos! Hoy vamos a explorar este tema juntos en una charla de pódcast muy natural y cercana.",
    ttsAccentPrompt:
      "natural, fluent native Spanish pronunciation, warm human breathing and natural conversational intonation",
    podcastLanguageInstruction:
      "Escribe todo el diálogo en español conversacional 100% natural, fluido y cercano, como dos presentadores de pódcast conversando. Escribe los símbolos con palabras.",
  },
};

export const AUDIO_LANG_LIST: AudioLangConfig[] = [
  AUDIO_LANGUAGES.tr,
  AUDIO_LANGUAGES.en,
  AUDIO_LANGUAGES.de,
  AUDIO_LANGUAGES.fr,
  AUDIO_LANGUAGES.es,
];

export function resolveActualVoiceId(
  slot: VoiceSlotId,
  audioLang: AudioLang
): string {
  const cfg = AUDIO_LANGUAGES[audioLang] ?? AUDIO_LANGUAGES.tr;
  if (slot === "EDGE_FEMALE") return cfg.edgeFemaleVoice;
  if (slot === "EDGE_MALE") return cfg.edgeMaleVoice;
  return slot;
}

export function getVoiceDisplayName(
  slot: VoiceSlotId,
  audioLang: AudioLang
): string {
  const cfg = AUDIO_LANGUAGES[audioLang] ?? AUDIO_LANGUAGES.tr;
  if (slot === "EDGE_FEMALE") return cfg.edgeFemaleDisplayName;
  if (slot === "EDGE_MALE") return cfg.edgeMaleDisplayName;
  return cfg.geminiPersonaNames[slot];
}

export const UI_COPY = {
  tr: {
    badgeTop: "Gerçek AI İnsan Sesleri · Çok Dilli Podcast & MP3",
    title: "Sesli Okuyucu & Podcast",
    subtitle:
      "PDF veya metinleri seçtiğiniz dilde 2 sunuculu doğal podcast'e dönüştürün ya da doğrudan MP3 olarak indirin.",
    themeLight: "Açık",
    themeDark: "Koyu",
    section1Title: "1. İşlem Modu ve Çıktı Dili",
    outputLangLabel: "Seslendirme & Çıktı Dili",
    podcastCardTitle: "2 Kişilik Podcast (Konuyu Sohbetle Anlat)",
    podcastCardBadge: "NotebookLM Tarzı",
    podcastCardDesc: (langName: string) =>
      `Kaynak içeriği hangi dilde olursa olsun kadın & erkek iki gerçek insan sesinin ${langName} sohbetiyle dinleyin`,
    podcastCardDisabledDesc:
      "Ücretsiz kota dolduğu için bu seçenek kapatıldı; aşağıdaki Birebir Seslendirme modlarını sınırsız kullanabilirsiniz.",
    recheckQuotaBtn: "Kotayı tekrar kontrol et",
    translateModeTitle: (langName: string) => `${langName} Çevir & Oku (Birebir)`,
    translateModeDesc: (langName: string) =>
      `Farklı dildeki metni otomatik algıla, ${langName} diline çevir ve oku`,
    directModeTitle: (langName: string) => `Direkt ${langName} Oku (Birebir)`,
    directModeDesc: "Metni çevirmeden olduğu gibi seslendir",
    podcastLengthLabel: "Podcast Bölüm Uzunluğu",
    lengthShort: "Kısa Özet",
    lengthStandard: "Standart Bölüm",
    lengthDetailed: "Detaylı İnceleme",
    section2Title: "2. Metin Girin veya Dosya Yükleyin",
    smartCleanLabel:
      "Akıllı dinleme temizliği (URL, [1] referans, sayfa no gizle)",
    readingFile: "Dosya okunuyor...",
    uploadPromptTitle: "PDF veya TXT / MD dosyası yükle (isteğe bağlı)",
    uploadPromptSub:
      "Dosya seçmek için dokunun veya aşağıdaki kutuya doğrudan metin yapıştırın",
    pagesUnit: "sayfa",
    textFileLabel: "Metin dosyası",
    removeFileTitle: "Dosyayı kaldır",
    autoSplitPdfLabel: (count: number, perChapter: number) =>
      `Uzun PDF otomatik ${count} bölüme ayrıldı (her bölüm ${perChapter} sayfa):`,
    chapterBtn: (num: number) => `Bölüm ${num}`,
    customRangeLabel: (maxPages: number) =>
      `Özel aralık (maks. ${maxPages} sayfa):`,
    applyRangeBtn: "Aralığı Uygula",
    extractingPages: (cur: number, tot: number) =>
      `Sayfa ${cur} / ${tot} çıkarılıyor...`,
    autoSplitTextLabel: (count: number) =>
      `Uzun metin performans ve kota koruması için ${count} bölüme ayrıldı:`,
    textPartBtn: (cur: number, tot: number) => `Metin Bölümü ${cur} / ${tot}`,
    selectedChapterTextLabel: (start: number, end: number) =>
      `Seçili Bölüm Metni (Sayfa ${start}–${end})`,
    extractedFileTextLabel: "Dosyadan Çıkarılan Metin (düzenleyebilirsiniz)",
    sourceTextAnyLangLabel: "Kaynak Metin (herhangi bir dilde olabilir)",
    sourceTextDirectLabel: (langName: string) => `${langName} Metin`,
    pasteBtn: "Panodan Yapıştır",
    clearBtn: "Temizle",
    placeholderPodcast:
      "Podcast konusu olacak makaleyi / notları buraya yapıştırın (veya yukarıdan PDF / TXT yükleyin)...",
    placeholderTranslate:
      "Çevrilecek metni buraya yazın / yapıştırın (veya yukarıdan PDF / TXT yükleyin)...",
    placeholderDirect:
      "Seslendirilecek metni buraya yazın / yapıştırın (veya yukarıdan PDF / TXT yükleyin)...",
    charsLabel: "karakter",
    chunksLabel: "parça",
    estDurationLabel: "Tahmini süre:",
    section3TitlePodcast: "3. Podcast Sunucuları (Kadın + Erkek Seçin)",
    section3TitleSingle: "3. Ses, Tonlama ve Hız",
    previewHint: "▶ ikonuna dokunarak sesi deneyin",
    aiQuotaFallbackHint: "AI ses kotası doldu — Sınırsız sesler aktif",
    host1Female: "1. Sunucu · Kadın Sesi",
    host2Male: "2. Sunucu · Erkek Sesi",
    femaleVoicesCol: "Kadın Sesleri",
    maleVoicesCol: "Erkek Sesleri",
    badgeAiHuman: "AI İnsan",
    badgeUnlimited: "Sınırsız",
    badgeQuotaFull: "Kota Doldu",
    voiceDescAoede: "Doğal & Akıcı İnsan Sesi",
    voiceDescKore: "Net & Tok Anlatıcı",
    voiceDescLeda: "Genç & Samimi Sohbet",
    voiceDescCharon: "Belgesel & Podcast Sesi",
    voiceDescPuck: "Enerjik & Samimi Sohbet",
    voiceDescOrus: "Olgun & Tok Anlatıcı",
    voiceDescUnlimited: "Sınırsız Standart Ses",
    previewBtnTitle: "Bu sesi önizle",
    toneLabel: "Okuma Tarzı / Ton",
    toneWarm: "Podcast · Sıcak",
    toneNatural: "Doğal · Dengeli",
    toneLively: "Canlı · Dinamik",
    speedLabel: "Konuşma Hızı",
    generatePodcastBtn: (langName: string) =>
      `2 Kişilik ${langName} Podcast MP3 Oluştur`,
    generateTranslateBtn: (langName: string) =>
      `${langName} Çevir ve MP3 Oluştur`,
    generateDirectBtn: (langName: string) => `${langName} MP3 Oluştur`,
    preparing: "Hazırlanıyor...",
    stopBtn: "Durdur",
    partialReady: "Kısmi MP3 Hazır",
    podcastReadyPrefix: "Podcast Hazır:",
    mp3Ready: "MP3 Dosyanız Hazır (96 kbps HD)",
    downloadMp3Btn: "MP3 İndir",
    hidePodcastScript: "Podcast diyalog metnini gizle",
    showPodcastScript: "Podcast diyalog metnini göster",
    hideTranslatedText: "Çevrilen metni gizle",
    showTranslatedText: "Çevrilen metni göster",
    copiedBtn: "Kopyalandı",
    copyTextBtn: "Metni Kopyala",
    footerNote:
      "Metin & PDF ayrıştırma ve MP3 birleştirme doğrudan cihazınızda yapılır.",
    // Dynamic status & errors
    quotaExceededBadge: "Ücretsiz Limit Doldu",
    noApiKeyBadge: "API Anahtarı Eklenmedi",
    invalidApiKeyBadge: "API Anahtarı Geçersiz/Eksik",
    aiVoiceQuotaBadge: "AI Ses Kotası Doldu",
    errInvalidFile:
      "Lütfen geçerli bir PDF (.pdf) veya metin (.txt, .md) dosyası seçin.",
    errEmptyPdf:
      "Bu PDF içinde seçilebilir metin bulunamadı (taranmış görsel PDF olabilir).",
    errEmptyTxt: "Seçilen metin dosyası boş görünüyor.",
    errEmptyRange: "Seçilen sayfa aralığında metin bulunamadı.",
    errMaxPagesClamped: (maxP: number, s: number, e: number) =>
      `Performans ve kota koruması için tek seferde en fazla ${maxP} sayfa işlenebilir (${s}–${e} arası seçildi).`,
    errClipboardEmpty: "Panoda yapıştırılacak metin bulunamadı.",
    errClipboardPerm:
      "Pano izni verilemedi; metin kutusuna basılı tutup yapıştırabilirsiniz.",
    errNoInput: "Lütfen metin kutusuna bir metin girin veya dosya yükleyin.",
    statusWritingScriptPart: (cur: number, tot: number) =>
      `Podcast senaryosu yazılıyor (Bölüm ${cur}/${tot})...`,
    statusWritingScript: (fName: string, mName: string) =>
      `${fName} & ${mName} için podcast diyaloğu yazılıyor...`,
    statusRecordingAiScene: (
      fName: string,
      mName: string,
      cur: number,
      tot: number
    ) =>
      `AI İnsan Sesleri kaydediliyor (${fName} & ${mName}) — Sahne ${cur} / ${tot}...`,
    statusFallbackVoices:
      "Günlük AI ses kotası doldu; kalan kısımlar sınırsız seslerle tamamlanıyor...",
    statusVoicingTurn: (speaker: string, cur: number, tot: number) =>
      `Diyalog seslendiriliyor (${speaker}): ${cur} / ${tot}`,
    statusTranslatingChunk: (cur: number, tot: number) =>
      `Parça ${cur} / ${tot} çevriliyor...`,
    statusVoicingChunk: (cur: number, tot: number) =>
      `Parça ${cur} / ${tot} seslendiriliyor...`,
    statusWaitingRpm: (rem: number) =>
      `Dakikalık ücretsiz hız sınırı bekleniyor (${rem} sn)... Otomatik devam edecek`,
  },
  en: {
    badgeTop: "Real AI Human Voices · Multilingual Podcast & MP3",
    title: "Voice Reader & AI Podcast",
    subtitle:
      "Turn PDFs or text into a natural 2-host podcast in your chosen language, or download verbatim audio as MP3.",
    themeLight: "Light",
    themeDark: "Dark",
    section1Title: "1. Mode & Output Language",
    outputLangLabel: "Audio & Output Language",
    podcastCardTitle: "2-Host Podcast (Conversational Deep Dive)",
    podcastCardBadge: "NotebookLM Style",
    podcastCardDesc: (langName: string) =>
      `Listen to any source document as a natural ${langName} conversation between two real AI human hosts`,
    podcastCardDisabledDesc:
      "Temporarily disabled because the free quota was reached; you can still use Unlimited Verbatim modes below.",
    recheckQuotaBtn: "Re-check quota",
    translateModeTitle: (langName: string) =>
      `Translate to ${langName} & Read`,
    translateModeDesc: (langName: string) =>
      `Auto-detect source language, translate into ${langName}, and voice verbatim`,
    directModeTitle: (langName: string) => `Read Directly in ${langName}`,
    directModeDesc: "Read the text verbatim without translating",
    podcastLengthLabel: "Podcast Episode Length",
    lengthShort: "Quick Summary",
    lengthStandard: "Standard Episode",
    lengthDetailed: "Deep Dive",
    section2Title: "2. Enter Text or Upload File",
    smartCleanLabel:
      "Smart listening cleanup (strip URLs, [1] citations & page numbers)",
    readingFile: "Reading file...",
    uploadPromptTitle: "Upload PDF or TXT / MD file (optional)",
    uploadPromptSub:
      "Tap to choose a file, or paste text directly into the box below",
    pagesUnit: "pages",
    textFileLabel: "Text file",
    removeFileTitle: "Remove file",
    autoSplitPdfLabel: (count: number, perChapter: number) =>
      `Large PDF automatically split into ${count} chapters (${perChapter} pages each):`,
    chapterBtn: (num: number) => `Chapter ${num}`,
    customRangeLabel: (maxPages: number) =>
      `Custom range (max ${maxPages} pages):`,
    applyRangeBtn: "Apply Range",
    extractingPages: (cur: number, tot: number) =>
      `Extracting page ${cur} / ${tot}...`,
    autoSplitTextLabel: (count: number) =>
      `Long text automatically split into ${count} parts for smooth performance:`,
    textPartBtn: (cur: number, tot: number) => `Text Part ${cur} / ${tot}`,
    selectedChapterTextLabel: (start: number, end: number) =>
      `Selected Chapter Text (Pages ${start}–${end})`,
    extractedFileTextLabel: "Extracted Text (editable)",
    sourceTextAnyLangLabel: "Source Text (any language)",
    sourceTextDirectLabel: (langName: string) => `${langName} Text`,
    pasteBtn: "Paste Clipboard",
    clearBtn: "Clear",
    placeholderPodcast:
      "Paste the article or notes to turn into a podcast (or upload a PDF / TXT above)...",
    placeholderTranslate:
      "Paste text in any language to translate & voice (or upload a PDF / TXT above)...",
    placeholderDirect:
      "Paste text to voice directly (or upload a PDF / TXT above)...",
    charsLabel: "chars",
    chunksLabel: "chunks",
    estDurationLabel: "Est. duration:",
    section3TitlePodcast: "3. Podcast Hosts (Pick Female + Male)",
    section3TitleSingle: "3. Voice, Tone & Speed",
    previewHint: "Tap ▶ to preview voice",
    aiQuotaFallbackHint: "AI voice quota full — Unlimited voices active",
    host1Female: "Host 1 · Female Voice",
    host2Male: "Host 2 · Male Voice",
    femaleVoicesCol: "Female Voices",
    maleVoicesCol: "Male Voices",
    badgeAiHuman: "AI Human",
    badgeUnlimited: "Unlimited",
    badgeQuotaFull: "Quota Full",
    voiceDescAoede: "Warm & Natural Human",
    voiceDescKore: "Clear & Steady Narrator",
    voiceDescLeda: "Youthful & Friendly",
    voiceDescCharon: "Documentary & Podcast",
    voiceDescPuck: "Upbeat & Conversational",
    voiceDescOrus: "Deep & Mature Narrator",
    voiceDescUnlimited: "Unlimited Standard Voice",
    previewBtnTitle: "Preview this voice",
    toneLabel: "Reading Style / Tone",
    toneWarm: "Podcast · Warm",
    toneNatural: "Natural · Balanced",
    toneLively: "Lively · Dynamic",
    speedLabel: "Speaking Speed",
    generatePodcastBtn: (langName: string) =>
      `Generate 2-Host ${langName} Podcast MP3`,
    generateTranslateBtn: (langName: string) =>
      `Translate to ${langName} & Create MP3`,
    generateDirectBtn: (langName: string) => `Create ${langName} MP3`,
    preparing: "Preparing...",
    stopBtn: "Stop",
    partialReady: "Partial MP3 Ready",
    podcastReadyPrefix: "Podcast Ready:",
    mp3Ready: "Your MP3 is Ready (96 kbps HD)",
    downloadMp3Btn: "Download MP3",
    hidePodcastScript: "Hide podcast transcript",
    showPodcastScript: "Show podcast transcript",
    hideTranslatedText: "Hide translated text",
    showTranslatedText: "Show translated text",
    copiedBtn: "Copied",
    copyTextBtn: "Copy Text",
    footerNote:
      "PDF extraction and MP3 assembly run directly on your device.",
    // Dynamic status & errors
    quotaExceededBadge: "Free Quota Reached",
    noApiKeyBadge: "API Key Not Set",
    invalidApiKeyBadge: "Invalid / Missing API Key",
    aiVoiceQuotaBadge: "AI Voice Quota Full",
    errInvalidFile:
      "Please choose a valid PDF (.pdf) or text (.txt, .md) file.",
    errEmptyPdf:
      "No selectable text found in this PDF (it may be a scanned image PDF).",
    errEmptyTxt: "The selected text file appears to be empty.",
    errEmptyRange: "No text found in the selected page range.",
    errMaxPagesClamped: (maxP: number, s: number, e: number) =>
      `Up to ${maxP} pages can be processed per run (${s}–${e} selected).`,
    errClipboardEmpty: "No text found in clipboard.",
    errClipboardPerm:
      "Clipboard access denied; long-press inside the text box to paste.",
    errNoInput: "Please enter text or upload a file first.",
    statusWritingScriptPart: (cur: number, tot: number) =>
      `Writing podcast script (Part ${cur}/${tot})...`,
    statusWritingScript: (fName: string, mName: string) =>
      `Writing podcast dialogue for ${fName} & ${mName}...`,
    statusRecordingAiScene: (
      fName: string,
      mName: string,
      cur: number,
      tot: number
    ) =>
      `Recording AI Human Voices (${fName} & ${mName}) — Scene ${cur} / ${tot}...`,
    statusFallbackVoices:
      "Daily AI voice quota reached; finishing remaining lines with unlimited voices...",
    statusVoicingTurn: (speaker: string, cur: number, tot: number) =>
      `Voicing dialogue (${speaker}): ${cur} / ${tot}`,
    statusTranslatingChunk: (cur: number, tot: number) =>
      `Translating chunk ${cur} / ${tot}...`,
    statusVoicingChunk: (cur: number, tot: number) =>
      `Synthesizing chunk ${cur} / ${tot}...`,
    statusWaitingRpm: (rem: number) =>
      `Waiting for free per-minute rate limit (${rem}s)... Will resume automatically`,
  },
} as const;
