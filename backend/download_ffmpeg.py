import os
import urllib.request
import zipfile
import shutil

FFMPEG_URL = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"
ZIP_NAME = "ffmpeg.zip"
TARGET_EXE = "ffmpeg.exe"

def ensure_ffmpeg():
    if os.path.exists(TARGET_EXE):
        print("[*] FFmpeg sudah tersedia.")
        return

    print("[*] FFmpeg tidak ditemukan. Mendownload FFmpeg... (sekitar 80MB)")
    try:
        urllib.request.urlretrieve(FFMPEG_URL, ZIP_NAME)
        print("[*] Mengekstrak file zip...")
        with zipfile.ZipFile(ZIP_NAME, 'r') as zip_ref:
            # Cari ffmpeg.exe di dalam zip file
            for file_info in zip_ref.infolist():
                if file_info.filename.endswith('ffmpeg.exe'):
                    # Ekstrak file tersebut ke disk
                    with zip_ref.open(file_info) as source, open(TARGET_EXE, "wb") as target:
                        shutil.copyfileobj(source, target)
                    break
        print("[*] Instalasi FFmpeg selesai.")
    except Exception as e:
        print(f"[!] Gagal mendownload / mengekstrak FFmpeg: {e}")
    finally:
        # Bersihkan file zip
        if os.path.exists(ZIP_NAME):
            os.remove(ZIP_NAME)

if __name__ == "__main__":
    ensure_ffmpeg()
