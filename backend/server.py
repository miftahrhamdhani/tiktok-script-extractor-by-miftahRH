"""
TT Script Extractor — Python Backend Server
Flask HTTP server running on localhost:7860
Handles video download, media conversion, and transcription
"""

import os
import sys

# Prevent pythonw.exe from crashing when printing to stdout/stderr
if sys.stdout is None:
    sys.stdout = open(os.devnull, 'w')
if sys.stderr is None:
    sys.stderr = open(os.devnull, 'w')

import json
import ssl
import subprocess
import re
import threading
import signal
from pathlib import Path
from datetime import datetime

# Ensure ffmpeg in the backend folder can be executed by yt-dlp and whisper
os.environ["PATH"] += os.pathsep + os.path.dirname(os.path.abspath(__file__))

from flask import Flask, request, jsonify, Response, stream_with_context
from flask_cors import CORS
import requests as req_lib

# Add backend dir to path
BACKEND_DIR = Path(__file__).parent.resolve()
sys.path.insert(0, str(BACKEND_DIR))

from video_extractor import VideoExtractor
from media_converter import MediaConverter
from transcriber import Transcriber
from dependency_scanner import DependencyScanner

# ============================================
# App Setup
# ============================================
app = Flask(__name__)
CORS(app, origins=['chrome-extension://*'])

# Globals
extractor = VideoExtractor()
converter = MediaConverter()
transcriber = Transcriber()
scanner = DependencyScanner()

DEFAULT_DOWNLOAD_DIR = str(Path.home() / 'Downloads' / 'TikTok')


# ============================================
# API Routes
# ============================================

@app.route('/health', methods=['GET'])
def health():
    """Health check endpoint"""
    return jsonify({
        'status': 'ok',
        'version': '1.0.0',
        'deps': scanner.get_status()
    })


@app.route('/shutdown', methods=['POST'])
def shutdown():
    """Gracefully shutdown the server"""
    func = request.environ.get('werkzeug.server.shutdown')
    if func:
        func()
    else:
        os.kill(os.getpid(), signal.SIGTERM)
    return jsonify({'status': 'shutting_down'})


@app.route('/check_deps', methods=['GET'])
def check_deps():
    """Check dependency status"""
    status = scanner.get_status()
    return jsonify({
        'all_installed': all(status.values()),
        'details': status
    })


