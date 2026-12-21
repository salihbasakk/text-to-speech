"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileText,
  Headphones,
  Languages,
  Loader2,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import {
  estimateAudioMinutes,
  formatBytes,
  splitIntoChunks,
} from "@/lib/text-chunker";
import {
  extractPdfText,
  loadPdfMetadata,
  type PdfMetadata,
} from "@/lib/pdf-extractor";

type Mode = "en-to-tr" | "tr-direct";
type VoiceId = "tr-TR-EmelNeural" | "tr-TR-AhmetNeural";
type InputTab = "pdf" | "text";

const SPEED_OPTIONS = [
  { label: "0.85x", rate: "-15%", multiplier: 0.85 },
  { label: "1.0x", rate: "+0%", multiplier: 1.0 },
  { label: "1.15x", rate: "+15%", multiplier: 1.15 },
  { label: "1.25x", rate: "+25%", multiplier: 1.25 },
  { label: "1.4x", rate: "+40%", multiplier: 1.4 },
] as const;

const VOICE_OPTIONS: { id: VoiceId; name: string; desc: string }[] = [
  { id: "tr-TR-EmelNeural", name: "Emel", desc: "Kadın · Doğal Nöral Ses" },
  { id: "tr-TR-AhmetNeural", name: "Ahmet", desc: "Erkek · Doğal Nöral Ses" },
];

function slugifyFileName(name: string): string {
  return (
    name
      .replace(/\.pdf$/i, "")
      .toLowerCase()
      .replace(/ğ/g, "g")
      .replace(/ü/g, "u")
      .replace(/ş/g, "s")
      .replace(/ı/g, "i")
      .replace(/ö/g, "o")
      .replace(/ç/g, "c")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "sesli-metin"
  );
}

