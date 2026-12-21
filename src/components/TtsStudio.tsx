"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileText,
  Headphones,
  Languages,
  Loader2,
  Mic2,
  Play,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import {
  cleanForPodcastListening,
  estimateAudioMinutes,
  formatBytes,
  normalizeText,
  splitIntoChunks,
} from "@/lib/text-chunker";
import {
  extractPdfText,
  loadPdfMetadata,
  type PdfMetadata,
} from "@/lib/pdf-extractor";
import type {
  PodcastErrorCode,
  PodcastLength,
  PodcastScriptResponse,
  PodcastTurn,
} from "@/app/api/podcast/route";
import type { TtsErrorCode } from "@/app/api/tts/route";

type Mode = "podcast-2host" | "en-to-tr" | "tr-direct";

type VoiceId =
  | "Aoede"
  | "Kore"
  | "Leda"
  | "Charon"
  | "Puck"
  | "Orus"
  | "tr-TR-EmelNeural"
  | "tr-TR-AhmetNeural";

interface VoiceOption {
  id: VoiceId;
  engine: "gemini" | "edge";
  gender: "female" | "male";
  shortSlug: string;
  name: string;
  desc: string;
  badge: string;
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
  { label: "Podcast · Sıcak", pitch: "-3Hz", toneKey: "warm" },
  { label: "Doğal · Dengeli", pitch: "+0Hz", toneKey: "natural" },
  { label: "Canlı · Dinamik", pitch: "+2Hz", toneKey: "lively" },
] as const;

const PODCAST_LENGTH_OPTIONS: {
  id: PodcastLength;
  label: string;
  desc: string;
}[] = [
  { id: "short", label: "Kısa Özet", desc: "~3–4 dk" },
  { id: "standard", label: "Standart Bölüm", desc: "~7–9 dk" },
  { id: "detailed", label: "Detaylı İnceleme", desc: "~14–18 dk" },
];

const VOICE_OPTIONS: VoiceOption[] = [
  // Female Voices (Left Column)
  {
    id: "Aoede",
    engine: "gemini",
    gender: "female",
    shortSlug: "zeynep",
    name: "Zeynep",
    desc: "Doğal & Akıcı İnsan Sesi",
    badge: "AI İnsan",
  },
  {
    id: "Kore",
    engine: "gemini",
    gender: "female",
    shortSlug: "selin",
    name: "Selin",
    desc: "Net & Tok Anlatıcı",
    badge: "AI İnsan",
  },
  {
    id: "Leda",
    engine: "gemini",
    gender: "female",
    shortSlug: "elif",
    name: "Elif",
    desc: "Genç & Samimi Sohbet",
    badge: "AI İnsan",
  },
  {
    id: "tr-TR-EmelNeural",
    engine: "edge",
    gender: "female",
    shortSlug: "emel",
    name: "Emel",
    desc: "Sınırsız Standart Ses",
    badge: "Sınırsız",
  },
  // Male Voices (Right Column)
  {
    id: "Charon",
    engine: "gemini",
    gender: "male",
    shortSlug: "mert",
    name: "Mert",
    desc: "Belgesel & Podcast Sesi",
    badge: "AI İnsan",
  },
  {
    id: "Puck",
    engine: "gemini",
    gender: "male",
    shortSlug: "can",
    name: "Can",
    desc: "Enerjik & Samimi Sohbet",
    badge: "AI İnsan",
  },
  {
    id: "Orus",
    engine: "gemini",
    gender: "male",
    shortSlug: "kerem",
    name: "Kerem",
    desc: "Olgun & Tok Anlatıcı",
    badge: "AI İnsan",
  },
  {
    id: "tr-TR-AhmetNeural",
    engine: "edge",
    gender: "male",
    shortSlug: "ahmet",
    name: "Ahmet",
    desc: "Sınırsız Standart Ses",
    badge: "Sınırsız",
  },
];

const PREVIEW_SAMPLE_TEXT =
  "Merhaba! Bugün bu konuyu gerçek bir podcast sohbeti tadında, doğal bir sesle birlikte inceleyeceğiz.";