@app.route('/get_video_info', methods=['POST'])
def get_video_info():
    """
    Get video info + real product URL from TikTok Keranjang Kuning videos.
    Uses multi-strategy approach to extract the actual TikTok Shop product link.
    """
    try:
        data = request.json
        page_url = data.get('pageUrl')
        if not page_url:
            return jsonify({'success': False, 'error': 'No pageUrl provided'})

        # Step 1: get video data via TikWM
        resp = req_lib.get(
            f'https://www.tikwm.com/api/?url={page_url}',
            headers={'User-Agent': 'Mozilla/5.0'},
            timeout=10
        )
        result = resp.json()

        if result.get('code') == 0 and result.get('data'):
            d = result['data']
            video_id = d.get('id', '')
            author = d.get('author', {}).get('unique_id', '')
            title = d.get('title', 'TikTok Video')
            anchors_raw = d.get('anchors_extras', '')
            has_product = bool(anchors_raw)

            product_url = None

            if has_product and video_id:
                # Strategy 1: Try TikTok's official anchor list API
                try:
                    anchor_resp = req_lib.get(
                        'https://www.tiktok.com/api/anchor/list/',
                        params={
                            'aweme_id': video_id,
                            'device_platform': 'webapp',
                            'region': 'ID',
                            'aid': '1988',
                        },
                        headers={
                            'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
                            'Referer': f'https://www.tiktok.com/@{author}/video/{video_id}',
                        },
                        timeout=8
                    )
                    anchor_data = anchor_resp.json()
                    anchors = anchor_data.get('anchor_list', []) or anchor_data.get('anchors', [])
                    for anchor in anchors:
                        url = anchor.get('open_url') or anchor.get('url') or anchor.get('schema')
                        if url and ('shop' in url.lower() or 'product' in url.lower()):
                            product_url = url
                            break
                except:
                    pass

                # Strategy 2: Scrape desktop page for SIGI_STATE with product info
                if not product_url:
                    try:
                        page_resp = req_lib.get(
                            f'https://www.tiktok.com/@{author}/video/{video_id}',
                            headers={
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                                'Accept-Language': 'id-ID,id;q=0.9',
                            },
                            timeout=12
                        )
                        html = page_resp.text
                        # Find product IDs / shop URLs in the page
                        shop_patterns = [
                            r'"shopId"\s*:\s*"(\d+)"',
                            r'"productId"\s*:\s*"(\d+)"',
                            r'shop\.tiktok\.com/view/product/(\d+)',
                            r'"itemId"\s*:\s*"(\d+)"',
                        ]
                        for pat in shop_patterns:
                            m = re.search(pat, html)
                            if m:
                                pid = m.group(1)
                                product_url = f'https://shop.tiktok.com/view/product/{pid}'
                                break
                    except:
                        pass

                # Strategy 3: Tokopedia search using hashtags
                if not product_url:
                    from urllib.parse import quote as _quote
                    import re as _re
                    hashtags = _re.findall(r'#(\w+)', title)
                    if hashtags:
                        kw = ' '.join(hashtags[:2])
                    else:
                        words = [w for w in title.split() if len(w) > 1]
                        kw = ' '.join(words[:4])
                        
                    if kw:
                        product_url = f'https://www.tokopedia.com/search?st=product&q={_quote(kw)}'
                    else:
                        product_url = 'https://www.tokopedia.com/'

            return jsonify({
                'success': True,
                'playUrl': d.get('play'),
                'title': title,
                'cover': d.get('cover'),
                'duration': d.get('duration', 0),
                'hasProduct': has_product,
                'productUrl': product_url,
                'videoId': video_id,
                'author': author
            })
        else:
            return jsonify({'success': False, 'error': 'TikWM could not extract video'})

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)})




