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
 * Split long text into natural sentence/paragraph chunks that stay safely
 * under Vercel's per-request timeout and payload size limits.
 */
export function splitIntoChunks(rawText: string, maxChars = 1400): string[] {
  const text = normalizeText(rawText);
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
