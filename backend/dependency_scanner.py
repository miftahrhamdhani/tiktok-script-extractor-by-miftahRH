"""
Dependency Scanner — Checks and installs required dependencies
Python, FFmpeg, yt-dlp, Whisper
"""

import os
import sys
import subprocess
import platform
import shutil
import urllib.request
import zipfile
from pathlib import Path

# Force UTF-8 output
if sys.stdout and hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    except:
        pass


class DependencyScanner:
    def __init__(self):
        self.backend_dir = Path(__file__).parent.resolve()
        self.tools_dir = self.backend_dir / 'tools'
        
    def get_status(self):
        """Check all dependency statuses"""
        return {
            'python': self._check_python(),
            'ffmpeg': self._check_ffmpeg(),
            'yt_dlp': self._check_ytdlp(),
            'whisper': self._check_whisper(),
            'flask': self._check_flask()
        }

    def _check_python(self):
        """Python is running if this code executes"""
        return True

    def _check_ffmpeg(self):
        """Check if FFmpeg is available"""
        # Check local tools dir
        local = self.tools_dir / 'ffmpeg.exe'
        if local.exists():
            return True
        
        # Check system PATH
        return shutil.which('ffmpeg') is not None

    def _check_ytdlp(self):
        """Check if yt-dlp is available"""
        local = self.tools_dir / 'yt-dlp.exe'
        if local.exists():
            return True
        
        # Check pip install
        try:
            import yt_dlp
            return True
        except ImportError:
            pass
        
        return shutil.which('yt-dlp') is not None

    def _check_whisper(self):
        """Check if OpenAI Whisper is installed"""
        try:
            import whisper
            return True
        except ImportError:
            return False

    def _check_flask(self):
        """Check if Flask is installed"""
        try:
            import flask
            return True
        except ImportError:
            return False

    def install_dependency(self, dep_key, progress_callback=None):
        """
        Install a specific dependency
        
        Args:
            dep_key: 'ffmpeg', 'pip', 'whisper_model'
            progress_callback: function(message, percent)
        """
        def report(msg, pct=None):
            if progress_callback:
                progress_callback(msg, pct)
            # Safe print - avoid encoding issues and MUST write to stderr
            # because writing raw text to stdout crashes Chrome Native Messaging
            try:
                sys.stderr.write(f"[Installer] {msg}\n")
                sys.stderr.flush()
            except:
                pass

        if dep_key == 'python':
            report("Python is already running - OK", 100)
            return True

        elif dep_key == 'ffmpeg':
            return self._install_ffmpeg(report)

        elif dep_key == 'pip':
            return self._install_pip_packages(report)

        elif dep_key == 'whisper_model':
            return self._download_whisper_model(report)

        else:
            report(f"Unknown dependency: {dep_key}", 0)
            return False

    def _install_ffmpeg(self, report):
        """Download and install FFmpeg (portable)"""
        if self._check_ffmpeg():
            report("FFmpeg already installed - OK", 100)
            return True

        report("Downloading FFmpeg...", 10)
        
        self.tools_dir.mkdir(parents=True, exist_ok=True)
        
        # Download FFmpeg from GitHub releases (Windows)
        ffmpeg_url = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"
        zip_path = self.tools_dir / 'ffmpeg.zip'

        try:
            urllib.request.urlretrieve(ffmpeg_url, str(zip_path))
            report("Extracting FFmpeg...", 60)
            
            with zipfile.ZipFile(str(zip_path), 'r') as z:
                # Find ffmpeg.exe in the zip
                for name in z.namelist():
                    if name.endswith('ffmpeg.exe'):
                        data = z.read(name)
                        ffmpeg_dest = self.tools_dir / 'ffmpeg.exe'
                        ffmpeg_dest.write_bytes(data)
                        break
                    
                    if name.endswith('ffprobe.exe'):
                        data = z.read(name)
                        probe_dest = self.tools_dir / 'ffprobe.exe'
                        probe_dest.write_bytes(data)

            # Cleanup
            zip_path.unlink(missing_ok=True)
            report("FFmpeg installed - OK", 100)
            return True

        except Exception as e:
            report(f"FFmpeg install failed: {e}", 0)
            return False

    def _install_pip_packages(self, report):
        """Install required pip packages"""
        packages = [
            ('flask', 'flask'),
            ('flask-cors', 'flask_cors'),
            ('openai-whisper', 'whisper'),
            ('yt-dlp', 'yt_dlp'),
            ('requests', 'requests'),
        ]
        
        total = len(packages)
        installed = 0

        for i, (pkg_name, import_name) in enumerate(packages):
            try:
                __import__(import_name)
                report(f"{pkg_name} already installed - OK", int((i + 1) / total * 100))
                installed += 1
                continue
            except ImportError:
                pass

            report(f"Installing {pkg_name}...", int(i / total * 100))
            
            try:
                result = subprocess.run(
                    [sys.executable, '-m', 'pip', 'install', pkg_name, '-q'],
                    capture_output=True,
                    text=True,
                    timeout=300,
                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
                )
                
                if result.returncode == 0:
                    report(f"{pkg_name} installed - OK", int((i + 1) / total * 100))
                    installed += 1
                else:
                    report(f"{pkg_name} failed: {result.stderr[:200]}", 0)
                    return False
                    
            except Exception as e:
                report(f"{pkg_name} failed: {e}", 0)
                return False

        report(f"All packages installed ({installed}/{total}) - OK", 100)
        return True

    def _download_whisper_model(self, report):
        """Pre-download Whisper base model"""
        report("Downloading Whisper base model (~150MB)...", 10)
        
        try:
            import whisper
            report("Loading model...", 30)
            whisper.load_model('base')
            report("Whisper model ready - OK", 100)
            return True
        except ImportError:
            report("Whisper not installed yet, install pip packages first", 0)
            return False
        except Exception as e:
            report(f"Model download failed: {e}", 0)
            return False


if __name__ == '__main__':
    # Quick test
    scanner = DependencyScanner()
    status = scanner.get_status()
    print("Dependency Status:")
    for k, v in status.items():
        icon = "[OK]" if v else "[X]"
        print(f"  {icon} {k}")