export default function TtsStudio() {
  const [activeTab, setActiveTab] = useState<InputTab>("pdf");
  const [mode, setMode] = useState<Mode>("en-to-tr");
  const [voice, setVoice] = useState<VoiceId>("tr-TR-EmelNeural");
  const [speedIndex, setSpeedIndex] = useState<number>(1);

  // PDF state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfMeta, setPdfMeta] = useState<PdfMetadata | null>(null);
  const [startPage, setStartPage] = useState<number>(1);
  const [endPage, setEndPage] = useState<number>(1);
  const [isExtractingPdf, setIsExtractingPdf] = useState<boolean>(false);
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

  const chunksPreview = useMemo(
    () => splitIntoChunks(sourceText, 1400),
    [sourceText]
  );

  const estimatedDuration = useMemo(
    () => estimateAudioMinutes(sourceText.length, selectedSpeed.multiplier),
    [sourceText.length, selectedSpeed.multiplier]
  );

  // Cleanup object URL on unmount or replacement
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setErrorMessage(null);

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setErrorMessage("Lütfen geçerli bir PDF dosyası seçin.");
      return;
    }

    try {
      setIsExtractingPdf(true);
      setPdfProgress(null);
      const meta = await loadPdfMetadata(file);
      setPdfFile(file);
      setPdfMeta(meta);
      setStartPage(1);
      setEndPage(meta.numPages);

      // Automatically extract text right away for seamless UX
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
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `PDF okunamadı: ${err.message}`
          : "PDF dosyası okunurken bir hata oluştu."
      );
    } finally {
      setIsExtractingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleReExtractRange = async () => {
    if (!pdfFile || !pdfMeta) return;
    setErrorMessage(null);

    const safeStart = Math.max(1, Math.min(startPage, pdfMeta.numPages));
    const safeEnd = Math.max(safeStart, Math.min(endPage, pdfMeta.numPages));
    setStartPage(safeStart);
    setEndPage(safeEnd);

    try {
      setIsExtractingPdf(true);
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
      setIsExtractingPdf(false);
      setPdfProgress(null);
    }
  };

  const clearPdf = () => {
    setPdfFile(null);
    setPdfMeta(null);
    setStartPage(1);
    setEndPage(1);
    setSourceText("");
    setErrorMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleGenerate = async () => {
    setErrorMessage(null);
    const chunks = splitIntoChunks(sourceText, 1400);

    if (chunks.length === 0) {
      setErrorMessage("Lütfen önce bir PDF yükleyin veya metin girin.");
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
          `Parça ${i + 1} / ${chunks.length} seslendiriliyor...`
        );

        const ttsRes = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: textForTts,
            voice,
            rate: selectedSpeed.rate,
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
        const baseName = pdfMeta
          ? slugifyFileName(pdfMeta.fileName)
          : "sesli-metin";
        const voiceShort = voice === "tr-TR-EmelNeural" ? "emel" : "ahmet";
        const rangeSuffix =
          pdfMeta && (startPage !== 1 || endPage !== pdfMeta.numPages)
            ? `-s${startPage}-${endPage}`
            : "";

        setAudioUrl(url);
        setAudioSize(mergedBlob.size);
        setAudioFileName(`${baseName}${rangeSuffix}-tr-${voiceShort}.mp3`);
        setIsPartialAudio(audioParts.length < chunks.length);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // User cancelled: still provide partial audio if any chunks succeeded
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
        // Preserve partial audio if we already generated some chunks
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
            Ücretsiz · PDF &amp; Metin → Türkçe MP3
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
            Sesli Okuyucu
          </h1>
          <p className="mt-2 text-sm text-slate-400 sm:text-base">
            İngilizce PDF veya metinleri Türkçeye çevirip seslendirin, ya da
            doğrudan Türkçe metni MP3 olarak telefonunuza indirin.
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
                    Çevir ve Türkçe seslendir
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

          {/* Input Section (PDF or Text) */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                2. İçerik Kaynağı
              </span>
              <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-1">
                <button
                  type="button"
                  onClick={() => setActiveTab("pdf")}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    activeTab === "pdf"
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  PDF Yükle
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("text")}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    activeTab === "text"
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  Metin Yapıştır
                </button>
              </div>
            </div>

            {activeTab === "pdf" && (
              <div className="mb-4 space-y-3">
                {!pdfMeta ? (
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
                    onClick={() => fileInputRef.current?.click()}
                    className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${
                      isDragging
                        ? "border-indigo-400 bg-indigo-500/10"
                        : "border-slate-700 bg-slate-950/60 hover:border-indigo-500/60 hover:bg-slate-950"
                    }`}
                  >
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-400">
                      {isExtractingPdf ? (
                        <Loader2 className="h-6 w-6 animate-spin" />
                      ) : (
                        <Upload className="h-6 w-6" />
                      )}
                    </div>
                    <p className="text-sm font-medium text-white">
                      {isExtractingPdf
                        ? "PDF okunuyor..."
                        : "PDF dosyasını seçin veya buraya sürükleyin"}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Uzun PDF&apos;ler tarayıcınızda işlenir — boyut sınırı yok
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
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
                            {pdfMeta.fileName}
                          </p>
                          <p className="text-xs text-slate-400">
                            {pdfMeta.numPages} sayfa ·{" "}
                            {formatBytes(pdfMeta.fileSize)}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isProcessing || isExtractingPdf}
                        onClick={clearPdf}
                        className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-rose-400"
                        title="PDF'yi kaldır"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Page Range Selector for Long PDFs */}
                    {pdfMeta.numPages > 1 && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
                        <span className="text-xs text-slate-400">
                          Sayfa aralığı:
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={pdfMeta.numPages}
                          value={startPage}
                          disabled={isProcessing || isExtractingPdf}
                          onChange={(e) =>
                            setStartPage(
                              Math.max(1, Number.parseInt(e.target.value, 10) || 1)
                            )
                          }
                          className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-center text-xs text-white focus:border-indigo-500 focus:outline-none"
                        />
                        <span className="text-xs text-slate-500">–</span>
                        <input
                          type="number"
                          min={1}
                          max={pdfMeta.numPages}
                          value={endPage}
                          disabled={isProcessing || isExtractingPdf}
                          onChange={(e) =>
                            setEndPage(
                              Math.min(
                                pdfMeta.numPages,
                                Number.parseInt(e.target.value, 10) ||
                                  pdfMeta.numPages
                              )
                            )
                          }
                          className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-center text-xs text-white focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isProcessing || isExtractingPdf}
                          onClick={() => void handleReExtractRange()}
                          className="rounded-lg bg-slate-800 px-3 py-1 text-xs font-medium text-indigo-300 transition hover:bg-slate-700 disabled:opacity-50"
                        >
                          Aralığı Uygula
                        </button>
                      </div>
                    )}

                    {isExtractingPdf && pdfProgress && (
                      <div className="mt-3 text-xs text-indigo-300">
                        Sayfa {pdfProgress.current} / {pdfProgress.total}{" "}
                        çıkarılıyor...
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Textarea (Always visible when in text tab, or after PDF extraction so user can inspect/edit) */}
            {(activeTab === "text" || sourceText.length > 0) && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="source-text"
                    className="text-xs font-medium text-slate-400"
                  >
                    {activeTab === "pdf"
                      ? "PDF'den Çıkarılan Metin (isterseniz düzenleyebilirsiniz)"
                      : mode === "en-to-tr"
                        ? "İngilizce Metin"
                        : "Türkçe Metin"}
                  </label>
                  {sourceText.length > 0 && !isProcessing && (
                    <button
                      type="button"
                      onClick={() => setSourceText("")}
                      className="text-xs text-slate-500 hover:text-rose-400"
                    >
                      Temizle
                    </button>
                  )}
                </div>
                <textarea
                  id="source-text"
                  rows={activeTab === "pdf" ? 5 : 7}
                  disabled={isProcessing}
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  placeholder={
                    mode === "en-to-tr"
                      ? "İngilizce metninizi buraya yapıştırın..."
                      : "Türkçe metninizi buraya yapıştırın..."
                  }
                  className="w-full rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 text-sm leading-relaxed text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>
                    {sourceText.length.toLocaleString("tr-TR")} karakter ·{" "}
                    {chunksPreview.length} parça
                  </span>
                  <span>Tahmini ses süresi: {estimatedDuration}</span>
                </div>
              </div>
            )}
          </section>

          {/* Voice & Speed Settings */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
            <label className="mb-3 block text-xs font-semibold uppercase tracking-wider text-slate-400">
              3. Ses ve Konuşma Hızı
            </label>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Voice */}
              <div className="space-y-2">
                <span className="block text-xs text-slate-400">Ses Seçimi</span>
                <div className="grid grid-cols-2 gap-2">
                  {VOICE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setVoice(opt.id)}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        voice === opt.id
                          ? "border-indigo-500 bg-indigo-500/15 text-white"
                          : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="text-sm font-semibold">{opt.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {opt.desc}
                      </div>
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
                      className={`rounded-xl border py-2.5 text-center text-xs font-semibold transition ${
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
                disabled={isExtractingPdf || !sourceText.trim()}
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
                      : "MP3 Dosyanız Hazır"}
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
          PDF ayrıştırma ve MP3 birleştirme doğrudan cihazınızda yapılır.
        </footer>
      </div>
    </div>
  );
}
