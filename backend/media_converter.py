"""
Media Converter — FFmpeg-based audio/video conversion
Handles MP4→MP3, watermark removal fallback
"""

import os
import subprocess
from pathlib import Path


class MediaConverter:
    def __init__(self):
        self.ffmpeg_path = self._find_ffmpeg()

    def _find_ffmpeg(self):
        """Find FFmpeg executable"""
        # Check in backend directory first (portable install)
        backend_dir = Path(__file__).parent
        local_ffmpeg = backend_dir / 'tools' / 'ffmpeg.exe'
        if local_ffmpeg.exists():
            return str(local_ffmpeg)
        
        # Check system PATH
        try:
            result = subprocess.run(
                ['ffmpeg', '-version'],
                capture_output=True, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
            )
            if result.returncode == 0:
                return 'ffmpeg'
        except FileNotFoundError:
            pass

        return None

    def video_to_mp3(self, video_path, output_path=None, bitrate='192k'):
        """
        Extract audio from video and save as MP3
        
        Args:
            video_path: Path to source video file
            output_path: Path for output MP3 file (auto-generated if None)
            bitrate: Audio bitrate (default: 192k)
            
        Returns:
            Path to MP3 file
        """
        if not self.ffmpeg_path:
            raise RuntimeError("FFmpeg not found. Please install it first.")

        if not os.path.exists(video_path):
            raise FileNotFoundError(f"Video file not found: {video_path}")

        if output_path is None:
            output_path = video_path.rsplit('.', 1)[0] + '.mp3'

        cmd = [
            self.ffmpeg_path,
            '-i', video_path,
            '-vn',                  # No video
            '-acodec', 'libmp3lame',
            '-ab', bitrate,
            '-ar', '44100',
            '-y',                   # Overwrite output
            output_path
        ]

        try:
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=120,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
            )

            if os.path.exists(output_path):
                return output_path
            
            raise RuntimeError(f"FFmpeg failed: {result.stderr[:500]}")

        except subprocess.TimeoutExpired:
            raise RuntimeError("Audio extraction timeout (120s)")

    def crop_watermark(self, video_path, output_path=None):
        """
        Remove TikTok watermark by cropping the video
        Fallback method when no-watermark download fails
        
        TikTok watermark is typically at the bottom-right corner
        """
        if not self.ffmpeg_path:
            raise RuntimeError("FFmpeg not found")

        if output_path is None:
            base, ext = os.path.splitext(video_path)
            output_path = f"{base}_nowm{ext}"

        # Get video dimensions first
        probe_cmd = [
            self.ffmpeg_path,
            '-i', video_path,
            '-v', 'quiet',
            '-print_format', 'json',
            '-show_streams'
        ]

        # Crop bottom 10% where watermark usually is
        cmd = [
            self.ffmpeg_path,
            '-i', video_path,
            '-vf', 'crop=iw:ih*0.9:0:0',
            '-c:a', 'copy',
            '-y',
            output_path
        ]

        try:
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=120,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
            )

            if os.path.exists(output_path):
                return output_path
            
            raise RuntimeError(f"Crop failed: {result.stderr[:500]}")

        except subprocess.TimeoutExpired:
            raise RuntimeError("Watermark removal timeout")

    def blur_watermark(self, video_path, output_path=None):
        """
        Blur the TikTok watermark area instead of cropping
        Preserves original video dimensions
        """
        if not self.ffmpeg_path:
            raise RuntimeError("FFmpeg not found")

        if output_path is None:
            base, ext = os.path.splitext(video_path)
            output_path = f"{base}_nowm{ext}"

        # Blur bottom-right corner where TikTok watermark typically appears
        cmd = [
            self.ffmpeg_path,
            '-i', video_path,
            '-vf', (
                "split[main][blur];"
                "[blur]crop=iw*0.3:ih*0.1:iw*0.7:ih*0.9,boxblur=15[blurred];"
                "[main][blurred]overlay=W*0.7:H*0.9"
            ),
            '-c:a', 'copy',
            '-y',
            output_path
        ]

        try:
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=180,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
            )

            if os.path.exists(output_path):
                return output_path

            raise RuntimeError(f"Blur failed: {result.stderr[:500]}")

        except subprocess.TimeoutExpired:
            raise RuntimeError("Watermark blur timeout")
