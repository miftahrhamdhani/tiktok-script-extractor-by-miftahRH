/**
 * TT Script Extractor — Popup Main Logic
 * Handles Smart Button states, UI interactions, server communication
 */

// ============================================
// Constants & State
// ============================================
const API_BASE = 'http://localhost:7860';
const NATIVE_HOST = 'com.tiktok.scriptextractor';

let appState = {
  serverRunning: false,
  depsInstalled: false,
  bridgeReady: false,
  currentVideoUrl: null,
  currentVideoTitle: null,
  downloadFolder: '',
  noWatermark: true,
  downloadType: 'mp4', // 'mp4' or 'mp3'
  isTranscribing: false,
  isDownloading: false
};

// ============================================
// DOM Elements
// ============================================
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const els = {
  smartBtn: $('#smart-button'),
  btnLabel: $('.btn-label'),
  btnSub: $('.btn-sub'),
  iconInstall: $('#icon-install'),
  iconStart: $('#icon-start'),
  iconRunning: $('#icon-running'),
  installProgress: $('#install-progress'),
  progressFill: $('#progress-fill'),
  progressLog: $('#progress-log'),
  mainContent: $('#main-content'),
  lockOverlay: $('#lock-overlay'),
  videoPlayer: $('#video-player'),
  videoPlaceholder: $('#video-placeholder'),
  keranjangBadge: $('#keranjang-badge'),
  // URL Input
  urlInput: $('#tiktok-url-input'),
  btnLoadUrl: $('#btn-load-url'),
  // Action buttons
  btnMp4: $('#btn-mp4'),
  btnMp3: $('#btn-mp3'),
  btnScript: $('#btn-script'),
  toggleWatermark: $('#toggle-watermark'),
  transcriptBody: $('#transcript-body'),
  langBadge: $('#lang-badge'),
  btnCopy: $('#btn-copy'),
  btnExport: $('#btn-export'),
  // Modal
  downloadModal: $('#download-modal'),
  modalTitle: $('#modal-title'),
  modalClose: $('#modal-close'),
  modalBackdrop: $('.modal-backdrop'),
  inputFolder: $('#input-folder'),
  inputFilename: $('#input-filename'),
  filenameExt: $('#filename-ext'),
  btnBrowse: $('#btn-browse'),
  modalWatermark: $('#modal-watermark'),
  btnDownloadConfirm: $('#btn-download-confirm'),
  downloadProgressArea: $('#download-progress-area'),
  downloadProgressFill: $('#download-progress-fill'),
  downloadStatus: $('#download-status')
};


// ============================================
// Initialization
// ============================================
document.addEventListener('DOMContentLoaded', async () => {
  console.log('[Popup] DOMContentLoaded fired');
  
  // Setup event listeners FIRST (synchronous, always works)
  setupEventListeners();
  console.log('[Popup] Event listeners ready');
  
  // Load saved settings (may fail outside extension context)
  await loadSettings();
  
  // Auto-fill URL from current TikTok tab
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url && tab.url.includes('tiktok.com/') && tab.url.includes('/video/')) {
      if (els.urlInput) els.urlInput.value = tab.url;
    }
  } catch (e) {}
  
  // Check current state
  try {
    await checkSystemState();
  } catch (e) {
    console.error('[Popup] checkSystemState error:', e);
    setSmartButtonState('yellow');
  }
  
  console.log('[Popup] Initialization complete');
});

async function loadSettings() {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage) {
      console.log('[Popup] chrome.storage not available (not in extension context)');
      return;
    }
    const data = await chrome.storage.local.get(['downloadFolder', 'noWatermark']);
    if (data.downloadFolder) {
      appState.downloadFolder = data.downloadFolder;
      if (els.inputFolder) els.inputFolder.value = data.downloadFolder;
    }
    if (data.noWatermark !== undefined) {
      appState.noWatermark = data.noWatermark;
      if (els.toggleWatermark) els.toggleWatermark.checked = data.noWatermark;
      if (els.modalWatermark) els.modalWatermark.checked = data.noWatermark;
    }
  } catch (e) {
    console.log('[Popup] loadSettings error:', e);
  }
}

