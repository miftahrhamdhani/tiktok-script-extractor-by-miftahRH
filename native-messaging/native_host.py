"""
Native Messaging Host — Bridge between Chrome Extension and Python backend
Communicates via stdin/stdout with Chrome's Native Messaging protocol
"""

import sys
import json
import struct
import os
import subprocess
import traceback
from pathlib import Path

# Add backend dir to path
BACKEND_DIR = Path(__file__).parent.parent / 'backend'
sys.path.insert(0, str(BACKEND_DIR))

# Log file for debugging
LOG_FILE = Path(__file__).parent / 'native_host.log'


def log(msg):
    """Write debug log"""
    try:
        with open(LOG_FILE, 'a', encoding='utf-8') as f:
            f.write(f"{msg}\n")
    except:
        pass


def read_message():
    """Read a message from Chrome extension via stdin"""
    try:
        raw_length = sys.stdin.buffer.read(4)
        if not raw_length or len(raw_length) < 4:
            return None
        
        message_length = struct.unpack('I', raw_length)[0]
        if message_length > 1024 * 1024:  # Max 1MB
            log(f"Message too large: {message_length}")
            return None
            
        message = sys.stdin.buffer.read(message_length).decode('utf-8')
        log(f"Received: {message}")
        return json.loads(message)
    except Exception as e:
        log(f"Read error: {e}")
        return None


def send_message(message):
    """Send a message to Chrome extension via stdout"""
    try:
        encoded = json.dumps(message).encode('utf-8')
        sys.stdout.buffer.write(struct.pack('I', len(encoded)))
        sys.stdout.buffer.write(encoded)
        sys.stdout.buffer.flush()
        log(f"Sent: {json.dumps(message)}")
    except Exception as e:
        log(f"Send error: {e}")


def handle_message(msg):
    """Process incoming messages from the extension"""
    action = msg.get('action')
    msg_id = msg.get('id')
    
    response = {'id': msg_id}

    try:
        if action == 'check_deps':
            from dependency_scanner import DependencyScanner
            scanner = DependencyScanner()
            status = scanner.get_status()
            response['all_installed'] = all(status.values())
            response['details'] = status
            response['success'] = True

        elif action == 'install_dep':
            from dependency_scanner import DependencyScanner
            scanner = DependencyScanner()
            dep = msg.get('dependency', '')
            success = scanner.install_dependency(dep)
            response['success'] = success

        elif action == 'start_server':
            # Start the Flask server in background
            server_script = str(BACKEND_DIR / 'server.py')
            
            python_exe = sys.executable
            log(f"Starting server: {python_exe} {server_script}")
            
            if os.name == 'nt':
                # Windows: start server hidden using pythonw.exe to prevent terminal popups or taskbar icons
                pythonw_exe = python_exe.replace("python.exe", "pythonw.exe")
                if not os.path.exists(pythonw_exe):
                    pythonw_exe = python_exe
                    
                DETACHED_PROCESS = 0x00000008
                subprocess.Popen(
                    [pythonw_exe, server_script],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    stdin=subprocess.DEVNULL,
                    creationflags=subprocess.CREATE_NO_WINDOW | DETACHED_PROCESS
                )
            else:
                subprocess.Popen(
                    [python_exe, server_script],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    start_new_session=True
                )
            
            response['success'] = True
            response['message'] = 'Server starting...'

        elif action == 'stop_server':
            try:
                import requests
                requests.post('http://localhost:7860/shutdown', timeout=5)
            except:
                pass
            response['success'] = True

        elif action == 'browse_folder':
            try:
                import tkinter as tk
                from tkinter import filedialog
                
                root = tk.Tk()
                root.withdraw()
                root.attributes('-topmost', True)
                
                folder = filedialog.askdirectory(title='Select Download Folder')
                root.destroy()
                
                if folder:
                    response['folder'] = folder
                    response['success'] = True
                else:
                    response['success'] = False
                    response['error'] = 'No folder selected'
            except Exception as e:
                response['success'] = False
                response['error'] = str(e)

        elif action == 'ping':
            response['success'] = True
            response['message'] = 'pong'

        else:
            response['error'] = f'Unknown action: {action}'
            response['success'] = False

    except Exception as e:
        log(f"Handler error: {traceback.format_exc()}")
        response['error'] = str(e)
        response['success'] = False

    return response


def main():
    """Main loop — read and process messages"""
    log("=== Native host started ===")
    log(f"Python: {sys.executable}")
    log(f"Backend dir: {BACKEND_DIR}")
    
    while True:
        try:
            msg = read_message()
            if msg is None:
                log("No message / EOF, exiting")
                break
            
            response = handle_message(msg)
            send_message(response)
        except Exception as e:
            log(f"Main loop error: {traceback.format_exc()}")
            # Try to send error response
            try:
                send_message({'error': str(e), 'success': False})
            except:
                pass
            break
    
    log("=== Native host exiting ===")


if __name__ == '__main__':
    main()
