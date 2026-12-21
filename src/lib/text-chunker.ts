/**
 * Clean up common PDF extraction artifacts (hyphenated line wraps, stray spaces)
 * while preserving paragraph breaks.
 */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    // Rejoin words broken across lines with a hyphen (e.g. "inter-\nnational")
    .replace(/([A-Za-zÇĞİÖŞÜçğıöşü])-\n([A-Za-zÇĞİÖŞÜçğıöşü])/g, "$1$2")
    // Collapse 3+ newlines into double newline (paragraph break)
    .replace(/\n{3,}/g, "\n\n")
    // Replace single newlines inside paragraphs with a space
    .replace(/([^\n])\n([^\n])/g, "$1 $2")
    // Collapse multiple spaces/tabs
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Clean academic/article noise (URLs, numeric citations like [12], standalone page
 * numbers, markdown symbols) and add natural pauses after headings so speech flows
 * smoothly like an audiobook or podcast.
 */
export function cleanForPodcastListening(raw: string): string {
  const lines = raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n");

  const cleanedLines: string[] = [];

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) {
      cleanedLines.push("");
      continue;
    }

    // Skip standalone page numbers or "Page 3 of 12" / "Sayfa 4" headers/footers
    if (/^\d{1,4}$/.test(line)) continue;
    if (/^(page|sayfa)\s+\d+(\s*(\/|of)\s*\d+)?$/i.test(line)) continue;

    // Remove markdown heading hashes, bold/italic markers, and decorative dividers
    if (/^[-=_*]{3,}$/.test(line)) continue;
    const wasHeading = /^#{1,6}\s+/.test(line);
    line = line
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[•▪▫◦‣►▸\-*]\s+/, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      // Strip raw URLs so TTS doesn't spell out "https://..."
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/www\.\S+/gi, "")
      // Strip bracketed numeric references like [1], [2, 5], [10-14]
      .replace(/\[\s*\d+(?:\s*[-,–]\s*\d+)*\s*\]/g, "")
      // Strip author-year academic citations like (Smith et al., 2022)
      .replace(/\([A-Z][A-Za-zÇĞİÖŞÜçğıöşü\s&]+et al\.?,?\s*\d{4}[a-z]?\)/g, "")
      .replace(/[ \t]{2,}/g, " ")
      .trim();

    if (!line) continue;

    // Add natural sentence break after short title/heading lines without punctuation
    if (
      (wasHeading || (line.length <= 75 && /^[A-ZÇĞİÖŞÜ0-9]/.test(line))) &&
      !/[.!?:;…]$/.test(line)
    ) {
      // Only treat as heading if next/prev context makes it standalone; safe in line pass
      if (wasHeading) {
        line += ".";
      }
    }

    cleanedLines.push(line);
  }

  // Also ensure standalone short paragraphs (headings in PDFs) end with a pause
  const paragraphs = normalizeText(cleanedLines.join("\n"))
    .split(/\n{2,}/)
    .map((p) => {
      const trimmed = p.trim();
      if (
        trimmed.length > 0 &&
        trimmed.length <= 80 &&
        !/[.!?:;…,]$/.test(trimmed)
      ) {
        return `${trimmed}.`;
      }
      return trimmed;
    })
    .filter(Boolean);

  return paragraphs.join("\n\n");
}

/**
 * Split long text into natural sentence/paragraph chunks that stay safely
 * under Vercel's per-request timeout and payload size limits.
 */
export function splitIntoChunks(
  rawText: string,
  maxChars = 1400,
  podcastClean = false
): string[] {
  const text = podcastClean
    ? cleanForPodcastListening(rawText)
    : normalizeText(rawText);
  if (!text) return [];
  if (text.length <= maxChars) return [text];

  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = "";

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = "";
  };

  for (const paragraph of paragraphs) {
    if (paragraph.length <= maxChars) {
      if (!current) {
        current = paragraph;
      } else if (current.length + 2 + paragraph.length <= maxChars) {
        current += "\n\n" + paragraph;
      } else {
        pushCurrent();
        current = paragraph;
      }
      continue;
    }

    // Paragraph is longer than maxChars: split by sentences
    const sentences = paragraph
      .split(/(?<=[.!?…:;])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      if (sentence.length <= maxChars) {
        if (!current) {
          current = sentence;
        } else if (current.length + 1 + sentence.length <= maxChars) {
          current += " " + sentence;
        } else {
          pushCurrent();
          current = sentence;
        }
        continue;
      }

      // Extremely long sentence without punctuation: split by words
      const words = sentence.split(/\s+/);
      for (const word of words) {
        if (!current) {
          current = word.slice(0, maxChars);
        } else if (current.length + 1 + word.length <= maxChars) {
          current += " " + word;
        } else {
          pushCurrent();
          current = word.slice(0, maxChars);
        }
      }
    }
  }

  pushCurrent();
  return chunks;
}

/**
 * Rough estimate of spoken audio duration in minutes for Turkish speech.
 */
export function estimateAudioMinutes(
  charCount: number,
  speedMultiplier: number
): string {
  if (charCount <= 0) return "0 dk";
  const charsPerMinute = 850 * speedMultiplier;
  const minutes = charCount / charsPerMinute;
  if (minutes < 1) {
    const seconds = Math.max(5, Math.round(minutes * 60));
    return `~${seconds} sn`;
  }
  if (minutes < 60) {
    return `~${Math.round(minutes)} dk`;
  }
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `~${hrs} sa ${mins} dk` : `~${hrs} sa`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
