"""
Transcriber — OpenAI Whisper speech-to-text
Uses 'base' model with auto language detection
"""

import os
import sys


class Transcriber:
    def __init__(self, model_name='base'):
        self.model_name = model_name
        self.model = None
        self._loaded = False

    def _load_model(self):
        """Load Whisper model (lazy loading)"""
        if self._loaded:
            return
        
        try:
            import whisper
            print(f"[Transcriber] Loading Whisper model: {self.model_name}")
            self.model = whisper.load_model(self.model_name)
            self._loaded = True
            print(f"[Transcriber] Model loaded successfully")
        except ImportError:
            raise RuntimeError(
                "OpenAI Whisper is not installed. "
                "Install it with: pip install openai-whisper"
            )
        except Exception as e:
            raise RuntimeError(f"Failed to load Whisper model: {e}")

    def transcribe(self, audio_path, language=None):
        """
        Transcribe audio file to text
        
        Args:
            audio_path: Path to audio/video file
            language: Language code (None = auto-detect)
            
        Returns:
            dict with 'text', 'language', and 'segments'
        """
        self._load_model()

        if not os.path.exists(audio_path):
            raise FileNotFoundError(f"Audio file not found: {audio_path}")

        print(f"[Transcriber] Transcribing: {audio_path}")

        # Transcribe options
        options = {
            'fp16': False,  # CPU-friendly
            'verbose': False
        }
        
        if language:
            options['language'] = language
        # If no language specified, Whisper will auto-detect

        try:
            result = self.model.transcribe(audio_path, **options)
            
            detected_lang = result.get('language', 'unknown')
            text = result.get('text', '').strip()
            
            # Extract segments with timestamps
            segments = []
            for seg in result.get('segments', []):
                segments.append({
                    'start': round(seg['start'], 2),
                    'end': round(seg['end'], 2),
                    'text': seg['text'].strip()
                })

            print(f"[Transcriber] Done! Language: {detected_lang}, Length: {len(text)} chars")

            return {
                'text': text,
                'language': detected_lang,
                'segments': segments
            }

        except Exception as e:
            raise RuntimeError(f"Transcription failed: {e}")

    def is_available(self):
        """Check if Whisper is available"""
        try:
            import whisper
            return True
        except ImportError:
            return False
