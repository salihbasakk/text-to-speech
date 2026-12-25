"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileText,
  Globe,
  Headphones,
  Languages,
  Loader2,
  Mic2,
  Moon,
  Play,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import {
  cleanForPodcastListening,
  formatBytes,
  normalizeText,
  splitIntoChunks,
} from "@/lib/text-chunker";
import {
  extractPdfText,
  loadPdfMetadata,
  type PdfMetadata,
} from "@/lib/pdf-extractor";
import {
  AUDIO_LANGUAGES,
  AUDIO_LANG_LIST,
  UI_COPY,
  getVoiceDisplayName,
  resolveActualVoiceId,
  type AudioLang,
  type ThemeMode,
  type UiLang,
  type VoiceSlotId,
} from "@/lib/i18n";
import type {
  PodcastErrorCode,
  PodcastLength,
  PodcastScriptResponse,
  PodcastTurn,
} from "@/app/api/podcast/route";
import type { TtsErrorCode } from "@/app/api/tts/route";

type Mode = "podcast-2host" | "translate-read" | "direct-read";

interface VoiceSlotConfig {
  slot: VoiceSlotId;
  engine: "gemini" | "edge";
  gender: "female" | "male";
  descKey:
    | "voiceDescAoede"
    | "voiceDescKore"
    | "voiceDescLeda"
    | "voiceDescCharon"
    | "voiceDescPuck"
    | "voiceDescOrus"
    | "voiceDescUnlimited";
}

interface UploadedDocMeta {
  kind: "pdf" | "text";
  fileName: string;
  fileSize: number;
  numPages?: number;
}

const SPEED_OPTIONS = [
  { label: "0.9x", rate: "-10%", multiplier: 0.9 },
  { label: "1.0x", rate: "+0%", multiplier: 1.0 },
  { label: "1.1x", rate: "+10%", multiplier: 1.1 },
  { label: "1.25x", rate: "+25%", multiplier: 1.25 },
  { label: "1.4x", rate: "+40%", multiplier: 1.4 },
] as const;

const TONE_OPTIONS = [
  { key: "toneWarm", pitch: "-3Hz", toneKey: "warm" },
  { key: "toneNatural", pitch: "+0Hz", toneKey: "natural" },
  { key: "toneLively", pitch: "+2Hz", toneKey: "lively" },
] as const;

const PODCAST_LENGTH_IDS: {
  id: PodcastLength;
  labelKey: "lengthShort" | "lengthStandard" | "lengthDetailed";
  descTr: string;
  descEn: string;
}[] = [
  { id: "short", labelKey: "lengthShort", descTr: "~3–4 dk", descEn: "~3–4 min" },
  {
    id: "standard",
    labelKey: "lengthStandard",
    descTr: "~7–9 dk",
    descEn: "~7–9 min",
  },
  {
    id: "detailed",
    labelKey: "lengthDetailed",
    descTr: "~14–18 dk",
    descEn: "~14–18 min",
  },
];

const VOICE_SLOTS: VoiceSlotConfig[] = [
  // Female Column (Left)
  { slot: "Aoede", engine: "gemini", gender: "female", descKey: "voiceDescAoede" },
  { slot: "Kore", engine: "gemini", gender: "female", descKey: "voiceDescKore" },
  { slot: "Leda", engine: "gemini", gender: "female", descKey: "voiceDescLeda" },
  {
    slot: "EDGE_FEMALE",
    engine: "edge",
    gender: "female",
    descKey: "voiceDescUnlimited",
  },
  // Male Column (Right)
  { slot: "Charon", engine: "gemini", gender: "male", descKey: "voiceDescCharon" },
  { slot: "Puck", engine: "gemini", gender: "male", descKey: "voiceDescPuck" },
  { slot: "Orus", engine: "gemini", gender: "male", descKey: "voiceDescOrus" },
  {
    slot: "EDGE_MALE",
    engine: "edge",
    gender: "male",
    descKey: "voiceDescUnlimited",
  },
];

const PODCAST_COOLDOWN_STORAGE_KEY = "tts_podcast_blocked_until";
const AI_VOICE_COOLDOWN_STORAGE_KEY = "tts_ai_voice_blocked_until";
const THEME_STORAGE_KEY = "tts_theme_mode";
const UI_LANG_STORAGE_KEY = "tts_ui_lang";
const AUDIO_LANG_STORAGE_KEY = "tts_audio_lang";

const PDF_PAGES_PER_CHAPTER = 20;
const MAX_MANUAL_PDF_PAGES = 25;
const MAX_CHARS_PER_PART = 25_000;

function slugifyText(input: string, maxLen = 42): string {
  return (
    input
      .replace(/\.(pdf|txt|md)$/i, "")
      .toLowerCase()
      .replace(/ğ/g, "g")
      .replace(/ü/g, "u")
      .replace(/ş/g, "s")
      .replace(/ı/g, "i")
      .replace(/ö/g, "o")
      .replace(/ç/g, "c")
      .replace(/ä/g, "ae")
      .replace(/ß/g, "ss")
      .replace(/[éèêë]/g, "e")
      .replace(/[áàâ]/g, "a")
      .replace(/[íìî]/g, "i")
      .replace(/[óòô]/g, "o")
      .replace(/[úùû]/g, "u")
      .replace(/ñ/g, "n")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, maxLen)
      .replace(/-+$/g, "") || "audio"
  );
}

function buildAudioBaseName(
  docMeta: UploadedDocMeta | null,
  rawText: string,
  episodeTitle?: string
): string {
  if (episodeTitle && episodeTitle.trim()) {
    return slugifyText(episodeTitle, 48);
  }
  if (docMeta) {
    return slugifyText(docMeta.fileName, 48);
  }
  const firstWords = rawText.trim().split(/\s+/).slice(0, 5).join(" ");
  return slugifyText(firstWords, 36);
}

function formatLocalizedDuration(
  charCount: number,
  speedMultiplier: number,
  uiLang: UiLang
): string {
  if (charCount <= 0) return uiLang === "tr" ? "0 dk" : "0 min";
  const charsPerMinute = 850 * speedMultiplier;
  const minutes = charCount / charsPerMinute;
  if (minutes < 1) {
    const secs = Math.max(5, Math.round(minutes * 60));
    return uiLang === "tr" ? `~${secs} sn` : `~${secs}s`;
  }
  if (minutes < 60) {
    const mins = Math.round(minutes);
    return uiLang === "tr" ? `~${mins} dk` : `~${mins} min`;
  }
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (uiLang === "tr") {
    return mins > 0 ? `~${hrs} sa ${mins} dk` : `~${hrs} sa`;
  }
  return mins > 0 ? `~${hrs}h ${mins}m` : `~${hrs}h`;
}

