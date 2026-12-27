namespace AppleMusicBridge;

public static class BridgeScript
{
    public const string Js = """
(() => {
  if (!location.hostname.endsWith('music.apple.com')) return;
  if (window.__amNcmBridgeInstalled) return;
  window.__amNcmBridgeInstalled = true;

  let music = null;
  let activeSongId = null;
  let lastProgressSent = 0;
  let endedSentForSong = null;
  let savedVolume = 0.52;
  let listenersAttached = false;

  const applyCmdVolume = (cmd) => {
    if (typeof cmd?.volume === 'number' && Number.isFinite(cmd.volume)) {
      savedVolume = Math.max(0, Math.min(1, cmd.volume));
      if (music) {
        try { music.volume = savedVolume; } catch {}
      }
    }
  };
  let accountStorefront = null;
  let storefrontFetched = false;
  let savedStorefrontHint = (() => {
    try {
      const injected = String(window.__amBridgeSavedStorefront || '').trim().toLowerCase();
      if (/^[a-z]{2}$/.test(injected)) return injected;
      const stored = String(localStorage.getItem('__amBridgeAccountStorefront') || '').trim().toLowerCase();
      if (/^[a-z]{2}$/.test(stored)) return stored;
    } catch {}
    return '';
  })();
  const replaceCnPathWithStorefront = (sf) => {
    try {
      if (!sf || sf === 'cn' || !/^[a-z]{2}$/.test(sf)) return;
      const p = location.pathname || '';
      if (/^\/cn(\/|$)/i.test(p)) {
        const nextUrl = p.replace(/^\/cn(\/|$)/i, '/' + sf + '$1') + (location.search || '') + (location.hash || '');
        history.replaceState(history.state, '', nextUrl);
      }
    } catch {}
  };
  if (savedStorefrontHint && savedStorefrontHint !== 'cn') {
    replaceCnPathWithStorefront(savedStorefrontHint);
  }
  let rewrittenCatalogRequests = 0;
  let lastApiError = null;

  const isAppleApiUrl = (u) => /^https:\/\/(?:amp-api|api)\.music\.apple\.com\//i.test(String(u || ''));

  const getRewriteStorefront = () => {
    if (accountStorefront && accountStorefront !== 'cn') return accountStorefront;
    if (music?.isAuthorized && savedStorefrontHint && savedStorefrontHint !== 'cn') return savedStorefrontHint;
    return '';
  };

  const rewriteCatalogUrl = (rawUrl) => {
    if (typeof rawUrl !== 'string' || !rawUrl) return rawUrl;
    const sf = getRewriteStorefront();
    if (!sf) return rawUrl;
    const re = /^(https:\/\/(?:amp-api|api)\.music\.apple\.com\/v1\/catalog\/)cn(\/|$)/i;
    if (re.test(rawUrl)) {
      rewrittenCatalogRequests++;
      return rawUrl.replace(re, '$1' + sf + '$2');
    }
    return rawUrl;
  };

  try {
    if (typeof window.fetch === 'function' && !window.fetch.__amSfWrapped) {
      const origFetch = window.fetch.bind(window);
      const wrappedFetch = function (input, init) {
        let targetUrl = '';
        let fetchArg = input;
        try {
          if (typeof input === 'string') {
            targetUrl = rewriteCatalogUrl(input);
            if (targetUrl !== input) fetchArg = targetUrl;
          } else if (typeof URL !== 'undefined' && input instanceof URL) {
            targetUrl = rewriteCatalogUrl(input.href);
            if (targetUrl !== input.href) fetchArg = targetUrl;
          } else if (typeof Request !== 'undefined' && input instanceof Request) {
            targetUrl = rewriteCatalogUrl(input.url);
            if (targetUrl !== input.url) {
              fetchArg = new Request(targetUrl, input);
            }
          }
        } catch {}
        const method = String(
          (init && init.method) ||
          (typeof Request !== 'undefined' && fetchArg instanceof Request ? fetchArg.method : '') ||
          'GET'
        ).toUpperCase();
        const canRetrySafeGet = isAppleApiUrl(targetUrl) && (method === 'GET' || method === 'HEAD');
        const makeRetryFetch = (retryUrl, cacheMode) => {
          const retryInit = Object.assign({}, init || {}, { cache: cacheMode });
          if (typeof Request !== 'undefined' && fetchArg instanceof Request) {
            return origFetch(new Request(retryUrl, fetchArg), retryInit);
          }
          return origFetch(retryUrl, retryInit);
        };
        const getFallbackApiUrl = (rawUrl) => {
          try {
            const parsed = new URL(rawUrl);
            if (parsed.hostname.toLowerCase() === 'amp-api.music.apple.com') {
              parsed.hostname = 'api.music.apple.com';
              return parsed.href;
            }
          } catch {}
          return '';
        };
        const p = origFetch(fetchArg, init);
        if (isAppleApiUrl(targetUrl) && p && typeof p.then === 'function') {
          const inspectRes = (res, usedUrl) => {
            if (res && !res.ok && res.status >= 400) {
              lastApiError = { url: usedUrl, status: res.status, ts: Date.now() };
            }
            return res;
          };
          return p.then(
            (res) => inspectRes(res, targetUrl),
            (err) => {
              if (!canRetrySafeGet) {
                lastApiError = { url: targetUrl, error: String(err?.message || err), ts: Date.now() };
                throw err;
              }
              return makeRetryFetch(targetUrl, 'reload').then(
                (res) => inspectRes(res, targetUrl),
                (err2) => {
                  const fallbackUrl = getFallbackApiUrl(targetUrl);
                  if (!fallbackUrl) {
                    lastApiError = { url: targetUrl, error: String(err2?.message || err2), ts: Date.now() };
                    throw err2;
                  }
                  return makeRetryFetch(fallbackUrl, 'no-store').then(
                    (res) => inspectRes(res, fallbackUrl),
                    (err3) => {
                      lastApiError = { url: fallbackUrl, error: String(err3?.message || err3), ts: Date.now() };
                      throw err3;
                    }
                  );
                }
              );
            }
          );
        }
        return p;
      };
      wrappedFetch.__amSfWrapped = true;
      window.fetch = wrappedFetch;
    }
    if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype && typeof XMLHttpRequest.prototype.open === 'function' && !XMLHttpRequest.prototype.open.__amSfWrapped) {
      const origOpen = XMLHttpRequest.prototype.open;
      const wrappedOpen = function (method, url, ...rest) {
        try {
          if (typeof url === 'string') {
            url = rewriteCatalogUrl(url);
          } else if (typeof URL !== 'undefined' && url instanceof URL) {
            const rewritten = rewriteCatalogUrl(url.href);
            if (rewritten !== url.href) url = rewritten;
          }
        } catch {}
        return origOpen.call(this, method, url, ...rest);
      };
      wrappedOpen.__amSfWrapped = true;
      XMLHttpRequest.prototype.open = wrappedOpen;
    }
  } catch {}
  let isSeeking = false;
  let pendingSeekTime = null;
  let isLoadingSong = false;
  let userPaused = false;
  let playReqSeq = 0;
  let lastPlayError = null;
  let lastLyricsDebug = null;
  let currentMediaMeta = null;
  let lastMediaPosSent = 0;
  const prefetchCache = new Map();

  const installMediaSessionHandlers = () => {
    try {
      if (!navigator.mediaSession || typeof navigator.mediaSession.setActionHandler !== 'function') return;
      const bind = (action, fn) => {
        try { navigator.mediaSession.setActionHandler(action, fn); } catch {}
      };
      bind('play', () => post({ event: 'mediaKey', action: 'play' }));
      bind('pause', () => post({ event: 'mediaKey', action: 'pause' }));
      bind('previoustrack', () => post({ event: 'mediaKey', action: 'prev' }));
      bind('nexttrack', () => post({ event: 'mediaKey', action: 'next' }));
      bind('stop', () => post({ event: 'mediaKey', action: 'pause' }));
      bind('seekto', (details) => {
        if (typeof details?.seekTime === 'number' && Number.isFinite(details.seekTime)) {
          post({ event: 'mediaKey', action: 'seek', time: details.seekTime });
        }
      });
    } catch {}
  };

  const syncMediaSessionMetadata = (meta, stateStr) => {
    try {
      if (!navigator.mediaSession) return;
      if (!meta || stateStr === 'none') {
        currentMediaMeta = null;
        navigator.mediaSession.playbackState = 'none';
        if (typeof MediaMetadata !== 'undefined') {
          navigator.mediaSession.metadata = null;
        }
        return;
      }
      currentMediaMeta = meta;
      if (typeof MediaMetadata !== 'undefined') {
        const art = [];
        const small = meta.artworkUrl || '';
        const large = meta.artworkLargeUrl || '';
        if (small) art.push({ src: small, sizes: '100x100', type: 'image/jpeg' });
        if (large && large !== small) art.push({ src: large, sizes: '600x600', type: 'image/jpeg' });
        else if (small && art.length === 1) {
          const bigFromSmall = small.replace(/\/100x100(bb)?\./i, '/600x600$1.');
          if (bigFromSmall !== small) art.push({ src: bigFromSmall, sizes: '600x600', type: 'image/jpeg' });
        }
        navigator.mediaSession.metadata = new MediaMetadata({
          title: meta.title || '',
          artist: meta.artist || '',
          album: meta.album || '',
          artwork: art
        });
      }
      if (stateStr === 'playing' || stateStr === 'paused') {
        navigator.mediaSession.playbackState = stateStr;
      }
      installMediaSessionHandlers();
    } catch {}
  };

  const syncMediaSessionPosition = (curSec, durSec) => {
    try {
      if (!navigator.mediaSession || typeof navigator.mediaSession.setPositionState !== 'function') return;
      const now = Date.now();
      if (now - lastMediaPosSent < 950) return;
      const dur = Number(durSec || 0);
      const cur = Number(curSec || 0);
      if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(cur)) return;
      lastMediaPosSent = now;
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: 1,
        position: Math.max(0, Math.min(dur, cur))
      });
    } catch {}
  };

  const toDurationSec = (...candidates) => {
    for (const raw of candidates) {
      const n = Number(raw || 0);
      if (!Number.isFinite(n) || n <= 0) continue;
      return n > 7200 ? n / 1000 : n;
    }
    return 0;
  };

  const post = (obj) => {
    try {
      if (window.chrome && window.chrome.webview) {
        window.chrome.webview.postMessage(obj);
      }
    } catch {}
  };

  const getStorefront = (m) => {
    try {
      if (accountStorefront) return accountStorefront;
      if (m && m.storefrontId) return String(m.storefrontId).toLowerCase();
      if (m && m.storefrontCountryCode) return String(m.storefrontCountryCode).toLowerCase();
      const seg = (location.pathname || '').split('/').filter(Boolean)[0];
      if (seg && /^[a-z]{2}$/i.test(seg)) return seg.toLowerCase();
    } catch {}
    return 'us';
  };

  const updateDebugSnapshot = async () => {
    const checkKeySystem = async (ks) => {
      try {
        await navigator.requestMediaKeySystemAccess(ks, [{
          initDataTypes: ['cenc'],
          audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }]
        }]);
        return 'ok';
      } catch (e) {
        return String(e?.name || '') + ': ' + String(e?.message || e);
      }
    };
    const [widevine, playready] = await Promise.all([
      checkKeySystem('com.widevine.alpha'),
      checkKeySystem('com.microsoft.playready.recommendation')
    ]);
    const info = {
      href: location.href,
      ready: !!music,
      authorized: !!music?.isAuthorized,
      accountStorefront,
      musicStorefrontId: music?.storefrontId || null,
      musicStorefrontCountryCode: music?.storefrontCountryCode || null,
      previewOnly: music?.previewOnly ?? null,
      playbackState: music?.playbackState ?? null,
      nowPlayingDuration: music?.nowPlayingItem?.playbackDuration ?? null,
      nowPlayingIsPreview: music?.nowPlayingItem?.isPreview ?? null,
      widevine,
      playready
    };
    window.__amBridgeLastDebug = info;
    return info;
  };
  window.__amBridgeDebug = updateDebugSnapshot;
  window.__amBridgeLiveDebug = () => {
    const item = music?.nowPlayingItem;
    const base = window.__amBridgeLastDebug || {};
    return {
      ...base,
      href: location.href,
      ready: !!music,
      authorized: !!music?.isAuthorized,
      accountStorefront,
      storefront: getStorefront(music),
      savedStorefrontHint,
      rewrittenCatalogRequests,
      lastApiError,
      previewOnly: music?.previewOnly ?? base.previewOnly ?? null,
      playbackState: music?.playbackState ?? null,
      activeSongId,
      isLoadingSong,
      userPaused,
      nowPlayingId: item ? String(item.id || '') : null,
      nowPlayingTitle: item ? (item.title || item.attributes?.name || '') : null,
      nowPlayingDurationSec: toDurationSec(music?.currentPlaybackDuration, (item?.attributes?.durationInMillis || 0) / 1000, item?.playbackDuration),
      currentPlaybackTime: Number(music?.currentPlaybackTime ?? 0),
      lastPlayError,
      lastLyricsDebug
    };
  };

  const refreshAccountStorefront = async (m) => {
    if (!m || !m.isAuthorized) return;
    try {
      const res = await m.api.music('/v1/me/storefront');
      const sf = res?.data?.data?.[0]?.id || res?.data?.[0]?.id;
      if (sf && /^[a-z]{2}$/i.test(sf)) {
        accountStorefront = sf.toLowerCase();
        storefrontFetched = true;
        savedStorefrontHint = accountStorefront;
        try { localStorage.setItem('__amBridgeAccountStorefront', accountStorefront); } catch {}
        replaceCnPathWithStorefront(accountStorefront);
        try { if (m.storefrontId !== accountStorefront) m.storefrontId = accountStorefront; } catch {}
        sendStatus();
        await updateDebugSnapshot();
      }
    } catch {}
  };

  const mapPlaybackState = (raw) => {
    // MusicKit PlaybackStates: 0=none, 1=loading, 2=playing, 3=paused, 4=stopped, 5=ended, 6=seeking, 7=waiting, 8=stalled, 9=completed? / 10=completed
    switch (Number(raw)) {
      case 2: return 'playing';
      case 3: return 'paused';
      case 1:
      case 6:
      case 7:
      case 8:
      case 9: return 'loading';
      case 5:
      case 10: return 'ended';
      case 4: return 'stopped';
      default: return 'none';
    }
  };

  const sendStatus = () => {
    if (!music) {
      post({ event: 'status', ready: false, authorized: false, storefront: 'us', storefrontVerified: false });
      return;
    }
    post({
      event: 'status',
      ready: true,
      authorized: !!music.isAuthorized,
      storefront: getStorefront(music),
      storefrontVerified: storefrontFetched
    });
  };

  const normRaw = (s) => {
    if (!s) return '';
    return String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  };

  const norm = (s) => {
    if (!s) return '';
    const stripped = String(s)
      .toLowerCase()
      .replace(/[\(\[（【][^)\]）】]*[\)\]）】]/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    return stripped || normRaw(s);
  };

  const hasCjkOrKanaOrHangul = (s) => /[\u3040-\u9FFF\uAC00-\uD7AF]/.test(String(s || ''));

  const isFuzzySubstringMatch = (a, b) => {
    if (!a || !b) return false;
    const shortStr = a.length <= b.length ? a : b;
    const longStr = a.length <= b.length ? b : a;
    if (!longStr.includes(shortStr)) return false;
    if (shortStr.length >= 3 || hasCjkOrKanaOrHangul(shortStr)) return true;
    return longStr.split(' ').includes(shortStr);
  };

  const rawHasPenaltyWord = (s) => /(live|remix|instrumental|karaoke|cover|伴奏|翻唱|\bdj\b)/i.test(String(s || ''));

  const scoreCandidate = (item, req) => {
    const attr = item?.attributes || {};
    const cName = norm(attr.name);
    const cNameRaw = normRaw(attr.name);
    const cArtist = norm(attr.artistName);
    const cArtistRaw = normRaw(attr.artistName);
    const cAlbum = norm(attr.albumName);
    const qName = norm(req.name);
    const qNameRaw = normRaw(req.name);
    const qArtistList = Array.isArray(req.artists) ? req.artists : (req.artists ? [req.artists] : []);
    const qArtists = qArtistList.map((a) => ({ n: norm(a), r: normRaw(a) })).filter((x) => x.n || x.r);
    const qAlbum = norm(req.album);

    let titleScore = 0;
    if ((qName && cName && cName === qName) || (qNameRaw && cNameRaw && cNameRaw === qNameRaw)) {
      titleScore = 40;
    } else if (isFuzzySubstringMatch(cName, qName) || isFuzzySubstringMatch(cNameRaw, qNameRaw)) {
      titleScore = 24;
    }

    let artistMatched = false;
    if (qArtists.length > 0 && (cArtist || cArtistRaw)) {
      artistMatched = qArtists.some(({ n, r }) => {
        if ((n && cArtist && cArtist === n) || (r && cArtistRaw && cArtistRaw === r)) return true;
        const testInclude = (cand, q) => {
          if (!cand || !q) return false;
          if (cand.includes(q) && (q.length >= 2 || hasCjkOrKanaOrHangul(q))) return true;
          if (q.includes(cand) && (cand.length >= 2 || hasCjkOrKanaOrHangul(cand))) return true;
          return false;
        };
        return testInclude(cArtist, n) || testInclude(cArtistRaw, r);
      });
    }

    if (titleScore === 0 && !artistMatched) {
      return -100;
    }

    let score = titleScore + (artistMatched ? 30 : 0);

    if (qAlbum && cAlbum) {
      if (cAlbum === qAlbum) score += 20;
      else if (isFuzzySubstringMatch(cAlbum, qAlbum)) score += 10;
    }

    const durSec = (attr.durationInMillis || 0) / 1000;
    if (req.durationSec > 0 && durSec > 0) {
      const diff = Math.abs(durSec - req.durationSec);
      if (diff <= 3) score += 25;
      else if (diff <= 8) score += 12;
      else if (diff > 25) score -= 15;
      if (!artistMatched && qArtists.length > 0 && diff > 12) {
        score -= 20;
      }
    }

    if (!rawHasPenaltyWord(req.name) && rawHasPenaltyWord(attr.name)) {
      score -= 25;
    }

    return score;
  };

  const formatResult = (item) => {
    const attr = item?.attributes || {};
    const rawArtworkUrl = attr.artwork?.url || '';
    const artworkUrl = rawArtworkUrl
      ? rawArtworkUrl.replace('{w}', '100').replace('{h}', '100')
      : '';
    const artworkLargeUrl = rawArtworkUrl
      ? rawArtworkUrl.replace('{w}', '600').replace('{h}', '600')
      : '';
    const relArtistId = item?.relationships?.artists?.data?.[0]?.id;
    const relAlbumId = item?.relationships?.albums?.data?.[0]?.id;
    return {
      id: String(item?.id || ''),
      name: attr.name || '',
      artistName: attr.artistName || '',
      albumName: attr.albumName || '',
      artistId: relArtistId ? String(relArtistId) : '',
      albumId: relAlbumId ? String(relAlbumId) : '',
      durationSec: Math.round(toDurationSec((attr.durationInMillis || 0) / 1000, attr.durationInMillis)),
      trackNumber: Number(attr.trackNumber || 0),
      discNumber: Number(attr.discNumber || 1),
      artworkUrl,
      artworkLargeUrl
    };
  };

  const formatPlaylistResult = (item) => {
    const attr = item?.attributes || {};
    const rawArtworkUrl = attr.artwork?.url || '';
    const artworkUrl = rawArtworkUrl
      ? rawArtworkUrl.replace('{w}', '120').replace('{h}', '120')
      : '';
    const artworkLargeUrl = rawArtworkUrl
      ? rawArtworkUrl.replace('{w}', '600').replace('{h}', '600')
      : '';
    const desc = attr.description?.short || attr.description?.standard || '';
    return {
      id: String(item?.id || ''),
      name: attr.name || '',
      curatorName: attr.curatorName || '',
      description: String(desc || '').replace(/<[^>]+>/g, '').trim(),
      artworkUrl,
      artworkLargeUrl
    };
  };

  const formatArtistResult = (item) => {
    const attr = item?.attributes || {};
    const rawArtworkUrl = attr.artwork?.url || '';
    const artworkUrl = rawArtworkUrl
      ? rawArtworkUrl.replace('{w}', '120').replace('{h}', '120')
      : '';
    const genres = Array.isArray(attr.genreNames)
      ? attr.genreNames.filter((g) => g && g !== '音乐' && String(g).toLowerCase() !== 'music').slice(0, 3)
      : [];
    return {
      id: String(item?.id || ''),
      name: attr.name || '',
      genres,
      artworkUrl
    };
  };

  const formatAlbumResult = (item) => {
    const attr = item?.attributes || {};
    const rawArtworkUrl = attr.artwork?.url || '';
    const artworkUrl = rawArtworkUrl
      ? rawArtworkUrl.replace('{w}', '120').replace('{h}', '120')
      : '';
    const artworkLargeUrl = rawArtworkUrl
      ? rawArtworkUrl.replace('{w}', '600').replace('{h}', '600')
      : '';
    const relArtistId = item?.relationships?.artists?.data?.[0]?.id;
    return {
      id: String(item?.id || ''),
      name: attr.name || '',
      artistName: attr.artistName || '',
      artistId: relArtistId ? String(relArtistId) : '',
      trackCount: Number(attr.trackCount || 0),
      releaseDate: String(attr.releaseDate || ''),
      isSingle: !!attr.isSingle,
      artworkUrl,
      artworkLargeUrl
    };
  };

  const parseTtmlTime = (str) => {
    if (!str) return 0;
    const s = String(str).trim();
    if (!s) return 0;
    if (s.endsWith('ms')) {
      const v = parseFloat(s);
      return Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
    }
    if (s.endsWith('s')) {
      const v = parseFloat(s);
      return Number.isFinite(v) ? Math.max(0, Math.round(v * 1000)) : 0;
    }
    const parts = s.split(':');
    let sec = 0;
    if (parts.length === 3) {
      sec = (Number(parts[0]) || 0) * 3600 + (Number(parts[1]) || 0) * 60 + (parseFloat(parts[2]) || 0);
    } else if (parts.length === 2) {
      sec = (Number(parts[0]) || 0) * 60 + (parseFloat(parts[1]) || 0);
    } else {
      sec = parseFloat(parts[0]) || 0;
    }
    return Number.isFinite(sec) ? Math.max(0, Math.round(sec * 1000)) : 0;
  };

  const parseTtmlLyrics = (ttml) => {
    if (!ttml || typeof ttml !== 'string') return [];
    try {
      const doc = new DOMParser().parseFromString(ttml, 'text/xml');
      const ps = Array.from(doc.getElementsByTagName('p'));
      const cjkRe = /[\p{Unified_Ideograph}\u3040-\u309F\u30A0-\u30FF]/u;
      const lines = [];
      const untimedLines = [];
      for (const p of ps) {
        const beginAttr = p.getAttribute('begin');
        const endAttr = p.getAttribute('end');
        const dynamicLyric = [];
        let origParts = [];
        let transParts = [];
        let romanParts = [];

        const walk = (node) => {
          if (!node) return;
          if (node.nodeType === 3) {
            const txt = node.nodeValue || '';
            if (txt) {
              origParts.push(txt);
              if (/^\s+/.test(txt) && dynamicLyric.length > 0 && !/\s$/.test(dynamicLyric[dynamicLyric.length - 1].word)) {
                dynamicLyric[dynamicLyric.length - 1].word += ' ';
              }
            }
            return;
          }
          if (node.nodeType !== 1) return;
          const role = (node.getAttribute && (node.getAttribute('ttm:role') || node.getAttribute('role'))) || '';
          if (role === 'x-translation') {
            const t = (node.textContent || '').trim();
            if (t) transParts.push(t);
            return;
          }
          if (role === 'x-roman') {
            const r = (node.textContent || '').trim();
            if (r) romanParts.push(r);
            return;
          }
          if (role === 'x-bg') {
            if (origParts.length > 0 && !/\s$/.test(origParts[origParts.length - 1])) {
              origParts.push(' ');
            }
            if (dynamicLyric.length > 0 && !/\s$/.test(dynamicLyric[dynamicLyric.length - 1].word)) {
              dynamicLyric[dynamicLyric.length - 1].word += ' ';
            }
          }
          const spanBegin = node.getAttribute && node.getAttribute('begin');
          const tag = (node.localName || node.nodeName || '').toLowerCase();
          if (tag === 'span' && spanBegin && (!node.children || node.children.length === 0)) {
            const wStart = parseTtmlTime(spanBegin);
            const spanEnd = node.getAttribute('end');
            const wEnd = spanEnd ? parseTtmlTime(spanEnd) : wStart;
            const wText = node.textContent || '';
            origParts.push(wText);
            if (/^\s/.test(wText) && dynamicLyric.length > 0 && !/\s$/.test(dynamicLyric[dynamicLyric.length - 1].word)) {
              dynamicLyric[dynamicLyric.length - 1].word += ' ';
            }
            const wordTrimStart = wText.replace(/^\s+/, '');
            if (wordTrimStart) {
              dynamicLyric.push({
                time: wStart,
                duration: Math.max(1, wEnd - wStart),
                flag: 0,
                word: wordTrimStart
              });
            }
            return;
          }
          for (const child of Array.from(node.childNodes || [])) {
            walk(child);
          }
        };

        walk(p);
        const originalLyric = origParts.join('').replace(/\s+/g, ' ').trim();
        if (!originalLyric) continue;
        const translatedLyric = transParts.join(' ').trim();
        const romanLyric = romanParts.join(' ').trim();
        const time = beginAttr ? parseTtmlTime(beginAttr) : (dynamicLyric.length > 0 ? dynamicLyric[0].time : -1);
        if (time < 0) {
          const uEntry = { originalLyric };
          if (translatedLyric) uEntry.translatedLyric = translatedLyric;
          if (romanLyric) uEntry.romanLyric = romanLyric;
          untimedLines.push(uEntry);
          continue;
        }
        const fallbackEnd = dynamicLyric.length > 0
          ? (dynamicLyric[dynamicLyric.length - 1].time + dynamicLyric[dynamicLyric.length - 1].duration)
          : time;
        const end = endAttr ? parseTtmlTime(endAttr) : fallbackEnd;
        const duration = Math.max(0, end - time);
        const entry = { time, duration, originalLyric };
        if (translatedLyric) entry.translatedLyric = translatedLyric;
        if (romanLyric) entry.romanLyric = romanLyric;
        if (dynamicLyric.length > 0) {
          for (let wi = 0; wi < dynamicLyric.length; wi++) {
            const w = dynamicLyric[wi];
            if (cjkRe.test(w.word)) w.isCJK = true;
            if (/\s$/.test(w.word)) w.endsWithSpace = true;
          }
          const phraseBreaks = [-1];
          for (let wi = 0; wi < dynamicLyric.length - 1; wi++) {
            const w = dynamicLyric[wi];
            if ((w.endsWithSpace && !/[a-zA-Z]/.test(w.word)) || /[,.，。!?？、；：…—~～·‘’“”]/.test(w.word)) {
              phraseBreaks.push(wi);
            }
          }
          phraseBreaks.push(dynamicLyric.length - 1);
          for (let bi = phraseBreaks.length - 1; bi >= 1; bi--) {
            for (let wi = phraseBreaks[bi]; wi > phraseBreaks[bi - 1]; wi--) {
              const trimmed = dynamicLyric[wi].word.trim();
              if (trimmed && !/^[\p{P}\p{S}]+$/u.test(trimmed)) {
                if (dynamicLyric[wi].duration >= 1000) dynamicLyric[wi].trailing = true;
                break;
              }
            }
          }
          entry.dynamicLyric = dynamicLyric;
          entry.dynamicLyricTime = time;
        }
        lines.push(entry);
      }
      if (lines.length > 0) {
        lines.sort((a, b) => a.time - b.time);
        return lines;
      }
      if (untimedLines.length > 0) {
        const unsynced = [{ time: 0, duration: 0, originalLyric: '歌词不支持滚动', unsynced: true }];
        for (const u of untimedLines) {
          const entry = { time: 999999999, duration: 0, originalLyric: u.originalLyric, unsynced: true };
          if (u.translatedLyric) entry.translatedLyric = u.translatedLyric;
          if (u.romanLyric) entry.romanLyric = u.romanLyric;
          unsynced.push(entry);
        }
        return unsynced;
      }
      return [];
    } catch {
      return [];
    }
  };

  const fetchAndSendDirectLyrics = async (songId, trackId) => {
    if (!music || !music.isAuthorized || !trackId) {
      lastLyricsDebug = { trackId, songId, tried: [], count: 0, source: '', reason: 'not_authorized' };
      post({ event: 'directLyrics', songId, trackId, source: '', lines: [] });
      return;
    }
    const sf = getStorefront(music);
    let lines = [];
    let unsyncedFallback = [];
    const tried = [];
    for (const endpoint of ['syllable-lyrics', 'lyrics']) {
      try {
        const resp = await music.api.music('/v1/catalog/' + sf + '/songs/' + trackId + '/' + endpoint);
        const item = resp?.data?.data?.[0] || resp?.data?.[0] || null;
        const ttml = item?.attributes?.ttml || '';
        const parsed = parseTtmlLyrics(ttml);
        tried.push({ endpoint, ttmlLen: ttml.length, count: parsed.length, unsynced: !!parsed[0]?.unsynced });
        if (parsed.length > 0 && !parsed[0]?.unsynced) {
          lines = parsed;
          break;
        }
        if (parsed.length > 0 && parsed[0]?.unsynced && unsyncedFallback.length === 0) {
          unsyncedFallback = parsed;
        }
      } catch (e) {
        tried.push({ endpoint, error: String(e?.message || e) });
      }
    }
    if (lines.length === 0 && unsyncedFallback.length > 0) {
      lines = unsyncedFallback;
    }
    lastLyricsDebug = {
      trackId,
      songId,
      tried,
      count: lines.length,
      source: lines.length > 0 ? 'Apple Music' : ''
    };
    if (!activeSongId || (songId && activeSongId !== songId)) return;
    post({
      event: 'directLyrics',
      songId,
      trackId,
      source: lines.length > 0 ? 'Apple Music' : '',
      lines
    });
  };

  const attachListeners = (m) => {
    if (listenersAttached) return;
    listenersAttached = true;

    m.addEventListener('authorizationStatusDidChange', () => {
      if (!m.isAuthorized) {
        accountStorefront = null;
        storefrontFetched = false;
        savedStorefrontHint = '';
        try { localStorage.removeItem('__amBridgeAccountStorefront'); } catch {}
      } else {
        refreshAccountStorefront(m);
      }
      sendStatus();
      updateDebugSnapshot();
    });

    m.addEventListener('playbackStateDidChange', (ev) => {
      const raw = ev?.state ?? m.playbackState;
      const mapped = mapPlaybackState(raw);
      if (userPaused && mapped === 'playing') {
        try { m.pause(); } catch {}
        return;
      }
      if (isLoadingSong || !activeSongId) return;
      if (mapped === 'paused' && !userPaused) return;
      if (currentMediaMeta && (mapped === 'playing' || mapped === 'paused')) {
        syncMediaSessionMetadata(currentMediaMeta, mapped);
      }
      post({
        event: 'state',
        state: mapped,
        rawState: Number(raw),
        songId: activeSongId
      });

      if (mapped === 'ended' && activeSongId && endedSentForSong !== activeSongId) {
        endedSentForSong = activeSongId;
        post({ event: 'ended', songId: activeSongId });
      }
    });

    m.addEventListener('playbackTimeDidChange', (ev) => {
      if (isSeeking || isLoadingSong || !activeSongId) return;
      const now = Date.now();
      if (now - lastProgressSent < 100) return;
      lastProgressSent = now;
      const currentTime = Number(ev?.currentPlaybackTime ?? m.currentPlaybackTime ?? 0);
      const duration = toDurationSec(ev?.currentPlaybackDuration, m.currentPlaybackDuration);
      if (Number.isFinite(currentTime) && Number.isFinite(duration) && duration > 0) {
        syncMediaSessionPosition(currentTime, duration);
      }
      post({
        event: 'progress',
        currentTime: Number.isFinite(currentTime) ? currentTime : 0,
        duration: Number.isFinite(duration) ? duration : 0,
        songId: activeSongId
      });
    });

    m.addEventListener('mediaItemDidChange', () => {
      const item = m.nowPlayingItem;
      if (item && activeSongId) {
        const expectedTrackId = String(activeSongId).startsWith('am:') ? String(activeSongId).slice(3) : '';
        if (expectedTrackId && String(item.id || '') !== expectedTrackId) return;
        const dur = toDurationSec(m.currentPlaybackDuration, (item.attributes?.durationInMillis || 0) / 1000, item.playbackDuration);
        const itemArt = item.attributes?.artwork?.url || '';
        const meta = {
          title: currentMediaMeta?.title || item.attributes?.name || item.title || '',
          artist: currentMediaMeta?.artist || item.attributes?.artistName || item.artistName || '',
          album: currentMediaMeta?.album || item.attributes?.albumName || item.albumName || '',
          artworkUrl: currentMediaMeta?.artworkUrl || (itemArt ? itemArt.replace('{w}', '100').replace('{h}', '100') : ''),
          artworkLargeUrl: currentMediaMeta?.artworkLargeUrl || (itemArt ? itemArt.replace('{w}', '600').replace('{h}', '600') : '')
        };
        syncMediaSessionMetadata(meta, Number(m.playbackState) === 2 ? 'playing' : 'paused');
        post({
          event: 'mediaChanged',
          songId: activeSongId,
          trackId: String(item.id || ''),
          trackName: item.attributes?.name || item.title || '',
          artistName: item.attributes?.artistName || item.artistName || '',
          duration: dur
        });
      }
    });
  };

  const drainSeekQueue = async () => {
    if (!music || isSeeking || isLoadingSong) return;
    isSeeking = true;
    const wasPlaying = !userPaused || Number(music.playbackState) === 2;
    let lastTarget = 0;
    try {
      while (pendingSeekTime !== null) {
        const t = pendingSeekTime;
        pendingSeekTime = null;
        lastTarget = t;
        try {
          await music.seekToTime(t);
        } catch {}
      }
      if (wasPlaying && Number(music.playbackState) === 3) {
        try {
          await music.play();
        } catch {}
      }
    } finally {
      isSeeking = false;
      lastProgressSent = 0;
    }
    const ct = Number(music.currentPlaybackTime ?? lastTarget);
    const dur = toDurationSec(music.currentPlaybackDuration);
    post({
      event: 'progress',
      currentTime: Number.isFinite(ct) ? ct : lastTarget,
      duration: Number.isFinite(dur) ? dur : 0,
      songId: activeSongId,
      seekSettled: true
    });
  };

  const searchAndScoreSong = async (cmd) => {
    if (!music || !music.isAuthorized) return null;
    if (!accountStorefront) {
      await refreshAccountStorefront(music);
    }
    const sf = getStorefront(music);
    const artistsStr = Array.isArray(cmd.artists) ? cmd.artists.join(' ') : (cmd.artists || '');
    const fullTerm = `${cmd.name || ''} ${artistsStr}`.trim();

    const searchCatalog = async (term) => {
      const resp = await music.api.music(`/v1/catalog/${sf}/search`, {
        term,
        types: 'songs',
        limit: 10
      });
      return resp?.data?.results?.songs?.data || resp?.results?.songs?.data || [];
    };

    let items = fullTerm ? await searchCatalog(fullTerm) : [];
    if ((!items || items.length === 0) && cmd.name) {
      items = await searchCatalog(String(cmd.name));
    }
    if (!items || items.length === 0) return null;

    const MIN_MATCH_SCORE = 35;
    const scored = items.map((it) => ({ item: it, score: scoreCandidate(it, cmd) }));
    scored.sort((a, b) => b.score - a.score);
    return {
      chosen: scored[0].score >= MIN_MATCH_SCORE ? scored[0].item : null,
      bestScore: scored[0].score,
      formattedResults: scored.map((s) => formatResult(s.item)),
      artistsStr
    };
  };

  const cachePrefetchPromise = (key, promise) => {
    if (prefetchCache.size >= 100 && !prefetchCache.has(key)) {
      const oldest = prefetchCache.keys().next().value;
      if (oldest !== undefined) prefetchCache.delete(oldest);
    }
    prefetchCache.set(key, promise);
  };

  const handlePrefetchSong = (cmd) => {
    if (!music || !music.isAuthorized || !cmd.songId || !cmd.name) return;
    const key = String(cmd.songId);
    if (prefetchCache.has(key)) return;
    const p = searchAndScoreSong(cmd).catch(() => null);
    cachePrefetchPromise(key, p);
  };

  const hardStopMediaElements = () => {
    try {
      document.querySelectorAll('audio, video').forEach((el) => {
        try { if (!el.paused) el.pause(); } catch {}
      });
    } catch {}
  };

  const hasPlayingMediaEl = () => {
    try {
      const els = document.querySelectorAll('audio, video');
      for (const el of els) {
        if (!el.paused && !el.ended && el.readyState >= 2) return true;
      }
    } catch {}
    return false;
  };

  const isActuallyPlaying = () => {
    try {
      return Number(music?.playbackState ?? 0) === 2 || hasPlayingMediaEl();
    } catch {
      return false;
    }
  };

  let lastHeartbeatPlaying = false;

  const abortIfStale = async (reqSeq) => {
    if (reqSeq === playReqSeq && !userPaused) return false;
    if (music) {
      try { await music.pause(); } catch {}
      if (userPaused) {
        try { await music.stop(); } catch {}
      }
    }
    if (userPaused) hardStopMediaElements();
    return true;
  };

  const setQueueWithRetry = async (songId, reqSeq) => {
    try {
      await music.setQueue({ song: String(songId), startPlaying: false });
    } catch (err) {
      const msg = String(err?.message || err || '');
      const isTransient = /unable to complete request|failed to fetch|network|timeout|aborted/i.test(msg);
      if (!isTransient || reqSeq !== playReqSeq || userPaused) throw err;
      await new Promise((r) => setTimeout(r, 600));
      if (reqSeq !== playReqSeq || userPaused) throw err;
      await music.setQueue({ song: String(songId), startPlaying: false });
    }
  };

  const handlePlaySong = async (cmd) => {
    const songId = cmd.songId != null ? String(cmd.songId) : null;
    if (!music) {
      post({ event: 'notFound', songId, reason: 'MusicKit not ready' });
      return;
    }
    if (!music.isAuthorized) {
      post({ event: 'notAuthorized', songId });
      return;
    }

    const reqSeq = ++playReqSeq;
    lastPlayError = null;
    applyCmdVolume(cmd);
    if (cmd.forceSearch && songId) {
      prefetchCache.delete(songId);
    }
    activeSongId = null;
    endedSentForSong = null;
    pendingSeekTime = null;
    userPaused = false;
    isLoadingSong = true;

    const schedulePlayWatchdog = (retryTrackId) => {
      for (const delayMs of [450, 1200]) {
        setTimeout(async () => {
          if (reqSeq !== playReqSeq || userPaused || !music) return;
          const st = Number(music.playbackState);
          if (st === 3 || st === 4 || st === 0) {
            try { await music.play(); } catch (e) { lastPlayError = String(e?.message || e); }
            await abortIfStale(reqSeq);
          }
        }, delayMs);
      }
      setTimeout(async () => {
        if (reqSeq !== playReqSeq || userPaused || !music || !retryTrackId) return;
        const st = Number(music.playbackState);
        const ct = Number(music.currentPlaybackTime || 0);
        if ((st === 0 || st === 3 || st === 4) && ct < 0.2) {
          isLoadingSong = true;
          try {
            await music.setQueue({ song: String(retryTrackId), startPlaying: false });
            if (await abortIfStale(reqSeq)) return;
            try { music.volume = savedVolume; } catch {}
            await music.play();
            if (await abortIfStale(reqSeq)) return;
          } catch (e) {
            lastPlayError = String(e?.message || e);
          } finally {
            if (reqSeq === playReqSeq) {
              isLoadingSong = false;
              if (pendingSeekTime !== null) {
                drainSeekQueue();
              }
            }
          }
        }
      }, 5500);
    };

    try {
      if (Number(music.playbackState) === 2) {
        try { await music.pause(); } catch {}
        if (reqSeq !== playReqSeq) return;
      }

      if (cmd.manualTrackId) {
        try {
          const trackId = String(cmd.manualTrackId);
          await setQueueWithRetry(trackId, reqSeq);
          if (await abortIfStale(reqSeq)) return;
          activeSongId = songId;
          try { music.volume = savedVolume; } catch {}
          await music.play();
          if (await abortIfStale(reqSeq)) return;
          schedulePlayWatchdog(trackId);
          const rawItem = music.nowPlayingItem;
          const item = (rawItem && String(rawItem.id || '') === trackId) ? rawItem : null;
          const itemArt = item?.attributes?.artwork?.url || '';
          const dur = item
            ? toDurationSec(music.currentPlaybackDuration, (item?.attributes?.durationInMillis || 0) / 1000, item?.playbackDuration, cmd.durationSec)
            : toDurationSec(cmd.durationSec);
          const loadedTitle = item?.attributes?.name || item?.title || cmd.name || '';
          const loadedArtist = item?.attributes?.artistName || item?.artistName || (cmd.artists || []).join(', ');
          const loadedAlbum = item?.attributes?.albumName || item?.albumName || cmd.album || '';
          syncMediaSessionMetadata({
            title: loadedTitle,
            artist: loadedArtist,
            album: loadedAlbum,
            artworkUrl: cmd.artworkUrl || (itemArt ? itemArt.replace('{w}', '100').replace('{h}', '100') : ''),
            artworkLargeUrl: cmd.artworkLargeUrl || (itemArt ? itemArt.replace('{w}', '600').replace('{h}', '600') : '')
          }, 'playing');
          post({
            event: 'loaded',
            songId,
            trackId,
            trackName: loadedTitle,
            artistName: loadedArtist,
            duration: dur,
            resumeTime: Number(cmd.resumeTime || 0)
          });
          fetchAndSendDirectLyrics(songId, trackId);
          return;
        } catch (manualErr) {
          if (cmd.isAutoCached) {
            if (songId) prefetchCache.delete(songId);
            activeSongId = null;
          } else {
            throw manualErr;
          }
        }
      }

      let result = null;
      if (songId && prefetchCache.has(songId)) {
        result = await prefetchCache.get(songId);
      }
      if (!result) {
        const p = searchAndScoreSong(cmd).catch(() => null);
        if (songId) cachePrefetchPromise(songId, p);
        result = await p;
      }
      if (reqSeq !== playReqSeq) return;

      if (result && Array.isArray(result.formattedResults) && result.formattedResults.length > 0) {
        post({
          event: 'searchResults',
          songId,
          chosenId: result.chosen ? String(result.chosen.id) : null,
          results: result.formattedResults
        });
      }

      if (!result || !result.chosen) {
        post({ event: 'notFound', songId, reason: 'No high-confidence match on Apple Music' });
        return;
      }

      const { chosen, artistsStr } = result;

      await setQueueWithRetry(String(chosen.id), reqSeq);
      if (await abortIfStale(reqSeq)) return;
      activeSongId = songId;
      try { music.volume = savedVolume; } catch {}
      await music.play();
      if (await abortIfStale(reqSeq)) return;
      schedulePlayWatchdog(String(chosen.id));

      const attr = chosen.attributes || {};
      const chosenArt = attr.artwork?.url || '';
      const chosenTitle = attr.name || cmd.name || '';
      const chosenArtist = attr.artistName || artistsStr;
      const chosenDur = toDurationSec((attr.durationInMillis || 0) / 1000, cmd.durationSec);
      syncMediaSessionMetadata({
        title: chosenTitle,
        artist: chosenArtist,
        album: attr.albumName || cmd.album || '',
        artworkUrl: chosenArt ? chosenArt.replace('{w}', '100').replace('{h}', '100') : (cmd.artworkUrl || ''),
        artworkLargeUrl: chosenArt ? chosenArt.replace('{w}', '600').replace('{h}', '600') : (cmd.artworkLargeUrl || '')
      }, 'playing');
      post({
        event: 'loaded',
        songId,
        trackId: String(chosen.id),
        trackName: chosenTitle,
        artistName: chosenArtist,
        duration: chosenDur,
        resumeTime: Number(cmd.resumeTime || 0)
      });
      fetchAndSendDirectLyrics(songId, String(chosen.id));
    } catch (err) {
      if (reqSeq === playReqSeq) {
        lastPlayError = String(err?.message || err || 'Unknown error');
        post({ event: 'notFound', songId, reason: lastPlayError });
      }
    } finally {
      if (reqSeq === playReqSeq) {
        isLoadingSong = false;
        if (pendingSeekTime !== null) {
          drainSeekQueue();
        }
      }
    }
  };

  const handleSearchCatalog = async (cmd) => {
    const term = String(cmd.term || '').trim();
    const reqId = cmd.reqId || null;
    if (!music) {
      post({ event: 'catalogSearchResult', reqId, term, results: [], songs: [], artists: [], albums: [], playlists: [], error: 'MusicKit not ready' });
      return;
    }
    if (!term) {
      post({ event: 'catalogSearchResult', reqId, term, storefront: getStorefront(music), results: [], songs: [], artists: [], albums: [], playlists: [] });
      return;
    }
    try {
      if (!accountStorefront && music.isAuthorized) {
        await refreshAccountStorefront(music);
      }
      const sf = getStorefront(music);
      const resp = await music.api.music(`/v1/catalog/${sf}/search`, {
        term,
        types: 'songs,artists,albums,playlists',
        limit: cmd.limit || 12
      });
      const resRoot = resp?.data?.results || resp?.results || {};
      const songs = (resRoot.songs?.data || []).map(formatResult);
      const artists = (resRoot.artists?.data || []).map(formatArtistResult);
      const albums = (resRoot.albums?.data || []).map(formatAlbumResult);
      const playlists = (resRoot.playlists?.data || []).map(formatPlaylistResult);
      post({
        event: 'catalogSearchResult',
        reqId,
        term,
        storefront: sf,
        results: songs,
        songs,
        artists,
        albums,
        playlists
      });
    } catch (err) {
      post({
        event: 'catalogSearchResult',
        reqId,
        term,
        storefront: getStorefront(music),
        results: [],
        songs: [],
        artists: [],
        albums: [],
        playlists: [],
        error: String(err?.message || err || 'Search failed')
      });
    }
  };

  const handleGetPlaylistDetail = async (cmd) => {
    const playlistId = String(cmd.playlistId || '').trim();
    const reqId = cmd.reqId || null;
    if (!music || !playlistId) {
      post({
        event: 'playlistDetailResult',
        reqId,
        playlistId,
        playlist: null,
        tracks: [],
        error: !music ? 'MusicKit not ready' : 'Missing playlistId'
      });
      return;
    }
    try {
      if (!accountStorefront && music.isAuthorized) {
        await refreshAccountStorefront(music);
      }
      const sf = getStorefront(music);
      let resp = null;
      try {
        resp = await music.api.music('/v1/catalog/' + sf + '/playlists/' + encodeURIComponent(playlistId), {
          include: 'tracks'
        });
      } catch {
        resp = await music.api.music('/v1/catalog/' + sf + '/playlists/' + encodeURIComponent(playlistId));
      }
      const plItem = resp?.data?.data?.[0] || resp?.data?.[0] || null;
      if (!plItem) {
        post({ event: 'playlistDetailResult', reqId, playlistId, playlist: null, tracks: [], error: 'Playlist not found' });
        return;
      }
      const playlist = formatPlaylistResult(plItem);
      let rawTracks = plItem?.relationships?.tracks?.data || [];
      let nextUrl = plItem?.relationships?.tracks?.next || '';
      if ((!Array.isArray(rawTracks) || rawTracks.length === 0) && !nextUrl) {
        try {
          const tResp = await music.api.music('/v1/catalog/' + sf + '/playlists/' + encodeURIComponent(playlistId) + '/tracks', { limit: 100 });
          rawTracks = tResp?.data?.data || tResp?.data || [];
          nextUrl = tResp?.data?.next || tResp?.next || '';
        } catch {}
      }
      let guard = 0;
      while (nextUrl && guard < 4) {
        guard++;
        try {
          const page = await music.api.music(nextUrl);
          const more = page?.data?.data || page?.data || [];
          if (Array.isArray(more) && more.length > 0) {
            rawTracks = rawTracks.concat(more);
          }
          nextUrl = page?.data?.next || page?.next || '';
        } catch {
          break;
        }
      }
      const tracks = (Array.isArray(rawTracks) ? rawTracks : [])
        .filter((it) => it && it.id && (!it.type || it.type === 'songs'))
        .map((it) => {
          const t = formatResult(it);
          return {
            ...t,
            artworkUrl: t.artworkUrl || playlist.artworkUrl,
            artworkLargeUrl: t.artworkLargeUrl || playlist.artworkLargeUrl
          };
        });
      post({ event: 'playlistDetailResult', reqId, playlistId, playlist, tracks });
    } catch (err) {
      post({
        event: 'playlistDetailResult',
        reqId,
        playlistId,
        playlist: null,
        tracks: [],
        error: String(err?.message || err || 'Failed to load playlist')
      });
    }
  };

  const handleGetAlbumDetail = async (cmd) => {
    const albumId = String(cmd.albumId || '').trim();
    const reqId = cmd.reqId || null;
    if (!music || !albumId) {
      post({
        event: 'albumDetailResult',
        reqId,
        albumId,
        album: null,
        tracks: [],
        error: !music ? 'MusicKit not ready' : 'Missing albumId'
      });
      return;
    }
    try {
      if (!accountStorefront && music.isAuthorized) {
        await refreshAccountStorefront(music);
      }
      const sf = getStorefront(music);
      let resp = null;
      try {
        resp = await music.api.music('/v1/catalog/' + sf + '/albums/' + encodeURIComponent(albumId), {
          include: 'artists,tracks'
        });
      } catch {
        resp = await music.api.music('/v1/catalog/' + sf + '/albums/' + encodeURIComponent(albumId));
      }
      const albumItem = resp?.data?.data?.[0] || resp?.data?.[0] || null;
      if (!albumItem) {
        post({ event: 'albumDetailResult', reqId, albumId, album: null, tracks: [], error: 'Album not found' });
        return;
      }
      const album = formatAlbumResult(albumItem);
      let rawTracks = albumItem?.relationships?.tracks?.data || [];
      let nextUrl = albumItem?.relationships?.tracks?.next || '';
      let guard = 0;
      while (nextUrl && guard < 5) {
        guard++;
        try {
          const page = await music.api.music(nextUrl);
          const more = page?.data?.data || page?.data || [];
          if (Array.isArray(more) && more.length > 0) {
            rawTracks = rawTracks.concat(more);
          }
          nextUrl = page?.data?.next || page?.next || '';
        } catch {
          break;
        }
      }
      const tracks = rawTracks
        .filter((it) => it && it.id && (!it.type || it.type === 'songs'))
        .map((it) => {
          const t = formatResult(it);
          return {
            ...t,
            albumId: album.id,
            artistId: t.artistId || album.artistId || '',
            albumName: t.albumName || album.name,
            artworkUrl: t.artworkUrl || album.artworkUrl,
            artworkLargeUrl: t.artworkLargeUrl || album.artworkLargeUrl
          };
        });
      post({ event: 'albumDetailResult', reqId, albumId, album, tracks });
    } catch (err) {
      post({
        event: 'albumDetailResult',
        reqId,
        albumId,
        album: null,
        tracks: [],
        error: String(err?.message || err || 'Failed to load album')
      });
    }
  };

  const handleGetArtistDetail = async (cmd) => {
    const artistId = String(cmd.artistId || '').trim();
    const reqId = cmd.reqId || null;
    if (!music || !artistId) {
      post({
        event: 'artistDetailResult',
        reqId,
        artistId,
        artist: null,
        topSongs: [],
        albums: [],
        error: !music ? 'MusicKit not ready' : 'Missing artistId'
      });
      return;
    }
    try {
      if (!accountStorefront && music.isAuthorized) {
        await refreshAccountStorefront(music);
      }
      const sf = getStorefront(music);
      const [artistRes, albumsRes] = await Promise.allSettled([
        music.api.music('/v1/catalog/' + sf + '/artists/' + encodeURIComponent(artistId), {
          views: 'top-songs'
        }),
        music.api.music('/v1/catalog/' + sf + '/artists/' + encodeURIComponent(artistId) + '/albums', {
          limit: 30
        })
      ]);
      let artistItem = null;
      if (artistRes.status === 'fulfilled') {
        artistItem = artistRes.value?.data?.data?.[0] || artistRes.value?.data?.[0] || null;
      }
      if (!artistItem) {
        try {
          const fallback = await music.api.music('/v1/catalog/' + sf + '/artists/' + encodeURIComponent(artistId));
          artistItem = fallback?.data?.data?.[0] || fallback?.data?.[0] || null;
        } catch {}
      }
      let topSongsRaw = artistItem?.views?.['top-songs']?.data || [];
      if (!Array.isArray(topSongsRaw) || topSongsRaw.length === 0) {
        try {
          const sRes = await music.api.music('/v1/catalog/' + sf + '/artists/' + encodeURIComponent(artistId) + '/songs', {
            limit: 25
          });
          topSongsRaw = sRes?.data?.data || sRes?.data || [];
        } catch {
          topSongsRaw = [];
        }
      }
      const albumsRawAll = albumsRes.status === 'fulfilled'
        ? (albumsRes.value?.data?.data || albumsRes.value?.data || [])
        : [];
      const seenAlbumIds = new Set();
      const albums = [];
      for (const it of (Array.isArray(albumsRawAll) ? albumsRawAll : [])) {
        if (!it || !it.id) continue;
        const aid = String(it.id);
        if (seenAlbumIds.has(aid)) continue;
        seenAlbumIds.add(aid);
        albums.push(formatAlbumResult(it));
      }
      post({
        event: 'artistDetailResult',
        reqId,
        artistId,
        artist: artistItem
          ? formatArtistResult(artistItem)
          : { id: artistId, name: cmd.artistName || '', genres: [], artworkUrl: '' },
        topSongs: (Array.isArray(topSongsRaw) ? topSongsRaw : []).map((it) => {
          const t = formatResult(it);
          return { ...t, artistId: t.artistId || artistId };
        }),
        albums
      });
    } catch (err) {
      post({
        event: 'artistDetailResult',
        reqId,
        artistId,
        artist: null,
        topSongs: [],
        albums: [],
        error: String(err?.message || err || 'Failed to load artist')
      });
    }
  };

  const handlePlayDirect = async (cmd) => {
    const trackId = cmd.trackId != null ? String(cmd.trackId) : '';
    if (!music) {
      post({ event: 'directError', reason: 'MusicKit not ready' });
      return;
    }
    if (!music.isAuthorized) {
      post({ event: 'directError', reason: 'notAuthorized' });
      return;
    }
    if (!trackId) {
      post({ event: 'directError', reason: 'Missing trackId' });
      return;
    }

    const reqSeq = ++playReqSeq;
    lastPlayError = null;
    applyCmdVolume(cmd);
    const targetSongId = 'am:' + trackId;
    activeSongId = null;
    endedSentForSong = null;
    pendingSeekTime = null;
    userPaused = false;
    isLoadingSong = true;

    const schedulePlayWatchdog = (retryTrackId) => {
      for (const delayMs of [450, 1200]) {
        setTimeout(async () => {
          if (reqSeq !== playReqSeq || userPaused || !music) return;
          const st = Number(music.playbackState);
          if (st === 3 || st === 4 || st === 0) {
            try { await music.play(); } catch (e) { lastPlayError = String(e?.message || e); }
            await abortIfStale(reqSeq);
          }
        }, delayMs);
      }
      setTimeout(async () => {
        if (reqSeq !== playReqSeq || userPaused || !music || !retryTrackId) return;
        const st = Number(music.playbackState);
        const ct = Number(music.currentPlaybackTime || 0);
        if ((st === 0 || st === 3 || st === 4) && ct < 0.2) {
          isLoadingSong = true;
          try {
            await music.setQueue({ song: String(retryTrackId), startPlaying: false });
            if (await abortIfStale(reqSeq)) return;
            try { music.volume = savedVolume; } catch {}
            await music.play();
            if (await abortIfStale(reqSeq)) return;
          } catch (e) {
            lastPlayError = String(e?.message || e);
          } finally {
            if (reqSeq === playReqSeq) {
              isLoadingSong = false;
              if (pendingSeekTime !== null) {
                drainSeekQueue();
              }
            }
          }
        }
      }, 5500);
    };

    try {
      if (Number(music.playbackState) === 2) {
        try { await music.pause(); } catch {}
        if (reqSeq !== playReqSeq) return;
      }

      await setQueueWithRetry(trackId, reqSeq);
      if (await abortIfStale(reqSeq)) return;
      activeSongId = targetSongId;
      try { music.volume = savedVolume; } catch {}
      await music.play();
      if (await abortIfStale(reqSeq)) return;
      schedulePlayWatchdog(trackId);
      const rawItem = music.nowPlayingItem;
      const item = (rawItem && String(rawItem.id || '') === trackId) ? rawItem : null;
      const itemArt = item?.attributes?.artwork?.url || '';
      const smallRaw = cmd.artworkUrl || itemArt || '';
      const largeRaw = cmd.artworkLargeUrl || itemArt || cmd.artworkUrl || '';
      const artworkUrl = smallRaw
        ? smallRaw.replace('{w}', '100').replace('{h}', '100')
        : '';
      const artworkLargeUrl = largeRaw
        ? largeRaw.replace('{w}', '600').replace('{h}', '600').replace(/\/100x100(bb)?\./i, '/600x600$1.')
        : '';
      const dur = item
        ? toDurationSec(music.currentPlaybackDuration, (item?.attributes?.durationInMillis || 0) / 1000, item?.playbackDuration, cmd.durationSec)
        : toDurationSec(cmd.durationSec);
      const loadedTitle = cmd.name || item?.attributes?.name || item?.title || '';
      const loadedArtist = cmd.artistName || item?.attributes?.artistName || item?.artistName || '';
      const loadedAlbum = cmd.albumName || item?.attributes?.albumName || item?.albumName || '';
      const relArtistId = item?.relationships?.artists?.data?.[0]?.id;
      const relAlbumId = item?.relationships?.albums?.data?.[0]?.id;
      syncMediaSessionMetadata({
        title: loadedTitle,
        artist: loadedArtist,
        album: loadedAlbum,
        artworkUrl,
        artworkLargeUrl
      }, 'playing');
      post({
        event: 'directLoaded',
        songId: targetSongId,
        trackId,
        trackName: loadedTitle,
        artistName: loadedArtist,
        albumName: loadedAlbum,
        artistId: cmd.artistId || (relArtistId ? String(relArtistId) : ''),
        albumId: cmd.albumId || (relAlbumId ? String(relAlbumId) : ''),
        duration: dur,
        artworkUrl,
        artworkLargeUrl,
        resumeTime: Number(cmd.resumeTime || 0)
      });
      fetchAndSendDirectLyrics(targetSongId, trackId);
    } catch (err) {
      if (reqSeq === playReqSeq) {
        lastPlayError = String(err?.message || err || 'Direct playback failed');
        post({ event: 'directError', reason: lastPlayError });
      }
    } finally {
      if (reqSeq === playReqSeq) {
        isLoadingSong = false;
        if (pendingSeekTime !== null) {
          drainSeekQueue();
        }
      }
    }
  };

  const handleMatchSong = async (cmd) => {
    const reqId = cmd.reqId || null;
    const songId = cmd.songId != null ? String(cmd.songId) : null;
    if (!music || !music.isAuthorized) {
      post({
        event: 'matchSongResult',
        reqId,
        songId,
        chosen: null,
        results: [],
        error: !music ? 'notReady' : 'notAuthorized'
      });
      return;
    }

    try {
      if (cmd.forceSearch && songId) {
        prefetchCache.delete(songId);
      }

      if (cmd.candidatesOnly) {
        let result = null;
        if (!cmd.forceSearch && songId && prefetchCache.has(songId)) {
          result = await prefetchCache.get(songId);
        }
        if (!result) {
          const p = searchAndScoreSong(cmd).catch(() => null);
          if (songId) cachePrefetchPromise(songId, p);
          result = await p;
        }
        post({
          event: 'matchSongResult',
          reqId,
          songId,
          candidatesOnly: true,
          chosen: result?.chosen ? formatResult(result.chosen) : null,
          results: result?.formattedResults || []
        });
        return;
      }

      if (cmd.manualTrackId) {
        const tid = String(cmd.manualTrackId);
        if (!accountStorefront) {
          await refreshAccountStorefront(music);
        }
        const sf = getStorefront(music);
        try {
          const resp = await music.api.music('/v1/catalog/' + sf + '/songs/' + encodeURIComponent(tid));
          const item = resp?.data?.data?.[0] || resp?.data?.[0] || null;
          if (item) {
            const formatted = formatResult(item);
            post({
              event: 'matchSongResult',
              reqId,
              songId,
              chosen: formatted,
              results: [formatted]
            });
            return;
          }
        } catch {}

        if (!cmd.isAutoCached) {
          const fallback = {
            id: tid,
            name: cmd.name || '',
            artistName: Array.isArray(cmd.artists) ? cmd.artists.join(' / ') : (cmd.artistName || ''),
            albumName: cmd.album || cmd.albumName || '',
            durationSec: Math.round(toDurationSec(cmd.durationSec)),
            artworkUrl: cmd.artworkUrl || '',
            artworkLargeUrl: cmd.artworkLargeUrl || cmd.artworkUrl || ''
          };
          post({
            event: 'matchSongResult',
            reqId,
            songId,
            chosen: fallback,
            results: [fallback]
          });
          return;
        }
        if (songId) prefetchCache.delete(songId);
      }

      let result = null;
      if (!cmd.forceSearch && songId && prefetchCache.has(songId)) {
        result = await prefetchCache.get(songId);
      }
      if (!result) {
        const p = searchAndScoreSong(cmd).catch(() => null);
        if (songId) cachePrefetchPromise(songId, p);
        result = await p;
      }

      post({
        event: 'matchSongResult',
        reqId,
        songId,
        chosen: result?.chosen ? formatResult(result.chosen) : null,
        results: result?.formattedResults || []
      });
    } catch (err) {
      post({
        event: 'matchSongResult',
        reqId,
        songId,
        chosen: null,
        results: [],
        error: String(err?.message || err || 'Match failed')
      });
    }
  };

  const handleLoveTrack = async (cmd) => {
    const trackId = cmd.trackId != null ? String(cmd.trackId) : '';
    const reqId = cmd.reqId || null;
    if (!music || !music.isAuthorized || !music.developerToken || !music.musicUserToken || !trackId) {
      post({ event: 'loveResult', reqId, trackId, ok: false, error: 'Not authorized' });
      return;
    }
    const headers = {
      'Authorization': 'Bearer ' + music.developerToken,
      'Music-User-Token': music.musicUserToken
    };
    const fetchWithFallback = async (path, init) => {
      let lastRes = null;
      let lastErrObj = null;
      for (const host of ['https://amp-api.music.apple.com', 'https://api.music.apple.com']) {
        try {
          const r = await fetch(host + path, init);
          if (r.ok) return r;
          lastRes = r;
        } catch (e) {
          lastErrObj = e;
        }
      }
      if (lastRes) return lastRes;
      throw lastErrObj || new Error('Request failed');
    };
    let libOk = false;
    let rateOk = false;
    let lastErr = '';
    try {
      const r1 = await fetchWithFallback('/v1/me/library?ids[songs]=' + encodeURIComponent(trackId), {
        method: 'POST',
        headers
      });
      libOk = r1.ok;
      if (!r1.ok) lastErr += 'library:' + r1.status + ' ';
    } catch (e) {
      lastErr += 'library:' + String(e?.message || e) + ' ';
    }
    try {
      const r2 = await fetchWithFallback('/v1/me/ratings/songs/' + encodeURIComponent(trackId), {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'rating', attributes: { value: 1 } })
      });
      rateOk = r2.ok;
      if (!r2.ok) lastErr += 'rating:' + r2.status;
    } catch (e) {
      lastErr += 'rating:' + String(e?.message || e);
    }
    post({ event: 'loveResult', reqId, trackId, ok: libOk || rateOk, error: lastErr.trim() || null });
  };

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener('message', async (ev) => {
      let cmd = ev?.data;
      if (typeof cmd === 'string') {
        try { cmd = JSON.parse(cmd); } catch { return; }
      }
      if (!cmd || typeof cmd !== 'object') return;

      switch (cmd.action) {
        case 'getStatus':
          sendStatus();
          break;
        case 'playSong':
          await handlePlaySong(cmd);
          break;
        case 'matchSong':
          await handleMatchSong(cmd);
          break;
        case 'prefetchSong':
          handlePrefetchSong(cmd);
          break;
        case 'searchCatalog':
          await handleSearchCatalog(cmd);
          break;
        case 'getAlbumDetail':
          await handleGetAlbumDetail(cmd);
          break;
        case 'getArtistDetail':
          await handleGetArtistDetail(cmd);
          break;
        case 'getPlaylistDetail':
          await handleGetPlaylistDetail(cmd);
          break;
        case 'playDirect':
          await handlePlayDirect(cmd);
          break;
        case 'loveTrack':
          await handleLoveTrack(cmd);
          break;
        case 'play':
          applyCmdVolume(cmd);
          userPaused = false;
          endedSentForSong = null;
          if (music) {
            const stPlay = Number(music.playbackState);
            const needsRequeue = cmd.trackId && (!activeSongId || !music.nowPlayingItem || String(music.nowPlayingItem.id || '') !== String(cmd.trackId) || stPlay === 0 || stPlay === 4 || stPlay === 5 || stPlay === 10);
            if (needsRequeue) {
              if (cmd.isGreySong && cmd.songId) {
                await handlePlaySong({ ...cmd, manualTrackId: String(cmd.trackId) });
              } else {
                await handlePlayDirect(cmd);
              }
              const resumeSec = Number(cmd.resumeTime || 0);
              const durPlay = toDurationSec(music.currentPlaybackDuration, cmd.durationSec);
              if (!userPaused && activeSongId && Number.isFinite(resumeSec) && resumeSec > 1 && (!durPlay || resumeSec < durPlay - 1.5)) {
                pendingSeekTime = resumeSec;
                if (!isSeeking && !isLoadingSong) {
                  await drainSeekQueue();
                }
              }
            } else {
              try { await music.play(); } catch {}
              if (userPaused) {
                try { await music.pause(); } catch {}
              }
            }
          }
          break;
        case 'pause':
          playReqSeq++;
          isLoadingSong = false;
          userPaused = true;
          pendingSeekTime = null;
          if (music) {
            try { await music.pause(); } catch {}
            if (cmd.clearTrack) {
              try { await music.stop(); } catch {}
            }
          }
          if (cmd.clearTrack) {
            hardStopMediaElements();
            lastHeartbeatPlaying = false;
            activeSongId = null;
            endedSentForSong = null;
            syncMediaSessionMetadata(null, 'none');
            post({ event: 'stopped' });
          } else if (currentMediaMeta) {
            syncMediaSessionMetadata(currentMediaMeta, 'paused');
          }
          break;
        case 'stop':
          playReqSeq++;
          isLoadingSong = false;
          userPaused = true;
          pendingSeekTime = null;
          activeSongId = null;
          endedSentForSong = null;
          if (music) {
            try { await music.pause(); } catch {}
            try { await music.stop(); } catch {}
          }
          hardStopMediaElements();
          lastHeartbeatPlaying = false;
          syncMediaSessionMetadata(null, 'none');
          post({ event: 'stopped' });
          break;
        case 'seek':
          if (music && typeof cmd.time === 'number' && Number.isFinite(cmd.time)) {
            endedSentForSong = null;
            const dur = toDurationSec(
              music.currentPlaybackDuration,
              (music.nowPlayingItem?.attributes?.durationInMillis || 0) / 1000,
              music.nowPlayingItem?.playbackDuration
            );
            let target = Math.max(0, cmd.time);
            if (dur > 1) {
              target = Math.min(target, dur - 0.5);
            }
            pendingSeekTime = target;
            if (!isLoadingSong && !isSeeking) {
              await drainSeekQueue();
            }
          }
          break;
        case 'volume':
          if (typeof cmd.volume === 'number') {
            savedVolume = Math.max(0, Math.min(1, cmd.volume));
            if (music) {
              try { music.volume = savedVolume; } catch {}
            }
          }
          break;
      }
    });
  }

  const pollTimer = setInterval(() => {
    try {
      if (window.MusicKit && typeof window.MusicKit.getInstance === 'function') {
        const inst = window.MusicKit.getInstance();
        if (inst) {
          music = inst;
          clearInterval(pollTimer);
          attachListeners(music);
          installMediaSessionHandlers();
          sendStatus();
          if (music.isAuthorized) {
            refreshAccountStorefront(music);
          } else {
            updateDebugSnapshot();
          }
        }
      }
    } catch {}
  }, 500);

  setInterval(() => {
    try {
      const playing = isActuallyPlaying();
      if (playing && userPaused) {
        try { music?.pause(); } catch {}
        if (!activeSongId) {
          try { music?.stop(); } catch {}
        }
        hardStopMediaElements();
      }
      if (playing || lastHeartbeatPlaying) {
        lastHeartbeatPlaying = playing;
        const item = music?.nowPlayingItem;
        post({
          event: 'heartbeat',
          playing,
          playbackState: Number(music?.playbackState ?? 0),
          activeSongId,
          nowPlayingId: item ? String(item.id || '') : null,
          currentTime: Number(music?.currentPlaybackTime || 0)
        });
      }
    } catch {}
  }, 700);
})();
""";
}
