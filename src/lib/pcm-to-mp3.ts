import { Mp3Encoder } from "@breezystack/lamejs";

interface ExtractedPcm {
  pcmBytes: Buffer;
  sampleRate: number;
  channels: number;
}

function parseWavOrRawPcm(raw: Buffer, mimeType?: string): ExtractedPcm {
  // Check for RIFF/WAVE container header
  if (
    raw.length > 44 &&
    raw.toString("ascii", 0, 4) === "RIFF" &&
    raw.toString("ascii", 8, 12) === "WAVE"
  ) {
    let offset = 12;
    let sampleRate = 24000;
    let channels = 1;

    while (offset + 8 <= raw.length) {
      const chunkId = raw.toString("ascii", offset, offset + 4);
      const chunkSize = raw.readUInt32LE(offset + 4);
      const dataStart = offset + 8;

      if (chunkId === "fmt " && chunkSize >= 16 && dataStart + 16 <= raw.length) {
        channels = raw.readUInt16LE(dataStart + 2) || 1;
        sampleRate = raw.readUInt32LE(dataStart + 4) || 24000;
      } else if (chunkId === "data") {
        const safeEnd = Math.min(raw.length, dataStart + chunkSize);
        return {
          pcmBytes: raw.subarray(dataStart, safeEnd),
          sampleRate,
          channels,
        };
      }

      offset = dataStart + chunkSize + (chunkSize % 2);
    }
  }

  // Raw signed 16-bit little-endian PCM (e.g. "audio/L16;codec=pcm;rate=24000")
  const rateMatch = /rate=(\d+)/i.exec(mimeType ?? "");
  const sampleRate = rateMatch ? Number.parseInt(rateMatch[1], 10) : 24000;

  return {
    pcmBytes: raw,
    sampleRate: Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 24000,
    channels: 1,
  };
}

/**
 * Convert base64 audio returned by Gemini TTS (raw 16-bit PCM or WAV) into
 * genuine 96 kbps MP3 bytes so mobile browsers play and download compact .mp3 files.
 */
export function encodeGeminiAudioToMp3(
  base64Data: string,
  mimeType?: string
): Buffer {
  const raw = Buffer.from(base64Data, "base64");
  if (raw.length === 0) {
    throw new Error("Boş ses verisi döndü.");
  }

  if (mimeType && /mpeg|mp3/i.test(mimeType)) {
    return raw;
  }

  const { pcmBytes, sampleRate, channels } = parseWavOrRawPcm(raw, mimeType);
  const evenByteLen = pcmBytes.length - (pcmBytes.length % 2);
  if (evenByteLen <= 0) {
    throw new Error("Geçerli PCM ses örneği bulunamadı.");
  }

  // Copy into a guaranteed 2-byte aligned ArrayBuffer for Int16Array
  const aligned = new ArrayBuffer(evenByteLen);
  new Uint8Array(aligned).set(pcmBytes.subarray(0, evenByteLen));
  const samples = new Int16Array(aligned);

  // Downmix stereo to mono if a model ever outputs 2 channels
  let monoSamples: Int16Array;
  if (channels === 2) {
    const frameCount = Math.floor(samples.length / 2);
    monoSamples = new Int16Array(frameCount);
    for (let i = 0; i < frameCount; i++) {
      monoSamples[i] = Math.round((samples[i * 2] + samples[i * 2 + 1]) / 2);
    }
  } else {
    monoSamples = samples;
  }

  const encoder = new Mp3Encoder(1, sampleRate, 96);
  const mp3Chunks: Buffer[] = [];
  const blockSize = 1152 * 10;

  for (let i = 0; i < monoSamples.length; i += blockSize) {
    const slice = monoSamples.subarray(i, i + blockSize);
    const encoded = encoder.encodeBuffer(slice);
    if (encoded.length > 0) {
      mp3Chunks.push(
        Buffer.from(encoded.buffer, encoded.byteOffset, encoded.byteLength)
      );
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Chunks.push(
      Buffer.from(flushed.buffer, flushed.byteOffset, flushed.byteLength)
    );
  }

  const finalMp3 = Buffer.concat(mp3Chunks);
  if (finalMp3.length === 0) {
    throw new Error("MP3 kodlaması boş sonuç üretti.");
  }
  return finalMp3;
}
