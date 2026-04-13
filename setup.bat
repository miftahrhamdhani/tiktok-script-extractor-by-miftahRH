@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ===================================================
echo   TikTok Script Extractor - Master Auto Setup
echo ===================================================
echo.

:: 1. Cek / Auto Install Python
set "PYTHON_CMD=python"
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [10%%] Python tidak terdeteksi di laptop ini.
    echo [20%%] Mengunduh Installer Python 3.11... (Mohon tunggu)
    curl -L -o "python_installer.exe" "https://www.python.org/ftp/python/3.11.8/python-3.11.8-amd64.exe"
    
    if exist "python_installer.exe" (
        echo [30%%] Menginstall Python 3.11 Jendela ini mungkin memakan waktu ~1-2 menit...
        start /wait python_installer.exe /quiet InstallAllUsers=0 PrependPath=1 Include_test=0
        echo [40%%] Instalasi Python selesai.
        del python_installer.exe
        
        :: Path instalasi py default untuk user-level instalasi
        set "PYTHON_CMD=%USERPROFILE%\AppData\Local\Programs\Python\Python311\python.exe"
        
        if not exist "!PYTHON_CMD!" (
            echo [ERROR] Gagal menemukan file python.exe setelah diinstall.
            echo [INFO] Harap tutup jendela ini dan tutup Chrome, buka kembali setup.bat
            pause
            exit /b
        )
    ) else (
        echo [ERROR] Gagal mendownload Python. Pastikan koneksi internet aktif.
        pause
        exit /b
    )
) else (
    echo [40%%] Python sudah terinstall.
)

:: 2. Setup Chrome Native Messaging
set "EXT_ID=bfiliahcbcgpdckgepdckijcmeppgjmj"
set "JSON_FILE=%~dp0native-messaging\com.tiktok.scriptextractor.json"
set "BAT_FILE=%~dp0native-messaging\run_host.bat"
set "ESCAPED_PATH=%BAT_FILE:\=\\%"

echo.
echo [50%%] Mengonfigurasi Integrasi Chrome Extention (Native Messaging)...
(
echo {
echo   "name": "com.tiktok.scriptextractor",
echo   "description": "TT Script Extractor Native Messaging Host",
echo   "path": "%ESCAPED_PATH%",
echo   "type": "stdio",
echo   "allowed_origins": [
echo     "chrome-extension://%EXT_ID%/"
echo   ]
echo }
) > "%JSON_FILE%"

echo [60%%] Menyesuaikan Path Eksekusi Native...
(
    echo @echo off
    echo "!PYTHON_CMD!" -u "%~dp0native-messaging\native_host.py"
) > "%BAT_FILE%"

REG ADD "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.tiktok.scriptextractor" /ve /t REG_SZ /d "%JSON_FILE%" /f >nul 2>&1

:: 3. Menginstall modul Python (Dependencies)
echo.
echo [70%%] Memasang Modul Ekstraksi Video dan Transkrip Suara (Whisper)...
cd backend
"!PYTHON_CMD!" -m pip install --upgrade pip >nul 2>&1
"!PYTHON_CMD!" -m pip install -r requirements.txt >nul 2>&1

:: 4. Auto Download FFmpeg
echo.
echo [90%%] Memeriksa instalasi FFmpeg (Engine Audio)...
"!PYTHON_CMD!" download_ffmpeg.py
cd ..

echo.
echo ===================================================
echo SETUP BERHASIL 100 PERSEN OTOMATIS
echo ===================================================
echo 1. Anda tidak perlu menjalankan file setup.bat ini lagi.
echo 2. Buka chrome://extensions/ dan aktifkan extensionnya (Load unpacked).
echo 3. Langsung pakai di video TikTok.
echo.
pause