// ============================================
// System State Check
// ============================================
async function checkSystemState() {
  // First try to reach the server
  try {
    const res = await fetch(`${API_BASE}/health`, { 
      method: 'GET',
      signal: AbortSignal.timeout(2000) 
    });
    if (res.ok) {
      const data = await res.json();
      if (data.status === 'ok') {
        setSmartButtonState('green');
        requestVideoFromTab(); // Automatically fetch video!
        return;
      }
    }
  } catch (e) {
    // Server not running
  }

  // Server not running — check if native messaging bridge is registered
  let bridgeReady = false;
  try {
    const response = await sendNativeMessage({ action: 'check_deps' });
    bridgeReady = true;
    
    if (response && response.all_installed) {
      setSmartButtonState('blue');
    } else {
      appState.bridgeReady = true;
      setSmartButtonState('yellow');
    }
  } catch (e) {
    // Native host not available — bridge not registered yet
    appState.bridgeReady = false;
    setSmartButtonState('yellow');
  }
}

// ============================================
// Smart Button States
// ============================================
function setSmartButtonState(state) {
  const btn = els.smartBtn;
  
  // Remove all state classes
  btn.classList.remove('state-yellow', 'state-blue', 'state-green');
  
  // Hide all icons
  els.iconInstall.classList.add('hidden');
  els.iconStart.classList.add('hidden');
  els.iconRunning.classList.add('hidden');
  
  switch (state) {
    case 'yellow':
      btn.classList.add('state-yellow');
      btn.dataset.state = 'install';
      els.iconInstall.classList.remove('hidden');
      els.btnLabel.textContent = 'Install Resources';
      els.btnSub.textContent = appState.bridgeReady 
        ? 'Click to download dependencies' 
        : 'Click to begin setup';
      lockUI(true);
      break;
      
    case 'blue':
      btn.classList.add('state-blue');
      btn.dataset.state = 'start';
      els.iconStart.classList.remove('hidden');
      els.btnLabel.textContent = 'Start Server';
      els.btnSub.textContent = 'All dependencies ready ✅';
      appState.depsInstalled = true;
      lockUI(true);
      break;
      
    case 'green':
      btn.classList.add('state-green');
      btn.dataset.state = 'running';
      els.iconRunning.classList.remove('hidden');
      els.btnLabel.textContent = 'Server Running';
      els.btnSub.textContent = 'Click to stop server';
      appState.serverRunning = true;
      appState.depsInstalled = true;
      lockUI(false);
      break;
  }
}

function lockUI(locked) {
  if (locked) {
    els.mainContent.classList.add('locked');
    els.lockOverlay.classList.remove('hidden');
  } else {
    els.mainContent.classList.remove('locked');
    els.lockOverlay.classList.add('hidden');
  }
}

// ============================================
// Event Listeners
// ============================================
function setupEventListeners() {
  // Smart Button
  els.smartBtn.addEventListener('click', handleSmartButtonClick);
  
  // URL Input
  if (els.btnLoadUrl) els.btnLoadUrl.addEventListener('click', handleLoadUrl);
  if (els.urlInput) {
    els.urlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleLoadUrl();
    });
    // Auto-paste from clipboard on focus if empty
    els.urlInput.addEventListener('focus', async () => {
      if (!els.urlInput.value) {
        try {
          const text = await navigator.clipboard.readText();
          if (text && text.includes('tiktok.com')) {
            els.urlInput.value = text;
          }
        } catch (e) {}
      }
    });
  }
  
  // Action buttons
  els.btnMp4.addEventListener('click', () => openDownloadModal('mp4'));
  els.btnMp3.addEventListener('click', () => openDownloadModal('mp3'));
  els.btnScript.addEventListener('click', handleTranscribe);
  
  // Watermark toggle
  els.toggleWatermark.addEventListener('change', (e) => {
    appState.noWatermark = e.target.checked;
    if (els.modalWatermark) els.modalWatermark.checked = e.target.checked;
    chrome.storage.local.set({ noWatermark: e.target.checked });
  });
  
  // Modal
  els.modalClose.addEventListener('click', closeDownloadModal);
  els.modalBackdrop.addEventListener('click', closeDownloadModal);
  els.btnBrowse.addEventListener('click', handleBrowseFolder);
  els.btnDownloadConfirm.addEventListener('click', handleDownloadConfirm);
  if (els.modalWatermark) {
    els.modalWatermark.addEventListener('change', (e) => {
      appState.noWatermark = e.target.checked;
      els.toggleWatermark.checked = e.target.checked;
    });
  }
  
  // Transcript actions
  els.btnCopy.addEventListener('click', handleCopyTranscript);
  els.btnExport.addEventListener('click', handleExportTranscript);
}

