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
  Play,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import {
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

type Mode = "en-to-tr" | "tr-direct";
type VoiceId =
  | "tr-TR-AhmetNeural"
  | "tr-TR-EmelNeural"
  | "en-US-BrianMultilingualNeural"
  | "en-US-AvaMultilingualNeural"
  | "en-US-EmmaMultilingualNeural";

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
  { label: "Podcast · Sıcak", pitch: "-3Hz" },
  { label: "Doğal · Dengeli", pitch: "+0Hz" },
  { label: "Canlı · Dinamik", pitch: "+2Hz" },
] as const;

const VOICE_OPTIONS: {
  id: VoiceId;
  gender: "female" | "male";
  shortSlug: string;
  name: string;
  desc: string;
  badge?: string;
}[] = [
  {
    id: "tr-TR-EmelNeural",
    gender: "female",
    shortSlug: "emel",
    name: "Emel",
    desc: "Tam Türkçe Telaffuz",
    badge: "Anadil TR",
  },
  {
    id: "en-US-AvaMultilingualNeural",
    gender: "female",
    shortSlug: "ava",
    name: "Ava",
    desc: "Akıcı Anlatıcı",
    badge: "Podcast",
  },
  {
    id: "en-US-EmmaMultilingualNeural",
    gender: "female",
    shortSlug: "emma",
    name: "Emma",
    desc: "Yumuşak Sohbet Tonu",
    badge: "Podcast",
  },
  {
    id: "tr-TR-AhmetNeural",
    gender: "male",
    shortSlug: "ahmet",
    name: "Ahmet",
    desc: "Tam Türkçe Telaffuz",
    badge: "Anadil TR",
  },
  {
    id: "en-US-BrianMultilingualNeural",
    gender: "male",
    shortSlug: "brian",
    name: "Brian",
    desc: "Sıcak Sohbet Tonu",
    badge: "Podcast",
  },
];

const PREVIEW_SAMPLE_TEXT =
  "Merhaba! Bugünkü bölümümüzde bu metni birlikte, keyifli bir sohbet havasında dinleyeceğiz.";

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
  rawText: string
): string {
  if (docMeta) {
    return slugifyText(docMeta.fileName, 48);
  }
  const firstWords = rawText.trim().split(/\s+/).slice(0, 5).join(" ");
  return slugifyText(firstWords, 36);
}