@app.route('/proxy_video', methods=['GET'])
def proxy_video():
    """
    Proxy-stream a TikTok CDN video URL through localhost.
    This bypasses CORS restrictions so the extension popup can play the video.
    """
    video_url = request.args.get('url')
    if not video_url:
        return jsonify({'error': 'No url provided'}), 400

    try:
        headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Referer': 'https://www.tiktok.com/',
            'Accept': '*/*',
            'Accept-Encoding': 'identity',
        }

        range_header = request.headers.get('Range')
        if range_header:
            headers['Range'] = range_header

        upstream = req_lib.get(video_url, headers=headers, stream=True, timeout=30)

        def generate():
            for chunk in upstream.iter_content(chunk_size=65536):
                yield chunk

        response_headers = {
            'Content-Type': upstream.headers.get('Content-Type', 'video/mp4'),
            'Accept-Ranges': 'bytes',
        }
        if 'Content-Length' in upstream.headers:
            response_headers['Content-Length'] = upstream.headers['Content-Length']
        if 'Content-Range' in upstream.headers:
            response_headers['Content-Range'] = upstream.headers['Content-Range']

        return Response(
            stream_with_context(generate()),
            status=upstream.status_code,
            headers=response_headers
        )

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/download', methods=['POST'])
def download():
    """Download video as MP4 or MP3 with real-time SSE progress streaming"""
    data = request.json
    url = data.get('url')
    pageUrl = data.get('pageUrl')
    download_type = data.get('type', 'mp4')
    folder = data.get('folder', DEFAULT_DOWNLOAD_DIR)
    no_watermark = data.get('no_watermark', True)
    custom_filename = data.get('custom_filename', '').strip()

    if not url and not pageUrl:
        return jsonify({'success': False, 'error': 'No URL provided'})

    target_url = url if url and not url.startswith('blob:') else pageUrl
    os.makedirs(folder, exist_ok=True)
    timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')

    # Build filename
    base_name = custom_filename if custom_filename else f'tiktok_{timestamp}'
    # Sanitize filename
    import re as _re
    base_name = _re.sub(r'[<>:"/\\|?*]', '_', base_name).strip('. ')
    if not base_name:
        base_name = f'tiktok_{timestamp}'

    def generate():
        import re as re_mod

        def send(event_type, **kwargs):
            import json as _json
            yield f"data: {_json.dumps({'type': event_type, **kwargs})}\n\n"

        try:
            yield from send('progress', percent=5, status='Menyiapkan download...')

            # Determine yt-dlp path
            yt_dlp = extractor.yt_dlp_path or 'yt-dlp'

            if download_type == 'mp4':
                output_path = os.path.join(folder, f'{base_name}.mp4')
            else:
                output_path = os.path.join(folder, f'temp_{timestamp}.mp4')


            # Check if it's a direct CDN link
            if target_url and ('tiktokcdn' in target_url or 'v16' in target_url or 'v19' in target_url):
                # Direct download with requests, simulate progress
                yield from send('progress', percent=15, status='Downloading dari CDN...')
                headers = {
                    'User-Agent': 'Mozilla/5.0',
                    'Referer': 'https://www.tiktok.com/'
                }
                resp = req_lib.get(target_url, headers=headers, stream=True, timeout=60)
                total = int(resp.headers.get('Content-Length', 0))
                downloaded = 0
                with open(output_path, 'wb') as f:
                    for chunk in resp.iter_content(chunk_size=65536):
                        if chunk:
                            f.write(chunk)
                            downloaded += len(chunk)
                            if total:
                                pct = int(15 + (downloaded / total * 75))
                                yield from send('progress', percent=pct,
                                                status=f'Download {pct}%... ({downloaded//1024} KB)')
                filepath = output_path
            else:
                # Use yt-dlp with progress parsing
                cmd = [yt_dlp, '--no-warnings', '--no-check-certificates',
                       '-o', output_path, '--merge-output-format', 'mp4',
                       '-f', 'bestvideo+bestaudio/best',
                       '--newline', target_url]

                proc = subprocess.Popen(
                    cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                    text=True, creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
                )
                for line in proc.stdout:
                    m = re_mod.search(r'(\d+\.?\d*)%', line)
                    if m:
                        pct = min(int(float(m.group(1)) * 0.85) + 5, 90)
                        yield from send('progress', percent=pct, status=f'Downloading {m.group(1)}%...')
                proc.wait()
                # Find actual output file
                filepath = output_path
                for ext in ['.mp4', '.webm', '.mkv']:
                    alt = output_path.rsplit('.', 1)[0] + ext
                    if os.path.exists(alt):
                        filepath = alt
                        break

            if download_type == 'mp3':
                yield from send('progress', percent=90, status='Mengkonversi ke MP3...')
                mp3_path = os.path.join(folder, f'{base_name}.mp3')
                converter.video_to_mp3(video_path=str(filepath), output_path=mp3_path)
                try:
                    os.remove(filepath)
                except:
                    pass
                filepath = mp3_path

            yield from send('progress', percent=100, status='Selesai!')
            yield from send('done', success=True, filepath=str(filepath),
                            filename=os.path.basename(str(filepath)))

        except Exception as e:
            yield from send('error', success=False, error=str(e))

    return Response(
        stream_with_context(generate()),
        mimetype='text/event-stream',
        headers={
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no'
        }
    )