// ============================================
// Handle URL Load
// ============================================
async function handleLoadUrl() {
  const rawUrl = els.urlInput?.value?.trim();
  if (!rawUrl) {
    showToast('Paste dulu link TikTok-nya!', 'error');
    return;
  }
  
  if (!rawUrl.includes('tiktok.com')) {
    showToast('Link harus dari tiktok.com', 'error');
    return;
  }

  if (els.btnLoadUrl) {
    els.btnLoadUrl.classList.add('loading');
    els.btnLoadUrl.innerHTML = '<span class="loading-spinner" style="width:14px;height:14px;border-width:2px"></span>';
  }

  const placeholderText = els.videoPlaceholder?.querySelector('p');
  if (placeholderText) {
    placeholderText.innerHTML = '<span class="loading-spinner"></span> Memuat video...';
    els.videoPlaceholder.classList.remove('hidden');
    els.videoPlayer.style.display = 'none';
  }

  try {
    const res = await fetch(`${API_BASE}/get_video_info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageUrl: rawUrl })
    });
    const data = await res.json();

    if (data.success && data.playUrl) {
      const proxyUrl = `${API_BASE}/proxy_video?url=${encodeURIComponent(data.playUrl)}`;
      
      appState.currentVideoUrl = data.playUrl;
      appState.pageUrl = rawUrl;
      appState.currentVideoTitle = data.title || 'TikTok Video';
      appState.productUrl = data.productUrl || null;

      els.videoPlayer.src = proxyUrl;
      els.videoPlayer.style.display = 'block';
      els.videoPlaceholder.classList.add('hidden');
      
      if (data.hasProduct) {
        // Keranjang Kuning feature has been removed as per user request
        appState.videoId = data.videoId || '';
        appState.author = data.author || '';
      }
      
      els.videoPlayer.load();
      showToast('Video siap! 🎬', 'success');
    } else {
      throw new Error(data.error || 'Tidak bisa mendapatkan video');
    }
  } catch (e) {
    if (placeholderText) {
      placeholderText.innerHTML = `<span style="color:#ff5252;font-size:11px">❌ ${e.message}</span>`;
    }
    showToast('Gagal load video: ' + e.message, 'error');
  } finally {
    if (els.btnLoadUrl) {
      els.btnLoadUrl.classList.remove('loading');
      els.btnLoadUrl.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>`;
    }
  }
}


// ============================================
// Smart Button Actions
// ============================================
async function handleSmartButtonClick() {
  const state = els.smartBtn.dataset.state;
  
  switch (state) {
    case 'install':
      await handleInstallDeps();
      break;
    case 'start':
      await handleStartServer();
      break;
    case 'running':
      await handleStopServer();
      break;
  }
}