export default function TtsStudio() {
  const [mode, setMode] = useState<Mode>("en-to-tr");
  const [voice, setVoice] = useState<VoiceId>("tr-TR-AhmetNeural");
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
  const [translatedOutput, setTranslatedOutput] = useState<string>("");
  const [showTranslation, setShowTranslation] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [isPartialAudio, setIsPartialAudio] = useState<boolean>(false);

  const selectedSpeed = SPEED_OPTIONS[speedIndex];
  const selectedTone = TONE_OPTIONS[toneIndex];

  const chunksPreview = useMemo(
    () => splitIntoChunks(sourceText, 1400, podcastClean),
    [sourceText, podcastClean]
  );

  const estimatedDuration = useMemo(
    () => estimateAudioMinutes(sourceText.length, selectedSpeed.multiplier),
    [sourceText.length, selectedSpeed.multiplier]
  );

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
        }),
      });

      if (!res.ok) {
        throw new Error("Ses önizlemesi alınamadı.");
      }

      const buf = await res.arrayBuffer();
      const blob = new Blob([buf], { type: "audio/mpeg" });
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;

      const audio = new Audio(url);
      previewAudioRef.current = audio;
      setPreviewingVoice(targetVoice);

      audio.onended = () => {
        stopPreviewAudio();
      };
      audio.onerror = () => {
        stopPreviewAudio();
      };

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
        setPdfFile(file);
        setDocMeta({
          kind: "pdf",
          fileName: meta.fileName,
          fileSize: meta.fileSize,
          numPages: meta.numPages,
        });
        setStartPage(1);
        setEndPage(meta.numPages);

        const extracted = await extractPdfText(
          file,
          1,
          meta.numPages,
          (current, total) => setPdfProgress({ current, total })
        );

        if (!extracted.trim()) {
          setErrorMessage(
            "Bu PDF içinde seçilebilir metin bulunamadı (taranmış görsel PDF olabilir)."
          );
        } else {
          setSourceText(extracted);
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
          setSourceText(cleaned);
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

  const handleReExtractRange = async () => {
    if (!pdfFile || !docMeta || docMeta.kind !== "pdf" || !docMeta.numPages) {
      return;
    }
    setErrorMessage(null);

    const safeStart = Math.max(1, Math.min(startPage, docMeta.numPages));
    const safeEnd = Math.max(safeStart, Math.min(endPage, docMeta.numPages));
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
        setSourceText(extracted);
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

  const clearUploadedFile = () => {
    setPdfFile(null);
    setDocMeta(null);
    setStartPage(1);
    setEndPage(1);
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
        setSourceText(clip);
      } else {
        setErrorMessage("Panoda yapıştırılacak metin bulunamadı.");
      }
    } catch {
      setErrorMessage(
        "Pano izni verilemedi; metin kutusuna basılı tutup yapıştırabilirsiniz."
      );
    }
  };

  const handleGenerate = async () => {
    stopPreviewAudio();
    setErrorMessage(null);
    const chunks = splitIntoChunks(sourceText, 1400, podcastClean);

    if (chunks.length === 0) {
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

    setIsProcessing(true);
    setIsPartialAudio(false);
    setCompletedChunks(0);
    setTotalChunks(chunks.length);
    setTranslatedOutput("");
    setShowTranslation(false);

    const audioParts: ArrayBuffer[] = [];
    const translatedParts: string[] = [];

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
          `Parça ${i + 1} / ${chunks.length} seslendiriliyor (96 kbps HD)...`
        );

        const ttsRes = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: textForTts,
            voice,
            rate: selectedSpeed.rate,
            pitch: selectedTone.pitch,
          }),
          signal: controller.signal,
        });

        if (!ttsRes.ok) {
          const errBody = (await ttsRes.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errBody.error || `Seslendirme başarısız oldu (Parça ${i + 1}).`
          );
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
          VOICE_OPTIONS.find((v) => v.id === voice)?.shortSlug ?? "ses";
        const rangeSuffix =
          docMeta?.kind === "pdf" &&
          docMeta.numPages &&
          (startPage !== 1 || endPage !== docMeta.numPages)
            ? `-s${startPage}-${endPage}`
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
      setIsProcessing(false);
      setProcessStatus("");
      abortControllerRef.current = null;
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleCopyTranslation = async () => {
    if (!translatedOutput) return;
    try {
      await navigator.clipboard.writeText(translatedOutput);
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
            Ücretsiz · 96 kbps Podcast Ses Kalitesi
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
            Sesli Okuyucu
          </h1>
          <p className="mt-2 text-sm text-slate-400 sm:text-base">
            İster doğrudan metin yapıştırın, ister PDF / TXT dosyası yükleyin;
            doğal podcast sesleriyle Türkçeye çevirip MP3 olarak indirin.
          </p>
        </header>

        {/* Main Card */}
        <main className="space-y-5">
          {/* Mode Selector */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
            <label className="mb-3 block text-xs font-semibold uppercase tracking-wider text-slate-400">
              1. İşlem Modu
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setMode("en-to-tr")}
                className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition ${
                  mode === "en-to-tr"
                    ? "border-indigo-500 bg-indigo-500/15 text-white shadow-sm shadow-indigo-500/10"
                    : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                    mode === "en-to-tr"
                      ? "bg-indigo-500 text-white"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  <Languages className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-semibold">
                    İngilizce → Türkçe
                  </div>
                  <div className="text-xs text-slate-400">
                    Metni / PDF&apos;yi çevir ve seslendir
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setMode("tr-direct")}
                className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition ${
                  mode === "tr-direct"
                    ? "border-indigo-500 bg-indigo-500/15 text-white shadow-sm shadow-indigo-500/10"
                    : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                    mode === "tr-direct"
                      ? "bg-indigo-500 text-white"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  <Volume2 className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-semibold">Direkt Türkçe</div>
                  <div className="text-xs text-slate-400">
                    Çevirmeden Türkçe seslendir
                  </div>
                </div>
              </button>
            </div>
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

                {/* Page Range Selector for Multi-page PDFs */}
                {docMeta.kind === "pdf" &&
                  docMeta.numPages &&
                  docMeta.numPages > 1 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
                      <span className="text-xs text-slate-400">
                        Sayfa aralığı:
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

            {/* Always-Visible Textarea + Quick Paste / Clear Controls */}
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="source-text"
                  className="text-xs font-medium text-slate-300"
                >
                  {docMeta
                    ? "Dosyadan Çıkarılan Metin (düzenleyebilirsiniz)"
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
                onChange={(e) => setSourceText(e.target.value)}
                placeholder={
                  mode === "en-to-tr"
                    ? "İngilizce metni veya uzun makaleyi doğrudan buraya yazın / yapıştırın (veya yukarıdan PDF / TXT yükleyin)..."
                    : "Türkçe metni veya uzun makaleyi doğrudan buraya yazın / yapıştırın (veya yukarıdan PDF / TXT yükleyin)..."
                }
                className="w-full rounded-xl border border-slate-800 bg-slate-950/90 p-3.5 text-sm leading-relaxed text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  {sourceText.length.toLocaleString("tr-TR")} karakter ·{" "}
                  {chunksPreview.length} parça
                </span>
                <span>Tahmini ses süresi: {estimatedDuration}</span>
              </div>
            </div>
          </section>

          {/* Voice, Tone & Speed Settings */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                3. Ses, Tonlama ve Hız
              </label>
              <span className="text-[11px] text-slate-400">
                ▶ ikonuna dokunarak sesi deneyin
              </span>
            </div>

            {/* Voice Columns: Left = Female, Right = Male */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
              {(["female", "male"] as const).map((genderGroup) => (
                <div key={genderGroup} className="space-y-2">
                  <span className="block text-xs font-medium text-slate-400">
                    {genderGroup === "female"
                      ? "Kadın Sesleri"
                      : "Erkek Sesleri"}
                  </span>
                  <div className="space-y-2">
                    {VOICE_OPTIONS.filter(
                      (opt) => opt.gender === genderGroup
                    ).map((opt) => {
                      const isSelected = voice === opt.id;
                      const isLoadingPrev = loadingPreviewVoice === opt.id;
                      const isPlayingPrev = previewingVoice === opt.id;

                      return (
                        <div
                          key={opt.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            if (!isProcessing) setVoice(opt.id);
                          }}
                          onKeyDown={(e) => {
                            if (
                              !isProcessing &&
                              (e.key === "Enter" || e.key === " ")
                            ) {
                              e.preventDefault();
                              setVoice(opt.id);
                            }
                          }}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2.5 sm:px-3.5 transition ${
                            isSelected
                              ? "border-indigo-500 bg-indigo-500/15 text-white shadow-sm shadow-indigo-500/10"
                              : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold">
                                {opt.name}
                              </span>
                              {opt.badge && (
                                <span className="rounded-full bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                                  {opt.badge}
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[11px] sm:text-xs text-slate-400">
                              {opt.desc}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isProcessing || isLoadingPrev}
                            onClick={(e) => void handleVoicePreview(e, opt.id)}
                            title="Bu sesi önizle"
                            className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg border transition ${
                              isPlayingPrev
                                ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                                : "border-slate-700 bg-slate-900 text-slate-300 hover:border-indigo-400 hover:text-white"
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
                {mode === "en-to-tr"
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
                  <span className="font-mono text-xs text-slate-400">
                    %{progressPercent} ({completedChunks}/{totalChunks})
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                    style={{ width: `${Math.max(4, progressPercent)}%` }}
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

              {translatedOutput && (
                <div className="mt-4 border-t border-slate-800/80 pt-3">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowTranslation((v) => !v)}
                      className="text-xs font-medium text-indigo-300 hover:text-indigo-200"
                    >
                      {showTranslation
                        ? "Çevrilen Türkçe metni gizle"
                        : "Çevrilen Türkçe metni göster"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyTranslation()}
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
                  {showTranslation && (
                    <div className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs leading-relaxed text-slate-300">
                      {translatedOutput}
                    </div>
                  )}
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