@app.route('/transcribe', methods=['POST'])
def transcribe():
    """Transcribe video audio with real-time SSE progress streaming"""
    data = request.json
    url = data.get('url')
    pageUrl = data.get('pageUrl')

    if not url and not pageUrl:
        return jsonify({'success': False, 'error': 'No URL provided'})

    target_url = url if url and not url.startswith('blob:') else pageUrl

    def generate():
        import json as _json

        def send(event_type, **kwargs):
            yield f"data: {_json.dumps({'type': event_type, **kwargs})}\n\n"

        temp_dir = str(BACKEND_DIR / 'temp')
        os.makedirs(temp_dir, exist_ok=True)
        timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
        video_path = None
        audio_path = None

        try:
            yield from send('progress', percent=5, status='Memulai proses...')

            # Stage 1: Download (10-45%)
            yield from send('progress', percent=10, status='Mendownload audio...')

            if target_url and ('tiktokcdn' in target_url or 'v16' in target_url or 'v19' in target_url):
                headers = {'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.tiktok.com/'}
                resp = req_lib.get(target_url, headers=headers, stream=True, timeout=60)
                total = int(resp.headers.get('Content-Length', 0))
                downloaded = 0
                video_path = os.path.join(temp_dir, f'transcribe_{timestamp}.mp4')
                with open(video_path, 'wb') as f:
                    for chunk in resp.iter_content(chunk_size=65536):
                        if chunk:
                            f.write(chunk)
                            downloaded += len(chunk)
                            if total:
                                pct = int(10 + (downloaded / total * 35))
                                yield from send('progress', percent=pct,
                                                status=f'Download {pct}%... ({downloaded//1024} KB)')
            else:
                video_path = extractor.download_video(
                    url=target_url, output_dir=temp_dir,
                    filename=f'transcribe_{timestamp}.mp4', no_watermark=False
                )
                yield from send('progress', percent=45, status='Download selesai!')

            # Stage 2: Extract audio (45-58%)
            yield from send('progress', percent=50, status='Mengekstrak audio...')
            audio_path = converter.video_to_mp3(
                video_path=str(video_path),
                output_path=os.path.join(temp_dir, f'transcribe_{timestamp}.mp3')
            )
            yield from send('progress', percent=58, status='AI sedang membaca audio...')

            # Stage 3: Whisper (58-95%)
            yield from send('progress', percent=65, status='Transkripsi berjalan (mungkin 30-60 detik)...')
            result = transcriber.transcribe(str(audio_path))
            yield from send('progress', percent=95, status='Hampir selesai...')

            for p in [video_path, audio_path]:
                try:
                    if p and os.path.exists(p): os.remove(p)
                except: pass

            yield from send('progress', percent=100, status='Selesai!')
            yield from send('done', success=True,
                            text=result['text'],
                            language=result.get('language', 'id'),
                            segments=result.get('segments', []))

        except Exception as e:
            for p in [video_path, audio_path]:
                try:
                    if p and os.path.exists(p): os.remove(p)
                except: pass
            yield from send('error', success=False, error=str(e))

    return Response(
        stream_with_context(generate()),
        mimetype='text/event-stream',
        headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'}
    )




@app.route('/export_transcript', methods=['POST'])
def export_transcript():
    """Export transcript text to a .txt file"""
    try:
        data = request.json
        text = data.get('text', '')
        title = data.get('title', 'transcript')
        folder = data.get('folder', DEFAULT_DOWNLOAD_DIR)

        # Sanitize filename
        safe_title = re.sub(r'[^\w\s-]', '', title)[:50]
        timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
        filename = f'{safe_title}_{timestamp}.txt'

        os.makedirs(folder, exist_ok=True)
        filepath = os.path.join(folder, filename)

        with open(filepath, 'w', encoding='utf-8') as f:
            f.write(f"TikTok Transcript\n")
            f.write(f"Generated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n")
            f.write(f"{'=' * 50}\n\n")
            f.write(text)

        return jsonify({'success': True, 'filepath': filepath})

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)})


@app.route('/browse_folder', methods=['POST'])
def browse_folder():
    """Open folder browser dialog"""
    try:
        import tkinter as tk
        from tkinter import filedialog
        
        root = tk.Tk()
        root.withdraw()
        root.attributes('-topmost', True)
        
        folder = filedialog.askdirectory(
            title='Select Download Folder',
            initialdir=DEFAULT_DOWNLOAD_DIR
        )
        
        root.destroy()
        
        if folder:
            return jsonify({'success': True, 'folder': folder})
        else:
            return jsonify({'success': False, 'error': 'No folder selected'})
    
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)})


# ============================================
# Main
# ============================================
if __name__ == '__main__':
    print("=" * 50)
    print("  TT Script Extractor — Backend Server")
    print(f"  Running on http://localhost:7860")
    print("=" * 50)
    
    # Ensure default download directory exists
    os.makedirs(DEFAULT_DOWNLOAD_DIR, exist_ok=True)
    
    app.run(
        host='127.0.0.1',
        port=7860,
        debug=False,
        threaded=True
    )
