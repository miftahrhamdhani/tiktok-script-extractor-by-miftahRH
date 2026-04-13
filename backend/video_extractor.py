"""
Video Extractor — Download TikTok videos using yt-dlp
Supports no-watermark download
"""

import os
import subprocess
import json
from pathlib import Path


class VideoExtractor:
    def __init__(self):
        self.yt_dlp_path = self._find_ytdlp()

    def _find_ytdlp(self):
        """Find yt-dlp executable"""
        # Check in backend directory first (portable install)
        backend_dir = Path(__file__).parent
        local_ytdlp = backend_dir / 'tools' / 'yt-dlp.exe'
        if local_ytdlp.exists():
            return str(local_ytdlp)
        
        # Check system PATH
        try:
            result = subprocess.run(
                ['yt-dlp', '--version'],
                capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
            )
            if result.returncode == 0:
                return 'yt-dlp'
        except FileNotFoundError:
            pass

        return None

    def download_video(self, url, output_dir, filename='video.mp4', no_watermark=True):
        """
        Download TikTok video
        
        Args:
            url: TikTok video URL or direct video URL
            output_dir: Directory to save the video
            filename: Output filename
            no_watermark: If True, download without watermark
            
        Returns:
            Path to downloaded file
        """
        if not self.yt_dlp_path:
            raise RuntimeError("yt-dlp not found. Please install it first.")

        output_path = os.path.join(output_dir, filename)
        os.makedirs(output_dir, exist_ok=True)

        # Build yt-dlp command
        cmd = [
            self.yt_dlp_path,
            '--no-warnings',
            '--no-check-certificates',
            '-o', output_path,
            '--merge-output-format', 'mp4',
        ]

        if no_watermark:
            # yt-dlp by default tries to get the no-watermark version
            # We use 'best' instead of 'best[ext=mp4]' because TikTok often hides formats
            cmd.extend([
                '-f', 'bestvideo+bestaudio/best',
            ])

        # If URL is a direct video URL (not a TikTok page), download directly
        if url.startswith('http') and ('v16' in url or 'v19' in url or 'tiktokcdn' in url):
            # Direct download using yt-dlp or requests
            return self._direct_download(url, output_path)

        cmd.append(url)

        try:
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=120,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
            )

            if result.returncode == 0 and os.path.exists(output_path):
                return output_path
            
            # yt-dlp might add extension, check for variations
            for ext in ['.mp4', '.webm', '.mkv']:
                alt_path = output_path.rsplit('.', 1)[0] + ext
                if os.path.exists(alt_path):
                    if alt_path != output_path:
                        os.rename(alt_path, output_path)
                    return output_path

            raise RuntimeError(f"yt-dlp failed: {result.stderr[:500]}")

        except subprocess.TimeoutExpired:
            raise RuntimeError("Download timeout (120s)")

    def _direct_download(self, url, output_path):
        """Download from direct video URL using requests"""
        try:
            import requests
            
            headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': 'https://www.tiktok.com/',
            }
            
            response = requests.get(url, headers=headers, stream=True, timeout=60)
            response.raise_for_status()
            
            with open(output_path, 'wb') as f:
                for chunk in response.iter_content(chunk_size=8192):
                    f.write(chunk)
            
            return output_path
            
        except Exception as e:
            raise RuntimeError(f"Direct download failed: {e}")

    def get_video_info(self, url):
        """Get video metadata without downloading"""
        if not self.yt_dlp_path:
            return None

        try:
            result = subprocess.run(
                [self.yt_dlp_path, '--dump-json', '--no-warnings', url],
                capture_output=True, text=True, timeout=30,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
            )

            if result.returncode == 0:
                return json.loads(result.stdout)
        except:
            pass

        return None
