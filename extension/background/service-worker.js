/**
 * TT Script Extractor — Service Worker (Background)
 * Handles native messaging, message routing, and extension lifecycle
 */

const NATIVE_HOST = 'com.tiktok.scriptextractor';

// ============================================
// Native Messaging
// ============================================
let nativePort = null;
let pendingCallbacks = new Map();
let messageId = 0;

function connectNativeHost() {
  try {
    nativePort = chrome.runtime.connectNative(NATIVE_HOST);
    console.log('[SW] Native host connected');
    
    nativePort.onMessage.addListener((msg) => {
      console.log('[SW] Native message received:', JSON.stringify(msg));
      
      if (msg.id && pendingCallbacks.has(msg.id)) {
        const callback = pendingCallbacks.get(msg.id);
        pendingCallbacks.delete(msg.id);
        callback(msg);
      }
    });
    
    nativePort.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message || 'Unknown disconnect reason';
      console.log('[SW] Native host disconnected:', err);
      
      // Reject all pending callbacks
      for (const [id, cb] of pendingCallbacks) {
        cb({ error: 'Native host disconnected: ' + err });
      }
      pendingCallbacks.clear();
      nativePort = null;
    });
    
    return true;
  } catch (e) {
    console.error('[SW] Cannot connect to native host:', e.message);
    nativePort = null;
    return false;
  }
}

function sendToNativeHost(message) {
  return new Promise((resolve, reject) => {
    // Try to connect if not connected
    if (!nativePort) {
      const connected = connectNativeHost();
      if (!connected) {
        resolve({ error: 'Native host not available. Run setup.bat first.', success: false });
        return;
      }
    }
    
    const id = ++messageId;
    message.id = id;
    
    pendingCallbacks.set(id, resolve);
    
    // Timeout after 120 seconds (whisper model download can take time)
    setTimeout(() => {
      if (pendingCallbacks.has(id)) {
        pendingCallbacks.delete(id);
        resolve({ error: 'Operation timed out', success: false });
      }
    }, 120000);
    
    try {
      nativePort.postMessage(message);
      console.log('[SW] Sent to native host:', JSON.stringify(message));
    } catch (e) {
      pendingCallbacks.delete(id);
      nativePort = null;
      resolve({ error: 'Failed to send: ' + e.message, success: false });
    }
  });
}

// ============================================
// Message Router
// ============================================
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  console.log('[SW] Message received:', msg.type);
  
  if (msg.type === 'native_message') {
    // Popup wants to send a native message
    sendToNativeHost(msg.data)
      .then(response => {
        console.log('[SW] Sending response to popup:', JSON.stringify(response));
        sendResponse(response);
      })
      .catch(err => {
        console.error('[SW] Native message error:', err);
        sendResponse({ error: err.message || String(err), success: false });
      });
    return true; // CRITICAL: Keep channel open for async response
  }
  
  if (msg.type === 'video_detected') {
    // Content script detected a video — store and forward to popup if open
    chrome.storage.local.set({
      lastVideo: {
        url: msg.videoUrl,
        title: msg.title,
        hasProduct: msg.hasProduct,
        pageUrl: msg.pageUrl,
        timestamp: Date.now()
      }
    });
    
    // Forward to popup (may not be open)
    try {
      chrome.runtime.sendMessage(msg);
    } catch (e) {
      // Popup not open, that's fine
    }
    sendResponse({ received: true });
  }
  
  return true; // Always keep channel open
});

// ============================================
// Extension Install/Update
// ============================================
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    console.log('[SW] Extension installed');
    chrome.storage.local.set({
      downloadFolder: '',
      noWatermark: true,
      firstRun: true
    });
  }
});

// ============================================
// Action Click → Open Draggable Standalone Window
// ============================================
let ttWindowId = null;

chrome.action.onClicked.addListener(async (tab) => {
  // If window already open, focus it
  if (ttWindowId !== null) {
    try {
      await chrome.windows.update(ttWindowId, { focused: true });
      return;
    } catch (e) {
      ttWindowId = null; // window was closed
    }
  }

  // Get screen info to position window nicely
  const screen = await chrome.system?.display?.getInfo?.() || [];
  
  const win = await chrome.windows.create({
    url: chrome.runtime.getURL('popup/popup.html'),
    type: 'popup',
    width: 430,
    height: 700,
    top: 80,
    left: screen[0]?.bounds?.width ? screen[0].bounds.width - 460 : 900,
    focused: true
  });

  ttWindowId = win.id;

  // Listen for close to reset
  chrome.windows.onRemoved.addListener(function onRemoved(wid) {
    if (wid === ttWindowId) {
      ttWindowId = null;
      chrome.windows.onRemoved.removeListener(onRemoved);
    }
  });
});

// ============================================
// Keep Alive (for Manifest V3 service workers)
// ============================================
if (chrome.alarms) {
  chrome.alarms.create('keepAlive', { periodInMinutes: 4.9 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'keepAlive') {
      console.log('[SW] Keep alive tick');
    }
  });
}

console.log('[TT Script Extractor] Service worker loaded');
