/**
 * TT Script Extractor — Content Script
 * Injected into TikTok pages to detect and extract video URLs
 */

(function() {
  'use strict';

  let lastDetectedPageUrl = null;

  // ============================================
  // Video Detection — Deep Recursive Key Search
  // ============================================

  /**
   * Recursively search for a key in deeply nested JSON
   */
  function deepFind(obj, key) {
    if (!obj || typeof obj !== 'object') return [];
    const results = [];
    if (key in obj) {
      results.push(obj[key]);
    }
    for (const v of Object.values(obj)) {
      if (typeof v === 'object') {
        results.push(...deepFind(v, key));
      }
    }
    return results;
  }

  /**
   * Method 1: Parse embedded JSON data (__UNIVERSAL_DATA__)
   * Handles cases where playAddr is empty string (common in Keranjang Kuning videos)
   */
  function extractFromUniversalData() {
    try {
      const scripts = document.querySelectorAll('script#__UNIVERSAL_DATA_FOR_REHYDRATION__');
      for (const script of scripts) {
        const data = JSON.parse(script.textContent);
        const defaultScope = data?.__DEFAULT_SCOPE__;
        if (!defaultScope) continue;

        const videoDetail = defaultScope['webapp.video-detail'];
        if (!videoDetail) continue;

        const itemStruct = videoDetail?.itemInfo?.itemStruct;
        if (!itemStruct) continue;

        const title = itemStruct.desc || document.title || 'TikTok Video';
        const hasProduct = !!(itemStruct.anchors || itemStruct.anchorsExtras);

        const video = itemStruct.video || {};

        // Try all video URL sources, prefer non-empty URLs
        let videoUrl = null;
        const candidates = [
          video.playAddr,
          video.downloadAddr,
          ...(deepFind(video, 'UrlList').flat()),
          ...(deepFind(video, 'url_list').flat()),
        ];

        for (const c of candidates) {
          if (c && typeof c === 'string' && c.startsWith('http') && c.length > 10) {
            videoUrl = c;
            break;
          }
        }

        if (videoUrl) {
          return { videoUrl, title, hasProduct };
        }
      }
    } catch (e) {
      console.log('[TT Extractor] Universal data parse error:', e.message);
    }
    return null;
  }

  /**
   * Method 2: Inject a script to read the __NEXT_DATA__ or window.__videoData__
   * This bypasses the content script sandbox and reads JS variables directly
   */
  function extractFromPageScript() {
    try {
      // Use a hidden div to communicate between injected script and content script
      const resultId = '__tt_extractor_result__';
      const existing = document.getElementById(resultId);
      if (existing) {
        const data = JSON.parse(existing.getAttribute('data-result') || '{}');
        if (data.videoUrl) return data;
        return null;
      }

      // Inject a script tag that reads TikTok's internal JS variables
      const script = document.createElement('script');
      script.id = '__tt_extractor_injector__';
      script.textContent = `
        (function() {
          try {
            // TikTok stores video data in __NEXT_DATA__ or __DEFAULT_SCOPE__
            const nextData = window.__NEXT_DATA__;
            const scope = window.__DEFAULT_SCOPE__;

            function deepFind(obj, key) {
              if (!obj || typeof obj !== 'object') return [];
              const results = [];
              if (key in obj) results.push(obj[key]);
              for (const v of Object.values(obj)) {
                if (typeof v === 'object') results.push(...deepFind(v, key));
              }
              return results;
            }

            let videoUrl = null, title = 'TikTok Video', hasProduct = false;

            const sources = [nextData, scope].filter(Boolean);
            for (const src of sources) {
              const urlLists = deepFind(src, 'UrlList').concat(deepFind(src, 'url_list'));
              for (const ul of urlLists) {
                if (Array.isArray(ul)) {
                  for (const u of ul) {
                    if (u && u.startsWith('http') && u.includes('tiktok') && u.length > 20) {
                      videoUrl = u;
                      break;
                    }
                  }
                }
                if (videoUrl) break;
              }
              if (videoUrl) break;
            }

            const div = document.createElement('div');
            div.id = '__tt_extractor_result__';
            div.setAttribute('data-result', JSON.stringify({ videoUrl, title, hasProduct }));
            div.style.display = 'none';
            document.head.appendChild(div);
          } catch(e) {}
        })();
      `;
      (document.head || document.documentElement).appendChild(script);
      script.remove();

      // Read the result immediately after injection
      const resultDiv = document.getElementById(resultId);
      if (resultDiv) {
        const data = JSON.parse(resultDiv.getAttribute('data-result') || '{}');
        if (data.videoUrl) return data;
      }
    } catch (e) {
      console.log('[TT Extractor] Page script injection error:', e.message);
    }
    return null;
  }

  /**
   * Method 3: Extract from SIGI_STATE (older TikTok versions)
   */
  function extractFromSigiState() {
    try {
      const scripts = document.querySelectorAll('script#SIGI_STATE');
      for (const script of scripts) {
        const data = JSON.parse(script.textContent);
        const items = data?.ItemModule;
        if (!items) continue;

        for (const key in items) {
          const item = items[key];
          const video = item.video || {};
          const candidates = [
            video.playAddr,
            video.downloadAddr,
          ].concat(deepFind(video, 'UrlList').flat());

          for (const c of candidates) {
            if (c && typeof c === 'string' && c.startsWith('http') && c.length > 10) {
              return {
                videoUrl: c,
                title: item.desc || 'TikTok Video',
                hasProduct: false
              };
            }
          }
        }
      }
    } catch (e) {
      console.log('[TT Extractor] SIGI state parse error:', e.message);
    }
    return null;
  }

  /**
   * Method 4: Intercept XHR/fetch responses - grab video URL from network traffic
   * This is the KEY method for Keranjang Kuning videos that are dynamically loaded
   */
  function injectNetworkInterceptor() {
    const script = document.createElement('script');
    script.textContent = `
      (function() {
        if (window.__tt_interceptor_active__) return;
        window.__tt_interceptor_active__ = true;

        const originalFetch = window.fetch;
        window.fetch = async function(...args) {
          const response = await originalFetch.apply(this, args);
          try {
            const url = typeof args[0] === 'string' ? args[0] : args[0]?.url;
            if (url && (url.includes('/api/') || url.includes('aweme') || url.includes('item_detail'))) {
              const clone = response.clone();
              clone.json().then(data => {
                function deepFind(obj, key) {
                  if (!obj || typeof obj !== 'object') return [];
                  const r = [];
                  if (key in obj) r.push(obj[key]);
                  for (const v of Object.values(obj)) {
                    if (typeof v === 'object') r.push(...deepFind(v, key));
                  }
                  return r;
                }
                
                const urlLists = deepFind(data, 'url_list').concat(deepFind(data, 'UrlList'));
                for (const ul of urlLists) {
                  if (Array.isArray(ul)) {
                    for (const u of ul) {
                      if (u && typeof u === 'string' && u.startsWith('http') && (u.includes('.mp4') || u.includes('mime_type=video'))) {
                        window.__tt_video_url__ = u;
                        // Signal content script
                        document.dispatchEvent(new CustomEvent('__tt_video_found__', { detail: { videoUrl: u } }));
                        return;
                      }
                    }
                  }
                }
              }).catch(() => {});
            }
          } catch(e) {}
          return response;
        };
      })();
    `;
    (document.head || document.documentElement).appendChild(script);
    script.remove();
  }

  // Listen for network interceptor events
  document.addEventListener('__tt_video_found__', (e) => {
    const { videoUrl } = e.detail;
    if (videoUrl && videoUrl !== lastDetectedPageUrl) {
      lastDetectedPageUrl = window.location.href;
      chrome.runtime.sendMessage({
        type: 'video_detected',
        videoUrl: videoUrl,
        title: document.title || 'TikTok Video',
        hasProduct: true,
        pageUrl: window.location.href
      });
    }
  });

  /**
   * Detect keranjang kuning (yellow basket / product link)
   */
  function detectKeranjangKuning() {
    const selectors = [
      '[data-e2e="product-anchor"]',
      '[class*="anchor-container"]',
      '[class*="ShopcartContainer"]',
      '[class*="commerce"]',
      'a[href*="product"]',
    ];
    for (const sel of selectors) {
      if (document.querySelector(sel)) return true;
    }
    return false;
  }

  /**
   * Main detection function - tries all methods
   */
  function detectVideo() {
    // Clean up stale injected result from previous page
    document.getElementById('__tt_extractor_result__')?.remove();

    let result = extractFromUniversalData() ||
                 extractFromSigiState() ||
                 extractFromPageScript();

    if (!result || !result.videoUrl) return;

    result.hasProduct = result.hasProduct || detectKeranjangKuning();

    if (window.location.href === lastDetectedPageUrl) return;
    lastDetectedPageUrl = window.location.href;

    chrome.runtime.sendMessage({
      type: 'video_detected',
      videoUrl: result.videoUrl,
      title: result.title,
      hasProduct: result.hasProduct,
      pageUrl: window.location.href
    });

    console.log('[TT Extractor] Video detected:', result.title, result.videoUrl.substring(0, 60));
  }

  // ============================================
  // Page Monitoring
  // ============================================

  // Inject network interceptor immediately
  injectNetworkInterceptor();

  // Initial detection after page load
  setTimeout(detectVideo, 1500);
  setTimeout(detectVideo, 3500); // Second attempt

  // URL change detection (SPA navigation)
  let lastUrl = window.location.href;
  setInterval(() => {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      lastDetectedPageUrl = null;
      document.getElementById('__tt_extractor_result__')?.remove();
      injectNetworkInterceptor();
      setTimeout(detectVideo, 2000);
    }
  }, 1000);

  // ============================================
  // Message Listener (on-demand from popup)
  // ============================================
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'get_video') {
      // Clean stale data first
      document.getElementById('__tt_extractor_result__')?.remove();

      const result = extractFromUniversalData() ||
                     extractFromSigiState() ||
                     extractFromPageScript();

      if (result && result.videoUrl) {
        sendResponse({
          videoUrl: result.videoUrl,
          title: result.title,
          hasProduct: result.hasProduct || detectKeranjangKuning(),
          pageUrl: window.location.href
        });
      } else {
        // No result yet — check if network interceptor already caught something
        const script = document.createElement('script');
        script.textContent = `
          document.dispatchEvent(new CustomEvent('__tt_get_cached__', { 
            detail: { url: window.__tt_video_url__ || null } 
          }));
        `;
        document.head.appendChild(script);
        script.remove();

        // Listen for the cached URL response
        const onCached = (e) => {
          document.removeEventListener('__tt_get_cached__', onCached);
          if (e.detail.url) {
            sendResponse({
              videoUrl: e.detail.url,
              title: document.title || 'TikTok Video',
              hasProduct: detectKeranjangKuning(),
              pageUrl: window.location.href
            });
          } else {
            sendResponse({ videoUrl: null, pageUrl: window.location.href });
          }
        };
        document.addEventListener('__tt_get_cached__', onCached);
      }

      return true; // Keep channel open for async
    }
  });

  console.log('[TT Script Extractor] Content script loaded on:', window.location.href);
})();