async function handleInstallDeps() {
  // Step 1: Check if bridge (native messaging) is registered
  if (!appState.bridgeReady) {
    // Bridge not registered — try auto-register, then guide user
    els.installProgress.classList.remove('hidden');
    els.progressLog.innerHTML = '';
    
    addLogLine('🔗 Checking system bridge...', 'active');
    
    // Try to auto-register by running setup.bat via the extension
    try {
      // Attempt native messaging — if it works, bridge is ready
      const testResponse = await sendNativeMessage({ action: 'check_deps' });
      appState.bridgeReady = true;
      updateLastLogLine('🔗 Bridge connected! ✅', 'success');
    } catch (e) {
      // Bridge not registered — show one-time instruction
      updateLastLogLine('🔗 Bridge not registered yet', 'error');
      addLogLine('', 'pending');
      addLogLine('📋 One-time setup needed (3 seconds):', 'active');
      addLogLine('   1. Open extension folder', 'pending');
      addLogLine('   2. Double-click "setup.bat"', 'pending');
      addLogLine('   3. Done! Come back here', 'pending');
      addLogLine('', 'pending');
      
      // Try to help by opening the folder
      showToast('Please run setup.bat once (3 sec) — see instructions below', 'error');
      
      // Add a "Retry" behavior - change button to retry
      els.smartBtn.style.pointerEvents = '';
      els.btnLabel.textContent = 'Retry Connection';
      els.btnSub.textContent = 'After running setup.bat, click here';
      return;
    }
  }
  
  // Step 2: Bridge is ready — install all dependencies from here
  els.installProgress.classList.remove('hidden');
  els.smartBtn.style.pointerEvents = 'none';
  els.smartBtn.style.opacity = '0.7';
  
  const steps = [
    { name: 'Python check', key: 'python' },
    { name: 'FFmpeg', key: 'ffmpeg' },
    { name: 'pip packages (whisper, yt-dlp, flask)', key: 'pip' },
    { name: 'Whisper model (base ~150MB)', key: 'whisper_model' }
  ];
  
  if (!appState.bridgeReady) {
    els.progressLog.innerHTML = '';
  }
  
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const progress = ((i) / steps.length) * 100;
    els.progressFill.style.width = `${progress}%`;
    
    addLogLine(`⏳ ${step.name}...`, 'active');
    
    try {
      const response = await sendNativeMessage({
        action: 'install_dep',
        dependency: step.key
      });
      
      if (response && (response.success || response.success === undefined)) {
        updateLastLogLine(`✅ ${step.name} — Ready`, 'success');
      } else {
        updateLastLogLine(`❌ ${step.name} — ${response?.error || 'Failed'}`, 'error');
        showToast(`Failed: ${step.name}`, 'error');
        els.smartBtn.style.pointerEvents = '';
        els.smartBtn.style.opacity = '';
        return;
      }
    } catch (e) {
      updateLastLogLine(`❌ ${step.name} — Connection error`, 'error');
      showToast('Bridge connection lost. Please run setup.bat again.', 'error');
      appState.bridgeReady = false;
      els.smartBtn.style.pointerEvents = '';
      els.smartBtn.style.opacity = '';
      return;
    }
  }
  
  // Complete!
  els.progressFill.style.width = '100%';
  addLogLine('🎉 All resources installed!', 'success');
  showToast('Setup complete! Click Start Server', 'success');
  
  setTimeout(() => {
    els.installProgress.classList.add('hidden');
    els.smartBtn.style.pointerEvents = '';
    els.smartBtn.style.opacity = '';
    setSmartButtonState('blue');
  }, 1500);
}

async function handleStartServer() {
  els.btnLabel.textContent = 'Starting...';
  els.btnSub.textContent = 'Please wait';
  els.smartBtn.style.pointerEvents = 'none';
  
  try {
    // Try to start server via native messaging
    await sendNativeMessage({ action: 'start_server' });
    
    // Wait and verify
    let attempts = 0;
    while (attempts < 10) {
      await sleep(1000);
      try {
        const res = await fetch(`${API_BASE}/health`, {
          signal: AbortSignal.timeout(1000)
        });
        if (res.ok) {
          setSmartButtonState('green');
          showToast('Server started successfully! ✅', 'success');
          els.smartBtn.style.pointerEvents = '';
          
          // Try to get video from current tab
          await requestVideoFromTab();
          return;
        }
      } catch (e) {
        // Not ready yet
      }
      attempts++;
    }
    
    // Timeout
    showToast('Server failed to start. Try running setup.bat', 'error');
    setSmartButtonState('blue');
  } catch (e) {
    showToast('Cannot start server: ' + e.message, 'error');
    setSmartButtonState('blue');
  }
  
  els.smartBtn.style.pointerEvents = '';
}