function splitIntoBalancedSections(text: string, partsCount: number): string[] {
  if (partsCount <= 1 || text.length < 4000) return [text];
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  if (paragraphs.length < partsCount) return [text];

  const targetPerPart = Math.ceil(text.length / partsCount);
  const sections: string[] = [];
  let current = "";

  for (const p of paragraphs) {
    if (
      current.length > 0 &&
      current.length + p.length > targetPerPart &&
      sections.length < partsCount - 1
    ) {
      sections.push(current.trim());
      current = p;
    } else {
      current = current ? `${current}\n\n${p}` : p;
    }
  }
  if (current.trim()) {
    sections.push(current.trim());
  }
  return sections;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

export default function TtsStudio() {
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [uiLang, setUiLang] = useState<UiLang>("tr");
  const [audioLang, setAudioLang] = useState<AudioLang>("tr");

  const [mode, setMode] = useState<Mode>("podcast-2host");
  const [podcastLength, setPodcastLength] = useState<PodcastLength>("standard");
  const [podcastDisabledCode, setPodcastDisabledCode] = useState<
    "QUOTA" | "NO_KEY" | "INVALID_KEY" | null
  >(null);
  const [canRetryPodcastCheck, setCanRetryPodcastCheck] =
    useState<boolean>(false);

  const [aiVoicesDisabled, setAiVoicesDisabled] = useState<boolean>(false);

  // Voice slots (automatically adapt display names & fallback voices per audioLang)
  const [singleVoiceSlot, setSingleVoiceSlot] = useState<VoiceSlotId>("Charon");
  const [femaleHostSlot, setFemaleHostSlot] = useState<VoiceSlotId>("Aoede");
  const [maleHostSlot, setMaleHostSlot] = useState<VoiceSlotId>("Charon");

  const [speedIndex, setSpeedIndex] = useState<number>(1);
  const [toneIndex, setToneIndex] = useState<number>(0);
  const [podcastClean, setPodcastClean] = useState<boolean>(true);

  // Voice sample preview state
  const [previewingSlot, setPreviewingSlot] = useState<VoiceSlotId | null>(null);
  const [loadingPreviewSlot, setLoadingPreviewSlot] =
    useState<VoiceSlotId | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  // File (PDF / TXT / MD) state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [docMeta, setDocMeta] = useState<UploadedDocMeta | null>(null);
  const [startPage, setStartPage] = useState<number>(1);
  const [endPage, setEndPage] = useState<number>(1);
  const [isExtractingFile, setIsExtractingFile] = useState<boolean>(false);
  const [pdfProgress, setPdfProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Text & processing state
  const [sourceText, setSourceText] = useState<string>("");
  const [textParts, setTextParts] = useState<string[]>([]);
  const [activeTextPartIndex, setActiveTextPartIndex] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [processStatus, setProcessStatus] = useState<string>("");
  const [completedChunks, setCompletedChunks] = useState<number>(0);
  const [totalChunks, setTotalChunks] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Output state
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioSize, setAudioSize] = useState<number>(0);
  const [audioFileName, setAudioFileName] = useState<string>("audio.mp3");
  const [episodeTitle, setEpisodeTitle] = useState<string>("");
  const [translatedOutput, setTranslatedOutput] = useState<string>("");
  const [podcastTurnsOutput, setPodcastTurnsOutput] = useState<
    Array<{ speakerName: string; speaker: "female" | "male"; text: string }>
  >([]);
  const [showTranscript, setShowTranscript] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [isPartialAudio, setIsPartialAudio] = useState<boolean>(false);

  const t = UI_COPY[uiLang];
  const currentAudioLangCfg = AUDIO_LANGUAGES[audioLang] ?? AUDIO_LANGUAGES.tr;
  const targetLangDisplayName =
    uiLang === "tr"
      ? currentAudioLangCfg.labelTr
      : currentAudioLangCfg.labelEn;

  const selectedSpeed = SPEED_OPTIONS[speedIndex];
  const selectedTone = TONE_OPTIONS[toneIndex];

  const singleVoiceMeta =
    VOICE_SLOTS.find((v) => v.slot === singleVoiceSlot) ?? VOICE_SLOTS[4];
  const chunkSizeForSingleMode =
    singleVoiceMeta.engine === "gemini" ? 2400 : 1400;

  const chunksPreview = useMemo(
    () => splitIntoChunks(sourceText, chunkSizeForSingleMode, podcastClean),
    [sourceText, chunkSizeForSingleMode, podcastClean]
  );

  const pdfChapters = useMemo(() => {
    if (
      docMeta?.kind !== "pdf" ||
      !docMeta.numPages ||
      docMeta.numPages <= PDF_PAGES_PER_CHAPTER
    ) {
      return [];
    }
    const chapters: Array<{ index: number; start: number; end: number }> = [];
    for (
      let s = 1, idx = 0;
      s <= docMeta.numPages;
      s += PDF_PAGES_PER_CHAPTER, idx++
    ) {
      chapters.push({
        index: idx,
        start: s,
        end: Math.min(docMeta.numPages, s + PDF_PAGES_PER_CHAPTER - 1),
      });
    }
    return chapters;
  }, [docMeta]);

  const loadSmartSlicedText = (raw: string) => {
    if (raw.length > 28_000) {
      const parts = splitIntoChunks(raw, MAX_CHARS_PER_PART, false);
      setTextParts(parts);
      setActiveTextPartIndex(0);
      setSourceText(parts[0] ?? "");
    } else {
      setTextParts([]);
      setActiveTextPartIndex(0);
      setSourceText(raw);
    }
  };

  const estimatedDuration = useMemo(() => {
    if (mode === "podcast-2host") {
      if (!sourceText.trim()) return uiLang === "tr" ? "0 dk" : "0 min";
      const found = PODCAST_LENGTH_IDS.find((o) => o.id === podcastLength);
      if (!found) return uiLang === "tr" ? "~7–9 dk" : "~7–9 min";
      return uiLang === "tr" ? found.descTr : found.descEn;
    }
    return formatLocalizedDuration(
      sourceText.length,
      selectedSpeed.multiplier,
      uiLang
    );
  }, [mode, podcastLength, sourceText, selectedSpeed.multiplier, uiLang]);

  // Sync <html> class ("dark") and lang attribute with external DOM
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("dark", theme === "dark");
      document.documentElement.lang = uiLang;
    }
  }, [theme, uiLang]);

  // Cleanup object URLs on unmount or replacement
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const handleToggleTheme = () => {
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleSelectUiLang = (next: UiLang) => {
    setUiLang(next);
    try {
      window.localStorage.setItem(UI_LANG_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleSelectAudioLang = (next: AudioLang) => {
    if (isProcessing) return;
    stopPreviewAudio();
    setAudioLang(next);
    try {
      window.localStorage.setItem(AUDIO_LANG_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const applyPodcastDisabled = (
    code: "QUOTA" | "NO_KEY" | "INVALID_KEY",
    blockedUntil?: number,
    allowManualRetry = true
  ) => {
    setPodcastDisabledCode(code);
    setCanRetryPodcastCheck(allowManualRetry);
    setMode((prev) => (prev === "podcast-2host" ? "translate-read" : prev));

    if (blockedUntil && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          PODCAST_COOLDOWN_STORAGE_KEY,
          String(blockedUntil)
        );
      } catch {
        // ignore
      }
    }
  };

  const applyAiVoicesDisabled = (blockedUntil?: number) => {
    setAiVoicesDisabled(true);
    setFemaleHostSlot("EDGE_FEMALE");
    setMaleHostSlot("EDGE_MALE");
    setSingleVoiceSlot((prev) => {
      const opt = VOICE_SLOTS.find((v) => v.slot === prev);
      if (!opt || opt.engine === "edge") return prev;
      return opt.gender === "female" ? "EDGE_FEMALE" : "EDGE_MALE";
    });

    if (blockedUntil && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          AI_VOICE_COOLDOWN_STORAGE_KEY,
          String(blockedUntil)
        );
      } catch {
        // ignore
      }
    }
  };

  const recheckAllQuotas = async () => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(PODCAST_COOLDOWN_STORAGE_KEY);
        window.localStorage.removeItem(AI_VOICE_COOLDOWN_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    try {
      const [podRes, ttsRes] = await Promise.all([
        fetch("/api/podcast", { method: "GET" }),
        fetch("/api/tts", { method: "GET" }),
      ]);
      const podData = (await podRes.json()) as {
        available?: boolean;
        code?: PodcastErrorCode;
        blockedUntil?: number;
      };
      const ttsData = (await ttsRes.json()) as {
        geminiVoicesAvailable?: boolean;
        code?: TtsErrorCode;
        blockedUntil?: number;
      };

      if (podData.available === false) {
        if (podData.code === "NO_API_KEY") {
          applyPodcastDisabled("NO_KEY", undefined, false);
        } else if (podData.code === "QUOTA_EXCEEDED") {
          applyPodcastDisabled("QUOTA", podData.blockedUntil, true);
        }
      } else {
        setPodcastDisabledCode(null);
        setCanRetryPodcastCheck(false);
      }

      if (ttsData.geminiVoicesAvailable === false) {
        applyAiVoicesDisabled(ttsData.blockedUntil);
      } else {
        setAiVoicesDisabled(false);
        setFemaleHostSlot("Aoede");
        setMaleHostSlot("Charon");
        setSingleVoiceSlot("Charon");
      }
    } catch {
      // ignore transient network errors
    }
  };

  useEffect(() => {
    let cancelled = false;

    const initPreferencesAndQuotas = async () => {
      // Yield to async microtask before hydrating saved preferences & checking server quotas
      await Promise.resolve();
      if (cancelled) return;

      try {
        const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (savedTheme === "light" || savedTheme === "dark") {
          setTheme(savedTheme);
        } else if (
          window.matchMedia &&
          window.matchMedia("(prefers-color-scheme: light)").matches
        ) {
          setTheme("light");
        }

        const savedUi = window.localStorage.getItem(UI_LANG_STORAGE_KEY);
        if (savedUi === "tr" || savedUi === "en") {
          setUiLang(savedUi);
        }

        const savedAudio = window.localStorage.getItem(AUDIO_LANG_STORAGE_KEY);
        if (
          savedAudio === "tr" ||
          savedAudio === "en" ||
          savedAudio === "de" ||
          savedAudio === "fr" ||
          savedAudio === "es"
        ) {
          setAudioLang(savedAudio);
        }
      } catch {
        // ignore storage errors
      }

      try {
        const [podRes, ttsRes] = await Promise.all([
          fetch("/api/podcast", { method: "GET" }),
          fetch("/api/tts", { method: "GET" }),
        ]);
        const podData = (await podRes.json()) as {
          available?: boolean;
          code?: PodcastErrorCode;
          blockedUntil?: number;
        };
        const ttsData = (await ttsRes.json()) as {
          geminiVoicesAvailable?: boolean;
          code?: TtsErrorCode;
          blockedUntil?: number;
        };
        if (cancelled) return;

        let savedPodBlocked = 0;
        let savedVoiceBlocked = 0;
        try {
          savedPodBlocked = Number(
            window.localStorage.getItem(PODCAST_COOLDOWN_STORAGE_KEY) || "0"
          );
          savedVoiceBlocked = Number(
            window.localStorage.getItem(AI_VOICE_COOLDOWN_STORAGE_KEY) || "0"
          );
        } catch {
          // ignore
        }

        if (podData.available === false) {
          if (podData.code === "NO_API_KEY") {
            applyPodcastDisabled("NO_KEY", undefined, false);
          } else if (podData.code === "QUOTA_EXCEEDED") {
            applyPodcastDisabled("QUOTA", podData.blockedUntil, true);
          }
        } else if (savedPodBlocked > Date.now()) {
          applyPodcastDisabled("QUOTA", savedPodBlocked, true);
        }

        if (ttsData.geminiVoicesAvailable === false) {
          applyAiVoicesDisabled(ttsData.blockedUntil);
        } else if (savedVoiceBlocked > Date.now()) {
          applyAiVoicesDisabled(savedVoiceBlocked);
        }
      } catch {
        // Keep defaults on transient offline check
      }
    };

    void initPreferencesAndQuotas();
    return () => {
      cancelled = true;
    };
  }, []);

  const stopPreviewAudio = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewingSlot(null);
  };

  const handleVoicePreview = async (
    e: React.MouseEvent,
    targetSlot: VoiceSlotId
  ) => {
    e.stopPropagation();

    if (previewingSlot === targetSlot) {
      stopPreviewAudio();
      return;
    }

    stopPreviewAudio();
    setLoadingPreviewSlot(targetSlot);

    try {
      const actualVoice = resolveActualVoiceId(targetSlot, audioLang);
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: currentAudioLangCfg.previewSample,
          voice: actualVoice,
          audioLang,
          rate: selectedSpeed.rate,
          pitch: selectedTone.pitch,
          tone: selectedTone.toneKey,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
          code?: TtsErrorCode;
          blockedUntil?: number;
        };
        if (errBody.code === "TTS_QUOTA_EXCEEDED") {
          applyAiVoicesDisabled(errBody.blockedUntil);
        }
        throw new Error(errBody.error || "Preview failed.");
      }

      const buf = await res.arrayBuffer();
      const blob = new Blob([buf], { type: "audio/mpeg" });
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;

      const audio = new Audio(url);
      previewAudioRef.current = audio;
      setPreviewingSlot(targetSlot);

      audio.onended = () => stopPreviewAudio();
      audio.onerror = () => stopPreviewAudio();

      await audio.play();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Preview failed.");
      stopPreviewAudio();
    } finally {
      setLoadingPreviewSlot(null);
    }
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setErrorMessage(null);

    const lowerName = file.name.toLowerCase();
    const isPdf =
      file.type === "application/pdf" || lowerName.endsWith(".pdf");
    const isTextFile =
      file.type.startsWith("text/") ||
      lowerName.endsWith(".txt") ||
      lowerName.endsWith(".md");

    if (!isPdf && !isTextFile) {
      setErrorMessage(t.errInvalidFile);
      return;
    }

    try {
      setIsExtractingFile(true);
      setPdfProgress(null);

      if (isPdf) {
        const meta: PdfMetadata = await loadPdfMetadata(file);
        const initialEnd = Math.min(meta.numPages, PDF_PAGES_PER_CHAPTER);
        setPdfFile(file);
        setDocMeta({
          kind: "pdf",
          fileName: meta.fileName,
          fileSize: meta.fileSize,
          numPages: meta.numPages,
        });
        setStartPage(1);
        setEndPage(initialEnd);

        const extracted = await extractPdfText(
          file,
          1,
          initialEnd,
          (current, total) => setPdfProgress({ current, total })
        );

        if (!extracted.trim()) {
          setErrorMessage(t.errEmptyPdf);
        } else {
          loadSmartSlicedText(extracted);
        }
      } else {
        const raw = await file.text();
        const cleaned = normalizeText(raw);
        setPdfFile(null);
        setDocMeta({
          kind: "text",
          fileName: file.name,
          fileSize: file.size,
        });

        if (!cleaned) {
          setErrorMessage(t.errEmptyTxt);
        } else {
          loadSmartSlicedText(cleaned);
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "File read error.");
    } finally {
      setIsExtractingFile(false);
      setPdfProgress(null);
    }
  };

  const extractSpecificPdfRange = async (
    requestedStart: number,
    requestedEnd: number
  ) => {
    if (!pdfFile || !docMeta || docMeta.kind !== "pdf" || !docMeta.numPages) {
      return;
    }
    setErrorMessage(null);

    const safeStart = Math.max(1, Math.min(requestedStart, docMeta.numPages));
    const clampedMaxEnd = Math.min(
      docMeta.numPages,
      safeStart + MAX_MANUAL_PDF_PAGES - 1
    );
    const safeEnd = Math.max(safeStart, Math.min(requestedEnd, clampedMaxEnd));

    if (requestedEnd - safeStart + 1 > MAX_MANUAL_PDF_PAGES) {
      setErrorMessage(
        t.errMaxPagesClamped(MAX_MANUAL_PDF_PAGES, safeStart, safeEnd)
      );
    }

    setStartPage(safeStart);
    setEndPage(safeEnd);

    try {
      setIsExtractingFile(true);
      setPdfProgress({ current: 0, total: safeEnd - safeStart + 1 });
      const extracted = await extractPdfText(
        pdfFile,
        safeStart,
        safeEnd,
        (current, total) => setPdfProgress({ current, total })
      );
      if (!extracted.trim()) {
        setErrorMessage(t.errEmptyRange);
      } else {
        loadSmartSlicedText(extracted);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "PDF extraction error."
      );
    } finally {
      setIsExtractingFile(false);
      setPdfProgress(null);
    }
  };

  const handleReExtractRange = async () => {
    await extractSpecificPdfRange(startPage, endPage);
  };

  const clearUploadedFile = () => {
    setPdfFile(null);
    setDocMeta(null);
    setStartPage(1);
    setEndPage(1);
    setTextParts([]);
    setActiveTextPartIndex(0);
    setSourceText("");
    setErrorMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handlePasteFromClipboard = async () => {
    setErrorMessage(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        setDocMeta(null);
        setPdfFile(null);
        loadSmartSlicedText(clip);
      } else {
        setErrorMessage(t.errClipboardEmpty);
      }
    } catch {
      setErrorMessage(t.errClipboardPerm);
    }
  };

  const waitWithCountdown = async (seconds: number, signal: AbortSignal) => {
    for (let rem = seconds; rem > 0; rem--) {
      if (signal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      setProcessStatus(t.statusWaitingRpm(rem));
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 1000);
        const onAbort = () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        };
        signal.addEventListener("abort", onAbort, { once: true });
      });
    }
  };

  const synthesizeTurnListWithEdgeFallback = async (
    turns: PodcastTurn[],
    controller: AbortController
  ): Promise<ArrayBuffer[]> => {
    const ordered: ArrayBuffer[] = [];
    const femEdge = currentAudioLangCfg.edgeFemaleVoice;
    const maleEdge = currentAudioLangCfg.edgeMaleVoice;

    for (let i = 0; i < turns.length; i++) {
      if (controller.signal.aborted) break;
      const turn = turns[i];
      const v = turn.speaker === "female" ? femEdge : maleEdge;
      const ttsRes = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: turn.text,
          voice: v,
          audioLang,
          rate: selectedSpeed.rate,
          pitch: selectedTone.pitch,
          tone: selectedTone.toneKey,
        }),
        signal: controller.signal,
      });
      if (!ttsRes.ok) {
        const errBody = (await ttsRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errBody.error || "Fallback TTS failed.");
      }
      ordered.push(await ttsRes.arrayBuffer());
    }
    return ordered;
  };

  const handleGeneratePodcast = async (controller: AbortController) => {
    const cleanedSource = podcastClean
      ? cleanForPodcastListening(sourceText)
      : normalizeText(sourceText);

    if (!cleanedSource) {
      throw new Error(t.errNoInput);
    }

    const femaleOpt =
      VOICE_SLOTS.find((v) => v.slot === femaleHostSlot) ?? VOICE_SLOTS[0];
    const maleOpt =
      VOICE_SLOTS.find((v) => v.slot === maleHostSlot) ?? VOICE_SLOTS[4];

    const femaleDisplayName = getVoiceDisplayName(femaleOpt.slot, audioLang);
    const maleDisplayName = getVoiceDisplayName(maleOpt.slot, audioLang);

    const partsCount =
      podcastLength === "detailed" && cleanedSource.length > 34_000 ? 2 : 1;
    const sections = splitIntoBalancedSections(cleanedSource, partsCount);

    const allTurns: PodcastTurn[] = [];
    let generatedTitle = "";

    for (let p = 0; p < sections.length; p++) {
      if (controller.signal.aborted) break;

      const requestPodcastSection = async (isRetryAfterWait: boolean) => {
        setProcessStatus(
          sections.length > 1
            ? t.statusWritingScriptPart(p + 1, sections.length)
            : t.statusWritingScript(femaleDisplayName, maleDisplayName)
        );

        return fetch("/api/podcast", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: sections[p],
            targetLang: audioLang,
            femaleName: femaleDisplayName,
            maleName: maleDisplayName,
            length: podcastLength,
            partIndex: p,
            totalParts: sections.length,
            isRetryAfterWait,
          }),
          signal: controller.signal,
        });
      };

      let res = await requestPodcastSection(false);

      if (!res.ok) {
        const firstErr = (await res.json().catch(() => ({}))) as {
          error?: string;
          code?: PodcastErrorCode;
          retryAfterSeconds?: number;
          blockedUntil?: number;
        };

        if (firstErr.code === "RATE_LIMITED_RPM") {
          await waitWithCountdown(
            firstErr.retryAfterSeconds ?? 26,
            controller.signal
          );
          res = await requestPodcastSection(true);
        } else {
          if (firstErr.code === "QUOTA_EXCEEDED") {
            applyPodcastDisabled("QUOTA", firstErr.blockedUntil, true);
          } else if (firstErr.code === "NO_API_KEY") {
            applyPodcastDisabled("NO_KEY", undefined, false);
          } else if (firstErr.code === "INVALID_API_KEY") {
            applyPodcastDisabled("INVALID_KEY", undefined, false);
          }
          throw new Error(firstErr.error || "Podcast generation failed.");
        }
      }

      if (!res.ok) {
        const retryErr = (await res.json().catch(() => ({}))) as {
          error?: string;
          code?: PodcastErrorCode;
          blockedUntil?: number;
        };
        if (retryErr.code === "QUOTA_EXCEEDED") {
          applyPodcastDisabled("QUOTA", retryErr.blockedUntil, true);
        }
        throw new Error(retryErr.error || "Podcast generation failed.");
      }

      const data = (await res.json()) as PodcastScriptResponse;
      if (!generatedTitle && data.episodeTitle) {
        generatedTitle = data.episodeTitle;
      }
      allTurns.push(...data.turns);
    }

    if (allTurns.length === 0) {
      throw new Error("Empty podcast script.");
    }

    setEpisodeTitle(generatedTitle);
    const labeledTurns = allTurns.map((turn) => ({
      speaker: turn.speaker,
      speakerName:
        turn.speaker === "female" ? femaleDisplayName : maleDisplayName,
      text: turn.text,
    }));
    setPodcastTurnsOutput(labeledTurns);

    const useGeminiMultiSpeaker =
      femaleOpt.engine === "gemini" &&
      maleOpt.engine === "gemini" &&
      !aiVoicesDisabled;

    const audioParts: ArrayBuffer[] = [];

    if (useGeminiMultiSpeaker) {
      const turnBatches = chunkArray(allTurns, 16);
      setTotalChunks(turnBatches.length);
      setCompletedChunks(0);

      for (let b = 0; b < turnBatches.length; b++) {
        if (controller.signal.aborted) break;

        const sendMultiSpeakerBatch = async (isRetryAfterWait: boolean) => {
          setProcessStatus(
            t.statusRecordingAiScene(
              femaleDisplayName,
              maleDisplayName,
              b + 1,
              turnBatches.length
            )
          );

          return fetch("/api/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              turns: turnBatches[b],
              femaleVoice: femaleOpt.slot,
              maleVoice: maleOpt.slot,
              audioLang,
              rate: selectedSpeed.rate,
              tone: selectedTone.toneKey,
              isRetryAfterWait,
            }),
            signal: controller.signal,
          });
        };

        let ttsRes = await sendMultiSpeakerBatch(false);

        if (!ttsRes.ok) {
          let errBody = (await ttsRes.json().catch(() => ({}))) as {
            error?: string;
            code?: TtsErrorCode;
            retryAfterSeconds?: number;
            blockedUntil?: number;
          };

          if (errBody.code === "TTS_RATE_LIMITED_RPM") {
            await waitWithCountdown(
              errBody.retryAfterSeconds ?? 26,
              controller.signal
            );
            ttsRes = await sendMultiSpeakerBatch(true);
            if (!ttsRes.ok) {
              errBody = (await ttsRes.json().catch(() => ({}))) as {
                error?: string;
                code?: TtsErrorCode;
                blockedUntil?: number;
              };
            }
          }

          if (!ttsRes.ok) {
            if (
              errBody.code === "TTS_QUOTA_EXCEEDED" ||
              errBody.code === "TTS_RATE_LIMITED_RPM"
            ) {
              applyAiVoicesDisabled(errBody.blockedUntil);
              const remainingTurns = turnBatches.slice(b).flat();
              setProcessStatus(t.statusFallbackVoices);
              const fallbackBuffers = await synthesizeTurnListWithEdgeFallback(
                remainingTurns,
                controller
              );
              audioParts.push(...fallbackBuffers);
              setCompletedChunks(turnBatches.length);
              break;
            }

            throw new Error(errBody.error || "Podcast TTS failed.");
          }
        }

        audioParts.push(await ttsRes.arrayBuffer());
        setCompletedChunks(b + 1);
      }
    } else {
      setTotalChunks(allTurns.length);
      setCompletedChunks(0);

      for (let i = 0; i < allTurns.length; i++) {
        if (controller.signal.aborted) break;
        const turn = allTurns[i];
        const chosenSlot =
          turn.speaker === "female" ? femaleHostSlot : maleHostSlot;
        const actualVoice = resolveActualVoiceId(chosenSlot, audioLang);
        const speakerLabel =
          turn.speaker === "female" ? femaleDisplayName : maleDisplayName;

        setProcessStatus(
          t.statusVoicingTurn(speakerLabel, i + 1, allTurns.length)
        );

        const ttsRes = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: turn.text,
            voice: actualVoice,
            audioLang,
            rate: selectedSpeed.rate,
            pitch: selectedTone.pitch,
            tone: selectedTone.toneKey,
          }),
          signal: controller.signal,
        });

        if (!ttsRes.ok) {
          const errBody = (await ttsRes.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(errBody.error || "Dialogue TTS failed.");
        }

        audioParts.push(await ttsRes.arrayBuffer());
        setCompletedChunks(i + 1);
      }
    }

    if (audioParts.length > 0) {
      const mergedBlob = new Blob(audioParts, { type: "audio/mpeg" });
      const url = URL.createObjectURL(mergedBlob);
      const baseName = buildAudioBaseName(docMeta, sourceText, generatedTitle);
      const partTag =
        docMeta?.kind === "pdf" &&
        docMeta.numPages &&
        (startPage !== 1 || endPage !== docMeta.numPages)
          ? `-p${startPage}-${endPage}`
          : textParts.length > 1
            ? `-part-${activeTextPartIndex + 1}`
            : "";
      const fSlug = slugifyText(femaleDisplayName, 12);
      const mSlug = slugifyText(maleDisplayName, 12);
      setAudioUrl(url);
      setAudioSize(mergedBlob.size);
      setAudioFileName(
        `${baseName}${partTag}-${audioLang}-podcast-${fSlug}-${mSlug}.mp3`
      );
      setIsPartialAudio(controller.signal.aborted);
    }
  };

  const handleGenerate = async () => {
    stopPreviewAudio();
    setErrorMessage(null);

    if (!sourceText.trim()) {
      setErrorMessage(t.errNoInput);
      return;
    }

    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let wakeLockSentinel: WakeLockSentinel | null = null;
    if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
      try {
        wakeLockSentinel = await navigator.wakeLock.request("screen");
      } catch {
        // ignore
      }
    }

    const releaseWakeLock = () => {
      if (wakeLockSentinel) {
        void wakeLockSentinel.release().catch(() => {});
        wakeLockSentinel = null;
      }
    };

    setIsProcessing(true);
    setIsPartialAudio(false);
    setCompletedChunks(0);
    setTotalChunks(0);
    setEpisodeTitle("");
    setTranslatedOutput("");
    setPodcastTurnsOutput([]);
    setShowTranscript(false);

    if (mode === "podcast-2host") {
      try {
        await handleGeneratePodcast(controller);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setErrorMessage(
            err instanceof Error ? err.message : "Podcast generation failed."
          );
        }
      } finally {
        releaseWakeLock();
        setIsProcessing(false);
        setProcessStatus("");
        abortControllerRef.current = null;
      }
      return;
    }

    // Single-voice verbatim mode (translate-read or direct-read)
    const chunks = splitIntoChunks(
      sourceText,
      chunkSizeForSingleMode,
      podcastClean
    );
    if (chunks.length === 0) {
      releaseWakeLock();
      setIsProcessing(false);
      setErrorMessage(t.errNoInput);
      return;
    }

    setTotalChunks(chunks.length);
    const audioParts: ArrayBuffer[] = [];
    const translatedParts: string[] = [];
    let activeSlotForRun: VoiceSlotId = singleVoiceSlot;

    try {
      for (let i = 0; i < chunks.length; i++) {
        if (controller.signal.aborted) break;

        let textForTts = chunks[i];

        if (mode === "translate-read") {
          setProcessStatus(t.statusTranslatingChunk(i + 1, chunks.length));

          const trRes = await fetch("/api/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: chunks[i],
              sourceLang: "auto",
              targetLang: audioLang,
            }),
            signal: controller.signal,
          });

          if (!trRes.ok) {
            const errBody = (await trRes.json().catch(() => ({}))) as {
              error?: string;
            };
            throw new Error(errBody.error || "Translation failed.");
          }

          const trData = (await trRes.json()) as { translatedText: string };
          textForTts = trData.translatedText;
          translatedParts.push(textForTts);
          setTranslatedOutput(translatedParts.join("\n\n"));
        }

        if (controller.signal.aborted) break;

        setProcessStatus(t.statusVoicingChunk(i + 1, chunks.length));

        const callSingleChunkTts = async (
          slotToUse: VoiceSlotId,
          isRetryAfterWait: boolean
        ) =>
          fetch("/api/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: textForTts,
              voice: resolveActualVoiceId(slotToUse, audioLang),
              audioLang,
              rate: selectedSpeed.rate,
              pitch: selectedTone.pitch,
              tone: selectedTone.toneKey,
              isRetryAfterWait,
            }),
            signal: controller.signal,
          });

        let ttsRes = await callSingleChunkTts(activeSlotForRun, false);

        if (!ttsRes.ok) {
          let errBody = (await ttsRes.json().catch(() => ({}))) as {
            error?: string;
            code?: TtsErrorCode;
            retryAfterSeconds?: number;
            blockedUntil?: number;
          };

          if (errBody.code === "TTS_RATE_LIMITED_RPM") {
            await waitWithCountdown(
              errBody.retryAfterSeconds ?? 26,
              controller.signal
            );
            ttsRes = await callSingleChunkTts(activeSlotForRun, true);
            if (!ttsRes.ok) {
              errBody = (await ttsRes.json().catch(() => ({}))) as {
                error?: string;
                code?: TtsErrorCode;
                blockedUntil?: number;
              };
            }
          }

          if (!ttsRes.ok) {
            if (
              errBody.code === "TTS_QUOTA_EXCEEDED" ||
              errBody.code === "TTS_RATE_LIMITED_RPM"
            ) {
              applyAiVoicesDisabled(errBody.blockedUntil);
              const fallbackSlot: VoiceSlotId =
                singleVoiceMeta.gender === "female"
                  ? "EDGE_FEMALE"
                  : "EDGE_MALE";
              activeSlotForRun = fallbackSlot;
              ttsRes = await callSingleChunkTts(fallbackSlot, false);
            } else {
              throw new Error(errBody.error || "TTS failed.");
            }
          }
        }

        if (!ttsRes.ok) {
          throw new Error("TTS failed.");
        }

        const audioBuffer = await ttsRes.arrayBuffer();
        audioParts.push(audioBuffer);
        setCompletedChunks(i + 1);
      }

      if (audioParts.length > 0) {
        const mergedBlob = new Blob(audioParts, { type: "audio/mpeg" });
        const url = URL.createObjectURL(mergedBlob);
        const baseName = buildAudioBaseName(docMeta, sourceText);
        const voiceSlug = slugifyText(
          getVoiceDisplayName(activeSlotForRun, audioLang),
          14
        );
        const rangeSuffix =
          docMeta?.kind === "pdf" &&
          docMeta.numPages &&
          (startPage !== 1 || endPage !== docMeta.numPages)
            ? `-p${startPage}-${endPage}`
            : textParts.length > 1
              ? `-part-${activeTextPartIndex + 1}`
              : "";

        setAudioUrl(url);
        setAudioSize(mergedBlob.size);
        setAudioFileName(
          `${baseName}${rangeSuffix}-${audioLang}-${voiceSlug}.mp3`
        );
        setIsPartialAudio(audioParts.length < chunks.length);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        if (audioParts.length > 0) {
          const mergedBlob = new Blob(audioParts, { type: "audio/mpeg" });
          const url = URL.createObjectURL(mergedBlob);
          setAudioUrl(url);
          setAudioSize(mergedBlob.size);
          setAudioFileName(`partial-${audioLang}.mp3`);
          setIsPartialAudio(true);
        }
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : "Unexpected error."
        );
        if (audioParts.length > 0) {
          const mergedBlob = new Blob(audioParts, { type: "audio/mpeg" });
          const url = URL.createObjectURL(mergedBlob);
          setAudioUrl(url);
          setAudioSize(mergedBlob.size);
          setAudioFileName(`partial-${audioLang}.mp3`);
          setIsPartialAudio(true);
        }
      }
    } finally {
      releaseWakeLock();
      setIsProcessing(false);
      setProcessStatus("");
      abortControllerRef.current = null;
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleCopyTranscript = async () => {
    const textToCopy =
      podcastTurnsOutput.length > 0
        ? podcastTurnsOutput
            .map((turn) => `${turn.speakerName}: ${turn.text}`)
            .join("\n\n")
        : translatedOutput;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const podcastDisabledLabel =
    podcastDisabledCode === "QUOTA"
      ? t.quotaExceededBadge
      : podcastDisabledCode === "NO_KEY"
        ? t.noApiKeyBadge
        : podcastDisabledCode === "INVALID_KEY"
          ? t.invalidApiKeyBadge
          : null;

  const progressPercent =
    totalChunks > 0 ? Math.round((completedChunks / totalChunks) * 100) : 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors duration-200 selection:bg-indigo-500/20 dark:bg-slate-950 dark:text-slate-100 dark:selection:bg-indigo-500/30">
      <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6 sm:py-9">
        {/* Top Bar: UI Language Switcher + Light/Dark Theme Switcher */}
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/25 bg-indigo-500/10 px-3 py-1 text-[11px] font-medium text-indigo-700 dark:border-indigo-500/30 dark:text-indigo-300">
            <Headphones className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t.badgeTop}</span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* UI Language Toggle (TR / EN) */}
            <div
              className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
              role="group"
              aria-label="Interface language"
            >
              {(["tr", "en"] as const).map((lng) => (
                <button
                  key={lng}
                  type="button"
                  onClick={() => handleSelectUiLang(lng)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold uppercase transition ${
                    uiLang === lng
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  {lng}
                </button>
              ))}
            </div>

            {/* Theme Toggle (Light / Dark) */}
            <button
              type="button"
              onClick={handleToggleTheme}
              title={theme === "dark" ? t.themeLight : t.themeDark}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:border-slate-300 hover:text-slate-950 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">{t.themeLight}</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="hidden sm:inline">{t.themeDark}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Header */}
        <header className="mb-6 text-center sm:mb-8">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
            {t.title}
          </h1>
          <p className="mt-2 text-sm text-slate-600 sm:text-base dark:text-slate-400">
            {t.subtitle}
          </p>
        </header>

        {/* Main Card */}
        <main className="space-y-5">
          {/* Section 1: Output Language & Mode Selector */}
          <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/70 dark:shadow-none">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.section1Title}
            </label>

            {/* Output Spoken Language Selector (TR / EN / DE / FR / ES) */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                <Globe className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                <span>{t.outputLangLabel}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {AUDIO_LANG_LIST.map((langItem) => {
                  const isActive = audioLang === langItem.code;
                  return (
                    <button
                      key={langItem.code}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => handleSelectAudioLang(langItem.code)}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                        isActive
                          ? "border-indigo-500 bg-indigo-50 text-indigo-950 shadow-xs dark:bg-indigo-500/20 dark:text-white"
                          : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      <span>{langItem.flag}</span>
                      <span>{langItem.nativeLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Featured 2-Host Podcast Card */}
            <div className="relative">
              <button
                type="button"
                disabled={isProcessing || Boolean(podcastDisabledLabel)}
                onClick={() => {
                  if (!podcastDisabledLabel) setMode("podcast-2host");
                }}
                className={`flex w-full items-center gap-3.5 rounded-xl border p-3.5 text-left transition ${
                  podcastDisabledLabel
                    ? "cursor-not-allowed border-slate-200 bg-slate-100/70 text-slate-400 opacity-70 dark:border-slate-800/80 dark:bg-slate-950/40 dark:text-slate-500"
                    : mode === "podcast-2host"
                      ? "border-indigo-500 bg-indigo-50/90 text-slate-900 shadow-xs shadow-indigo-500/10 dark:bg-indigo-500/15 dark:text-white"
                      : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700"
                }`}
              >
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                    podcastDisabledLabel
                      ? "bg-slate-200 text-slate-400 dark:bg-slate-900 dark:text-slate-600"
                      : mode === "podcast-2host"
                        ? "bg-indigo-600 text-white dark:bg-indigo-500"
                        : "bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  <Mic2 className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">
                      {t.podcastCardTitle}
                    </span>
                    {podcastDisabledLabel ? (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                        {podcastDisabledLabel}
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                        {t.podcastCardBadge}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {podcastDisabledLabel
                      ? t.podcastCardDisabledDesc
                      : t.podcastCardDesc(targetLangDisplayName)}
                  </div>
                </div>
              </button>

              {(podcastDisabledLabel || aiVoicesDisabled) &&
                (canRetryPodcastCheck || aiVoicesDisabled) &&
                !isProcessing && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => void recheckAllQuotas()}
                      className="text-[11px] font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
                    >
                      {t.recheckQuotaBtn}
                    </button>
                  </div>
                )}
            </div>

            {/* Verbatim Modes */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setMode("translate-read")}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                  mode === "translate-read"
                    ? "border-indigo-500 bg-indigo-50/90 text-slate-900 shadow-xs shadow-indigo-500/10 dark:bg-indigo-500/15 dark:text-white"
                    : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700"
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    mode === "translate-read"
                      ? "bg-indigo-600 text-white dark:bg-indigo-500"
                      : "bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  <Languages className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold">
                    {t.translateModeTitle(targetLangDisplayName)}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t.translateModeDesc(targetLangDisplayName)}
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setMode("direct-read")}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                  mode === "direct-read"
                    ? "border-indigo-500 bg-indigo-50/90 text-slate-900 shadow-xs shadow-indigo-500/10 dark:bg-indigo-500/15 dark:text-white"
                    : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700"
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    mode === "direct-read"
                      ? "bg-indigo-600 text-white dark:bg-indigo-500"
                      : "bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  <Volume2 className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold">
                    {t.directModeTitle(targetLangDisplayName)}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t.directModeDesc}
                  </div>
                </div>
              </button>
            </div>

            {/* Podcast Length Picker */}
            {mode === "podcast-2host" && (
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800/80">
                <span className="mb-2 block text-xs text-slate-500 dark:text-slate-400">
                  {t.podcastLengthLabel}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {PODCAST_LENGTH_IDS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setPodcastLength(opt.id)}
                      className={`rounded-xl border px-2.5 py-2 text-center transition ${
                        podcastLength === opt.id
                          ? "border-indigo-500 bg-indigo-50 text-indigo-950 dark:bg-indigo-500/20 dark:text-white"
                          : "border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
                      }`}
                    >
                      <div className="text-xs font-semibold">
                        {t[opt.labelKey]}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {uiLang === "tr" ? opt.descTr : opt.descEn}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Section 2: Unified Text & PDF/TXT Upload */}
          <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/70 dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.section2Title}
              </span>
              <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={podcastClean}
                  disabled={isProcessing}
                  onChange={(e) => setPodcastClean(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 bg-white text-indigo-600 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-500"
                />
                {t.smartCleanLabel}
              </label>
            </div>

            {/* File Dropzone or Loaded File Card */}
            {!docMeta ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const dropped = e.dataTransfer.files?.[0] ?? null;
                  void handleFileSelected(dropped);
                }}
                onClick={() => {
                  if (!isProcessing && !isExtractingFile) {
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3.5 transition ${
                  isDragging
                    ? "border-indigo-500 bg-indigo-50 dark:border-indigo-400 dark:bg-indigo-500/10"
                    : "border-slate-300 bg-slate-50/70 hover:border-indigo-400 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950/60 dark:hover:border-indigo-500/60 dark:hover:bg-slate-950"
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                    {isExtractingFile ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Upload className="h-5 w-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {isExtractingFile ? t.readingFile : t.uploadPromptTitle}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {t.uploadPromptSub}
                    </p>
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,text/plain,text/markdown,.pdf,.txt,.md"
                  className="hidden"
                  onChange={(e) =>
                    void handleFileSelected(e.target.files?.[0] ?? null)
                  }
                />
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/80">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {docMeta.fileName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {docMeta.kind === "pdf" && docMeta.numPages
                          ? `${docMeta.numPages} ${t.pagesUnit} · `
                          : `${t.textFileLabel} · `}
                        {formatBytes(docMeta.fileSize)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isProcessing || isExtractingFile}
                    onClick={clearUploadedFile}
                    className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-200/70 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-rose-400"
                    title={t.removeFileTitle}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {/* Auto-Split Chapter Selector for Large PDFs */}
                {pdfChapters.length > 1 && (
                  <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800/80">
                    <span className="block text-xs font-medium text-indigo-600 dark:text-indigo-300">
                      {t.autoSplitPdfLabel(
                        pdfChapters.length,
                        PDF_PAGES_PER_CHAPTER
                      )}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {pdfChapters.map((ch) => {
                        const isActiveChapter =
                          startPage === ch.start && endPage === ch.end;
                        return (
                          <button
                            key={ch.index}
                            type="button"
                            disabled={isProcessing || isExtractingFile}
                            onClick={() =>
                              void extractSpecificPdfRange(ch.start, ch.end)
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                              isActiveChapter
                                ? "border-indigo-500 bg-indigo-600 text-white dark:bg-indigo-500/20 dark:text-white"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
                            }`}
                          >
                            {t.chapterBtn(ch.index + 1)}{" "}
                            <span className="text-[11px] opacity-80">
                              ({ch.start}–{ch.end})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Manual Page Range Selector */}
                {docMeta.kind === "pdf" &&
                  docMeta.numPages &&
                  docMeta.numPages > 1 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-800/80">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {t.customRangeLabel(MAX_MANUAL_PDF_PAGES)}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={docMeta.numPages}
                        value={startPage}
                        disabled={isProcessing || isExtractingFile}
                        onChange={(e) =>
                          setStartPage(
                            Math.max(
                              1,
                              Number.parseInt(e.target.value, 10) || 1
                            )
                          )
                        }
                        className="w-16 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-center text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="text-xs text-slate-400">–</span>
                      <input
                        type="number"
                        min={1}
                        max={docMeta.numPages}
                        value={endPage}
                        disabled={isProcessing || isExtractingFile}
                        onChange={(e) =>
                          setEndPage(
                            Math.min(
                              docMeta.numPages ?? 1,
                              Number.parseInt(e.target.value, 10) ||
                                (docMeta.numPages ?? 1)
                            )
                          )
                        }
                        className="w-16 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-center text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={isProcessing || isExtractingFile}
                        onClick={() => void handleReExtractRange()}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-indigo-600 transition hover:bg-slate-100 disabled:opacity-50 dark:border-transparent dark:bg-slate-800 dark:text-indigo-300 dark:hover:bg-slate-700"
                      >
                        {t.applyRangeBtn}
                      </button>
                    </div>
                  )}

                {isExtractingFile && pdfProgress && (
                  <div className="mt-3 text-xs text-indigo-600 dark:text-indigo-300">
                    {t.extractingPages(pdfProgress.current, pdfProgress.total)}
                  </div>
                )}
              </div>
            )}

            {/* Auto-Split Parts Selector for Long Pasted Text */}
            {textParts.length > 1 && (
              <div className="space-y-2 rounded-xl border border-indigo-500/30 bg-indigo-50/70 p-3 dark:bg-indigo-500/10">
                <p className="text-xs font-medium text-indigo-800 dark:text-indigo-200">
                  {t.autoSplitTextLabel(textParts.length)}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {textParts.map((part, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => {
                        setActiveTextPartIndex(idx);
                        setSourceText(part);
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        activeTextPartIndex === idx
                          ? "border-indigo-500 bg-indigo-600 text-white dark:border-indigo-400 dark:bg-indigo-500"
                          : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600"
                      }`}
                    >
                      {t.textPartBtn(idx + 1, textParts.length)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Always-Visible Textarea + Quick Paste / Clear Controls */}
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="source-text"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  {docMeta
                    ? docMeta.kind === "pdf" &&
                      docMeta.numPages &&
                      docMeta.numPages > PDF_PAGES_PER_CHAPTER
                      ? t.selectedChapterTextLabel(startPage, endPage)
                      : t.extractedFileTextLabel
                    : mode === "direct-read"
                      ? t.sourceTextDirectLabel(targetLangDisplayName)
                      : t.sourceTextAnyLangLabel}
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => void handlePasteFromClipboard()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100/80 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-400 hover:text-slate-950 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-indigo-500/60 dark:hover:text-white"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    {t.pasteBtn}
                  </button>
                  {sourceText.length > 0 && !isProcessing && (
                    <button
                      type="button"
                      onClick={() => {
                        setSourceText("");
                        setTextParts([]);
                        setActiveTextPartIndex(0);
                        setDocMeta(null);
                        setPdfFile(null);
                        if (fileInputRef.current) {
                          fileInputRef.current.value = "";
                        }
                      }}
                      className="rounded-lg px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-200/60 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-rose-400"
                    >
                      {t.clearBtn}
                    </button>
                  )}
                </div>
              </div>

              <textarea
                id="source-text"
                rows={8}
                disabled={isProcessing}
                value={sourceText}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.length > 28_000 && textParts.length === 0) {
                    loadSmartSlicedText(val);
                  } else {
                    setSourceText(val);
                  }
                }}
                placeholder={
                  mode === "podcast-2host"
                    ? t.placeholderPodcast
                    : mode === "translate-read"
                      ? t.placeholderTranslate
                      : t.placeholderDirect
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm leading-relaxed text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none disabled:opacity-60 dark:border-slate-800 dark:bg-slate-950/90 dark:text-slate-100 dark:placeholder-slate-500 dark:focus:bg-slate-950"
              />

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {sourceText.length.toLocaleString(
                    uiLang === "tr" ? "tr-TR" : "en-US"
                  )}{" "}
                  {t.charsLabel}
                  {mode !== "podcast-2host" &&
                    ` · ${chunksPreview.length} ${t.chunksLabel}`}
                </span>
                <span>
                  {t.estDurationLabel} {estimatedDuration}
                </span>
              </div>
            </div>
          </section>

          {/* Section 3: Voice, Tone & Speed Settings */}
          <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/70 dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {mode === "podcast-2host"
                  ? t.section3TitlePodcast
                  : t.section3TitleSingle}
              </label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {aiVoicesDisabled ? t.aiQuotaFallbackHint : t.previewHint}
              </span>
            </div>

            {/* Voice Columns: Left = Female, Right = Male */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
              {(["female", "male"] as const).map((genderGroup) => (
                <div key={genderGroup} className="space-y-2">
                  <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                    {mode === "podcast-2host"
                      ? genderGroup === "female"
                        ? t.host1Female
                        : t.host2Male
                      : genderGroup === "female"
                        ? t.femaleVoicesCol
                        : t.maleVoicesCol}
                  </span>
                  <div className="space-y-2">
                    {VOICE_SLOTS.filter(
                      (opt) => opt.gender === genderGroup
                    ).map((opt) => {
                      const isLocked =
                        opt.engine === "gemini" && aiVoicesDisabled;

                      const isSelected =
                        mode === "podcast-2host"
                          ? genderGroup === "female"
                            ? femaleHostSlot === opt.slot
                            : maleHostSlot === opt.slot
                          : singleVoiceSlot === opt.slot;

                      const isLoadingPrev = loadingPreviewSlot === opt.slot;
                      const isPlayingPrev = previewingSlot === opt.slot;
                      const displayName = getVoiceDisplayName(
                        opt.slot,
                        audioLang
                      );

                      const selectThisVoice = () => {
                        if (isProcessing || isLocked) return;
                        if (mode === "podcast-2host") {
                          if (genderGroup === "female") {
                            setFemaleHostSlot(opt.slot);
                          } else {
                            setMaleHostSlot(opt.slot);
                          }
                        } else {
                          setSingleVoiceSlot(opt.slot);
                        }
                      };

                      return (
                        <div
                          key={opt.slot}
                          role="button"
                          tabIndex={isLocked ? -1 : 0}
                          onClick={selectThisVoice}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              selectThisVoice();
                            }
                          }}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2.5 transition sm:px-3.5 ${
                            isLocked
                              ? "cursor-not-allowed border-slate-200 bg-slate-100/60 text-slate-400 opacity-55 dark:border-slate-800/70 dark:bg-slate-950/30 dark:text-slate-600"
                              : isSelected
                                ? "cursor-pointer border-indigo-500 bg-indigo-50/90 text-slate-900 shadow-xs shadow-indigo-500/10 dark:bg-indigo-500/15 dark:text-white"
                                : "cursor-pointer border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold">
                                {displayName}
                              </span>
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                  isLocked
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                    : opt.engine === "gemini"
                                      ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                      : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                                }`}
                              >
                                {isLocked
                                  ? t.badgeQuotaFull
                                  : opt.engine === "gemini"
                                    ? t.badgeAiHuman
                                    : t.badgeUnlimited}
                              </span>
                            </div>
                            <div className="truncate text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                              {t[opt.descKey]}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isProcessing || isLoadingPrev || isLocked}
                            onClick={(e) => void handleVoicePreview(e, opt.slot)}
                            title={t.previewBtnTitle}
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition sm:h-8 sm:w-8 ${
                              isPlayingPrev
                                ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                : "border-slate-200 bg-white text-slate-600 hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-400 dark:hover:text-white"
                            }`}
                          >
                            {isLoadingPrev ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : isPlayingPrev ? (
                              <Square className="h-3 w-3 fill-current" />
                            ) : (
                              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Tone & Speed Row */}
            <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
              <div className="space-y-2">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  {t.toneLabel}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {TONE_OPTIONS.map((opt, idx) => (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setToneIndex(idx)}
                      className={`rounded-xl border px-2 py-2 text-center text-xs font-semibold transition ${
                        toneIndex === idx
                          ? "border-indigo-500 bg-indigo-50 text-indigo-950 dark:bg-indigo-500/20 dark:text-white"
                          : "border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
                      }`}
                    >
                      {t[opt.key]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  {t.speedLabel}
                </span>
                <div className="grid grid-cols-5 gap-1.5">
                  {SPEED_OPTIONS.map((opt, idx) => (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setSpeedIndex(idx)}
                      className={`rounded-xl border py-2 text-center text-xs font-semibold transition ${
                        speedIndex === idx
                          ? "border-indigo-500 bg-indigo-50 text-indigo-950 dark:bg-indigo-500/20 dark:text-white"
                          : "border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Error Banner */}
          {errorMessage && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-800 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Action / Progress */}
          <div className="space-y-3">
            {!isProcessing ? (
              <button
                type="button"
                disabled={isExtractingFile || !sourceText.trim()}
                onClick={() => void handleGenerate()}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-4 text-base font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
              >
                <Sparkles className="h-5 w-5" />
                {mode === "podcast-2host"
                  ? t.generatePodcastBtn(targetLangDisplayName)
                  : mode === "translate-read"
                    ? t.generateTranslateBtn(targetLangDisplayName)
                    : t.generateDirectBtn(targetLangDisplayName)}
              </button>
            ) : (
              <div className="rounded-2xl border border-indigo-500/30 bg-white p-4 shadow-xs dark:bg-slate-900 dark:shadow-none">
                <div className="mb-2 flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 font-medium text-indigo-700 dark:text-indigo-300">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {processStatus || t.preparing}
                  </span>
                  {totalChunks > 0 && (
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      %{progressPercent} ({completedChunks}/{totalChunks})
                    </span>
                  )}
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full bg-indigo-600 transition-all duration-300 dark:bg-indigo-500 ${
                      totalChunks === 0 ? "w-1/4 animate-pulse" : ""
                    }`}
                    style={
                      totalChunks > 0
                        ? { width: `${Math.max(5, progressPercent)}%` }
                        : undefined
                    }
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-rose-500/50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-rose-300"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    {t.stopBtn}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Audio Player & Download Card */}
          {audioUrl && (
            <section className="rounded-2xl border border-emerald-500/35 bg-emerald-50/70 p-4 sm:p-5 dark:border-emerald-500/30 dark:bg-emerald-950/20">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-emerald-800 dark:text-emerald-300">
                    {isPartialAudio
                      ? t.partialReady
                      : episodeTitle
                        ? `${t.podcastReadyPrefix} ${episodeTitle}`
                        : t.mp3Ready}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {audioFileName} · {formatBytes(audioSize)}
                  </p>
                </div>
                <a
                  href={audioUrl}
                  download={audioFileName}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-emerald-600/20 transition hover:bg-emerald-500 active:scale-[0.99] dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
                >
                  <Download className="h-4 w-4" />
                  {t.downloadMp3Btn}
                </a>
              </div>

              <audio
                controls
                src={audioUrl}
                className="mt-2 w-full rounded-lg"
                preload="metadata"
              />

              {(podcastTurnsOutput.length > 0 || translatedOutput) && (
                <div className="mt-4 border-t border-emerald-500/20 pt-3 dark:border-slate-800/80">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowTranscript((v) => !v)}
                      className="text-xs font-medium text-indigo-700 hover:text-indigo-600 dark:text-indigo-300 dark:hover:text-indigo-200"
                    >
                      {showTranscript
                        ? podcastTurnsOutput.length > 0
                          ? t.hidePodcastScript
                          : t.hideTranslatedText
                        : podcastTurnsOutput.length > 0
                          ? t.showPodcastScript
                          : t.showTranslatedText}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyTranscript()}
                      className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          {t.copiedBtn}
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          {t.copyTextBtn}
                        </>
                      )}
                    </button>
                  </div>

                  {showTranscript &&
                    (podcastTurnsOutput.length > 0 ? (
                      <div className="mt-2 max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-white/90 p-3 text-xs leading-relaxed dark:border-slate-800 dark:bg-slate-950/80">
                        {podcastTurnsOutput.map((turn, idx) => (
                          <div key={idx} className="space-y-0.5">
                            <span
                              className={`font-semibold ${
                                turn.speaker === "female"
                                  ? "text-indigo-600 dark:text-indigo-300"
                                  : "text-emerald-700 dark:text-emerald-300"
                              }`}
                            >
                              {turn.speakerName}:
                            </span>{" "}
                            <span className="text-slate-800 dark:text-slate-200">
                              {turn.text}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-white/90 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/80 dark:text-slate-300">
                        {translatedOutput}
                      </div>
                    ))}
                </div>
              )}
            </section>
          )}
        </main>

        <footer className="mt-8 text-center text-xs text-slate-500">
          {t.footerNote}
        </footer>
      </div>
    </div>
  );
}
