# 🎯 TT Script Extractor

Chrome Extension untuk extract, play, download (no watermark), dan auto-transcribe video TikTok keranjang kuning.

## ✨ Fitur

- 📱 **Video Player** — Play video keranjang kuning di extension popup (tampilan smartphone)
- 📹 **Download MP4** — Download video tanpa watermark
- 🎵 **Download MP3** — Extract audio only
- 📝 **Auto Script** — Speech-to-text menggunakan OpenAI Whisper (multi-bahasa)
- 🔧 **Auto Setup** — Otomatis scan & install dependencies yang kurang
- 🟡🔵🟢 **Smart Button** — 1 tombol pintar yang adapts sesuai kondisi

## 🚀 Cara Install

### Langkah 1: Setup (Satu Kali)

1. **Jalankan `setup.bat`** — Double-click file `setup.bat`
2. Script akan otomatis:
   - Cek Python
   - Install pip packages (Flask, Whisper, yt-dlp)
   - Download FFmpeg
   - Download Whisper model (base, ~150MB)
3. Saat diminta, paste **Extension ID** (lihat langkah 2)

### Langkah 2: Load Extension

1. Buka Chrome → ketik `chrome://extensions/`
2. Aktifkan **Developer Mode** (toggle di kanan atas)
3. Klik **"Load unpacked"**
4. Pilih folder `extension/` dari project ini
5. Copy **Extension ID** yang muncul

### Langkah 3: Gunakan!

1. Klik icon extension di Chrome toolbar
2. Klik tombol **🔵 Start Server**
3. Buka video TikTok dengan keranjang kuning
4. Video otomatis muncul di extension popup
5. Pilih: **MP4** | **MP3** | **Script**

## 📋 Requirements

- Windows 10/11
- Google Chrome (terbaru)
- Python 3.10+ ([download](https://www.python.org/downloads/))
- RAM 8GB+
- ~500MB disk space

## 📁 Struktur Project

```
Auto script Tiktok/
├── extension/              # Chrome Extension
│   ├── manifest.json
│   ├── popup/              # UI Extension
│   ├── content/            # TikTok page injection
│   ├── background/         # Service worker
│   └── icons/
├── backend/                # Python Server
│   ├── server.py           # Flask HTTP server
│   ├── video_extractor.py  # yt-dlp download
│   ├── media_converter.py  # FFmpeg convert
│   ├── transcriber.py      # Whisper speech-to-text
│   └── dependency_scanner.py
├── native-messaging/       # Chrome ↔ Python bridge
├── setup.bat               # One-time installer
├── start_server.bat        # Manual server start
└── README.md
```

## 🔧 Troubleshooting

| Masalah | Solusi |
|---------|--------|
| Tombol tetap kuning | Jalankan `setup.bat` |
| Server gagal start | Pastikan port 7860 tidak dipakai |
| Video tidak terdeteksi | Refresh halaman TikTok |
| Transcript tidak akurat | Coba video dengan audio yang lebih jelas |