async function handleStopServer() {
  try {
    await fetch(`${API_BASE}/shutdown`, { method: 'POST' });
  } catch (e) {
    // Server might close before responding
  }
  
  appState.serverRunning = false;
  setSmartButtonState('blue');
  showToast('Server stopped', 'success');
}

// ============================================
// Video Player
// ============================================
async function loadVideo(url, title, pageUrl) {
  appState.currentVideoUrl = url;
  appState.pageUrl = pageUrl;
  appState.currentVideoTitle = title || 'TikTok Video';

  const placeholderText = els.videoPlaceholder.querySelector('p');

  const playViaProxy = (directUrl) => {
    // Route all TikTok CDN video through local proxy to bypass CORS
    const proxyUrl = `${API_BASE}/proxy_video?url=${encodeURIComponent(directUrl)}`;
    appState.currentVideoUrl = directUrl; // keep original for download
    els.videoPlayer.src = proxyUrl;
    els.videoPlayer.style.display = 'block';
    els.videoPlaceholder.classList.add('hidden');
    els.videoControls.classList.remove('hidden');
    els.keranjangBadge.classList.remove('hidden');
    els.videoPlayer.load();
  };

  const isBlob = url && url.startsWith('blob:');
  const isEmpty = !url || url.length < 10;
  const needsResolve = isBlob || isEmpty;

  if (needsResolve) {
    // Blob or missing URL → resolve via backend using TikWM
    if (placeholderText) {
      placeholderText.innerHTML = '<span class="loading-spinner"></span> Membuka video...';
      els.videoPlaceholder.classList.remove('hidden');
      els.videoPlayer.style.display = 'none';
      els.videoControls.classList.add('hidden');
    }

    try {
      const res = await fetch(`${API_BASE}/get_video_info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageUrl: pageUrl })
      });
      const data = await res.json();

      if (data.success && data.playUrl) {
        // Override stored URL for download/transcription too
        appState.currentVideoUrl = data.playUrl;
        appState.currentVideoTitle = data.title || title;
        playViaProxy(data.playUrl);
        showToast('Video siap diputar! 🎉', 'success');
      } else {
        throw new Error(data.error || 'Gagal mendapatkan URL video');
      }
    } catch (e) {
      if (placeholderText) {
        placeholderText.innerHTML = `
          <div style="text-align:center">
            <span style="font-size:20px">🎵</span><br>
            <strong style="color:var(--accent-cyan);display:block;margin:8px 0">${title}</strong>
            <span style="font-size:11px;opacity:0.7">Siap di-download & transkripsi</span>
          </div>`;
        els.videoPlaceholder.classList.remove('hidden');
        els.videoPlayer.style.display = 'none';
        els.videoControls.classList.add('hidden');
        els.keranjangBadge.classList.remove('hidden');
      }
    }
  } else {
    // Normal direct CDN URL → play through proxy
    playViaProxy(url);
  }
}

function togglePlayPause() {
  if (els.videoPlayer.paused) {
    els.videoPlayer.play();
    $('.icon-play').classList.add('hidden');
    $('.icon-pause').classList.remove('hidden');
  } else {
    els.videoPlayer.pause();
    $('.icon-play').classList.remove('hidden');
    $('.icon-pause').classList.add('hidden');
  }
}

function updateVideoProgress() {
  const player = els.videoPlayer;
  if (player.duration) {
    const pct = (player.currentTime / player.duration) * 100;
    els.videoProgress.style.width = `${pct}%`;
    els.videoTime.textContent = formatTime(player.currentTime);
  }
}

function formatTime(secs) {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// ============================================
// Download Modal
// ============================================
function openDownloadModal(type) {
  if (!appState.currentVideoUrl && !appState.pageUrl) {
    showToast('Load video dulu!', 'error');
    return;
  }

  appState.downloadType = type;
  const ext = type === 'mp4' ? 'mp4' : 'mp3';

  if (type === 'mp4') {
    els.modalTitle.textContent = '\ud83d\udcf9 Download MP4 Video';
  } else {
    els.modalTitle.textContent = '\ud83c\udfa7 Download MP3 Audio';
  }

  // Pre-fill filename with video title (sanitized)
  if (els.filenameExt) els.filenameExt.textContent = '.' + ext;
  if (els.inputFilename) {
    const rawTitle = appState.currentVideoTitle || '';
    const safeTitle = rawTitle.replace(/[^\w\s-]/g, '').trim().slice(0, 50);
    els.inputFilename.placeholder = `tiktok_video (default)`;
    els.inputFilename.value = safeTitle || '';
  }

  if (els.modalWatermark) els.modalWatermark.checked = appState.noWatermark;
  els.downloadProgressArea.classList.add('hidden');
  els.downloadProgressFill.style.width = '0%';
  els.downloadModal.classList.remove('hidden');
}

function closeDownloadModal() {
  els.downloadModal.classList.add('hidden');
}

async function handleBrowseFolder() {
  try {
    const response = await sendNativeMessage({ action: 'browse_folder' });
    if (response && response.folder) {
      appState.downloadFolder = response.folder;
      els.inputFolder.value = response.folder;
      chrome.storage.local.set({ downloadFolder: response.folder });
    }
  } catch (e) {
    // Fallback: let user type the path
    els.inputFolder.readOnly = false;
    els.inputFolder.focus();
    showToast('Type your folder path manually', 'error');
  }
}

async function handleDownloadConfirm() {
  if (appState.isDownloading) return;
  appState.isDownloading = true;

  const folder = els.inputFolder.value;
  appState.downloadFolder = folder;
  chrome.storage.local.set({ downloadFolder: folder });

  // Get custom filename (empty = use default)
  const customName = els.inputFilename?.value?.trim() || '';

  els.downloadProgressArea.classList.remove('hidden');
  els.downloadProgressFill.style.width = '5%';
  els.downloadStatus.textContent = 'Menyiapkan...';
  els.btnDownloadConfirm.disabled = true;

  try {
    const res = await fetch(`${API_BASE}/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: appState.currentVideoUrl,
        pageUrl: appState.pageUrl,
        type: appState.downloadType,
        folder: folder,
        custom_filename: customName,
        no_watermark: els.modalWatermark?.checked ?? true
      })
    });


    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const event = JSON.parse(line.slice(5).trim());
        if (event.type === 'progress') {
          els.downloadProgressFill.style.width = `${event.percent}%`;
          els.downloadStatus.textContent = event.status;
        } else if (event.type === 'done') {
          els.downloadProgressFill.style.width = '100%';
          els.downloadStatus.innerHTML = `✅ <strong>${event.filename}</strong> tersimpan!`;
          showToast(`${appState.downloadType.toUpperCase()} berhasil didownload! 🎉`, 'success');
          setTimeout(() => closeDownloadModal(), 2500);
        } else if (event.type === 'error') {
          els.downloadStatus.textContent = `❌ ${event.error}`;
          showToast('Download gagal: ' + event.error, 'error');
        }
      }
    }
  } catch (e) {
    els.downloadStatus.textContent = `❌ Error: ${e.message}`;
    showToast('Server error. Server sudah running?', 'error');
  }

  els.btnDownloadConfirm.disabled = false;
  appState.isDownloading = false;
}

