<div align="center">

# 🎧 Sesli Okuyucu & 2 Kişilik AI Podcast

**İngilizce veya Türkçe PDF, makale ve metinleri gerçek insan sesleriyle 2 sunuculu Türkçe podcast'e ya da sesli kitaba dönüştürüp MP3 olarak indirin.**

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Gemini AI](https://img.shields.io/badge/Gemini_3.x-Podcast_%26_TTS-8E75B2?logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![Deploy with Vercel](https://img.shields.io/badge/Vercel-Ready-000000?logo=vercel)](https://vercel.com/)

</div>

---

## ✨ Öne Çıkan Özellikler

- **🎙️ NotebookLM Tarzı 2 Kişilik Podcast Modu:** Kaynak metin ister İngilizce ister Türkçe olsun; kadın ve erkek iki sunucunun karşılıklı tartıştığı, örnekler verdiği, günlük akıcı İstanbul Türkçesiyle konuşulan gerçek bir podcast bölümüne dönüştürülür (`Kısa Özet`, `Standart Bölüm`, `Detaylı İnceleme`).
- **🗣️ Gerçek İnsan Sesleri + Sınırsız Yedek Motor:**
  - **Gemini 3.8 Flash TTS (`multiSpeakerVoiceConfig`):** Nefes alan, cümle anlamına göre vurgu yapan doğal insan sesleri.
  - **Otomatik Yedekleme (`Edge Neural TTS`):** Ücretsiz günlük AI kotası dolarsa işlem yarıda kesilmez; otomatik olarak sınırsız Türkçe nöral seslere (`Emel` & `Ahmet`) devreder.
- **📄 Tarayıcı İçi Uzun PDF & Dosya İşleme:** PDF (`.pdf`), düz metin (`.txt`) ve Markdown (`.md`) dosyaları sunucuya yüklenmeden doğrudan cihazda (`pdf.js`) ayrıştırılır; böylece sunucu yükleme boyutu limitlerine takılmaz.
- **📚 Akıllı Bölümleme (Auto-Chapter):** 20 sayfadan uzun PDF'ler (ör. 100+ sayfalık kitap/raporlar) ve uzun metinler otomatik olarak yönetilebilir bölümlere (`Bölüm 1: s. 1–20`, `Bölüm 2: s. 21–40`...) ayrılır.
- **📱 Mobil Öncelikli Deneyim:**
  - Tek dokunuşla **Panodan Yapıştır**, **Ses Önizleme (▶)** ve yerleşik ses oynatıcı.
  - **96 kbps HD MP3** kodlama (`@breezystack/lamejs`) ile küçük dosya boyutu ve doğrudan telefona indirme.
  - Üretim sırasında telefon ekranının kapanıp bağlantıyı kesmesini önleyen **Screen Wake Lock** desteği.
- **🛡️ Akıllı Kota & Hız Sınırı Yönetimi:** Çift model yük dengeleme (`flash-lite-tts` + `flash-tts`), çoklu API anahtarı rotasyonu ve dakikalık hız sınırında (`RPM`) otomatik geri sayımlı devam etme.

---

## 🧠 Mimari Akış

```mermaid
flowchart LR
    A["📄 PDF / TXT / Metin"] --> B["Tarayıcı İçi Ayrıştırma & Akıllı Bölümleme"]
    B --> C{"İşlem Modu"}
    C -->|"2 Kişilik Podcast"| D["/api/podcast (Gemini 3.5/3.6 Flash)"]
    D --> E["Çoklu Konuşmacı Kaydı (/api/tts)"]
    C -->|"İngilizce → Türkçe"| F["/api/translate"]
    F --> G["Tekli Seslendirme (/api/tts)"]
    C -->|"Direkt Türkçe"| G
    E --> H["96 kbps MP3 Kodlama & Birleştirme"]
    G --> H
    H --> I["🎧 Dinle & MP3 İndir"]
```

---

## 🎤 Ses Seçenekleri

| Kadın Sesleri (Sol Sütun) | Erkek Sesleri (Sağ Sütun) | Motor | Özellik |
| :--- | :--- | :--- | :--- |
| **Zeynep** (`Aoede`) | **Mert** (`Charon`) | Gemini 3.8 TTS | Doğal podcast & belgesel insan sesi |
| **Selin** (`Kore`) | **Can** (`Puck`) | Gemini 3.8 TTS | Net, enerjik ve samimi sohbet tonu |
| **Elif** (`Leda`) | **Kerem** (`Orus`) | Gemini 3.8 TTS | Akıcı hikâye ve tok anlatıcı tonu |
| **Emel** (`EmelNeural`) | **Ahmet** (`AhmetNeural`) | Edge Neural TTS | Sınırsız & anahtarsız yedek Türkçe ses |

---

## 🚀 Kurulum ve Çalıştırma

### 1. Repoyu Klonlayın ve Paketleri Kurun

```bash
git clone https://github.com/salihbasakk/text-to-speech.git
cd text-to-speech
npm install
```

### 2. Ortam Değişkenini Ayarlayın

[Google AI Studio](https://aistudio.google.com/apikey) üzerinden ücretsiz (kredi kartsız) bir API anahtarı oluşturun ve proje kök dizininde `.env.local` dosyası açın:

```env
GEMINI_API_KEY=AIzaSy...
```

> **İpucu (Çoklu Anahtar Rotasyonu):** Günlük ücretsiz kapasiteyi katlamak isterseniz birden fazla ücretsiz anahtarı virgülle ayırarak tanımlayabilirsiniz:
> `GEMINI_API_KEY=AIzaSyKey1...,AIzaSyKey2...`
> *(Anahtar tanımlanmasa bile uygulama **Birebir Çeviri & Sınırsız Seslendirme** modlarında çalışmaya devam eder.)*

### 3. Geliştirme Sunucusunu Başlatın

```bash
npm run dev
```

Tarayıcıda `http://localhost:3000` adresini açın.

---

## ☁️ Vercel ile Ücretsiz Deploy

1. Repoyu GitHub hesabınıza push edin.
2. [vercel.com/new](https://vercel.com/new) üzerinden repoyu seçin (**Root Directory:** `./` varsayılan).
3. **Settings → Environment Variables** bölümüne `GEMINI_API_KEY` değişkenini ekleyin.
4. **Deploy** butonuna basın — ek sunucu veya veritabanı ayarı gerekmez.

---

## 📂 Proje Yapısı

```text
src/
├── app/
│   ├── api/
│   │   ├── podcast/route.ts    # 2 kişilik Türkçe podcast senaryo üretimi (Gemini Flash)
│   │   ├── translate/route.ts  # Ücretsiz İngilizce → Türkçe çeviri servisi
│   │   └── tts/route.ts        # Çoklu/tekli konuşmacı Gemini TTS + sınırsız Edge TTS
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   └── TtsStudio.tsx           # Mobil öncelikli ana stüdyo arayüzü
└── lib/
    ├── pcm-to-mp3.ts           # Ham PCM / WAV ses verisini 96 kbps MP3'e kodlayıcı
    ├── pdf-extractor.ts        # Tarayıcı içi sayfa bazlı PDF metin çıkarıcı
    └── text-chunker.ts         # Akıllı metin temizleyici ve cümle bazlı parçalayıcı
```

---

## 📜 Lisans

Kişisel kullanım ve geliştirme amaçlı açık kaynaklı projedir.