const PODCAST_COOLDOWN_STORAGE_KEY = "tts_podcast_blocked_until";
const AI_VOICE_COOLDOWN_STORAGE_KEY = "tts_ai_voice_blocked_until";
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
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, maxLen)
      .replace(/-+$/g, "") || "sesli-metin"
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
  const [mode, setMode] = useState<Mode>("podcast-2host");
  const [podcastLength, setPodcastLength] = useState<PodcastLength>("standard");
  const [podcastDisabledReason, setPodcastDisabledReason] = useState<
    string | null
  >(null);
  const [canRetryPodcastCheck, setCanRetryPodcastCheck] =
    useState<boolean>(false);

  const [aiVoicesDisabledReason, setAiVoicesDisabledReason] = useState<
    string | null
  >(null);

  // Default to human Gemini voices (Zeynep = Aoede, Mert = Charon)
  const [singleVoice, setSingleVoice] = useState<VoiceId>("Charon");
  const [femaleHostVoice, setFemaleHostVoice] = useState<VoiceId>("Aoede");
  const [maleHostVoice, setMaleHostVoice] = useState<VoiceId>("Charon");

  const [speedIndex, setSpeedIndex] = useState<number>(1);
  const [toneIndex, setToneIndex] = useState<number>(0);
  const [podcastClean, setPodcastClean] = useState<boolean>(true);

  // Voice sample preview state
  const [previewingVoice, setPreviewingVoice] = useState<VoiceId | null>(null);
  const [loadingPreviewVoice, setLoadingPreviewVoice] =
    useState<VoiceId | null>(null);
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
  const [audioFileName, setAudioFileName] = useState<string>("sesli-metin.mp3");
  const [episodeTitle, setEpisodeTitle] = useState<string>("");
  const [translatedOutput, setTranslatedOutput] = useState<string>("");
  const [podcastTurnsOutput, setPodcastTurnsOutput] = useState<
    Array<{ speakerName: string; speaker: "female" | "male"; text: string }>
  >([]);
  const [showTranscript, setShowTranscript] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [isPartialAudio, setIsPartialAudio] = useState<boolean>(false);

  const selectedSpeed = SPEED_OPTIONS[speedIndex];
  const selectedTone = TONE_OPTIONS[toneIndex];

  const singleVoiceMeta =
    VOICE_OPTIONS.find((v) => v.id === singleVoice) ?? VOICE_OPTIONS[4];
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
      if (!sourceText.trim()) return "0 dk";
      return (
        PODCAST_LENGTH_OPTIONS.find((o) => o.id === podcastLength)?.desc ??
        "~7–9 dk"
      );
    }
    return estimateAudioMinutes(sourceText.length, selectedSpeed.multiplier);
  }, [mode, podcastLength, sourceText, selectedSpeed.multiplier]);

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

  const applyPodcastDisabled = (
    reason: string,
    blockedUntil?: number,
    allowManualRetry = true
  ) => {
    setPodcastDisabledReason(reason);
    setCanRetryPodcastCheck(allowManualRetry);
    setMode((prev) => (prev === "podcast-2host" ? "en-to-tr" : prev));

    if (blockedUntil && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          PODCAST_COOLDOWN_STORAGE_KEY,
          String(blockedUntil)
        );
      } catch {
        // ignore storage errors
      }
    }
  };

  const applyAiVoicesDisabled = (reason: string, blockedUntil?: number) => {
    setAiVoicesDisabledReason(reason);
    // Switch any active Gemini voice selection to unlimited native Turkish voices
    setFemaleHostVoice("tr-TR-EmelNeural");
    setMaleHostVoice("tr-TR-AhmetNeural");
    setSingleVoice((prev) => {
      const opt = VOICE_OPTIONS.find((v) => v.id === prev);
      if (!opt || opt.engine === "edge") return prev;
      return opt.gender === "female" ? "tr-TR-EmelNeural" : "tr-TR-AhmetNeural";
    });

    if (blockedUntil && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          AI_VOICE_COOLDOWN_STORAGE_KEY,
          String(blockedUntil)
        );
      } catch {
        // ignore storage errors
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
          applyPodcastDisabled("API Anahtarı Eklenmedi", undefined, false);
        } else if (podData.code === "QUOTA_EXCEEDED") {
          applyPodcastDisabled(
            "Ücretsiz Limit Doldu",
            podData.blockedUntil,
            true
          );
        }
      } else {
        setPodcastDisabledReason(null);
        setCanRetryPodcastCheck(false);
      }

      if (ttsData.geminiVoicesAvailable === false) {
        applyAiVoicesDisabled("AI Ses Kotası Doldu", ttsData.blockedUntil);
      } else {
        setAiVoicesDisabledReason(null);
        setFemaleHostVoice("Aoede");
        setMaleHostVoice("Charon");
        setSingleVoice("Charon");
      }
    } catch {
      // ignore transient network errors
    }
  };

  useEffect(() => {
    let cancelled = false;

    const verifyOnMount = async () => {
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

        // Podcast status
        if (podData.available === false) {
          if (podData.code === "NO_API_KEY") {
            applyPodcastDisabled("API Anahtarı Eklenmedi", undefined, false);
          } else if (podData.code === "QUOTA_EXCEEDED") {
            applyPodcastDisabled(
              "Ücretsiz Limit Doldu",
              podData.blockedUntil,
              true
            );
          }
        } else if (savedPodBlocked > Date.now()) {
          applyPodcastDisabled("Ücretsiz Limit Doldu", savedPodBlocked, true);
        }

        // Gemini AI TTS voice status
        if (ttsData.geminiVoicesAvailable === false) {
          applyAiVoicesDisabled(
            ttsData.code === "NO_API_KEY"
              ? "API Anahtarı Yok"
              : "AI Ses Kotası Doldu",
            ttsData.blockedUntil
          );
        } else if (savedVoiceBlocked > Date.now()) {
          applyAiVoicesDisabled("AI Ses Kotası Doldu", savedVoiceBlocked);
        }
      } catch {
        // Keep defaults on transient offline check
      }
    };

    void verifyOnMount();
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
    setPreviewingVoice(null);
  };

  const handleVoicePreview = async (
    e: React.MouseEvent,
    targetVoice: VoiceId
  ) => {
    e.stopPropagation();

    if (previewingVoice === targetVoice) {
      stopPreviewAudio();
      return;
    }

    stopPreviewAudio();
    setLoadingPreviewVoice(targetVoice);

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: PREVIEW_SAMPLE_TEXT,
          voice: targetVoice,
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
          applyAiVoicesDisabled("AI Ses Kotası Doldu", errBody.blockedUntil);
        }
        throw new Error(errBody.error || "Ses önizlemesi alınamadı.");
      }

      const buf = await res.arrayBuffer();
      const blob = new Blob([buf], { type: "audio/mpeg" });
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;

      const audio = new Audio(url);
      previewAudioRef.current = audio;
      setPreviewingVoice(targetVoice);

      audio.onended = () => stopPreviewAudio();
      audio.onerror = () => stopPreviewAudio();

      await audio.play();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Önizleme oynatılamadı."
      );
      stopPreviewAudio();
    } finally {
      setLoadingPreviewVoice(null);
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
      setErrorMessage(
        "Lütfen geçerli bir PDF (.pdf) veya metin (.txt, .md) dosyası seçin."
      );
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
          setErrorMessage(
            "Bu PDF içinde seçilebilir metin bulunamadı (taranmış görsel PDF olabilir)."
          );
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
          setErrorMessage("Seçilen metin dosyası boş görünüyor.");
        } else {
          loadSmartSlicedText(cleaned);
        }
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Dosya okunamadı: ${err.message}`
          : "Dosya okunurken bir hata oluştu."
      );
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
        `Performans ve kota koruması için tek seferde en fazla ${MAX_MANUAL_PDF_PAGES} sayfa işlenebilir (${safeStart}–${safeEnd} arası seçildi).`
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
        setErrorMessage("Seçilen sayfa aralığında metin bulunamadı.");
      } else {
        loadSmartSlicedText(extracted);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `PDF sayfaları okunamadı: ${err.message}`
          : "PDF sayfaları okunurken hata oluştu."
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
        setErrorMessage("Panoda yapıştırılacak metin bulunamadı.");
      }
    } catch {
      setErrorMessage(
        "Pano izni verilemedi; metin kutusuna basılı tutup yapıştırabilirsiniz."
      );
    }
  };

  const synthesizeTurnListWithEdgeFallback = async (
    turns: PodcastTurn[],
    femaleFallbackVoice: VoiceId,
    maleFallbackVoice: VoiceId,
    controller: AbortController,
    onStepDone?: () => void
  ): Promise<ArrayBuffer[]> => {
    const ordered: ArrayBuffer[] = [];
    for (let i = 0; i < turns.length; i++) {
      if (controller.signal.aborted) break;
      const turn = turns[i];
      const v =
        turn.speaker === "female" ? femaleFallbackVoice : maleFallbackVoice;
      const ttsRes = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: turn.text,
          voice: v,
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
        throw new Error(errBody.error || "Yedek seslendirme başarısız oldu.");
      }
      ordered.push(await ttsRes.arrayBuffer());
      onStepDone?.();
    }
    return ordered;
  };

  const waitWithCountdown = async (
    seconds: number,
    signal: AbortSignal,
    labelPrefix: string
  ) => {
    for (let rem = seconds; rem > 0; rem--) {
      if (signal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      setProcessStatus(
        `${labelPrefix} (${rem} sn)... Otomatik devam edecek`
      );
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

  const handleGeneratePodcast = async (controller: AbortController) => {
    const cleanedSource = podcastClean
      ? cleanForPodcastListening(sourceText)
      : normalizeText(sourceText);

    if (!cleanedSource) {
      throw new Error("Lütfen podcast için geçerli bir metin veya dosya girin.");
    }

    const femaleOpt =
      VOICE_OPTIONS.find((v) => v.id === femaleHostVoice) ?? VOICE_OPTIONS[0];
    const maleOpt =
      VOICE_OPTIONS.find((v) => v.id === maleHostVoice) ?? VOICE_OPTIONS[4];

    // Since chapters are already sliced to <= 25k-35k chars, send 1 request per chapter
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
            ? `Podcast senaryosu yazılıyor (Bölüm ${p + 1}/${sections.length})...`
            : `${femaleOpt.name} & ${maleOpt.name} için podcast diyaloğu yazılıyor...`
        );

        return fetch("/api/podcast", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: sections[p],
            femaleName: femaleOpt.name,
            maleName: maleOpt.name,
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
            controller.signal,
            "Dakikalık ücretsiz senaryo hız sınırı bekleniyor"
          );
          res = await requestPodcastSection(true);
        } else {
          if (firstErr.code === "QUOTA_EXCEEDED") {
            applyPodcastDisabled(
              "Ücretsiz Limit Doldu",
              firstErr.blockedUntil,
              true
            );
          } else if (
            firstErr.code === "NO_API_KEY" ||
            firstErr.code === "INVALID_API_KEY"
          ) {
            applyPodcastDisabled(
              "API Anahtarı Geçersiz/Eksik",
              undefined,
              false
            );
          }
          throw new Error(
            firstErr.error || "Podcast senaryosu oluşturulamadı."
          );
        }
      }

      if (!res.ok) {
        const retryErr = (await res.json().catch(() => ({}))) as {
          error?: string;
          code?: PodcastErrorCode;
          blockedUntil?: number;
        };
        if (retryErr.code === "QUOTA_EXCEEDED") {
          applyPodcastDisabled(
            "Ücretsiz Limit Doldu",
            retryErr.blockedUntil,
            true
          );
        }
        throw new Error(retryErr.error || "Podcast senaryosu oluşturulamadı.");
      }

      const data = (await res.json()) as PodcastScriptResponse;
      if (!generatedTitle && data.episodeTitle) {
        generatedTitle = data.episodeTitle;
      }
      allTurns.push(...data.turns);
    }

    if (allTurns.length === 0) {
      throw new Error("Podcast diyalog satırı üretilemedi.");
    }

    setEpisodeTitle(generatedTitle);
    const labeledTurns = allTurns.map((t) => ({
      speaker: t.speaker,
      speakerName: t.speaker === "female" ? femaleOpt.name : maleOpt.name,
      text: t.text,
    }));
    setPodcastTurnsOutput(labeledTurns);

    const useGeminiMultiSpeaker =
      femaleOpt.engine === "gemini" &&
      maleOpt.engine === "gemini" &&
      !aiVoicesDisabledReason;

    const audioParts: ArrayBuffer[] = [];

    if (useGeminiMultiSpeaker) {
      // Group dialogue into 16-turn multi-speaker scenes (~1-2 requests total per chapter!)
      const turnBatches = chunkArray(allTurns, 16);
      setTotalChunks(turnBatches.length);
      setCompletedChunks(0);

      for (let b = 0; b < turnBatches.length; b++) {
        if (controller.signal.aborted) break;

        const sendMultiSpeakerBatch = async (isRetryAfterWait: boolean) => {
          setProcessStatus(
            `AI İnsan Sesleri kaydediliyor (${femaleOpt.name} & ${maleOpt.name}) — Sahne ${b + 1} / ${turnBatches.length}...`
          );

          return fetch("/api/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              turns: turnBatches[b],
              femaleVoice: femaleOpt.id,
              maleVoice: maleOpt.id,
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
              controller.signal,
              "Dakikalık ücretsiz AI ses sınırı bekleniyor"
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
            // Seamless automatic fallback to unlimited Turkish voices if daily Gemini TTS quota is exhausted!
            if (
              errBody.code === "TTS_QUOTA_EXCEEDED" ||
              errBody.code === "TTS_RATE_LIMITED_RPM"
            ) {
              applyAiVoicesDisabled(
                "AI Ses Kotası Doldu",
                errBody.blockedUntil
              );
              const remainingTurns = turnBatches.slice(b).flat();
              setProcessStatus(
                "Günlük AI ses kotası doldu; kalan kısımlar sınırsız Türkçe seslerle tamamlanıyor..."
              );
              const fallbackBuffers = await synthesizeTurnListWithEdgeFallback(
                remainingTurns,
                "tr-TR-EmelNeural",
                "tr-TR-AhmetNeural",
                controller
              );
              audioParts.push(...fallbackBuffers);
              setCompletedChunks(turnBatches.length);
              break;
            }

            throw new Error(
              errBody.error ||
                `Podcast ses kaydı başarısız oldu (Sahne ${b + 1}).`
            );
          }
        }

        audioParts.push(await ttsRes.arrayBuffer());
        setCompletedChunks(b + 1);
      }
    } else {
      // One or both selected voices are Edge TTS (or AI voices are disabled)
      setTotalChunks(allTurns.length);
      setCompletedChunks(0);

      for (let i = 0; i < allTurns.length; i++) {
        if (controller.signal.aborted) break;
        const turn = allTurns[i];
        const targetVoice =
          turn.speaker === "female" ? femaleHostVoice : maleHostVoice;
        const speakerLabel =
          turn.speaker === "female" ? femaleOpt.name : maleOpt.name;

        setProcessStatus(
          `Diyalog seslendiriliyor (${speakerLabel}): ${i + 1} / ${allTurns.length}`
        );

        const ttsRes = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: turn.text,
            voice: targetVoice,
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
          throw new Error(
            errBody.error || `Seslendirme başarısız oldu (Satır ${i + 1}).`
          );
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
          ? `-s${startPage}-${endPage}`
          : textParts.length > 1
            ? `-bolum-${activeTextPartIndex + 1}`
            : "";
      setAudioUrl(url);
      setAudioSize(mergedBlob.size);
      setAudioFileName(
        `${baseName}${partTag}-podcast-${femaleOpt.shortSlug}-${maleOpt.shortSlug}.mp3`
      );
      setIsPartialAudio(controller.signal.aborted);
    }
  };

  const handleGenerate = async () => {
    stopPreviewAudio();
    setErrorMessage(null);

    if (!sourceText.trim()) {
      setErrorMessage(
        "Lütfen metin kutusuna bir metin girin veya dosya yükleyin."
      );
      return;
    }

    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Keep mobile screen awake while generating MP3
    let wakeLockSentinel: WakeLockSentinel | null = null;
    if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
      try {
        wakeLockSentinel = await navigator.wakeLock.request("screen");
      } catch {
        // ignore if unsupported or low battery mode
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
            err instanceof Error
              ? err.message
              : "Podcast oluşturulurken beklenmeyen bir hata oluştu."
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

    // Single-voice verbatim mode (en-to-tr or tr-direct)
    const chunks = splitIntoChunks(
      sourceText,
      chunkSizeForSingleMode,
      podcastClean
    );
    if (chunks.length === 0) {
      releaseWakeLock();
      setIsProcessing(false);
      setErrorMessage("Seslendirilecek geçerli metin bulunamadı.");
      return;
    }

    setTotalChunks(chunks.length);
    const audioParts: ArrayBuffer[] = [];
    const translatedParts: string[] = [];
    let activeVoiceForRun: VoiceId = singleVoice;

    try {
      for (let i = 0; i < chunks.length; i++) {
        if (controller.signal.aborted) break;

        let textForTts = chunks[i];

        if (mode === "en-to-tr") {
          setProcessStatus(
            `Parça ${i + 1} / ${chunks.length} Türkçeye çevriliyor...`
          );

          const trRes = await fetch("/api/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: chunks[i], sourceLang: "en" }),
            signal: controller.signal,
          });

          if (!trRes.ok) {
            const errBody = (await trRes.json().catch(() => ({}))) as {
              error?: string;
            };
            throw new Error(
              errBody.error || `Çeviri başarısız oldu (Parça ${i + 1}).`
            );
          }

          const trData = (await trRes.json()) as { translatedText: string };
          textForTts = trData.translatedText;
          translatedParts.push(textForTts);
          setTranslatedOutput(translatedParts.join("\n\n"));
        }

        if (controller.signal.aborted) break;

        setProcessStatus(
          `Parça ${i + 1} / ${chunks.length} seslendiriliyor...`
        );

        let ttsRes = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: textForTts,
            voice: activeVoiceForRun,
            rate: selectedSpeed.rate,
            pitch: selectedTone.pitch,
            tone: selectedTone.toneKey,
          }),
          signal: controller.signal,
        });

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
              controller.signal,
              "Dakikalık ücretsiz AI ses sınırı bekleniyor"
            );
            ttsRes = await fetch("/api/tts", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                text: textForTts,
                voice: activeVoiceForRun,
                rate: selectedSpeed.rate,
                pitch: selectedTone.pitch,
                tone: selectedTone.toneKey,
                isRetryAfterWait: true,
              }),
              signal: controller.signal,
            });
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
              applyAiVoicesDisabled(
                "AI Ses Kotası Doldu",
                errBody.blockedUntil
              );
              const fallbackEdge: VoiceId =
                singleVoiceMeta.gender === "female"
                  ? "tr-TR-EmelNeural"
                  : "tr-TR-AhmetNeural";
              activeVoiceForRun = fallbackEdge;

              ttsRes = await fetch("/api/tts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  text: textForTts,
                  voice: fallbackEdge,
                  rate: selectedSpeed.rate,
                  pitch: selectedTone.pitch,
                  tone: selectedTone.toneKey,
                }),
                signal: controller.signal,
              });
            } else {
              throw new Error(
                errBody.error || `Seslendirme başarısız oldu (Parça ${i + 1}).`
              );
            }
          }
        }

        if (!ttsRes.ok) {
          throw new Error(`Seslendirme başarısız oldu (Parça ${i + 1}).`);
        }

        const audioBuffer = await ttsRes.arrayBuffer();
        audioParts.push(audioBuffer);
        setCompletedChunks(i + 1);
      }

      if (audioParts.length > 0) {
        const mergedBlob = new Blob(audioParts, { type: "audio/mpeg" });
        const url = URL.createObjectURL(mergedBlob);
        const baseName = buildAudioBaseName(docMeta, sourceText);
        const voiceShort =
          VOICE_OPTIONS.find((v) => v.id === activeVoiceForRun)?.shortSlug ??
          "ses";
        const rangeSuffix =
          docMeta?.kind === "pdf" &&
          docMeta.numPages &&
          (startPage !== 1 || endPage !== docMeta.numPages)
            ? `-s${startPage}-${endPage}`
            : textParts.length > 1
              ? `-bolum-${activeTextPartIndex + 1}`
              : "";

        setAudioUrl(url);
        setAudioSize(mergedBlob.size);
        setAudioFileName(`${baseName}${rangeSuffix}-tr-${voiceShort}.mp3`);
        setIsPartialAudio(audioParts.length < chunks.length);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        if (audioParts.length > 0) {
          const mergedBlob = new Blob(audioParts, { type: "audio/mpeg" });
          const url = URL.createObjectURL(mergedBlob);
          setAudioUrl(url);
          setAudioSize(mergedBlob.size);
          setAudioFileName("kismi-sesli-metin.mp3");
          setIsPartialAudio(true);
        }
      } else {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "İşlem sırasında beklenmeyen bir hata oluştu."
        );
        if (audioParts.length > 0) {
          const mergedBlob = new Blob(audioParts, { type: "audio/mpeg" });
          const url = URL.createObjectURL(mergedBlob);
          setAudioUrl(url);
          setAudioSize(mergedBlob.size);
          setAudioFileName("kismi-sesli-metin.mp3");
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
            .map((t) => `${t.speakerName}: ${t.text}`)
            .join("\n\n")
        : translatedOutput;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const progressPercent =
    totalChunks > 0 ? Math.round((completedChunks / totalChunks) * 100) : 0;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 selection:bg-indigo-500/30">
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
        {/* Header */}
        <header className="mb-6 text-center sm:mb-8">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
            <Headphones className="h-3.5 w-3.5" />
            Gerçek AI İnsan Sesleri · 2 Kişilik Podcast &amp; MP3
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
            Sesli Okuyucu &amp; Podcast
          </h1>
          <p className="mt-2 text-sm text-slate-400 sm:text-base">
            PDF veya metinleri gerçek insan sesleriyle 2 sunuculu doğal Türkçe
            podcaste dönüştürün ya da doğrudan MP3 olarak indirin.
          </p>
        </header>

        {/* Main Card */}
        <main className="space-y-5">
          {/* Mode Selector */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-3.5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
              1. İşlem Modu
            </label>

            {/* Featured 2-Host Podcast Card */}
            <div className="relative">
              <button
                type="button"
                disabled={isProcessing || Boolean(podcastDisabledReason)}
                onClick={() => {
                  if (!podcastDisabledReason) setMode("podcast-2host");
                }}
                className={`flex w-full items-center gap-3.5 rounded-xl border p-3.5 text-left transition ${
                  podcastDisabledReason
                    ? "cursor-not-allowed border-slate-800/80 bg-slate-950/40 text-slate-500 opacity-65"
                    : mode === "podcast-2host"
                      ? "border-indigo-500 bg-indigo-500/15 text-white shadow-sm shadow-indigo-500/10"
                      : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                    podcastDisabledReason
                      ? "bg-slate-900 text-slate-600"
                      : mode === "podcast-2host"
                        ? "bg-indigo-500 text-white"
                        : "bg-slate-800 text-slate-400"
                  }`}
                >
                  <Mic2 className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">
                      2 Kişilik Podcast (Konuyu Sohbetle Anlat)
                    </span>
                    {podcastDisabledReason ? (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        {podcastDisabledReason}
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        NotebookLM Tarzı
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-400">
                    {podcastDisabledReason
                      ? "Ücretsiz kota dolduğu için bu seçenek kapatıldı; aşağıdaki Birebir Seslendirme modlarını sınırsız kullanabilirsiniz."
                      : "İngilizce veya Türkçe içeriği kadın & erkek iki gerçek insan sesinin doğal sohbetiyle dinleyin"}
                  </div>
                </div>
              </button>

              {(podcastDisabledReason || aiVoicesDisabledReason) &&
                (canRetryPodcastCheck || Boolean(aiVoicesDisabledReason)) &&
                !isProcessing && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => void recheckAllQuotas()}
                      className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300"
                    >
                      Kotayı tekrar kontrol et
                    </button>
                  </div>
                )}
            </div>

            {/* Verbatim Modes */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setMode("en-to-tr")}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                  mode === "en-to-tr"
                    ? "border-indigo-500 bg-indigo-500/15 text-white shadow-sm shadow-indigo-500/10"
                    : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    mode === "en-to-tr"
                      ? "bg-indigo-500 text-white"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  <Languages className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold">
                    İngilizce → Türkçe (Birebir)
                  </div>
                  <div className="text-xs text-slate-400">
                    Metni cümle cümle çevirip oku
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setMode("tr-direct")}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                  mode === "tr-direct"
                    ? "border-indigo-500 bg-indigo-500/15 text-white shadow-sm shadow-indigo-500/10"
                    : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    mode === "tr-direct"
                      ? "bg-indigo-500 text-white"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  <Volume2 className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold">
                    Direkt Türkçe (Birebir)
                  </div>
                  <div className="text-xs text-slate-400">
                    Türkçe metni değiştirmeden oku
                  </div>
                </div>
              </button>
            </div>

            {/* Podcast Length Picker (only shown in 2-host podcast mode) */}
            {mode === "podcast-2host" && (
              <div className="border-t border-slate-800/80 pt-3">
                <span className="mb-2 block text-xs text-slate-400">
                  Podcast Bölüm Uzunluğu
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {PODCAST_LENGTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setPodcastLength(opt.id)}
                      className={`rounded-xl border px-2.5 py-2 text-center transition ${
                        podcastLength === opt.id
                          ? "border-indigo-500 bg-indigo-500/20 text-white"
                          : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-slate-400">
                        {opt.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Unified Input Section: Both Direct Text AND PDF/TXT File Upload */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                2. Metin Girin veya Dosya Yükleyin
              </span>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300 select-none">
                <input
                  type="checkbox"
                  checked={podcastClean}
                  disabled={isProcessing}
                  onChange={(e) => setPodcastClean(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
                />
                Akıllı dinleme temizliği (URL, [1] referans, sayfa no gizle)
              </label>
            </div>

            {/* File Upload Bar / Loaded File Card */}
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
                    ? "border-indigo-400 bg-indigo-500/10"
                    : "border-slate-700 bg-slate-950/60 hover:border-indigo-500/60 hover:bg-slate-950"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
                    {isExtractingFile ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Upload className="h-5 w-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">
                      {isExtractingFile
                        ? "Dosya okunuyor..."
                        : "PDF veya TXT / MD dosyası yükle (isteğe bağlı)"}
                    </p>
                    <p className="text-xs text-slate-400">
                      Dosya seçmek için dokunun veya aşağıdaki kutuya doğrudan
                      metin yapıştırın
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
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">
                        {docMeta.fileName}
                      </p>
                      <p className="text-xs text-slate-400">
                        {docMeta.kind === "pdf" && docMeta.numPages
                          ? `${docMeta.numPages} sayfa · `
                          : "Metin dosyası · "}
                        {formatBytes(docMeta.fileSize)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isProcessing || isExtractingFile}
                    onClick={clearUploadedFile}
                    className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-rose-400"
                    title="Dosyayı kaldır"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {/* Auto-Split Chapter Selector for Large PDFs (>20 pages) */}
                {pdfChapters.length > 1 && (
                  <div className="mt-3 space-y-2 border-t border-slate-800/80 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="text-xs font-medium text-indigo-300">
                        Uzun PDF otomatik {pdfChapters.length} bölüme ayrıldı
                        (her bölüm {PDF_PAGES_PER_CHAPTER} sayfa):
                      </span>
                    </div>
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
                                ? "border-indigo-500 bg-indigo-500/20 text-white"
                                : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                            }`}
                          >
                            Bölüm {ch.index + 1}{" "}
                            <span className="text-[11px] opacity-75">
                              (s. {ch.start}–{ch.end})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Manual Page Range Selector (max 25 pages per run) */}
                {docMeta.kind === "pdf" &&
                  docMeta.numPages &&
                  docMeta.numPages > 1 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
                      <span className="text-xs text-slate-400">
                        Özel aralık (maks. {MAX_MANUAL_PDF_PAGES} sayfa):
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
                        className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-center text-xs text-white focus:border-indigo-500 focus:outline-none"
                      />
                      <span className="text-xs text-slate-500">–</span>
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
                        className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-center text-xs text-white focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={isProcessing || isExtractingFile}
                        onClick={() => void handleReExtractRange()}
                        className="rounded-lg bg-slate-800 px-3 py-1 text-xs font-medium text-indigo-300 transition hover:bg-slate-700 disabled:opacity-50"
                      >
                        Aralığı Uygula
                      </button>
                    </div>
                  )}

                {isExtractingFile && pdfProgress && (
                  <div className="mt-3 text-xs text-indigo-300">
                    Sayfa {pdfProgress.current} / {pdfProgress.total}{" "}
                    çıkarılıyor...
                  </div>
                )}
              </div>
            )}

            {/* Auto-Split Parts Selector when pasted/extracted text > 28k chars */}
            {textParts.length > 1 && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-2">
                <p className="text-xs font-medium text-indigo-200">
                  Uzun metin performans ve kota koruması için{" "}
                  {textParts.length} bölüme ayrıldı:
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
                          ? "border-indigo-400 bg-indigo-500 text-white"
                          : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      Metin Bölümü {idx + 1} / {textParts.length}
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
                  className="text-xs font-medium text-slate-300"
                >
                  {docMeta
                    ? docMeta.kind === "pdf" &&
                      docMeta.numPages &&
                      docMeta.numPages > PDF_PAGES_PER_CHAPTER
                      ? `Seçili Bölüm Metni (Sayfa ${startPage}–${endPage})`
                      : "Dosyadan Çıkarılan Metin (düzenleyebilirsiniz)"
                    : mode === "podcast-2host"
                      ? "Kaynak Metin (İngilizce veya Türkçe olabilir)"
                      : mode === "en-to-tr"
                        ? "İngilizce Metin"
                        : "Türkçe Metin"}
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => void handlePasteFromClipboard()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-500/60 hover:text-white disabled:opacity-50"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5 text-indigo-400" />
                    Panodan Yapıştır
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
                      className="rounded-lg px-2 py-1 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-rose-400"
                    >
                      Temizle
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
                    ? "Podcast konusu olacak İngilizce veya Türkçe makaleyi / notları buraya yapıştırın (veya yukarıdan PDF yükleyin)..."
                    : mode === "en-to-tr"
                      ? "İngilizce metni doğrudan buraya yazın / yapıştırın (veya yukarıdan PDF / TXT yükleyin)..."
                      : "Türkçe metni doğrudan buraya yazın / yapıştırın (veya yukarıdan PDF / TXT yükleyin)..."
                }
                className="w-full rounded-xl border border-slate-800 bg-slate-950/90 p-3.5 text-sm leading-relaxed text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  {sourceText.length.toLocaleString("tr-TR")} karakter
                  {mode !== "podcast-2host" &&
                    ` · ${chunksPreview.length} parça`}
                </span>
                <span>Tahmini süre: {estimatedDuration}</span>
              </div>
            </div>
          </section>

          {/* Voice, Tone & Speed Settings */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                {mode === "podcast-2host"
                  ? "3. Podcast Sunucuları (Kadın + Erkek Seçin)"
                  : "3. Ses, Tonlama ve Hız"}
              </label>
              <span className="text-[11px] text-slate-400">
                {aiVoicesDisabledReason
                  ? `AI ses kotası doldu — Sınırsız sesler aktif`
                  : "▶ ikonuna dokunarak sesi deneyin"}
              </span>
            </div>

            {/* Voice Columns: Left = Female, Right = Male */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
              {(["female", "male"] as const).map((genderGroup) => (
                <div key={genderGroup} className="space-y-2">
                  <span className="block text-xs font-medium text-slate-400">
                    {mode === "podcast-2host"
                      ? genderGroup === "female"
                        ? "1. Sunucu · Kadın Sesi"
                        : "2. Sunucu · Erkek Sesi"
                      : genderGroup === "female"
                        ? "Kadın Sesleri"
                        : "Erkek Sesleri"}
                  </span>
                  <div className="space-y-2">
                    {VOICE_OPTIONS.filter(
                      (opt) => opt.gender === genderGroup
                    ).map((opt) => {
                      const isLocked =
                        opt.engine === "gemini" &&
                        Boolean(aiVoicesDisabledReason);

                      const isSelected =
                        mode === "podcast-2host"
                          ? genderGroup === "female"
                            ? femaleHostVoice === opt.id
                            : maleHostVoice === opt.id
                          : singleVoice === opt.id;

                      const isLoadingPrev = loadingPreviewVoice === opt.id;
                      const isPlayingPrev = previewingVoice === opt.id;

                      const selectThisVoice = () => {
                        if (isProcessing || isLocked) return;
                        if (mode === "podcast-2host") {
                          if (genderGroup === "female") {
                            setFemaleHostVoice(opt.id);
                          } else {
                            setMaleHostVoice(opt.id);
                          }
                        } else {
                          setSingleVoice(opt.id);
                        }
                      };

                      return (
                        <div
                          key={opt.id}
                          role="button"
                          tabIndex={isLocked ? -1 : 0}
                          onClick={selectThisVoice}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              selectThisVoice();
                            }
                          }}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2.5 sm:px-3.5 transition ${
                            isLocked
                              ? "cursor-not-allowed border-slate-800/70 bg-slate-950/30 text-slate-600 opacity-55"
                              : isSelected
                                ? "cursor-pointer border-indigo-500 bg-indigo-500/15 text-white shadow-sm shadow-indigo-500/10"
                                : "cursor-pointer border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold">
                                {opt.name}
                              </span>
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                  isLocked
                                    ? "bg-amber-500/15 text-amber-300"
                                    : opt.engine === "gemini"
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : "bg-slate-800 text-slate-400"
                                }`}
                              >
                                {isLocked ? "Kota Doldu" : opt.badge}
                              </span>
                            </div>
                            <div className="truncate text-[11px] sm:text-xs text-slate-400">
                              {opt.desc}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={
                              isProcessing || isLoadingPrev || isLocked
                            }
                            onClick={(e) => void handleVoicePreview(e, opt.id)}
                            title="Bu sesi önizle"
                            className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg border transition ${
                              isPlayingPrev
                                ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                                : "border-slate-700 bg-slate-900 text-slate-300 hover:border-indigo-400 hover:text-white disabled:opacity-40"
                            }`}
                          >
                            {isLoadingPrev ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : isPlayingPrev ? (
                              <Square className="h-3 w-3 fill-current" />
                            ) : (
                              <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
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
              {/* Tone */}
              <div className="space-y-2">
                <span className="block text-xs text-slate-400">
                  Okuma Tarzı / Ton
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {TONE_OPTIONS.map((opt, idx) => (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setToneIndex(idx)}
                      className={`rounded-xl border px-2 py-2 text-center text-xs font-semibold transition ${
                        toneIndex === idx
                          ? "border-indigo-500 bg-indigo-500/20 text-white"
                          : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Speed */}
              <div className="space-y-2">
                <span className="block text-xs text-slate-400">
                  Konuşma Hızı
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
                          ? "border-indigo-500 bg-indigo-500/20 text-white"
                          : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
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
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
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
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-4 text-base font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500 disabled:shadow-none"
              >
                <Sparkles className="h-5 w-5" />
                {mode === "podcast-2host"
                  ? "2 Kişilik Podcast MP3 Oluştur"
                  : mode === "en-to-tr"
                    ? "Türkçeye Çevir ve MP3 Oluştur"
                    : "Türkçe MP3 Oluştur"}
              </button>
            ) : (
              <div className="rounded-2xl border border-indigo-500/30 bg-slate-900 p-4">
                <div className="mb-2 flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 font-medium text-indigo-300">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {processStatus || "Hazırlanıyor..."}
                  </span>
                  {totalChunks > 0 && (
                    <span className="font-mono text-xs text-slate-400">
                      %{progressPercent} ({completedChunks}/{totalChunks})
                    </span>
                  )}
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full bg-indigo-500 transition-all duration-300 ${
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    Durdur
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Audio Player & Download Card */}
          {audioUrl && (
            <section className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-emerald-300">
                    {isPartialAudio
                      ? "Kısmi MP3 Hazır"
                      : episodeTitle
                        ? `Podcast Hazır: ${episodeTitle}`
                        : "MP3 Dosyanız Hazır (96 kbps HD)"}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {audioFileName} · {formatBytes(audioSize)}
                  </p>
                </div>
                <a
                  href={audioUrl}
                  download={audioFileName}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-md shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-[0.99]"
                >
                  <Download className="h-4 w-4" />
                  MP3 İndir
                </a>
              </div>

              <audio
                controls
                src={audioUrl}
                className="mt-2 w-full rounded-lg"
                preload="metadata"
              />

              {(podcastTurnsOutput.length > 0 || translatedOutput) && (
                <div className="mt-4 border-t border-slate-800/80 pt-3">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowTranscript((v) => !v)}
                      className="text-xs font-medium text-indigo-300 hover:text-indigo-200"
                    >
                      {showTranscript
                        ? podcastTurnsOutput.length > 0
                          ? "Podcast diyalog metnini gizle"
                          : "Çevrilen Türkçe metni gizle"
                        : podcastTurnsOutput.length > 0
                          ? "Podcast diyalog metnini göster"
                          : "Çevrilen Türkçe metni göster"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyTranscript()}
                      className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Kopyalandı
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Metni Kopyala
                        </>
                      )}
                    </button>
                  </div>

                  {showTranscript &&
                    (podcastTurnsOutput.length > 0 ? (
                      <div className="mt-2 max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs leading-relaxed">
                        {podcastTurnsOutput.map((turn, idx) => (
                          <div key={idx} className="space-y-0.5">
                            <span
                              className={`font-semibold ${
                                turn.speaker === "female"
                                  ? "text-indigo-300"
                                  : "text-emerald-300"
                              }`}
                            >
                              {turn.speakerName}:
                            </span>{" "}
                            <span className="text-slate-200">{turn.text}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs leading-relaxed text-slate-300">
                        {translatedOutput}
                      </div>
                    ))}
                </div>
              )}
            </section>
          )}
        </main>

        <footer className="mt-8 text-center text-xs text-slate-500">
          Metin &amp; PDF ayrıştırma ve MP3 birleştirme doğrudan cihazınızda
          yapılır.
        </footer>
      </div>
    </div>
  );
}