// ============================================
// Transcription
// ============================================
async function handleTranscribe() {
  if (!appState.currentVideoUrl && !appState.pageUrl) {
    showToast('Load video dulu sebelum transkripsi!', 'error');
    return;
  }

  if (appState.isTranscribing) return;
  appState.isTranscribing = true;
  els.btnScript.disabled = true;

  // Show inline progress inside transcript area
  els.transcriptBody.innerHTML = `
    <div style="padding:12px 0">
      <div style="display:flex;justify-content:space-between;margin-bottom:6px">
        <span id="transcribe-status" style="font-size:11px;color:var(--accent-cyan)">Memulai...</span>
        <span id="transcribe-pct" style="font-size:11px;font-weight:700;color:var(--accent-cyan)">0%</span>
      </div>
      <div style="width:100%;height:6px;background:rgba(255,255,255,0.08);border-radius:3px;overflow:hidden">
        <div id="transcribe-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#00d4ff,#7b2ff7);border-radius:3px;transition:width 0.4s ease"></div>
      </div>
    </div>`;
  els.langBadge.textContent = '🌐 Detecting...';

  const setProgress = (pct, status) => {
    const bar = document.getElementById('transcribe-bar');
    const txt = document.getElementById('transcribe-status');
    const pctEl = document.getElementById('transcribe-pct');
    if (bar) bar.style.width = pct + '%';
    if (txt) txt.textContent = status;
    if (pctEl) pctEl.textContent = pct + '%';
  };

  try {
    const res = await fetch(`${API_BASE}/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: appState.currentVideoUrl,
        pageUrl: appState.pageUrl
      })
    });

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const event = JSON.parse(line.slice(5).trim());
        if (event.type === 'progress') {
          setProgress(event.percent, event.status);
        } else if (event.type === 'done') {
          setProgress(100, 'Selesai!');
          
          const fmt = (s) => {
            const m = Math.floor(s / 60);
            const sec = Math.floor(s % 60);
            return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
          };

          const segments = event.segments || [];
          if (segments.length > 0) {
            // Show timestamped segments
            els.transcriptBody.innerHTML = segments.map(seg => `
              <div class="ts-segment">
                <div class="ts-time">${fmt(seg.start)} → ${fmt(seg.end)}</div>
                <div class="ts-text">${escapeHtml(seg.text.trim())}</div>
              </div>`).join('');
          } else {
            // Fallback: plain text paragraphs
            const paragraphs = event.text.split(/\n+/).filter(p => p.trim());
            els.transcriptBody.innerHTML = paragraphs.map(p => `<p>${escapeHtml(p)}</p>`).join('');
          }

          const langMap = { 'id': '🇮🇩 Indonesia', 'en': '🇺🇸 English', 'ja': '🇯🇵 Japanese', 'ko': '🇰🇷 Korean', 'zh': '🇨🇳 Chinese' };
          els.langBadge.textContent = langMap[event.language] || `🌐 ${event.language}`;
          showToast('Transkripsi selesai! ✅', 'success');
        } else if (event.type === 'error') {
          els.transcriptBody.innerHTML = `<p class="transcript-placeholder">❌ ${event.error}</p>`;
          showToast('Transkripsi gagal: ' + event.error, 'error');
        }
      }
    }
  } catch (e) {
    els.transcriptBody.innerHTML = `<p class="transcript-placeholder">❌ ${e.message}</p>`;
    showToast('Server error', 'error');
  }

  els.btnScript.disabled = false;
  appState.isTranscribing = false;
}

// ============================================
// Transcript Actions
// ============================================
async function handleCopyTranscript() {
  const text = els.transcriptBody.innerText;
  if (!text || text.includes('Transcript will appear') || text.includes('Transcribing')) {
    showToast('No transcript to copy', 'error');
    return;
  }
  
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied to clipboard! ✅', 'success');
  } catch (e) {
    showToast('Failed to copy', 'error');
  }
}

async function handleExportTranscript() {
  const text = els.transcriptBody.innerText;
  if (!text || text.includes('Transcript will appear') || text.includes('Transcribing')) {
    showToast('No transcript to export', 'error');
    return;
  }
  
  try {
    const res = await fetch(`${API_BASE}/export_transcript`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: text,
        title: appState.currentVideoTitle || 'transcript',
        folder: appState.downloadFolder
      })
    });
    
    const data = await res.json();
    if (data.success) {
      showToast(`Exported to: ${data.filepath}`, 'success');
    } else {
      showToast('Export failed', 'error');
    }
  } catch (e) {
    // Fallback: download as blob
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const filename = `transcript_${Date.now()}.txt`;
    
    chrome.downloads.download({
      url: url,
      filename: filename,
      saveAs: true
    });
    
    showToast('Downloading transcript...', 'success');
  }
}

// ============================================
// Communication
// ============================================
function sendNativeMessage(message) {
  return new Promise((resolve, reject) => {
    // Check if we're in a Chrome extension context
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
      console.error('[Popup] Not in extension context');
      reject(new Error('Not in extension context. Open from Chrome extension popup.'));
      return;
    }
    
    console.log('[Popup] Sending native message:', JSON.stringify(message));
    
    try {
      chrome.runtime.sendMessage(
        { type: 'native_message', data: message },
        (response) => {
          if (chrome.runtime.lastError) {
            console.error('[Popup] Runtime error:', chrome.runtime.lastError.message);
            reject(new Error(chrome.runtime.lastError.message));
          } else if (response && response.error && !response.all_installed && response.success === false) {
            console.log('[Popup] Native host error response:', response.error);
            reject(new Error(response.error));
          } else {
            console.log('[Popup] Native message response:', JSON.stringify(response));
            resolve(response);
          }
        }
      );
    } catch (e) {
      console.error('[Popup] sendMessage failed:', e);
      reject(e);
    }
  });
}

function listenForVideoUrl() {
  // Listen for messages from content script via service worker
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'video_detected') {
      if (appState.serverRunning) {
        loadVideo(msg.videoUrl, msg.title);
      }
      sendResponse({ received: true });
    }
  });
}

async function requestVideoFromTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // Add loading UI
    const placeholderText = els.videoPlaceholder.querySelector('p');
    if (placeholderText) {
      placeholderText.innerHTML = '<span class="loading-spinner"></span> Scanning for video...';
    }
    
    if (tab && tab.url && tab.url.includes('tiktok.com')) {
      chrome.tabs.sendMessage(tab.id, { type: 'get_video' }, (response) => {
        if (response && response.videoUrl) {
          loadVideo(response.videoUrl, response.title, response.pageUrl);
        } else {
          if (placeholderText) placeholderText.innerText = 'No product video detected yet. Scroll or refresh.';
        }
      });
      
      // Fallback timeout in case content script doesn't reply
      setTimeout(() => {
        if (els.videoPlayer.style.display !== 'block' && placeholderText) {
          placeholderText.innerText = 'No TikTok video found on this page.';
        }
      }, 3000);
    } else {
      if (placeholderText) placeholderText.innerText = 'Open a TikTok video to start';
    }
  } catch (e) {
    console.log('Could not query tab:', e);
  }
}

// ============================================
// Utilities
// ============================================
function showToast(message, type = 'success') {
  // Remove existing toast
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  
  requestAnimationFrame(() => {
    toast.classList.add('show');
  });
  
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

function addLogLine(text, className = '') {
  const line = document.createElement('div');
  line.className = `log-line ${className}`;
  line.textContent = text;
  els.progressLog.appendChild(line);
  els.progressLog.scrollTop = els.progressLog.scrollHeight;
}

function updateLastLogLine(text, className = '') {
  const lines = els.progressLog.querySelectorAll('.log-line');
  if (lines.length > 0) {
    const last = lines[lines.length - 1];
    last.textContent = text;
    last.className = `log-line ${className}`;
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
