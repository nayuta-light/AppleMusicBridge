(() => {
    const BRIDGE_HTTP = "http://127.0.0.1:19688";
    const BRIDGE_WS = "ws://127.0.0.1:19688/ws";
    const PLUGIN_VERSION = "1.0.6";
    const DEFAULT_BRIDGE_EXE = "C:\\betterncm\\AppleMusicBridge\\AppleMusicBridge.exe";
    const REPO_URL = "https://github.com/nayuta-light/AppleMusicBridge";
    const ISSUES_URL = `${REPO_URL}/issues`;

    const toWinPath = (p) => String(p || "").replace(/\//g, "\\").replace(/\\+$/, "");

    const openExternalUrl = (url) => {
        try {
            if (typeof betterncm !== "undefined" && betterncm?.ncm?.openUrl) {
                betterncm.ncm.openUrl(url);
                return;
            }
        } catch {}
        try {
            if (typeof betterncm !== "undefined" && betterncm?.app?.exec) {
                betterncm.app.exec(url, false, true);
                return;
            }
        } catch {}
        try {
            window.open(url, "_blank");
        } catch {}
    };

    const resolveBridgePaths = async () => {
        let dataDir = "C:\\betterncm";
        try {
            if (typeof betterncm !== "undefined" && betterncm?.app?.getDataPath) {
                const dp = await betterncm.app.getDataPath();
                if (dp) dataDir = toWinPath(dp);
            }
        } catch {}

        let pluginDir = "";
        try {
            const rawDir = plugin?.pluginPath || window.loadedPlugins?.AppleMusicBridge?.pluginPath || "";
            if (rawDir) {
                const normDir = toWinPath(rawDir);
                pluginDir = normDir.startsWith(".\\")
                    ? `${dataDir}\\${normDir.slice(2)}`
                    : normDir;
            }
        } catch {}

        const targetDir = `${dataDir}\\AppleMusicBridge`;
        const targetExe = `${targetDir}\\AppleMusicBridge.exe`;
        let targetExists = false;
        try {
            if (typeof betterncm !== "undefined" && betterncm?.fs?.exists) {
                targetExists = Boolean(
                    await betterncm.fs.exists(targetExe) ||
                    await betterncm.fs.exists("./AppleMusicBridge/AppleMusicBridge.exe")
                );
            }
        } catch {}

        const bundleCandidates = [];
        if (pluginDir) {
            bundleCandidates.push({
                check: `${pluginDir}\\bridge\\AppleMusicBridge.exe`,
                dir: `${pluginDir}\\bridge`
            });
        }
        bundleCandidates.push({
            check: "./plugins_runtime/AppleMusicBridge/bridge/AppleMusicBridge.exe",
            dir: `${dataDir}\\plugins_runtime\\AppleMusicBridge\\bridge`
        });

        let bundleBridgeDir = "";
        for (const cand of bundleCandidates) {
            try {
                if (typeof betterncm !== "undefined" && betterncm?.fs?.exists) {
                    if (await betterncm.fs.exists(cand.check)) {
                        bundleBridgeDir = cand.dir;
                        break;
                    }
                }
            } catch {}
        }

        return { targetDir, targetExe, targetExists, bundleBridgeDir };
    };
    const STORAGE_ENABLED = "amBridge.enabled";
    const STORAGE_MANUAL_MAP = "amBridge.manualMap";
    const STORAGE_FAVORITES = "amBridge.favorites";
    const STORAGE_AUTO_CACHE = "amBridge.autoCache";
    const STORAGE_MIX_SHUFFLE = "amBridge.mixShuffle";
    const STORAGE_MIX_PROB = "amBridge.mixProb";
    const STORAGE_MIX_ONLY_RANDOM = "amBridge.mixOnlyRandom";
    const STORAGE_MIX_COOLDOWN = "amBridge.mixCooldown";
    const STORAGE_VOLUME_SCALE = "amBridge.volumeScale";
    const STORAGE_SYNCED_BRIDGE_VER = "amBridge.syncedBridgeVersion";

    let amShuffleBag = [];
    let lastMixedAmId = null;
    let expectingNextUntil = 0;
    let skipNextMixRoll = false;
    let lastNormalLoadedId = null;
    let ncmSongsSinceLastAm = 999;
    let cachedLikedMixedOrder = [];
    let likedPlaylistBaseCount = 0;

    let ws = null;
    let wsConnected = false;
    let bridgeStatus = { ready: false, authorized: false, storefront: "us" };
    let launching = false;
    let launchAttemptedAt = 0;
    let autoUpgradeRestartAttempted = false;

    let amActive = false;
    let amPlaying = false;
    let directAmActive = false;
    let directTrack = null;
    let directPlaylist = [];
    let directPlayContext = "list";
    let amUpNextQueue = [];
    let savedPreUpNextContext = null;
    let inResumeFromUpNext = false;
    let directPlaying = false;
    let directCurrentTime = 0;
    let directDuration = 0;
    let directDraggingSeek = false;
    let lastKnownAudioId = null;
    let savedRealAudioPlayer = null;
    let directLyricsState = { trackId: null, lines: [], source: "" };
    let savedNativeLyricsPayload = null;
    let directLrclibRequestedFor = null;
    let lastSyncedSingleTrackId = null;
    let nativeSyncTimer = null;
    const domSnapshots = new Map();

    let searchReqSeq = 0;
    let activeSearchReqId = 0;
    let lastSearchTerm = "";
    let catalogSearchResults = [];
    let catalogSearchArtists = [];
    let catalogSearchAlbums = [];
    let catalogSearchPlaylists = [];
    let catalogSearching = false;
    let catalogSearchError = null;
    let searchDebounceTimer = null;
    let searchCardTab = "songs";
    let searchDetailStack = [];
    const artistDetailCache = new Map();
    const albumDetailCache = new Map();
    const playlistDetailCache = new Map();
    let searchCardCollapsed = false;

    let currentAudioId = ["", ""];
    let activeNcmSongId = null;
    let activeSongMeta = null;
    let activeDurationSec = 0;
    let lastDuration = 0;
    let lastCurrentTime = 0;
    let playStartTime = 0;
    let playedTime = 0;
    let fallbackLoadArgs = null;
    let savedVolume = 0.8;
    let inAmCall = false;
    let fallbackPrev = null;

    let currentTrackInfo = null;
    let currentSearchResults = [];
    let chosenTrackId = null;
    let standaloneGreyContext = null;
    let standaloneMatchReqSeq = 0;
    let activeStandaloneMatchReqId = 0;
    let candidateLookupReqId = 0;
    let candidateLookupLoading = false;
    const pendingStandaloneMatches = new Map();
    let cachedLikedRowProto = null;
    let cachedLikedColOffsets = null;
    let configListeners = new Set();
    let pendingSeekTarget = null;
    let pendingSeekUntil = 0;
    let seekDebounceTimer = null;
    let latestQueuedSeek = null;

    let clockBaseTime = 0;
    let clockBasePerf = 0;
    let lastReturnedClockTime = 0;

    const resetSeekState = () => {
        pendingSeekTarget = null;
        pendingSeekUntil = 0;
        latestQueuedSeek = null;
        if (seekDebounceTimer) {
            clearTimeout(seekDebounceTimer);
            seekDebounceTimer = null;
        }
    };

    const getInterpolatedAmTime = () => {
        if (!amActive && !directAmActive) return 0;
        const playing = directAmActive ? directPlaying : amPlaying;
        const dur = directAmActive ? directDuration : (lastDuration || activeDurationSec || 0);
        if (!playing || directDraggingSeek || clockBasePerf <= 0) {
            return clockBaseTime;
        }
        const elapsed = Math.max(0, Math.min(1.5, (performance.now() - clockBasePerf) / 1000));
        const est = Math.max(lastReturnedClockTime, clockBaseTime + elapsed);
        lastReturnedClockTime = dur > 0 ? Math.min(dur, est) : est;
        return lastReturnedClockTime;
    };

    const updateAmClock = (sec, hardSnap = false) => {
        const t = Math.max(0, Number(sec) || 0);
        if (hardSnap || clockBasePerf <= 0) {
            clockBaseTime = t;
            clockBasePerf = performance.now();
            lastReturnedClockTime = t;
            return;
        }
        const est = getInterpolatedAmTime();
        if (Math.abs(t - est) > 0.35) {
            clockBaseTime = t;
            clockBasePerf = performance.now();
            lastReturnedClockTime = t;
        } else {
            clockBaseTime = Math.max(lastReturnedClockTime, t);
            clockBasePerf = performance.now();
        }
    };

    const pauseAmClock = () => {
        clockBaseTime = getInterpolatedAmTime();
        clockBasePerf = 0;
    };

    const resumeAmClock = () => {
        clockBasePerf = performance.now();
    };

    const queueAmSeek = (rawTarget, durHint) => {
        const dur = Number(durHint || (directAmActive ? directDuration : lastDuration) || 0);
        const maxT = dur > 1 ? dur - 0.5 : rawTarget;
        const target = Math.max(0, Math.min(Number.isFinite(rawTarget) ? rawTarget : 0, maxT));
        if (directAmActive) {
            directCurrentTime = target;
        } else {
            lastCurrentTime = target;
        }
        updateAmClock(target, true);
        if (amActive || directAmActive) {
            tickDesktopLyricLine(true);
        }
        pendingSeekTarget = target;
        pendingSeekUntil = Date.now() + 2500;
        latestQueuedSeek = target;
        if (seekDebounceTimer) {
            clearTimeout(seekDebounceTimer);
        }
        seekDebounceTimer = setTimeout(() => {
            seekDebounceTimer = null;
            if ((amActive || directAmActive) && latestQueuedSeek !== null) {
                sendCmd({ action: "seek", time: latestQueuedSeek });
            }
        }, 90);
        return target;
    };

    let suppressProxyPause = false;
    let lastUserDblClickNcmAt = 0;
    let userExplicitlyPausedNcm = false;
    let inSelfSyntheticClick = false;
    let bridgePossiblyPlaying = false;

    let desiredAudioOwner = "none";
    let audioOwnerChangedAt = 0;
    let audioOwnerReason = "";
    let nativeCppPlaying = false;
    let inSelfEmit = false;
    let lastAmHeartbeat = { playing: false, playbackState: 0, activeSongId: null, nowPlayingId: null, ts: 0 };
    let lastArbiterStopAmAt = 0;
    let lastArbiterWarnAt = 0;
    const trackedRealAudioEls = new Set();

    const setAudioOwner = (owner, reason = "") => {
        desiredAudioOwner = owner;
        audioOwnerChangedAt = Date.now();
        audioOwnerReason = reason;
    };

    const getAllRealNativeAudioElements = () => {
        const out = new Set();
        try {
            const lfp = window.loadedPlugins?.LibFrontendPlay;
            for (const el of [savedRealAudioPlayer, lfp?.currentAudioPlayer, lfp?.previousAudioPlayer]) {
                if (el && !el.__isAmProxy && typeof el.pause === "function") out.add(el);
            }
            for (const el of trackedRealAudioEls) {
                if (el && !el.__isAmProxy && typeof el.pause === "function") out.add(el);
            }
            document.querySelectorAll("audio").forEach((el) => {
                if (el && !el.__isAmProxy && typeof el.pause === "function") out.add(el);
            });
        } catch {}
        return Array.from(out);
    };

    const getPlayingNativeAudioElements = () =>
        getAllRealNativeAudioElements().filter((el) => {
            try { return !el.paused && !el.ended; } catch { return false; }
        });

    const trackRealAudioElement = (el) => {
        if (!el || el.__isAmProxy || typeof el.pause !== "function") return;
        trackedRealAudioEls.add(el);
        if (trackedRealAudioEls.size > 10) {
            for (const old of Array.from(trackedRealAudioEls)) {
                if (trackedRealAudioEls.size <= 10) break;
                if (old === el) continue;
                try {
                    if (old.paused || old.ended) trackedRealAudioEls.delete(old);
                } catch {
                    trackedRealAudioEls.delete(old);
                }
            }
            while (trackedRealAudioEls.size > 10) {
                const first = trackedRealAudioEls.values().next().value;
                if (!first || first === el) break;
                trackedRealAudioEls.delete(first);
            }
        }
        if (!el.__amPlayWatched && typeof el.addEventListener === "function") {
            el.__amPlayWatched = true;
            try {
                el.addEventListener("play", () => {
                    runDualPlaybackArbiter("realAudioPlay");
                });
            } catch {}
        }
    };

    const runDualPlaybackArbiter = (trigger = "timer") => {
        try {
            const now = Date.now();
            const amActuallyPlaying = wsConnected && lastAmHeartbeat.playing && (now - lastAmHeartbeat.ts < 3000);
            const playingNcmEls = getPlayingNativeAudioElements();
            const lfp = window.loadedPlugins?.LibFrontendPlay;
            const ncmActuallyPlaying = playingNcmEls.length > 0 || (nativeCppPlaying && (!lfp || lfp.temporaryDisabled));
            const amModeActive = directAmActive || amActive;
            const amModePlaying = directAmActive ? directPlaying : (amActive ? amPlaying : false);

            // Rule A: Both ends playing simultaneously
            if (amActuallyPlaying && ncmActuallyPlaying) {
                const winner = (amModeActive && (desiredAudioOwner === "am" || (desiredAudioOwner !== "ncm" && amModePlaying)))
                    ? "am"
                    : "ncm";
                if (now - lastArbiterWarnAt > 1500) {
                    lastArbiterWarnAt = now;
                    console.warn("[AppleMusicBridge] Dual playback detected", {
                        trigger,
                        winner,
                        desiredAudioOwner,
                        audioOwnerReason,
                        directAmActive,
                        amActive,
                        ncmAudioCount: playingNcmEls.length,
                        amTrack: lastAmHeartbeat.nowPlayingId
                    });
                }
                if (winner === "am") {
                    pauseAllNativeAudio(true);
                } else {
                    if (now - lastArbiterStopAmAt > 700) {
                        lastArbiterStopAmAt = now;
                        lastAmHeartbeat.playing = false;
                        sendCmd({ action: "stop" });
                    }
                    if (lfp?.currentAudioPlayer && !lfp.currentAudioPlayer.__isAmProxy) {
                        const wantVol = Number(lfp.volume || savedVolume || 0.8);
                        if (lfp.currentAudioPlayer.volume === 0 && wantVol > 0) {
                            lfp.currentAudioPlayer.volume = wantVol;
                        }
                    }
                }
                return;
            }

            // Rule B: Native NetEase playing while AM owns playback
            if (ncmActuallyPlaying && amModeActive && desiredAudioOwner === "am") {
                pauseAllNativeAudio(true);
                return;
            }

            // Rule C: AM playing when AM should NOT be playing
            if (amActuallyPlaying && !amModeActive && (now - audioOwnerChangedAt > 350)) {
                if (now - lastArbiterStopAmAt > 800) {
                    lastArbiterStopAmAt = now;
                    lastAmHeartbeat.playing = false;
                    sendCmd({ action: "stop" });
                    console.warn("[AppleMusicBridge] Stopped rogue AM playback", {
                        trigger,
                        desiredAudioOwner,
                        audioOwnerReason
                    });
                }
            } else if (amActuallyPlaying && amModeActive && !amModePlaying &&
                (now - audioOwnerChangedAt > 900) && (now - lastArbiterStopAmAt > 800)) {
                lastArbiterStopAmAt = now;
                sendCmd({ action: "pause" });
                console.warn("[AppleMusicBridge] Enforced pause on AM bridge", { trigger });
            }
        } catch {}
    };

    const clickNativeControl = (selector) => {
        const btn = document.querySelector(selector);
        if (!btn) return false;
        inSelfSyntheticClick = true;
        try {
            btn.click();
            return true;
        } finally {
            inSelfSyntheticClick = false;
        }
    };

    const markExpectNativeAutoplay = () => {
        lastUserDblClickNcmAt = Date.now();
        userExplicitlyPausedNcm = false;
        try {
            const lfp = window.loadedPlugins?.LibFrontendPlay;
            if (lfp?.currentAudioContext?.state === "suspended") {
                lfp.currentAudioContext.resume().catch(() => {});
            }
        } catch {}
    };

    const buildPlayActionCmd = () => {
        const effVol = getEffectiveAmVolume();
        if (directAmActive && directTrack && directTrack.id) {
            return {
                action: "play",
                trackId: directTrack.id,
                name: directTrack.name,
                artistName: directTrack.artistName,
                albumName: directTrack.albumName,
                artistId: directTrack.artistId || "",
                albumId: directTrack.albumId || "",
                durationSec: directTrack.durationSec,
                artworkUrl: directTrack.artworkUrl,
                artworkLargeUrl: directTrack.artworkLargeUrl,
                resumeTime: getInterpolatedAmTime() || directCurrentTime || 0,
                volume: effVol
            };
        }
        if (amActive && activeNcmSongId && currentTrackInfo?.trackId) {
            return {
                action: "play",
                isGreySong: true,
                songId: String(activeNcmSongId),
                trackId: String(currentTrackInfo.trackId),
                name: activeSongMeta?.name || currentTrackInfo.trackName || "",
                artists: activeSongMeta?.artists || (currentTrackInfo.artistName ? [currentTrackInfo.artistName] : []),
                durationSec: lastDuration || activeDurationSec || 0,
                resumeTime: getInterpolatedAmTime() || lastCurrentTime || 0,
                volume: effVol
            };
        }
        return { action: "play", volume: effVol };
    };

    const amProxyPlayer = {
        __isAmProxy: true,
        preload: "auto",
        get src() {
            return "";
        },
        set src(v) {},
        get currentTime() {
            return getInterpolatedAmTime();
        },
        set currentTime(v) {
            if (!directAmActive && !amActive) return;
            queueAmSeek(Number(v || 0));
        },
        get duration() {
            return NaN;
        },
        get paused() {
            return directAmActive ? !directPlaying : !amPlaying;
        },
        get volume() {
            return savedVolume;
        },
        set volume(v) {},
        get buffered() {
            return {
                length: 0,
                start: () => 0,
                end: () => 0
            };
        },
        play() {
            if (!directAmActive && !amActive) return Promise.resolve();
            if (directAmActive) directPlaying = true;
            else if (amActive) amPlaying = true;
            resumeAmClock();
            sendCmd(buildPlayActionCmd());
            return Promise.resolve();
        },
        pause() {
            if (suppressProxyPause || (!directAmActive && !amActive)) return;
            if (directAmActive) directPlaying = false;
            else if (amActive) amPlaying = false;
            pauseAmClock();
            sendCmd({ action: "pause" });
        },
        load() {},
        remove() {},
        dispatchEvent() { return true; },
        addEventListener() {},
        removeEventListener() {}
    };

    const installAmProxyPlayer = () => {
        try {
            const lfp = window.loadedPlugins?.LibFrontendPlay;
            if (!lfp) return;
            if (lfp.currentAudioPlayer && lfp.currentAudioPlayer !== amProxyPlayer && !lfp.currentAudioPlayer.__isAmProxy) {
                savedRealAudioPlayer = lfp.currentAudioPlayer;
            }
            if (lfp.currentAudioPlayer !== amProxyPlayer) {
                lfp.currentAudioPlayer = amProxyPlayer;
            }
        } catch {}
    };

    const pauseAllNativeAudio = (includeNativeChannel = true) => {
        suppressProxyPause = true;
        try {
            const lfp = window.loadedPlugins?.LibFrontendPlay;
            for (const el of getAllRealNativeAudioElements()) {
                try { el.pause(); } catch {}
            }
            if (lfp?.previousAudioPlayer && !lfp.previousAudioPlayer.__isAmProxy) {
                try { lfp.previousAudioPlayer.remove?.(); } catch {}
                try { lfp.previousAudioPlayer = null; } catch {}
            }
            if (includeNativeChannel) {
                nativeCppPlaying = false;
                callNativePlayer("audioplayer.pause", ["", ""]);
            }
        } catch {} finally {
            suppressProxyPause = false;
        }
    };

    const enforceNoNativeAudioLeak = () => {
        if (!directAmActive && !amActive) return;
        try {
            const lfp = window.loadedPlugins?.LibFrontendPlay;
            for (const el of getAllRealNativeAudioElements()) {
                try {
                    if (!el.paused) el.pause();
                } catch {}
            }
            if (lfp?.previousAudioPlayer && !lfp.previousAudioPlayer.__isAmProxy) {
                try { lfp.previousAudioPlayer.pause?.(); } catch {}
                try { lfp.previousAudioPlayer.remove?.(); } catch {}
                try { lfp.previousAudioPlayer = null; } catch {}
            }
        } catch {}
    };

    const restoreRealAudioPlayer = (clearForNativeSwitch = false) => {
        try {
            const lfp = window.loadedPlugins?.LibFrontendPlay;
            if (!lfp) return;
            if (lfp.previousAudioPlayer && lfp.previousAudioPlayer.__isAmProxy) {
                lfp.previousAudioPlayer = null;
            }
            if (lfp.currentAudioPlayer === amProxyPlayer) {
                if (clearForNativeSwitch && savedRealAudioPlayer && !savedRealAudioPlayer.__isAmProxy) {
                    const dur = Number(savedRealAudioPlayer.duration || 0);
                    const cur = Number(savedRealAudioPlayer.currentTime || 0);
                    const nearEnd = savedRealAudioPlayer.ended || (Number.isFinite(dur) && dur > 0 && dur - cur < 15);
                    if (nearEnd) {
                        try { savedRealAudioPlayer.pause(); } catch {}
                        lfp.currentAudioPlayer = null;
                        return;
                    }
                }
                lfp.currentAudioPlayer = savedRealAudioPlayer || null;
            }
        } catch {}
    };

    let inAmDesktopCall = false;
    const DESKTOP_LOCKED_METHODS = new Set([
        "player.setLyrics",
        "player.setLRC",
        "player.setLRCEmpty",
        "player.setKRC",
        "player.setInfo",
        "player.setCover",
        "player.setCoverDefault",
        "player.setTotalTime",
        "player.setCurrentPlay",
        "player.setMiniPlayerState",
        "player.setLikeMark",
        "player.setOffset",
        "app.setThumbnail",
        "winhelper.setWindowTitle",
        "trayicon.setToolTip"
    ]);

    const callNativePlayer = (method, args = []) => {
        try {
            const fn = rawChannelCall || fallbackPrev || (typeof channel !== "undefined" ? channel?.call : null);
            if (!fn || typeof channel === "undefined" || !channel) return;
            inAmDesktopCall = true;
            inAmCall = true;
            try {
                fn.call(channel, method, () => {}, args);
            } finally {
                inAmCall = false;
                inAmDesktopCall = false;
            }
        } catch {}
    };

    let lastSeenNativePlayId = "";
    let pausedNcmPlayIdAtDirectStart = "";
    let directStartedAt = 0;
    const extractSongIdPart = (id) => String(id || "").split(/[_-]/)[0];

    let activeDesktopTrackKey = null;
    let activeDesktopCoverUrl = "";
    let lastDesktopLyricSig = "";
    let desktopLyricTimer = null;
    let amGreyLyricsState = { songId: null, lines: [], source: "" };

    const toProxyCoverUrl = (rawUrl) => {
        if (!rawUrl) return "";
        const s = String(rawUrl);
        if (s.startsWith(BRIDGE_HTTP)) return s;
        return `${BRIDGE_HTTP}/cover.png?url=${encodeURIComponent(s)}`;
    };

    const buildThumbPayload = (fullTitle, trackKey, coverUrl, isPlaying) => ({
        tooltip: fullTitle || "网易云音乐",
        albumCoverId: trackKey || "",
        albumCoverUrl: coverUrl || "",
        defaultCover: "orpheus://orpheus/style/res/default/default_disc.png",
        btnLeft: { id: 300, tooltip: "上一首", url: "orpheus://orpheus/style/res/thumb/prev.ico" },
        btnMiddle: isPlaying
            ? { id: 302, tooltip: "暂停", url: "orpheus://orpheus/style/res/thumb/pause.ico" }
            : { id: 301, tooltip: "播放", url: "orpheus://orpheus/style/res/thumb/play.ico" },
        btnRight: { id: 303, tooltip: "下一首", url: "orpheus://orpheus/style/res/thumb/next.ico" }
    });

    const syncDesktopLyricsMeta = (track, durationSec, isPlaying, loved) => {
        if (!track || !track.id) return;
        const trackKey = `am_${track.id}`;
        const baseId = String(currentAudioId[0] || "");
        const playId = baseId.includes("-") ? baseId.split("-")[0] : (baseId || trackKey);
        const durMs = Math.max(1000, Math.round(Number(durationSec || track.durationSec || 0) * 1000));
        const rawArt = track.artworkLargeUrl || track.artworkUrl || "";
        const proxyArt = toProxyCoverUrl(rawArt);
        const songName = track.name || track.trackName || "";
        const artist = track.artistName || "Apple Music";
        const fullTitle = songName ? `${songName} - ${artist}` : "网易云音乐";

        try {
            if (document.title !== fullTitle) document.title = fullTitle;
        } catch {}

        callNativePlayer("player.setMiniPlayerState", [{ playstate: isPlaying ? 0 : 1 }]);
        callNativePlayer("player.setTotalTime", [durMs]);
        callNativePlayer("player.setLikeMark", [loved ? 1 : 0]);
        if (activeDesktopTrackKey !== trackKey || (proxyArt && activeDesktopCoverUrl !== proxyArt)) {
            activeDesktopTrackKey = trackKey;
            activeDesktopCoverUrl = proxyArt;
            lastDesktopLyricSig = "";
            callNativePlayer("winhelper.setWindowTitle", [fullTitle]);
            callNativePlayer("trayicon.setToolTip", [fullTitle]);
            callNativePlayer("player.setInfo", [{
                playId,
                songName,
                albumName: track.albumName || "",
                artistName: artist,
                albumId: trackKey,
                url: proxyArt,
                songType: "normal"
            }]);
            callNativePlayer("player.setCurrentPlay", [playId]);
            if (proxyArt) {
                callNativePlayer("player.setCover", [proxyArt, "album"]);
            }
            callNativePlayer("app.setThumbnail", [buildThumbPayload(fullTitle, trackKey, proxyArt, isPlaying)]);
        }
    };

    const syncDesktopLyricsPlayState = (isPlaying) => {
        callNativePlayer("player.setMiniPlayerState", [{ playstate: isPlaying ? 0 : 1 }]);
        if (directAmActive && directTrack) {
            const songName = directTrack.name || directTrack.trackName || "";
            const artist = directTrack.artistName || "Apple Music";
            const fullTitle = songName ? `${songName} - ${artist}` : "网易云音乐";
            const proxyArt = toProxyCoverUrl(directTrack.artworkLargeUrl || directTrack.artworkUrl || "");
            callNativePlayer("app.setThumbnail", [buildThumbPayload(fullTitle, `am_${directTrack.id}`, proxyArt, isPlaying)]);
        }
    };

    const doesRnpLyricsMatchSong = (songId) => {
        const sid = String(songId || "");
        if (!sid) return false;
        const cur = window.currentLyrics;
        if (!cur || !Array.isArray(cur.lyrics) || cur.lyrics.length === 0) return false;
        const hash = String(cur.hash || "");
        if (!hash) return false;
        if (hash.startsWith(`am-${sid}-`)) return true;
        return extractSongIdPart(hash) === sid;
    };

    const shouldPreferAmLyricsForGrey = (songId, incomingLines) => {
        if (!doesRnpLyricsMatchSong(songId)) return true;
        const cur = window.currentLyrics;
        const hash = String(cur?.hash || "");
        if (hash.startsWith("am-")) return true;
        if (!Array.isArray(cur?.lyrics) || cur.lyrics.length <= 2) return true;
        const incomingHasWordSync = Array.isArray(incomingLines) && incomingLines.some((l) => Array.isArray(l?.dynamicLyric) && l.dynamicLyric.length > 0);
        const curHasWordSync = cur.lyrics.some((l) => Array.isArray(l?.dynamicLyric) && l.dynamicLyric.length > 0);
        if (incomingHasWordSync && !curHasWordSync) return true;
        return false;
    };

    const buildUnsyncedLines = (plainText) => {
        const rows = String(plainText || "")
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean);
        if (rows.length === 0) return [];
        return [
            { time: 0, duration: 0, originalLyric: "歌词不支持滚动", unsynced: true },
            ...rows.map((r) => ({ time: 999999999, duration: 0, originalLyric: r, unsynced: true }))
        ];
    };

    const tickDesktopLyricLine = (force = false) => {
        if (!amActive && !directAmActive) return;
        let lines = [];
        if (directAmActive) {
            lines = directLyricsState.lines;
        } else if (amActive) {
            const curRnpMatches = doesRnpLyricsMatchSong(activeNcmSongId);
            const curRnp = curRnpMatches ? window.currentLyrics?.lyrics : null;
            const curRnpIsAm = curRnpMatches && String(window.currentLyrics?.hash || "").startsWith("am-");
            const hasGreyAmLines = amGreyLyricsState.songId === String(activeNcmSongId) &&
                Array.isArray(amGreyLyricsState.lines) && amGreyLyricsState.lines.length > 0;
            if (Array.isArray(curRnp) && curRnp.length > 2 && !curRnpIsAm) {
                lines = curRnp;
            } else if (hasGreyAmLines) {
                lines = amGreyLyricsState.lines;
            } else if (Array.isArray(curRnp)) {
                lines = curRnp;
            }
        }
        const clean = (s) => String(s || "").replace(/\r?\n/g, " ").trim();
        if (!Array.isArray(lines) || lines.length === 0) {
            const fallbackSig = `fallback|${activeNcmSongId}|${directTrack?.name || currentTrackInfo?.trackName || ""}`;
            if (!force && fallbackSig === lastDesktopLyricSig) return;
            lastDesktopLyricSig = fallbackSig;
            const fbTop = directAmActive
                ? `♪ ${directTrack?.name || ""} - ${directTrack?.artistName || "Apple Music"}`
                : (currentTrackInfo?.trackName ? `♪ ${currentTrackInfo.trackName} - ${currentTrackInfo.artistName || ""}` : "♪ ...");
            syncDesktopLyricsPlayState(directAmActive ? directPlaying : amPlaying);
            callNativePlayer("player.setLyrics", [{ krc: "", yrc: "", lrc: `[00:00.000] ${clean(fbTop)}`, tlrc: "", romalrc: "" }]);
            callNativePlayer("player.setOffset", [0]);
            return;
        }

        const curMs = getInterpolatedAmTime() * 1000 + 80;
        let idx = -1;
        for (let i = 0; i < lines.length; i++) {
            if (Number(lines[i]?.time || 0) <= curMs) {
                idx = i;
            } else {
                break;
            }
        }

        const cur = idx >= 0 ? lines[idx] : null;
        const nxt = idx + 1 < lines.length ? lines[idx + 1] : null;
        const isUnsynced = !!lines[0]?.unsynced || (lines.length === 1 && clean(cur?.originalLyric).length > 140);

        const sig = `${activeNcmSongId}|${idx}|${lines.length}|${isUnsynced ? "u" : "s"}|${lines[0]?.originalLyric || ""}|${cur?.translatedLyric || ""}|${cur?.romanLyric || ""}`;
        if (!force && sig === lastDesktopLyricSig) return;
        lastDesktopLyricSig = sig;

        const topText = (!isUnsynced && cur?.originalLyric)
            ? clean(cur.originalLyric)
            : (directAmActive
                ? `♪ ${directTrack?.name || ""} - ${directTrack?.artistName || "Apple Music"}${isUnsynced ? "（纯文本歌词）" : ""}`
                : (currentTrackInfo?.trackName ? `♪ ${currentTrackInfo.trackName} - ${currentTrackInfo.artistName || ""}${isUnsynced ? "（纯文本歌词）" : ""}` : "♪ ..."));
        const transText = isUnsynced ? "" : clean(cur?.translatedLyric);
        const romaText = isUnsynced ? "" : clean(cur?.romanLyric);

        let lrc = `[00:00.000] ${topText}`;
        let tlrc = "";
        if (transText) {
            tlrc = `[00:00.000] ${transText}`;
        } else if (!isUnsynced && nxt?.originalLyric) {
            const nxtText = clean(nxt.originalLyric);
            if (nxtText) lrc += `\n[99:59.000] ${nxtText}`;
        }
        const romalrc = romaText ? `[00:00.000] ${romaText}` : "";

        syncDesktopLyricsPlayState(directAmActive ? directPlaying : amPlaying);
        callNativePlayer("player.setLyrics", [{ krc: "", yrc: "", lrc, tlrc, romalrc }]);
        callNativePlayer("player.setOffset", [0]);
    };

    const startDesktopLyricLoop = () => {
        if (desktopLyricTimer) return;
        desktopLyricTimer = setInterval(() => {
            if (!amActive && !directAmActive) {
                stopDesktopLyricLoop();
                return;
            }
            tickDesktopLyricLine(false);
        }, 100);
    };

    const stopDesktopLyricLoop = () => {
        if (desktopLyricTimer) {
            clearInterval(desktopLyricTimer);
            desktopLyricTimer = null;
        }
        activeDesktopTrackKey = null;
        activeDesktopCoverUrl = "";
        lastDesktopLyricSig = "";
    };

    const pushLyricsToRnp = (trackId, lines, source = "Apple Music") => {
        const safeLines = Array.isArray(lines) && lines.length > 0
            ? lines
            : [{ time: 0, duration: 5940000, originalLyric: "纯音乐，请欣赏" }];
        const payload = {
            lyrics: safeLines,
            contributors: { lyricSource: source || "Apple Music" },
            hash: `am-${trackId || "0"}-${safeLines.length}-${Date.now()}`
        };
        if (safeLines[0]?.unsynced === true) {
            payload.unsynced = true;
        }
        try {
            if (window.currentLyrics && !String(window.currentLyrics.hash || "").startsWith("am-") && Array.isArray(window.currentLyrics.lyrics)) {
                savedNativeLyricsPayload = window.currentLyrics;
            }
            window.currentLyrics = payload;
            document.dispatchEvent(new CustomEvent("lyrics-updated", { detail: payload }));
        } catch {}
        if ((directAmActive && directTrack && String(directTrack.id) === String(trackId)) ||
            (amActive && String(activeNcmSongId) === String(trackId))) {
            tickDesktopLyricLine(true);
        }
    };

    const parseLrcLyrics = (lrcText, totalSec = 0) => {
        if (!lrcText || typeof lrcText !== "string") return [];
        const lines = [];
        const rows = lrcText.split(/\r?\n/);
        for (const row of rows) {
            const tags = [...row.matchAll(/\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
            if (tags.length === 0) continue;
            const text = row.replace(/\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g, "").trim();
            if (!text) continue;
            for (const m of tags) {
                const min = Number(m[1] || 0);
                const sec = Number(m[2] || 0);
                const fracRaw = m[3] || "0";
                const msPart = fracRaw.length === 3 ? Number(fracRaw) : fracRaw.length === 2 ? Number(fracRaw) * 10 : Number(fracRaw) * 100;
                const time = Math.max(0, Math.round((min * 60 + sec) * 1000 + msPart));
                lines.push({ time, duration: 3000, originalLyric: text });
            }
        }
        lines.sort((a, b) => a.time - b.time);
        for (let i = 0; i < lines.length; i++) {
            const nextT = i + 1 < lines.length ? lines[i + 1].time : Math.max(lines[i].time + 4000, Math.round(totalSec * 1000));
            lines[i].duration = Math.max(300, nextT - lines[i].time);
        }
        return lines;
    };

    const lyricEnrichCache = new Map();

    const cleanLatinRoman = (s) => {
        const v = String(s || "").trim();
        if (!v) return "";
        if (/[\u4E00-\u9FFF\u3400-\u4DBF\uAC00-\uD7AF\u3040-\u30FF]/.test(v)) return "";
        return /[A-Za-z]/.test(v) ? v : "";
    };

    const romanizeHangulLine = (text) => {
        if (!text || !/[\uAC00-\uD7A3]/.test(text)) return "";
        const CHO = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
        const JUNG = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
        const JONG = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "p", "l", "t", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];
        // Before vowel onset (nextCho === 11): [currentTail, carriedOnset]
        const VOWEL_LIAISON = {
            1: ["", "g"], 2: ["", "kk"], 3: ["k", "s"], 4: ["", "n"], 5: ["n", "j"], 6: ["", "n"],
            7: ["", "d"], 8: ["", "r"], 9: ["l", "g"], 10: ["l", "m"], 11: ["l", "b"], 12: ["l", "s"],
            13: ["l", "t"], 14: ["l", "p"], 15: ["", "r"], 16: ["", "m"], 17: ["", "b"], 18: ["p", "s"],
            19: ["", "s"], 20: ["", "ss"], 21: ["ng", ""], 22: ["", "j"], 23: ["", "ch"], 24: ["", "k"],
            25: ["", "t"], 26: ["", "p"], 27: ["", ""]
        };
        const chars = Array.from(String(text));
        let out = "";
        let carriedOnset = "";
        for (let i = 0; i < chars.length; i++) {
            const code = chars[i].charCodeAt(0);
            if (code >= 0xAC00 && code <= 0xD7A3) {
                const idx = code - 0xAC00;
                const cho = Math.floor(idx / 588);
                const jung = Math.floor((idx % 588) / 28);
                const jong = idx % 28;
                const onset = (cho === 11 && carriedOnset) ? carriedOnset : CHO[cho];
                carriedOnset = "";

                let tail = JONG[jong];
                if (jong > 0 && i + 1 < chars.length) {
                    const nextCode = chars[i + 1].charCodeAt(0);
                    if (nextCode >= 0xAC00 && nextCode <= 0xD7A3) {
                        const nextCho = Math.floor((nextCode - 0xAC00) / 588);
                        if (nextCho === 11 && VOWEL_LIAISON[jong]) {
                            tail = VOWEL_LIAISON[jong][0];
                            carriedOnset = VOWEL_LIAISON[jong][1];
                        } else if (nextCho === 2 || nextCho === 6) {
                            if (jong === 1 || jong === 2 || jong === 24) tail = "ng";
                            else if (jong === 17 || jong === 26) tail = "m";
                            else if ([7, 19, 20, 22, 23, 25, 27].includes(jong)) tail = "n";
                        }
                    }
                }
                if (out && !/\s$/.test(out) && /[A-Za-z0-9]$/.test(out)) {
                    out += " ";
                }
                out += onset + JUNG[jung] + tail;
                if (i + 1 < chars.length) {
                    const nextCode = chars[i + 1].charCodeAt(0);
                    if (nextCode >= 0xAC00 && nextCode <= 0xD7A3) {
                        out += " ";
                    } else if (/[A-Za-z0-9]/.test(chars[i + 1])) {
                        out += " ";
                    }
                }
            } else {
                carriedOnset = "";
                out += chars[i];
            }
        }
        return out.replace(/\s+/g, " ").trim();
    };

    const romanizeKanaLine = (text) => {
        if (!text || !/[\u3040-\u30FF]/.test(text) || /[\u4E00-\u9FFF]/.test(text)) return "";
        const hira = String(text).replace(/[\u30A1-\u30F6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
        const DIGRAPHS = {
            "きゃ": "kya", "きゅ": "kyu", "きょ": "kyo",
            "ぎゃ": "gya", "ぎゅ": "gyu", "ぎょ": "gyo",
            "しゃ": "sha", "しゅ": "shu", "しょ": "sho",
            "じゃ": "ja", "じゅ": "ju", "じょ": "jo",
            "ちゃ": "cha", "ちゅ": "chu", "ちょ": "cho",
            "にゃ": "nya", "にゅ": "nyu", "にょ": "nyo",
            "ひゃ": "hya", "ひゅ": "hyu", "ひょ": "hyo",
            "びゃ": "bya", "びゅ": "byu", "びょ": "byo",
            "ぴゃ": "pya", "ぴゅ": "pyu", "ぴょ": "pyo",
            "みゃ": "mya", "みゅ": "myu", "みょ": "myo",
            "りゃ": "rya", "りゅ": "ryu", "りょ": "ryo",
            "ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo",
            "てぃ": "ti", "でぃ": "di", "うぃ": "wi", "うぇ": "we", "ゔぁ": "va", "ゔぃ": "vi", "ゔぇ": "ve", "ゔぉ": "vo"
        };
        const MONO = {
            "あ": "a", "い": "i", "う": "u", "え": "e", "お": "o",
            "か": "ka", "き": "ki", "く": "ku", "け": "ke", "こ": "ko",
            "が": "ga", "ぎ": "gi", "ぐ": "gu", "げ": "ge", "ご": "go",
            "さ": "sa", "し": "shi", "す": "su", "せ": "se", "そ": "so",
            "ざ": "za", "じ": "ji", "ず": "zu", "ぜ": "ze", "ぞ": "zo",
            "た": "ta", "ち": "chi", "つ": "tsu", "て": "te", "と": "to",
            "だ": "da", "ぢ": "ji", "づ": "zu", "で": "de", "ど": "do",
            "な": "na", "に": "ni", "ぬ": "nu", "ね": "ne", "の": "no",
            "は": "ha", "ひ": "hi", "ふ": "fu", "へ": "he", "ほ": "ho",
            "ば": "ba", "び": "bi", "ぶ": "bu", "べ": "be", "ぼ": "bo",
            "ぱ": "pa", "ぴ": "pi", "ぷ": "pu", "ぺ": "pe", "ぽ": "po",
            "ま": "ma", "み": "mi", "む": "mu", "め": "me", "も": "mo",
            "や": "ya", "ゆ": "yu", "よ": "yo",
            "ら": "ra", "り": "ri", "る": "ru", "れ": "re", "ろ": "ro",
            "わ": "wa", "を": "o", "ん": "n", "ゔ": "vu",
            "ぁ": "a", "ぃ": "i", "ぅ": "u", "ぇ": "e", "ぉ": "o", "ゃ": "ya", "ゅ": "yu", "ょ": "yo"
        };
        let out = "";
        let doubleNext = false;
        for (let i = 0; i < hira.length; i++) {
            const ch = hira[i];
            if (ch === "っ") {
                doubleNext = true;
                continue;
            }
            if (ch === "ー") {
                const m = out.match(/[aeiou]$/);
                if (m) out += m[0];
                continue;
            }
            const pair = hira.slice(i, i + 2);
            let rom = DIGRAPHS[pair];
            if (rom) {
                i++;
            } else {
                rom = MONO[ch];
            }
            if (rom) {
                if (doubleNext) {
                    const c0 = rom[0];
                    out += (rom.startsWith("ch") ? "t" : (c0 && !"aeiou".includes(c0) ? c0 : "")) + rom;
                    doubleNext = false;
                } else {
                    out += rom;
                }
            } else {
                doubleNext = false;
                out += ch;
            }
        }
        return out.replace(/\s+/g, " ").trim();
    };

    const findNearestTimedEntry = (arr, targetMs, maxDiff = 2200) => {
        if (!Array.isArray(arr) || arr.length === 0) return null;
        let best = null;
        let bestDiff = maxDiff + 1;
        for (const item of arr) {
            const diff = Math.abs(Number(item?.time || 0) - Number(targetMs || 0));
            if (diff < bestDiff) {
                bestDiff = diff;
                best = item;
            }
        }
        return bestDiff <= maxDiff ? best : null;
    };

    const fetchEnrichmentData = async (title, artist, durSec) => {
        const key = `${title}|${artist}|${Math.round(Number(durSec) || 0)}`;
        if (lyricEnrichCache.has(key)) return lyricEnrichCache.get(key);
        try {
            const q = new URLSearchParams({
                title: String(title || ""),
                artist: String(artist || ""),
                duration: String(Math.round(Number(durSec) || 0))
            });
            const res = await fetch(`${BRIDGE_HTTP}/lyrics-enrich?${q.toString()}`);
            if (!res.ok) return null;
            const data = await res.json();
            if (data && data.ok) {
                const hasData = !!(
                    data.hasData ||
                    (Array.isArray(data.krcLines) && data.krcLines.length > 0) ||
                    (typeof data.ncmLrc === "string" && data.ncmLrc.trim()) ||
                    (typeof data.ncmTlyric === "string" && data.ncmTlyric.trim()) ||
                    (typeof data.ncmRomalrc === "string" && data.ncmRomalrc.trim()) ||
                    (typeof data.lrclibSynced === "string" && data.lrclibSynced.trim()) ||
                    (typeof data.lrclibPlain === "string" && data.lrclibPlain.trim())
                );
                if (hasData) {
                    if (lyricEnrichCache.size > 120) lyricEnrichCache.clear();
                    lyricEnrichCache.set(key, data);
                }
                return hasData ? data : null;
            }
        } catch {}
        return null;
    };

    const normLyricText = (s) =>
        String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

    const estimateTimeOffsetMs = (baseLines, refLines) => {
        if (!Array.isArray(baseLines) || !Array.isArray(refLines) || baseLines.length === 0 || refLines.length === 0) {
            return 0;
        }
        const refs = refLines
            .map((r) => ({
                t: Number(r?.time || 0),
                n: normLyricText(r?.originalLyric ?? r?.orig ?? "")
            }))
            .filter((r) => r.n.length >= 4);
        if (refs.length === 0) return 0;

        const diffs = [];
        for (const bl of baseLines) {
            const bn = normLyricText(bl?.originalLyric || "");
            if (bn.length < 4) continue;
            const bt = Number(bl?.time || 0);
            let bestAbs = 12001;
            let bestDelta = null;
            for (const r of refs) {
                const rawDelta = r.t - bt;
                const absDelta = Math.abs(rawDelta);
                if (absDelta > 12000 || absDelta >= bestAbs) continue;
                let matched = r.n === bn;
                if (!matched) {
                    const shortLen = Math.min(r.n.length, bn.length);
                    const longLen = Math.max(r.n.length, bn.length);
                    if (shortLen >= 4 && shortLen / longLen >= 0.7 && (r.n.includes(bn) || bn.includes(r.n))) {
                        matched = true;
                    }
                }
                if (matched) {
                    bestAbs = absDelta;
                    bestDelta = rawDelta;
                }
            }
            if (bestDelta !== null) diffs.push(bestDelta);
        }

        if (diffs.length < 3) return 0;
        diffs.sort((a, b) => a - b);
        const mid = Math.floor(diffs.length / 2);
        const med = diffs.length % 2 === 1 ? diffs[mid] : (diffs[mid - 1] + diffs[mid]) / 2;
        const nearCount = diffs.filter((d) => Math.abs(d - med) <= 1500).length;
        return nearCount >= Math.ceil(diffs.length * 0.5) ? Math.round(med) : 0;
    };

    const applyRomanAndTranslation = (lines, enrichData, durSec = 0) => {
        if (!Array.isArray(lines) || lines.length === 0) return lines;
        const isUnsyncedDoc = lines[0]?.unsynced === true;
        const ncmOrig = (!isUnsyncedDoc && enrichData?.ncmLrc) ? parseLrcLyrics(enrichData.ncmLrc, durSec) : [];
        const ncmTrans = (!isUnsyncedDoc && enrichData?.ncmTlyric) ? parseLrcLyrics(enrichData.ncmTlyric, durSec) : [];
        const ncmRoma = (!isUnsyncedDoc && enrichData?.ncmRomalrc) ? parseLrcLyrics(enrichData.ncmRomalrc, durSec) : [];
        const krcLines = (!isUnsyncedDoc && Array.isArray(enrichData?.krcLines)) ? enrichData.krcLines : [];

        const krcOffsetMs = isUnsyncedDoc ? 0 : estimateTimeOffsetMs(lines, krcLines);
        const ncmOffsetMs = isUnsyncedDoc ? 0 : estimateTimeOffsetMs(lines, ncmOrig);

        return lines.map((ln) => {
            const orig = String(ln?.originalLyric || "").trim();
            if (!orig || orig.startsWith("正在加载") || orig.startsWith("纯音乐") || orig.startsWith("暂无歌词") || orig === "歌词不支持滚动") {
                return ln;
            }
            let translatedLyric = String(ln.translatedLyric || "").trim();
            let romanLyric = String(ln.romanLyric || "").trim();

            if (!ln.unsynced) {
                const tMs = Number(ln.time || 0);
                const krcMatch = findNearestTimedEntry(krcLines, tMs + krcOffsetMs, 2200);
                if (!translatedLyric) {
                    const ncmT = findNearestTimedEntry(ncmTrans, tMs + ncmOffsetMs, 2200);
                    const candT = (ncmT?.originalLyric || krcMatch?.trans || "").trim();
                    if (candT && candT !== orig) {
                        translatedLyric = candT;
                    }
                }
                if (!romanLyric) {
                    const ncmR = findNearestTimedEntry(ncmRoma, tMs + ncmOffsetMs, 2200);
                    const candR = (
                        cleanLatinRoman(ncmR?.originalLyric) ||
                        cleanLatinRoman(krcMatch?.phonetic) ||
                        romanizeHangulLine(orig) ||
                        romanizeKanaLine(orig) ||
                        ""
                    ).trim();
                    if (candR && candR !== orig) {
                        romanLyric = candR;
                    }
                }
            } else if (!romanLyric) {
                const candR = (romanizeHangulLine(orig) || romanizeKanaLine(orig) || "").trim();
                if (candR && candR !== orig) {
                    romanLyric = candR;
                }
            }

            const out = { ...ln };
            if (translatedLyric) out.translatedLyric = translatedLyric;
            if (romanLyric) out.romanLyric = romanLyric;
            return out;
        });
    };

    const enrichAmLyrics = async (trackId, title, artist, durSec, baseLines, source, isDirectMode) => {
        if (!Array.isArray(baseLines) || baseLines.length === 0) return;
        const quick = applyRomanAndTranslation(baseLines, null, durSec);
        const quickChanged = quick.some((ln, idx) =>
            ln.romanLyric !== baseLines[idx]?.romanLyric || ln.translatedLyric !== baseLines[idx]?.translatedLyric);
        if (quickChanged) {
            if (isDirectMode && directAmActive && directTrack && String(directTrack.id) === String(trackId)) {
                directLyricsState = { trackId: String(trackId), lines: quick, source };
                pushLyricsToRnp(trackId, quick, source);
            } else if (!isDirectMode && amActive && String(activeNcmSongId) === String(trackId)) {
                amGreyLyricsState = { songId: String(trackId), lines: quick, source };
                if (shouldPreferAmLyricsForGrey(trackId, quick)) {
                    pushLyricsToRnp(trackId, quick, source);
                } else {
                    tickDesktopLyricLine(true);
                }
            }
        }

        const enrichData = await fetchEnrichmentData(title, artist, durSec);
        if (!enrichData) return;
        const enriched = applyRomanAndTranslation(baseLines, enrichData, durSec);
        if (isDirectMode) {
            if (!directAmActive || !directTrack || String(directTrack.id) !== String(trackId)) return;
            directLyricsState = { trackId: String(trackId), lines: enriched, source };
            pushLyricsToRnp(trackId, enriched, source);
        } else {
            if (!amActive || directAmActive || String(activeNcmSongId) !== String(trackId)) return;
            amGreyLyricsState = { songId: String(trackId), lines: enriched, source };
            if (shouldPreferAmLyricsForGrey(trackId, enriched)) {
                pushLyricsToRnp(trackId, enriched, source);
            } else {
                tickDesktopLyricLine(true);
            }
        }
    };

    const fetchLrclibFallback = async (track, amUnsyncedFallback = null) => {
        if (!track || !track.id || !track.name) return;
        const tid = String(track.id);
        if (directLrclibRequestedFor === tid) return;
        directLrclibRequestedFor = tid;

        const cleanTitle = String(track.name || "").replace(/\s*[\(\[（【](?:feat\.?|ft\.?|with)[^\)\]）】]*[\)\]）】]/gi, "").trim();
        const cleanArtist = String(track.artistName || "").split(/[&,、/]/)[0].trim();
        const durSec = directDuration || track.durationSec || 0;

        let plainFallback = "";
        try {
            const enrich = await fetchEnrichmentData(cleanTitle || track.name, cleanArtist || track.artistName || "", durSec);
            if (!directAmActive || !directTrack || String(directTrack.id) !== tid) return;
            if (enrich) {
                if (typeof enrich.lrclibPlain === "string" && enrich.lrclibPlain.trim()) {
                    plainFallback = enrich.lrclibPlain.trim();
                }
                if (Array.isArray(enrich.krcLines) && enrich.krcLines.length >= 3) {
                    const krcConverted = enrich.krcLines
                        .filter((k) => k && k.orig)
                        .map((k) => ({
                            time: Number(k.time || 0),
                            duration: Math.max(300, Number(k.duration || 3000)),
                            originalLyric: String(k.orig || ""),
                            translatedLyric: k.trans ? String(k.trans) : undefined,
                            romanLyric: cleanLatinRoman(k.phonetic) || romanizeHangulLine(k.orig) || romanizeKanaLine(k.orig) || undefined
                        }));
                    const finalLines = applyRomanAndTranslation(krcConverted, enrich, durSec);
                    if (finalLines.length >= 3) {
                        directLyricsState = { trackId: tid, lines: finalLines, source: "Kugou / Apple Music" };
                        pushLyricsToRnp(tid, finalLines, "Kugou / Apple Music");
                        return;
                    }
                }
                if (typeof enrich.ncmLrc === "string" && enrich.ncmLrc.trim()) {
                    const ncmParsed = parseLrcLyrics(enrich.ncmLrc, durSec);
                    if (ncmParsed.length >= 3) {
                        const finalLines = applyRomanAndTranslation(ncmParsed, enrich, durSec);
                        directLyricsState = { trackId: tid, lines: finalLines, source: "NetEase / Apple Music" };
                        pushLyricsToRnp(tid, finalLines, "NetEase / Apple Music");
                        return;
                    }
                }
                if (typeof enrich.lrclibSynced === "string" && enrich.lrclibSynced.trim()) {
                    const lrcParsed = parseLrcLyrics(enrich.lrclibSynced, durSec);
                    if (lrcParsed.length > 0) {
                        const finalLines = applyRomanAndTranslation(lrcParsed, enrich, durSec);
                        directLyricsState = { trackId: tid, lines: finalLines, source: "LRCLIB" };
                        pushLyricsToRnp(tid, finalLines, "LRCLIB");
                        return;
                    }
                }
            }
        } catch {}

        const fetchWithTimeout = async (url, ms = 5000) => {
            const ac = new AbortController();
            const timer = setTimeout(() => ac.abort(), ms);
            try {
                return await fetch(url, { signal: ac.signal });
            } finally {
                clearTimeout(timer);
            }
        };

        let syncedLyrics = "";
        try {
            const q = new URLSearchParams({
                track_name: cleanTitle || track.name,
                artist_name: cleanArtist || track.artistName || ""
            });
            const res = await fetchWithTimeout(`https://lrclib.net/api/get?${q.toString()}`);
            if (res.ok) {
                const j = await res.json();
                if (j?.syncedLyrics) {
                    syncedLyrics = j.syncedLyrics;
                } else if (j?.plainLyrics && !plainFallback) {
                    plainFallback = String(j.plainLyrics).trim();
                }
            }
        } catch {}

        if (!syncedLyrics) {
            try {
                const q = new URLSearchParams({ q: `${cleanTitle || track.name} ${cleanArtist}`.trim() });
                const res = await fetchWithTimeout(`https://lrclib.net/api/search?${q.toString()}`);
                if (res.ok) {
                    const list = await res.json();
                    if (Array.isArray(list)) {
                        const withSync = list.find((x) => x && x.syncedLyrics);
                        if (withSync?.syncedLyrics) {
                            syncedLyrics = withSync.syncedLyrics;
                        } else if (!plainFallback) {
                            const withPlain = list.find((x) => x && x.plainLyrics);
                            if (withPlain?.plainLyrics) plainFallback = String(withPlain.plainLyrics).trim();
                        }
                    }
                }
            } catch {}
        }

        if (!directAmActive || !directTrack || String(directTrack.id) !== tid) return;

        let parsed = [];
        let resultSource = "LRCLIB";
        if (syncedLyrics) {
            parsed = parseLrcLyrics(syncedLyrics, durSec);
        } else if (Array.isArray(amUnsyncedFallback) && amUnsyncedFallback.length > 0) {
            parsed = amUnsyncedFallback;
            resultSource = "Apple Music";
        } else if (plainFallback) {
            parsed = buildUnsyncedLines(plainFallback);
        }

        if (parsed.length > 0) {
            directLyricsState = { trackId: tid, lines: parsed, source: resultSource };
            pushLyricsToRnp(tid, parsed, resultSource);
            if (!parsed[0]?.unsynced) {
                enrichAmLyrics(tid, track.name, track.artistName || "", durSec, parsed, resultSource, true);
            }
        } else {
            const emptyLines = [{ time: 0, duration: 5940000, originalLyric: "暂无歌词（纯音乐或未收录）" }];
            directLyricsState = { trackId: tid, lines: emptyLines, source: "Apple Music" };
            pushLyricsToRnp(tid, emptyLines, "Apple Music");
        }
    };

    const saveDomSnap = (el) => {
        if (!el || domSnapshots.has(el)) return;
        domSnapshots.set(el, {
            html: el.innerHTML,
            text: el.textContent,
            src: el.tagName === "IMG" ? (el.getAttribute("src") || el.src || "") : undefined,
            className: el.className,
            width: el.style?.width || "",
            title: el.getAttribute?.("title") || ""
        });
    };

    const AM_LOVE_BTN_SELECTOR = [
        ".m-pinfo .btn-love",
        ".m-pinfo [data-res-action='like']",
        ".m-pinfo .icn-loved",
        ".m-pinfo .icn-love",
        ".m-pinfo .icn:not(.icn-praised):not(.zoom):not([class*='dl']):not([class*='share']):not([class*='cmt']):not([class*='vip'])",
        ".g-single .btn-love",
        ".g-single [data-res-action='like']"
    ].join(", ");

    const ensureAmBridgeStyles = () => {
        if (document.getElementById("am-bridge-style")) return;
        const style = document.createElement("style");
        style.id = "am-bridge-style";
        style.textContent = `
            .m-pinfo [data-am-loved],
            .g-single [data-am-loved] {
                position: relative !important;
                cursor: pointer !important;
                background-image: none !important;
                background-color: transparent !important;
                min-width: 18px;
                min-height: 18px;
            }
            .m-pinfo [data-am-loved]::before,
            body.mq-playing .m-pinfo [data-am-loved]::before,
            body.refined-control-bar.mq-playing .m-pinfo [data-am-loved]::before,
            .g-single [data-am-loved]::before,
            .m-pinfo [data-am-loved] svg,
            .g-single [data-am-loved] svg,
            .m-pinfo [data-am-loved] i,
            .g-single [data-am-loved] i {
                opacity: 0 !important;
                visibility: hidden !important;
            }
            .m-pinfo [data-am-loved]::after,
            .g-single [data-am-loved]::after {
                content: "" !important;
                display: block !important;
                position: absolute !important;
                inset: 0 !important;
                margin: auto !important;
                width: 18px !important;
                height: 18px !important;
                pointer-events: none !important;
                -webkit-mask-position: center !important;
                -webkit-mask-size: contain !important;
                -webkit-mask-repeat: no-repeat !important;
                mask-position: center !important;
                mask-size: contain !important;
                mask-repeat: no-repeat !important;
            }
            .m-pinfo [data-am-loved="0"]::after,
            .g-single [data-am-loved="0"]::after {
                background-color: currentColor !important;
                opacity: 0.72 !important;
                -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z'/%3E%3C/svg%3E") !important;
                mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z'/%3E%3C/svg%3E") !important;
            }
            .m-pinfo [data-am-loved="1"]::after,
            .g-single [data-am-loved="1"]::after {
                background-color: #fa243c !important;
                opacity: 1 !important;
                -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='black'%3E%3Cpath d='M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'/%3E%3C/svg%3E") !important;
                mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='black'%3E%3Cpath d='M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'/%3E%3C/svg%3E") !important;
            }
            .g-single.am-direct-single .n-single .cdimg::before,
            .g-single.am-direct-single .n-single .cdimg::after {
                opacity: 0 !important;
                display: none !important;
            }
            .g-single.am-direct-single .head .inf .alias,
            .g-single.am-direct-single .n-single .alias,
            .g-single.am-direct-single .head .inf .title .sub {
                display: none !important;
            }
            .am-pl-tag {
                display: inline-block;
                padding: 0 3px;
                margin-left: 5px;
                font-size: 9px;
                line-height: 12px;
                height: 13px;
                border: 1px solid #fa243c;
                border-radius: 3px;
                color: #fa243c;
                font-weight: 600;
                vertical-align: middle;
                box-sizing: border-box;
            }
            li.itm.am-fav-item .u-icn-dl,
            li.itm.am-fav-item .icn-dl,
            li.itm.am-fav-item [data-res-action="download"] {
                opacity: 0.2 !important;
                pointer-events: none !important;
            }
            body.am-no-comments .g-single .g-bd2,
            body.am-no-comments .g-single-track .g-bd2,
            body.am-no-comments .g-singlec .g-bd2 {
                display: none !important;
            }
            body.am-no-comments .g-singlec-ct {
                overflow-y: hidden !important;
            }
            body.am-direct-active .m-pinfo [data-am-hidden="1"] {
                display: none !important;
            }
            .m-pinfo .am-pinfo-mirror {
                pointer-events: none !important;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .m-pinfo .am-pinfo-mirror[data-am-role="artist"] {
                pointer-events: auto !important;
                cursor: pointer !important;
            }
            .m-pinfo .am-pinfo-mirror[data-am-role="artist"]:hover {
                text-decoration: underline !important;
                color: #fa243c !important;
            }
            .g-single.am-direct-single [data-am-nav] {
                cursor: pointer !important;
            }
            .g-single.am-direct-single [data-am-nav]:hover {
                text-decoration: underline !important;
            }
            .am-source-pill {
                display: inline-flex !important;
                align-items: center;
                justify-content: center;
                padding: 0 5px;
                margin-left: 5px;
                height: 15px;
                line-height: 13px;
                font-size: 9px;
                font-weight: 700;
                letter-spacing: 0.3px;
                color: #fa243c;
                background: rgba(250, 36, 60, 0.12);
                border: 1px solid rgba(250, 36, 60, 0.65);
                border-radius: 4px;
                cursor: pointer;
                pointer-events: auto !important;
                vertical-align: middle;
                flex-shrink: 0;
                user-select: none;
                transition: background 0.12s ease, color 0.12s ease;
            }
            .am-source-pill:hover {
                background: #fa243c;
                color: #fff;
            }
            #am-candidate-popover {
                position: fixed;
                z-index: 999999;
                width: 310px;
                max-width: calc(100vw - 24px);
                padding: 10px;
                border-radius: 10px;
                background: rgba(28, 28, 34, 0.96);
                color: #f2f2f5;
                border: 1px solid rgba(255, 255, 255, 0.14);
                box-shadow: 0 10px 30px rgba(0, 0, 0, 0.48);
                backdrop-filter: blur(16px);
                font-size: 12px;
                line-height: 1.4;
                user-select: none;
            }
            #am-candidate-popover .am-pop-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin-bottom: 8px;
                padding-bottom: 6px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.12);
            }
            #am-candidate-popover .am-pop-list {
                display: flex;
                flex-direction: column;
                gap: 5px;
                max-height: 260px;
                overflow-y: auto;
            }
            #am-candidate-popover .am-pop-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 6px 8px;
                border-radius: 6px;
                cursor: pointer;
                border: 1px solid rgba(255, 255, 255, 0.1);
                background: rgba(255, 255, 255, 0.04);
                transition: background 0.12s ease, border-color 0.12s ease;
            }
            #am-candidate-popover .am-pop-row:hover {
                background: rgba(250, 36, 60, 0.18);
                border-color: rgba(250, 36, 60, 0.5);
            }
            #am-candidate-popover .am-pop-row.is-active {
                background: rgba(250, 36, 60, 0.22);
                border-color: #fa243c;
            }
            #am-context-menu {
                position: fixed;
                z-index: 999999;
                min-width: 172px;
                padding: 4px;
                border-radius: 8px;
                background: rgba(34, 34, 40, 0.96);
                color: #f2f2f5;
                border: 1px solid rgba(255, 255, 255, 0.12);
                box-shadow: 0 8px 26px rgba(0, 0, 0, 0.42);
                backdrop-filter: blur(14px);
                font-size: 12px;
                line-height: 1.4;
                user-select: none;
            }
            #am-context-menu .am-ctx-item {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 7px 10px;
                border-radius: 5px;
                cursor: pointer;
                white-space: nowrap;
                transition: background 0.12s ease;
            }
            #am-context-menu .am-ctx-item:hover {
                background: rgba(250, 36, 60, 0.24);
            }
            #am-context-menu .am-ctx-item.am-ctx-danger {
                color: #ff6072;
            }
            #am-context-menu .am-ctx-sep {
                height: 1px;
                margin: 4px 6px;
                background: rgba(255, 255, 255, 0.12);
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    };

    const restoreNativePlayerDom = (restoreContent = true) => {
        try {
            document.body.classList.remove("am-no-comments");
            document.body.classList.remove("am-direct-active");
            document.querySelectorAll(".am-pinfo-mirror").forEach((n) => n.remove());
            document.querySelectorAll("[data-am-hidden]").forEach((el) => el.removeAttribute("data-am-hidden"));
            document.querySelectorAll("[data-am-loved]").forEach((el) => {
                el.removeAttribute("data-am-loved");
                if ("amOrigTitle" in el.dataset) {
                    if (el.dataset.amOrigTitle) el.setAttribute("title", el.dataset.amOrigTitle);
                    else el.removeAttribute("title");
                    delete el.dataset.amOrigTitle;
                }
            });
            document.querySelectorAll("[data-am-no-nav]").forEach((el) => el.removeAttribute("data-am-no-nav"));
            document.querySelectorAll("[data-am-nav]").forEach((el) => el.removeAttribute("data-am-nav"));
            document.querySelectorAll(".am-source-pill").forEach((el) => el.remove());
            closeAmCandidatePopover();
            document.querySelectorAll(".g-single.am-direct-single").forEach((el) => el.classList.remove("am-direct-single"));
            document.querySelectorAll(".am-single-bg").forEach((n) => n.remove());
        } catch {}
        for (const [el, snap] of domSnapshots.entries()) {
            try {
                if (!el || !el.isConnected) continue;
                if (restoreContent) {
                    if (snap.src !== undefined && el.tagName === "IMG") {
                        el.setAttribute("src", snap.src);
                    } else if (snap.html !== undefined && el.dataset?.amMode === "html") {
                        el.innerHTML = snap.html;
                    } else if (snap.text !== undefined && el.dataset?.amMode === "text") {
                        el.textContent = snap.text;
                    }
                    if (el.dataset?.amMode === "class") {
                        el.className = snap.className;
                    }
                    if (el.dataset?.amMode === "width") {
                        el.style.width = snap.width;
                    }
                    if (snap.title) el.setAttribute("title", snap.title);
                }
                delete el.dataset.amMode;
            } catch {}
        }
        domSnapshots.clear();
    };

    const isSingleViewOpen = () => {
        try {
            const singleEl = document.querySelector(".g-single");
            return !!(document.body.classList.contains("mq-playing") ||
                (singleEl && !singleEl.classList.contains("f-hide") && singleEl.offsetParent !== null));
        } catch {
            return false;
        }
    };

    const findPinfoTitleAndArtist = (pinfo) => {
        const jTitles = Array.from(pinfo.querySelectorAll(".j-title:not(.am-pinfo-mirror)"));
        const titleEl =
            jTitles[0] ||
            pinfo.querySelector("h3 .title:not(.am-pinfo-mirror), .title:not(.am-pinfo-mirror)") ||
            null;
        let artistEl = null;
        if (jTitles.length >= 2) {
            artistEl = jTitles[jTitles.length - 1];
        } else {
            const artistCandidate =
                pinfo.querySelector(".j-title:not(.am-pinfo-mirror):last-child .artist")?.closest?.(".j-title:not(.am-pinfo-mirror)") ||
                pinfo.querySelector(".bar .sub:not(.am-pinfo-mirror)") ||
                pinfo.querySelector(".info .sub:not(.am-pinfo-mirror)") ||
                pinfo.querySelector(".author:not(.am-pinfo-mirror)") ||
                pinfo.querySelector(".j-artist:not(.am-pinfo-mirror)") ||
                pinfo.querySelector(".artist:not(.am-pinfo-mirror)") ||
                null;
            if (artistCandidate && artistCandidate !== titleEl && !titleEl?.contains(artistCandidate)) {
                artistEl = artistCandidate;
            } else if (titleEl?.parentElement) {
                artistEl = Array.from(titleEl.parentElement.children).find(
                    (ch) =>
                        ch !== titleEl &&
                        !ch.contains(titleEl) &&
                        !ch.classList.contains("am-pinfo-mirror") &&
                        !ch.matches(".btns, .cover")
                ) || null;
            }
        }
        return { titleEl, artistEl };
    };

    const syncPinfoMirror = (origEl, role, text) => {
        if (!origEl || !origEl.parentElement) return;
        if (origEl.getAttribute("data-am-hidden") !== "1") {
            origEl.setAttribute("data-am-hidden", "1");
        }
        let mirror = origEl.parentElement.querySelector(`.am-pinfo-mirror[data-am-role="${role}"]`);
        if (!mirror) {
            mirror = document.createElement(origEl.tagName || "div");
            mirror.className = `${origEl.className || ""} am-pinfo-mirror`.trim();
            mirror.dataset.amRole = role;
            if (role === "artist") {
                const span = document.createElement("span");
                span.className = "artist";
                mirror.appendChild(span);
            } else if (role === "title") {
                const span = document.createElement("span");
                span.className = "am-mirror-text";
                mirror.appendChild(span);
            }
            origEl.after(mirror);
        }
        let target = mirror;
        if (role === "artist") {
            target = mirror.querySelector(".artist") || mirror;
        } else if (role === "title") {
            target = mirror.querySelector(".am-mirror-text");
            if (!target) {
                target = document.createElement("span");
                target.className = "am-mirror-text";
                mirror.prepend(target);
            }
        }
        if (target.textContent !== text) {
            target.textContent = text;
        }
        const wantTitle = role === "artist" ? `${text}（点击查看 Apple Music 歌手）` : text;
        if (mirror.getAttribute("title") !== wantTitle) {
            mirror.setAttribute("title", wantTitle);
        }
    };

    const closeAmCandidatePopover = () => {
        candidateLookupLoading = false;
        candidateLookupReqId = 0;
        try {
            document.getElementById("am-candidate-popover")?.remove();
        } catch {}
    };

    const getCurrentGreySwitcherState = () => {
        const useStandalone = Boolean(directAmActive && directPlayContext === "grey-direct" && standaloneGreyContext?.ncmSongId);
        if (useStandalone) {
            return {
                isStandalone: true,
                ncmSongId: String(standaloneGreyContext.ncmSongId),
                meta: standaloneGreyContext.meta || null,
                results: Array.isArray(standaloneGreyContext.results) ? standaloneGreyContext.results : [],
                chosenId: String(standaloneGreyContext.chosenId || directTrack?.id || "")
            };
        }
        if (amActive && activeNcmSongId) {
            return {
                isStandalone: false,
                ncmSongId: String(activeNcmSongId),
                meta: activeSongMeta || null,
                results: Array.isArray(currentSearchResults) ? currentSearchResults : [],
                chosenId: String(chosenTrackId || currentTrackInfo?.trackId || "")
            };
        }
        return null;
    };

    const syncAmSourceBadge = () => {
        try {
            const pinfo = document.querySelector(".m-pinfo");
            const show = amActive || (directAmActive && directPlayContext === "grey-direct");
            if (!pinfo || !show) {
                document.querySelectorAll(".am-source-pill").forEach((n) => n.remove());
                if (!show) closeAmCandidatePopover();
                return;
            }
            ensureAmBridgeStyles();
            const host =
                pinfo.querySelector(".am-pinfo-mirror[data-am-role='title']") ||
                pinfo.querySelector(".j-title:not(.am-pinfo-mirror):not([data-am-hidden='1'])") ||
                pinfo.querySelector("h3 .title, .title");
            if (!host) return;
            let pill = pinfo.querySelector(".am-source-pill");
            if (!pill) {
                pill = document.createElement("span");
                pill.className = "am-source-pill";
                pill.textContent = "AM";
                pill.title = "点击切换 Apple Music 候选版本";
                pill.addEventListener("mousedown", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                });
                pill.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    toggleAmCandidatePopover(pill);
                });
            }
            if (pill.parentElement !== host) {
                host.appendChild(pill);
            }
        } catch {}
    };

    const requestGreyCandidatesOnly = (st, forceSearch = false) => {
        if (!st || !st.ncmSongId || !wsConnected || !bridgeStatus.ready || !bridgeStatus.authorized) return;
        const meta = st.meta;
        const name = meta?.name || directTrack?.name || currentTrackInfo?.trackName || "";
        if (!name) return;
        const reqId = ++standaloneMatchReqSeq;
        candidateLookupReqId = reqId;
        candidateLookupLoading = true;
        renderAmCandidatePopover();
        sendCmd({
            action: "matchSong",
            reqId,
            candidatesOnly: true,
            forceSearch: !!forceSearch,
            songId: st.ncmSongId,
            name,
            artists: meta?.artists || (directTrack?.artistName ? [directTrack.artistName] : (currentTrackInfo?.artistName ? [currentTrackInfo.artistName] : [])),
            album: meta?.album || directTrack?.albumName || "",
            durationSec: meta?.durationSec || directDuration || lastDuration || activeDurationSec || 0
        });
    };

    const renderAmCandidatePopover = () => {
        const pop = document.getElementById("am-candidate-popover");
        if (!pop) return;
        const st = getCurrentGreySwitcherState();
        if (!st) {
            closeAmCandidatePopover();
            return;
        }
        pop.innerHTML = "";
        const head = document.createElement("div");
        head.className = "am-pop-head";
        const title = document.createElement("span");
        title.style.cssText = "font-weight:700;font-size:12px;";
        title.textContent = "切换 Apple Music 版本";
        const rescanBtn = document.createElement("button");
        rescanBtn.textContent = "🔄 重新搜索";
        rescanBtn.style.cssText = "padding:2px 8px;border-radius:5px;border:1px solid rgba(250,36,60,0.5);background:transparent;color:#fff;cursor:pointer;font-size:11px;";
        rescanBtn.onclick = (e) => {
            e.stopPropagation();
            requestGreyCandidatesOnly(st, true);
        };
        head.appendChild(title);
        head.appendChild(rescanBtn);
        pop.appendChild(head);

        if (candidateLookupLoading) {
            const msg = document.createElement("div");
            msg.style.cssText = "opacity:0.78;padding:10px 4px;text-align:center;";
            msg.textContent = "正在加载 Apple Music 候选版本...";
            pop.appendChild(msg);
            return;
        }

        if (!st.results || st.results.length === 0) {
            const msg = document.createElement("div");
            msg.style.cssText = "opacity:0.78;padding:10px 4px;text-align:center;";
            msg.textContent = "暂无候选列表，点击右上角「重新搜索」获取。";
            pop.appendChild(msg);
            return;
        }

        const list = document.createElement("div");
        list.className = "am-pop-list";
        for (const item of st.results) {
            const isChosen = String(item.id) === String(st.chosenId);
            const row = document.createElement("div");
            row.className = isChosen ? "am-pop-row is-active" : "am-pop-row";
            const info = document.createElement("div");
            info.style.cssText = "min-width:0;flex:1;";
            const n = document.createElement("div");
            n.style.cssText = `font-weight:${isChosen ? "700" : "500"};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
            n.textContent = item.name || "";
            const sub = document.createElement("div");
            sub.style.cssText = "font-size:11px;opacity:0.74;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            sub.textContent = `${item.artistName || ""} · ${item.albumName || ""} · ${formatTime(item.durationSec)}`;
            info.appendChild(n);
            info.appendChild(sub);
            const tag = document.createElement("span");
            tag.style.cssText = "font-size:10px;color:#ff5b6e;font-weight:600;flex-shrink:0;";
            tag.textContent = isChosen ? "当前" : "切换";
            row.appendChild(info);
            row.appendChild(tag);
            row.onclick = (e) => {
                e.stopPropagation();
                closeAmCandidatePopover();
                setManualTrack(st.ncmSongId, item.id);
                if (st.isStandalone && standaloneGreyContext) {
                    standaloneGreyContext.chosenId = String(item.id);
                    playDirectTrack(item, [item], "grey-direct", true);
                    notifyConfigUI();
                } else {
                    chosenTrackId = item.id;
                    playViaAppleMusic(st.ncmSongId, item.id);
                }
            };
            list.appendChild(row);
        }
        pop.appendChild(list);
    };

    const toggleAmCandidatePopover = (anchorEl) => {
        const existing = document.getElementById("am-candidate-popover");
        if (existing) {
            closeAmCandidatePopover();
            return;
        }
        const st = getCurrentGreySwitcherState();
        if (!st) return;
        ensureAmBridgeStyles();
        const pop = document.createElement("div");
        pop.id = "am-candidate-popover";
        pop.addEventListener("mousedown", (e) => e.stopPropagation());
        document.body.appendChild(pop);

        const rect = anchorEl?.getBoundingClientRect?.() || { left: 16, top: window.innerHeight - 80 };
        const left = Math.max(10, Math.min(rect.left, window.innerWidth - 322));
        pop.style.left = `${left}px`;
        pop.style.bottom = `${Math.max(76, window.innerHeight - rect.top + 10)}px`;

        if (!st.results || st.results.length === 0) {
            requestGreyCandidatesOnly(st, false);
        } else {
            renderAmCandidatePopover();
        }
    };

    const navigateToAmEntity = (kind, track) => {
        if (!track) return;
        const kw = kind === "album"
            ? String(track.albumName || track.name || "").trim()
            : String(track.artistName || "").trim();
        if (!kw) return;
        if (isSingleViewOpen()) {
            const closeBtn = document.querySelector(".g-single .close, .g-single .u-icn-down, .g-single .icn-down, .m-pinfo .cover .zoom");
            if (closeBtn) {
                try { closeBtn.click(); } catch {}
            }
        }
        searchCardCollapsed = false;
        searchCardTab = kind === "album" ? "albums" : "artists";
        searchDetailStack = [];
        try {
            location.hash = `#/m/search/?s=${encodeURIComponent(kw)}`;
        } catch {}
        setTimeout(() => {
            syncSearchCard();
            if (kind === "album" && track.albumId) {
                openAmAlbumDetail({
                    id: track.albumId,
                    name: track.albumName || "",
                    artistName: track.artistName || "",
                    artistId: track.artistId || "",
                    artworkUrl: track.artworkUrl || "",
                    artworkLargeUrl: track.artworkLargeUrl || ""
                });
            } else if (kind === "artist" && track.artistId) {
                openAmArtistDetail({
                    id: track.artistId,
                    name: track.artistName || ""
                });
            }
        }, 120);
    };

    const syncNativePlayerDom = () => {
        if (!directAmActive || !directTrack) return;
        ensureAmBridgeStyles();
        document.body.classList.add("am-no-comments");
        document.body.classList.add("am-direct-active");
        document.body.classList.remove("mq-playing-scroll");
        try {
            const sc = document.querySelector(".g-singlec-ct");
            if (sc && sc.scrollTop > 0) sc.scrollTop = 0;
        } catch {}

        const dur = Math.max(0, Number(directDuration || directTrack.durationSec || 0));
        const liveSec = getInterpolatedAmTime();
        const cur = Math.max(0, Math.min(Number(liveSec || directCurrentTime || 0), dur > 0 ? dur : Number(liveSec || directCurrentTime || 0)));
        const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
        const loved = isFavorite(directTrack.id);

        try {
            const pinfo = document.querySelector(".m-pinfo");
            if (pinfo) {
                const coverImg = pinfo.querySelector(".cover img");
                if (coverImg && directTrack.artworkUrl) {
                    saveDomSnap(coverImg);
                    coverImg.dataset.amMode = "src";
                    if (coverImg.getAttribute("src") !== directTrack.artworkUrl) {
                        coverImg.setAttribute("src", directTrack.artworkUrl);
                    }
                }
                const { titleEl, artistEl } = findPinfoTitleAndArtist(pinfo);
                if (titleEl) {
                    syncPinfoMirror(titleEl, "title", `${directTrack.name || ""}`);
                }
                if (artistEl) {
                    syncPinfoMirror(artistEl, "artist", directTrack.artistName || "Apple Music");
                }
                syncAmSourceBadge();
            }

            const lovedVal = loved ? "1" : "0";
            const wantLoveTitle = loved ? "取消喜欢" : "添加到我喜欢的音乐 (Apple Music)";
            document.querySelectorAll(AM_LOVE_BTN_SELECTOR).forEach((loveBtn) => {
                if (!("amOrigTitle" in loveBtn.dataset)) {
                    loveBtn.dataset.amOrigTitle = loveBtn.getAttribute("title") || "";
                }
                if (loveBtn.getAttribute("data-am-loved") !== lovedVal) {
                    loveBtn.setAttribute("data-am-loved", lovedVal);
                }
                if (loveBtn.getAttribute("title") !== wantLoveTitle) {
                    loveBtn.setAttribute("title", wantLoveTitle);
                }
            });

            const btnp = document.querySelector("#main-player .btnp");
            if (btnp) {
                saveDomSnap(btnp);
                btnp.dataset.amMode = "class";
                if (btnp.classList.contains("btnp-pause") !== !!directPlaying) {
                    btnp.classList.toggle("btnp-pause", !!directPlaying);
                }
                if (btnp.classList.contains("btnp-play") !== !directPlaying) {
                    btnp.classList.toggle("btnp-play", !directPlaying);
                }
            }

            const curBarStr = formatPlaylistDuration(cur);
            const durBarStr = formatPlaylistDuration(dur);
            const curStr = formatTime(cur);
            const timeNow = document.querySelector("#main-player time.now");
            if (timeNow) {
                saveDomSnap(timeNow);
                timeNow.dataset.amMode = "text";
                if (timeNow.textContent !== curBarStr) timeNow.textContent = curBarStr;
            }
            const timeAll = document.querySelector("#main-player time.all");
            if (timeAll) {
                saveDomSnap(timeAll);
                timeAll.dataset.amMode = "text";
                if (timeAll.textContent !== durBarStr) timeAll.textContent = durBarStr;
            }
            const rnpPassed = document.querySelector("#rnp-time-passed");
            if (rnpPassed) {
                saveDomSnap(rnpPassed);
                rnpPassed.dataset.amMode = "text";
                if (rnpPassed.textContent !== curStr) rnpPassed.textContent = curStr;
            }
            const restStr = `-${formatTime(Math.max(0, dur - cur))}`;
            const rnpRest = document.querySelector("#rnp-time-rest");
            if (rnpRest) {
                saveDomSnap(rnpRest);
                rnpRest.dataset.amMode = "text";
                if (rnpRest.textContent !== restStr) rnpRest.textContent = restStr;
            }

            const prgHas = document.querySelector("#main-player .prg .has");
            if (prgHas) {
                saveDomSnap(prgHas);
                prgHas.dataset.amMode = "width";
                const pctStr = `${pct.toFixed(2)}%`;
                if (prgHas.style.width !== pctStr) prgHas.style.width = pctStr;
            }

            const singleEl = document.querySelector(".g-single");
            const singleOpen = isSingleViewOpen();
            if (singleEl && singleOpen) {
                if (!singleEl.classList.contains("am-direct-single")) {
                    singleEl.classList.add("am-direct-single");
                }
                singleEl.querySelectorAll(".cdimg.loading").forEach((c) => c.classList.remove("loading"));
                const largeArt = directTrack.artworkLargeUrl || directTrack.artworkUrl || "";
                if (largeArt) {
                    const cdImgs = singleEl.querySelectorAll(".cdimg img, .cvr.j-curr img");
                    cdImgs.forEach((img) => {
                        saveDomSnap(img);
                        img.dataset.amMode = "src";
                        if (img.getAttribute("src") !== largeArt) {
                            img.setAttribute("src", largeArt);
                        }
                    });
                    if (!window.loadedPlugins?.RefinedNowPlaying && !singleEl.querySelector("canvas, #rnp-background")) {
                        let bg = singleEl.querySelector(".am-single-bg");
                        if (!bg) {
                            bg = document.createElement("div");
                            bg.className = "am-single-bg";
                            Object.assign(bg.style, {
                                position: "absolute",
                                inset: "0",
                                zIndex: "0",
                                pointerEvents: "none",
                                backgroundSize: "cover",
                                backgroundPosition: "center",
                                filter: "blur(48px) brightness(0.42)",
                                transform: "scale(1.15)"
                            });
                            singleEl.prepend(bg);
                        }
                        const bgUrl = `url("${largeArt.replace(/"/g, "")}")`;
                        if (bg.style.backgroundImage !== bgUrl) {
                            bg.style.backgroundImage = bgUrl;
                        }
                    }
                }
                const singleTitle =
                    singleEl.querySelector(".head .inf .title h1 .name .name-inner") ||
                    singleEl.querySelector(".head .inf .title h1 .name") ||
                    singleEl.querySelector(".head .inf .title h1");
                if (singleTitle) {
                    saveDomSnap(singleTitle);
                    singleTitle.dataset.amMode = "text";
                    if (singleTitle.textContent !== directTrack.name) {
                        singleTitle.textContent = directTrack.name || "";
                    }
                }
                const infoItems = singleEl.querySelectorAll(".head .inf .info ul li");
                infoItems.forEach((li) => {
                    const anchors = Array.from(li.querySelectorAll("a"));
                    if (anchors.length === 0) return;
                    const firstAnchor = anchors[0];
                    const txt = li.textContent || "";
                    const href = firstAnchor.getAttribute("href") || "";
                    let role = li.dataset.amInfoRole || "";
                    if (!role) {
                        if (txt.includes("专辑") || href.includes("/album") || li.classList.contains("album")) {
                            role = "album";
                        } else if (txt.includes("歌手") || href.includes("/artist") || li.classList.contains("artist")) {
                            role = "artist";
                        }
                        if (role) li.dataset.amInfoRole = role;
                    }
                    const wantText = role === "album" ? directTrack.albumName : role === "artist" ? directTrack.artistName : "";
                    if (!wantText) return;
                    saveDomSnap(li);
                    li.dataset.amMode = "html";
                    firstAnchor.dataset.amNoNav = "1";
                    firstAnchor.dataset.amNav = role;
                    if (firstAnchor.textContent !== wantText) {
                        firstAnchor.textContent = wantText;
                    }
                    const navTip = role === "album" ? `${wantText}（点击查看 Apple Music 专辑）` : `${wantText}（点击查看 Apple Music 歌手）`;
                    if (firstAnchor.getAttribute("title") !== navTip) {
                        firstAnchor.setAttribute("title", navTip);
                    }
                    for (let i = 1; i < anchors.length; i++) {
                        const prevNode = anchors[i].previousSibling;
                        if (prevNode && prevNode.nodeType === 3 && /^[\s/、,&]+$/.test(prevNode.nodeValue || "")) {
                            prevNode.remove();
                        }
                        anchors[i].remove();
                    }
                });
                if (lastSyncedSingleTrackId !== String(directTrack.id)) {
                    lastSyncedSingleTrackId = String(directTrack.id);
                    if (directLyricsState.trackId === String(directTrack.id) && directLyricsState.lines.length > 0) {
                        pushLyricsToRnp(directTrack.id, directLyricsState.lines, directLyricsState.source);
                    }
                }
            }
        } catch {}
    };

    const startNativeSyncLoop = () => {
        if (nativeSyncTimer) return;
        nativeSyncTimer = setInterval(() => {
            if (!directAmActive || !directTrack) {
                stopNativeSyncLoop();
                return;
            }
            installAmProxyPlayer();
            enforceNoNativeAudioLeak();
            syncNativePlayerDom();
        }, 800);
    };

    const stopNativeSyncLoop = () => {
        if (nativeSyncTimer) {
            clearInterval(nativeSyncTimer);
            nativeSyncTimer = null;
        }
    };

    const expandNowPlayingView = () => {
        const singleEl = document.querySelector(".g-single");
        if (singleEl && getComputedStyle(singleEl).display !== "none" && !singleEl.classList.contains("f-hide")) {
            syncNativePlayerDom();
            return;
        }
        const zoomBtn =
            document.querySelector(".m-pinfo .cover .zoom") ||
            document.querySelector(".m-pinfo .cover a") ||
            document.querySelector(".m-pinfo .cover");
        if (zoomBtn) {
            zoomBtn.click();
            setTimeout(() => {
                syncNativePlayerDom();
                const opened = document.querySelector(".g-single");
                if (!opened || getComputedStyle(opened).display === "none" || opened.classList.contains("f-hide")) {
                    showToast("请先在网易云中打开过任意一首歌后，再点击放大进入全屏页", false);
                }
            }, 180);
        } else {
            showToast("未找到左下角封面入口，请先加载任意一首歌", false);
        }
    };

    try {
        const playerSetting = JSON.parse(localStorage.getItem("NM_SETTING_PLAYER") || "{}");
        if (typeof playerSetting.volume === "number") {
            savedVolume = playerSetting.volume;
        }
    } catch {}

    const isEnabled = () => localStorage.getItem(STORAGE_ENABLED) !== "false";
    const setEnabled = (v) => {
        localStorage.setItem(STORAGE_ENABLED, v ? "true" : "false");
        notifyConfigUI();
    };

    const getManualMap = () => {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_MANUAL_MAP) || "{}");
        } catch {
            return {};
        }
    };

    const setManualTrack = (ncmId, amTrackId) => {
        if (!ncmId || !amTrackId) return;
        const map = getManualMap();
        map[String(ncmId)] = String(amTrackId);
        localStorage.setItem(STORAGE_MANUAL_MAP, JSON.stringify(map));
        notifyConfigUI();
    };

    const clearManualMap = () => {
        localStorage.removeItem(STORAGE_MANUAL_MAP);
        notifyConfigUI();
    };

    const getAutoCache = () => {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_AUTO_CACHE) || "{}");
        } catch {
            return {};
        }
    };

    const setAutoCache = (songId, trackData) => {
        if (!songId || !trackData?.trackId) return;
        const cache = getAutoCache();
        const key = String(songId);
        cache[key] = { ...trackData, ts: Date.now() };
        const keys = Object.keys(cache);
        if (keys.length > 500) {
            keys.sort((a, b) => (cache[a]?.ts || 0) - (cache[b]?.ts || 0));
            for (let i = 0; i < keys.length - 500; i++) {
                delete cache[keys[i]];
            }
        }
        localStorage.setItem(STORAGE_AUTO_CACHE, JSON.stringify(cache));
        notifyConfigUI();
    };

    const clearAutoCache = () => {
        localStorage.removeItem(STORAGE_AUTO_CACHE);
        notifyConfigUI();
    };

    const isMixShuffleEnabled = () => localStorage.getItem(STORAGE_MIX_SHUFFLE) !== "false";
    const setMixShuffleEnabled = (v) => {
        localStorage.setItem(STORAGE_MIX_SHUFFLE, v ? "true" : "false");
        notifyConfigUI();
    };

    const getMixCooldown = () => {
        const raw = localStorage.getItem(STORAGE_MIX_COOLDOWN);
        if (raw === null || raw === "") return 2;
        const n = Math.floor(Number(raw));
        return Number.isFinite(n) && n >= 0 && n <= 10 ? n : 2;
    };
    const setMixCooldown = (n) => {
        const v = Math.max(0, Math.min(10, Math.floor(Number(n) || 0)));
        localStorage.setItem(STORAGE_MIX_COOLDOWN, String(v));
        notifyConfigUI();
    };

    const getMixProbSetting = () => {
        const raw = localStorage.getItem(STORAGE_MIX_PROB);
        if (raw === "auto") return "auto";
        const v = Number(raw);
        return raw !== null && raw !== "" && Number.isFinite(v) && v > 0 && v <= 1 ? v : 0.15;
    };
    const getAutoMixProb = () => {
        const favCount = getFavorites().length;
        const ncmCount = Math.max(likedPlaylistBaseCount, likedNcmTracksMeta.length, 50);
        const ratio = favCount / Math.max(1, favCount + ncmCount);
        return Math.max(0.03, Math.min(0.45, ratio));
    };
    const getMixProb = () => {
        const setting = getMixProbSetting();
        return setting === "auto" ? getAutoMixProb() : setting;
    };
    const setMixProb = (v) => {
        localStorage.setItem(STORAGE_MIX_PROB, String(v));
        notifyConfigUI();
    };

    const isMixOnlyRandom = () => localStorage.getItem(STORAGE_MIX_ONLY_RANDOM) !== "false";
    const setMixOnlyRandom = (v) => {
        localStorage.setItem(STORAGE_MIX_ONLY_RANDOM, v ? "true" : "false");
        notifyConfigUI();
    };

    const getAmVolumeScale = () => {
        const raw = localStorage.getItem(STORAGE_VOLUME_SCALE);
        if (raw === null || raw === "") return 0.65;
        const n = Number(raw);
        if (!Number.isFinite(n)) return 0.65;
        return Math.max(0.25, Math.min(1.0, Math.round(n * 100) / 100));
    };

    const getEffectiveAmVolume = (baseVol = savedVolume) => {
        const base = Math.max(0, Math.min(1, Number(baseVol || 0)));
        return Math.max(0, Math.min(1, base * getAmVolumeScale()));
    };

    const applyAmVolumeScale = (v, rerender = true) => {
        const n = Number(v);
        const clamped = Number.isFinite(n) ? Math.max(0.25, Math.min(1.0, Math.round(n * 100) / 100)) : 0.65;
        localStorage.setItem(STORAGE_VOLUME_SCALE, String(clamped));
        sendCmd({ action: "volume", volume: getEffectiveAmVolume() });
        if (rerender) notifyConfigUI();
    };

    const popRandomAmFavorite = () => {
        const favs = getFavorites();
        if (favs.length === 0) return null;
        const favMap = new Map(favs.map((f) => [String(f.id), f]));
        amShuffleBag = amShuffleBag.filter((id) => favMap.has(String(id)));
        if (amShuffleBag.length === 0) {
            amShuffleBag = favs.map((f) => String(f.id));
            for (let i = amShuffleBag.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [amShuffleBag[i], amShuffleBag[j]] = [amShuffleBag[j], amShuffleBag[i]];
            }
            if (amShuffleBag.length > 1 && lastMixedAmId && String(amShuffleBag[amShuffleBag.length - 1]) === String(lastMixedAmId)) {
                [amShuffleBag[0], amShuffleBag[amShuffleBag.length - 1]] = [amShuffleBag[amShuffleBag.length - 1], amShuffleBag[0]];
            }
        }
        const nextId = amShuffleBag.pop();
        lastMixedAmId = nextId;
        return favMap.get(String(nextId)) || favs[0];
    };

    const getNcmPlayMode = () => {
        try {
            const typeBtn = document.querySelector("#main-player .type, .m-player .type, .m-playbar .type");
            if (typeBtn) {
                const sig = `${typeBtn.getAttribute("title") || ""} ${typeBtn.className || ""}`;
                if (/单曲|type-one|type-single|icn-one/i.test(sig)) return "single";
                if (/随机|心动|type-random|icn-shuffle/i.test(sig)) return "random";
                if (/顺序|列表|type-order|type-loop|type-repeat/i.test(sig)) return "list";
            }
        } catch {}
        try {
            const p = JSON.parse(localStorage.getItem("NM_SETTING_PLAYER") || "{}");
            const mode = p.mode ?? p.playMode;
            if (mode === 1 || mode === "single") return "single";
            if (mode === 2 || mode === "random") return "random";
        } catch {}
        return "list";
    };

    const isNcmSingleRepeatMode = () => getNcmPlayMode() === "single";

    const isNcmShuffleMode = () => {
        if (!isMixOnlyRandom()) return true;
        return getNcmPlayMode() === "random";
    };

    const shouldMixAmTrack = () =>
        isMixShuffleEnabled() &&
        !isNcmSingleRepeatMode() &&
        getFavorites().length > 0 &&
        wsConnected &&
        bridgeStatus.ready &&
        bridgeStatus.authorized &&
        isNcmShuffleMode();

    const advanceMixedQueue = (delta = 1) => {
        if (delta > 0 && getMixCooldown() === 0 && shouldMixAmTrack() && Math.random() < getMixProb()) {
            const nextAm = popRandomAmFavorite();
            if (nextAm) {
                playDirectTrack(nextAm, getFavorites(), "liked");
                return;
            }
        }
        markExpectNativeAutoplay();
        exitDirectForNativeSwitch();
        skipNextMixRoll = true;
        clickNativeControl(delta < 0 ? ".btnc-prv" : ".btnc-nxt");
    };

    const normalizeDurationSec = (raw) => {
        const n = Number(raw || 0);
        if (!Number.isFinite(n) || n <= 0) return 0;
        return n > 7200 ? Math.round(n / 1000) : n;
    };

    const getFavorites = () => {
        try {
            const list = JSON.parse(localStorage.getItem(STORAGE_FAVORITES) || "[]");
            if (!Array.isArray(list)) return [];
            let repaired = false;
            for (const it of list) {
                if (it && Number(it.durationSec) > 7200) {
                    it.durationSec = Math.round(Number(it.durationSec) / 1000);
                    repaired = true;
                }
            }
            if (repaired) {
                localStorage.setItem(STORAGE_FAVORITES, JSON.stringify(list));
            }
            return list;
        } catch {
            return [];
        }
    };

    const saveFavorites = (list) => {
        localStorage.setItem(STORAGE_FAVORITES, JSON.stringify(list));
    };

    const isFavorite = (trackId) => {
        if (!trackId) return false;
        return getFavorites().some((it) => String(it.id) === String(trackId));
    };

    const escHtml = (s) => String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const formatTime = (sec) => {
        const s = Math.max(0, Math.floor(normalizeDurationSec(sec)));
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${m}:${r < 10 ? "0" : ""}${r}`;
    };

    const STORAGE_LIKED_PID = "amBridge.likedPid";
    const STORAGE_LIKED_TOP_IDS = "amBridge.likedNcmTopIds";
    let likedPlaylistId = localStorage.getItem(STORAGE_LIKED_PID) || "";
    let likedNcmTracksMeta = (() => {
        try {
            const arr = JSON.parse(localStorage.getItem(STORAGE_LIKED_TOP_IDS) || "[]");
            return Array.isArray(arr) ? arr.map((id) => ({ id: String(id), t: 0 })) : [];
        } catch {
            return [];
        }
    })();
    let isMutatingLikedDom = false;

    const backfillFavoriteAddedAt = () => {
        const list = getFavorites();
        let changed = false;
        const now = Date.now();
        const chain = likedNcmTracksMeta.slice(0, 6).map((x) => x.id);
        for (let i = 0; i < list.length; i++) {
            const it = list[i];
            if (!it.addedAt) {
                it.addedAt = now - i * 1000;
                changed = true;
            }
            if ((!Array.isArray(it.anchorChain) || it.anchorChain.length === 0) && chain.length > 0) {
                it.anchorChain = chain;
                changed = true;
            }
        }
        if (changed) saveFavorites(list);
    };

    const formatPlaylistDuration = (sec) => {
        const s = Math.max(0, Math.floor(normalizeDurationSec(sec)));
        const m = String(Math.floor(s / 60)).padStart(2, "0");
        const r = String(s % 60).padStart(2, "0");
        return `${m}:${r}`;
    };

    const extractCurrentPlaylistId = () => {
        try {
            const hash = String(location.hash || "");
            if (!hash.includes("/playlist")) return "";
            const qIdx = hash.indexOf("?");
            if (qIdx >= 0) {
                const params = new URLSearchParams(hash.slice(qIdx + 1));
                const id = params.get("id");
                if (id) return String(id).trim();
            }
            const plRoot = document.querySelector(".m-plylist_playlist, .m-plylist-pl2")?.closest?.("[data-rid]");
            if (plRoot?.dataset?.rid) return String(plRoot.dataset.rid);
        } catch {}
        return "";
    };

    const getVisibleLikedPlaylistRoot = () => {
        try {
            const el = document.getElementById("page_mine_like_music");
            if (el && !el.classList.contains("f-hide") && getComputedStyle(el).display !== "none") {
                const rect = el.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) return el;
            }
        } catch {}
        return null;
    };

    const isViewingLikedPlaylist = () => {
        if (getVisibleLikedPlaylistRoot()) return true;
        const hash = String(location.hash || "");
        if (!hash.includes("/playlist")) return false;
        const pid = extractCurrentPlaylistId();
        if (pid) return String(pid) === String(likedPlaylistId);
        try {
            const h2 = document.querySelector(".m-plylist_playlist h2, .u-tit .f-ff2, .g-mn h2");
            if (h2 && String(h2.textContent || "").trim() === "我喜欢的音乐") return true;
        } catch {}
        return false;
    };

    const getLikedPlaylistListEl = () => {
        const root = getVisibleLikedPlaylistRoot();
        if (root) {
            const el = root.querySelector(".m-plylist-pl2 ul .lst, .m-plylist_playlist .lst");
            if (el) return el;
        }
        if (!isViewingLikedPlaylist()) return null;
        return document.querySelector(".m-plylist-pl2 ul .lst") || document.querySelector(".m-plylist_playlist .lst");
    };

    const syncLikedPlaylistPlayingState = () => {
        try {
            const lst = getLikedPlaylistListEl();
            if (!lst) return;
            const curDirectId = directAmActive && directTrack ? String(directTrack.id) : "";
            lst.querySelectorAll("li.itm.am-fav-item").forEach((li) => {
                const isThis = !!curDirectId && li.dataset.amTrackId === curDirectId;
                li.classList.toggle("z-play", isThis && directPlaying);
                li.classList.toggle("z-pause", isThis && !directPlaying);
            });
            if (directAmActive) {
                lst.querySelectorAll("li.itm:not(.am-fav-item).z-play, li.itm:not(.am-fav-item).z-pause").forEach((li) => {
                    li.classList.remove("z-play", "z-pause");
                });
            }
        } catch {}
    };

    const closeAmContextMenu = () => {
        try {
            document.getElementById("am-context-menu")?.remove();
        } catch {}
    };

    const copyTextToClipboard = async (text) => {
        const val = String(text || "");
        if (!val) return false;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(val);
                return true;
            }
        } catch {}
        try {
            const ta = document.createElement("textarea");
            ta.value = val;
            ta.style.cssText = "position:fixed;left:-9999px;top:-9999px;opacity:0;";
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand("copy");
            ta.remove();
            return ok;
        } catch {
            return false;
        }
    };

    const showAmFavContextMenu = (clientX, clientY, fav, fullFavList) => {
        ensureAmBridgeStyles();
        closeAmContextMenu();
        if (!fav || !fav.id) return;

        const menu = document.createElement("div");
        menu.id = "am-context-menu";
        const isCurrent = directAmActive && directTrack && String(directTrack.id) === String(fav.id);

        const addItem = (label, onClick, danger = false) => {
            const item = document.createElement("div");
            item.className = danger ? "am-ctx-item am-ctx-danger" : "am-ctx-item";
            item.textContent = label;
            item.addEventListener("mousedown", (ev) => ev.stopPropagation());
            item.addEventListener("click", (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                closeAmContextMenu();
                onClick();
            });
            menu.appendChild(item);
        };

        const addSep = () => {
            const sep = document.createElement("div");
            sep.className = "am-ctx-sep";
            menu.appendChild(sep);
        };

        if (isCurrent) {
            addItem(directPlaying ? "⏸ 暂停播放" : "▶ 继续播放", () => handleDirectPlayPause());
        } else {
            addItem("▶ 立即播放", () => playDirectTrack(fav, fullFavList, "liked"));
            addItem("⏭ 下一首播放", () => enqueueAmUpNext(fav));
        }

        const songCopyText = fav.artistName ? `${fav.name || ""} - ${fav.artistName}` : `${fav.name || ""}`;
        addItem("📋 复制歌名与歌手", async () => {
            const ok = await copyTextToClipboard(songCopyText);
            showToast(ok ? "已复制歌名与歌手" : "复制失败", !ok);
        });

        if (fav.albumName) {
            addItem("💿 复制专辑名", async () => {
                const ok = await copyTextToClipboard(fav.albumName);
                showToast(ok ? "已复制专辑名" : "复制失败", !ok);
            });
        }

        addSep();
        addItem("💔 从我喜欢的音乐移除", () => toggleFavorite(fav), true);

        menu.style.left = `${clientX}px`;
        menu.style.top = `${clientY}px`;
        document.body.appendChild(menu);

        const rect = menu.getBoundingClientRect();
        const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
        const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
        menu.style.left = `${Math.max(8, Math.min(clientX, maxLeft))}px`;
        menu.style.top = `${Math.max(8, Math.min(clientY, maxTop))}px`;
    };

    const setLikedEmptyTipHidden = (container, hidden, lst = null, restoreAncestors = true) => {
        try {
            if (!container) return;
            const tips = container.querySelectorAll(".n-nmusic, .j-empty, .u-empty");
            tips.forEach((el) => {
                if (hidden) {
                    if (el.getAttribute("data-am-empty-hidden") !== "1") {
                        el.dataset.amPrevDisplay = el.style.display || "";
                        el.setAttribute("data-am-empty-hidden", "1");
                    }
                    el.style.display = "none";
                } else if (el.getAttribute("data-am-empty-hidden") === "1") {
                    el.style.display = el.dataset.amPrevDisplay || "";
                    el.removeAttribute("data-am-empty-hidden");
                    delete el.dataset.amPrevDisplay;
                }
            });
            if (hidden && lst) {
                let cur = lst;
                while (cur && cur !== container && cur !== document.body) {
                    if (cur.classList?.contains("f-hide")) {
                        cur.classList.remove("f-hide");
                        cur.setAttribute("data-am-unhidden-cls", "1");
                    }
                    if (cur.style?.display === "none") {
                        cur.style.display = "";
                        cur.setAttribute("data-am-unhidden-disp", "1");
                    }
                    cur = cur.parentElement;
                }
            } else if (!hidden) {
                container.querySelectorAll("[data-am-unhidden-cls='1']").forEach((el) => {
                    if (restoreAncestors) el.classList.add("f-hide");
                    el.removeAttribute("data-am-unhidden-cls");
                });
                container.querySelectorAll("[data-am-unhidden-disp='1']").forEach((el) => {
                    if (restoreAncestors) el.style.display = "none";
                    el.removeAttribute("data-am-unhidden-disp");
                });
            }
        } catch {}
    };

    const setCellTextPreservingStyle = (cell, text) => {
        if (!cell) return;
        const box = cell.querySelector(".f-thide, .text") || cell;
        const sample = box.querySelector("a, span");
        const cls = sample
            ? Array.from(sample.classList).filter((c) => !/icn|ico|vip|sq|mv/i.test(c)).join(" ")
            : "s-fc3";
        box.innerHTML = `<span class="${escHtml(cls || "s-fc3")}" title="${escHtml(text)}">${escHtml(text)}</span>`;
        if (cell.hasAttribute("title")) {
            cell.setAttribute("title", text);
        }
    };

    const buildAmPlaylistRow = (proto, fav, colOffsets, fullFavList) => {
        const li = proto.cloneNode(true);
        li.classList.remove("z-dis", "z-play", "z-pause", "z-sel", "js-selected", "j-dis");
        li.classList.add("am-fav-item", "cover-initialized");
        ["data-res-id", "data-res-action", "data-res-type", "data-res-from", "data-res-data"].forEach((attr) => {
            li.removeAttribute(attr);
            li.querySelectorAll(`[${attr}]`).forEach((n) => n.removeAttribute(attr));
        });
        li.dataset.amTrackId = String(fav.id);

        const rawTitleEl = li.querySelector(".title");
        const titleCol = rawTitleEl ? (rawTitleEl.closest(".td") || rawTitleEl) : null;
        const rowCols = titleCol && titleCol.parentElement
            ? Array.from(titleCol.parentElement.children)
            : Array.from(li.querySelectorAll(".td"));
        const titlePos = titleCol ? rowCols.indexOf(titleCol) : -1;

        if (titleCol) {
            const coverHost = rawTitleEl || titleCol;
            coverHost.classList.add("cover-loaded");
            let coverImg = titleCol.querySelector("img.cover") || (coverHost.children[0] instanceof HTMLImageElement ? coverHost.children[0] : null);
            if (fav.artworkUrl) {
                if (!coverImg) {
                    coverImg = document.createElement("img");
                    coverImg.classList.add("cover");
                    coverHost.prepend(coverImg);
                }
                coverImg.src = fav.artworkUrl;
                coverImg.style.objectFit = "cover";
            } else if (coverImg) {
                coverImg.remove();
            }

            const titEl = titleCol.querySelector(".tit") || coverHost;
            titleCol.querySelectorAll(".ico, [class*='u-icn'], [class*='icn-'], [class*='vip'], [class*='sq'], [class*='mv'], [class*='hires'], .tag, .alias, .s-fc8").forEach((n) => {
                if (n !== coverImg && n !== titEl && !n.contains(titEl) && !n.contains(coverImg)) {
                    n.remove();
                }
            });
            for (const ch of Array.from(coverHost.children)) {
                if (ch !== coverImg && ch !== titEl && !ch.contains(titEl) && !ch.contains(coverImg)) {
                    ch.remove();
                }
            }
            if (titleCol !== coverHost) {
                for (const ch of Array.from(titleCol.children)) {
                    if (ch !== coverHost && ch !== coverImg && ch !== titEl && !ch.contains(titEl) && !ch.contains(coverImg)) {
                        ch.remove();
                    }
                }
            }
            Array.from(titEl.children).forEach((ch) => {
                if (ch !== coverImg) ch.remove();
            });
            titEl.innerHTML = `<span class="s-fc1" title="${escHtml(fav.name)}">${escHtml(fav.name || "")}</span><span class="am-pl-tag">AM</span>`;
        }

        const artistCell = titlePos >= 0 ? rowCols[titlePos + colOffsets.dArtist] : null;
        const albumCell = titlePos >= 0 ? rowCols[titlePos + colOffsets.dAlbum] : null;
        let durCell = titlePos >= 0 ? rowCols[titlePos + colOffsets.dDur] : null;
        if (!durCell || !/\d+:\d{2}/.test(durCell.textContent || "")) {
            durCell = rowCols.find((c, idx) => idx > titlePos && /^\s*\d{1,3}:\d{2}\s*$/.test(c.textContent || "")) ||
                li.querySelector(".u-dur") ||
                durCell;
        }

        setCellTextPreservingStyle(artistCell, fav.artistName || "Apple Music");
        setCellTextPreservingStyle(albumCell, fav.albumName || "");
        if (durCell && durCell !== titleCol && durCell !== artistCell && durCell !== albumCell) {
            const formattedDur = formatPlaylistDuration(fav.durationSec);
            if (durCell.children.length === 1 && durCell.children[0].children.length === 0) {
                durCell.children[0].textContent = formattedDur;
            } else {
                durCell.textContent = formattedDur;
            }
        }

        const loveIcon = li.querySelector(".u-icn-lov, .ico-loved, .icn-lov, [class*='lov'], .flow span, .flow a");
        if (loveIcon) {
            loveIcon.title = "从「我的 AM 喜欢」移除";
            loveIcon.style.cursor = "pointer";
            loveIcon.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleFavorite(fav);
            }, true);
        }

        li.addEventListener("click", (e) => {
            e.stopPropagation();
            if (loveIcon && (e.target === loveIcon || loveIcon.contains(e.target))) return;
            const parentLst = li.closest(".lst");
            parentLst?.querySelectorAll("li.itm.z-sel, li.itm.js-selected").forEach((r) => {
                r.classList.remove("z-sel", "js-selected");
            });
            li.classList.add("z-sel");
        });

        li.addEventListener("dblclick", (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (loveIcon && (e.target === loveIcon || loveIcon.contains(e.target))) return;
            playDirectTrack(fav, fullFavList, "liked");
        });

        li.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const parentLst = li.closest(".lst");
            parentLst?.querySelectorAll("li.itm.z-sel, li.itm.js-selected").forEach((r) => {
                r.classList.remove("z-sel", "js-selected");
            });
            li.classList.add("z-sel");
            showAmFavContextMenu(e.clientX, e.clientY, fav, fullFavList);
        });

        return li;
    };

    const injectAmFavoritesIntoLikedPlaylist = (force = false) => {
        if (isMutatingLikedDom) return;
        const hash = String(location.hash || "");
        if (!hash.includes("/playlist") && !document.getElementById("page_mine_like_music")) return;

        const pid = extractCurrentPlaylistId();
        if (!isViewingLikedPlaylist()) return;
        const visibleLikedRoot = getVisibleLikedPlaylistRoot();
        const headingText = String(document.querySelector(".m-plylist_playlist h2, .u-tit .f-ff2, .g-mn h2")?.textContent || "").trim();
        if (pid && String(pid) !== String(likedPlaylistId) && (visibleLikedRoot || headingText === "我喜欢的音乐")) {
            likedPlaylistId = String(pid);
            localStorage.setItem(STORAGE_LIKED_PID, likedPlaylistId);
        }

        const lst = getLikedPlaylistListEl();
        if (!lst) return;

        const schInput = document.querySelector(".m-plylist_playlist .u-sch input, .m-plylist-pl2 .u-sch input, input[placeholder*='搜索歌单']");
        const q = String(schInput?.value || "").trim().toLowerCase();
        const allFavs = getFavorites();
        const filteredFavs = q
            ? allFavs.filter((f) => `${f.name || ""} ${f.artistName || ""} ${f.albumName || ""}`.toLowerCase().includes(q))
            : allFavs;

        const nativeLis = Array.from(lst.querySelectorAll("li.itm:not(.am-fav-item)"));
        if (nativeLis.length === 0 && (!q || !cachedLikedRowProto)) return;

        if (!q) {
            const domIds = nativeLis.map((nli) => String(nli.dataset.resId || nli.getAttribute("data-res-id") || "")).filter(Boolean);
            if (domIds.length > 0) {
                const topSig = domIds.slice(0, 6).join(",");
                const oldTopSig = likedNcmTracksMeta.slice(0, 6).map((x) => x.id).join(",");
                if (domIds.length >= likedNcmTracksMeta.length || topSig !== oldTopSig) {
                    const oldTsMap = new Map(likedNcmTracksMeta.map((x) => [x.id, x.t]));
                    likedNcmTracksMeta = domIds.map((id) => ({ id, t: oldTsMap.get(id) || 0 }));
                    localStorage.setItem(STORAGE_LIKED_TOP_IDS, JSON.stringify(domIds.slice(0, 40)));
                }
                backfillFavoriteAddedAt();
            }
        }

        const sig = `${pid || likedPlaylistId}|${q}|${nativeLis.length}|${filteredFavs.map((f) => `${f.id}:${f.addedAt || 0}`).join(",")}`;
        if (!force && lst.dataset.amInjectedSig === sig && (filteredFavs.length === 0 || lst.querySelector("li.am-fav-item"))) {
            syncLikedPlaylistPlayingState();
            return;
        }

        isMutatingLikedDom = true;
        try {
            lst.querySelectorAll("li.am-fav-item").forEach((n) => n.remove());

            const cleanNativeLis = Array.from(lst.querySelectorAll("li.itm:not(.am-fav-item)"));
            const tipContainer = visibleLikedRoot || lst.closest(".m-plylist_playlist, .m-plylist-pl2") || document;

            if (cleanNativeLis.length === 0) {
                if (q && cachedLikedRowProto && filteredFavs.length > 0) {
                    setLikedEmptyTipHidden(tipContainer, true, lst, true);
                    const targetHost = lst.querySelector(".pl-di") || lst;
                    const sortedFavs = [...filteredFavs].sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0));
                    const offsets = cachedLikedColOffsets || { dArtist: 1, dAlbum: 2, dDur: 3 };
                    for (const fav of sortedFavs) {
                        targetHost.appendChild(buildAmPlaylistRow(cachedLikedRowProto, fav, offsets, allFavs));
                    }
                    lst.dataset.amInjectedSig = sig;
                    syncLikedPlaylistPlayingState();
                } else {
                    setLikedEmptyTipHidden(tipContainer, false, lst, true);
                    lst.dataset.amInjectedSig = sig;
                }
                return;
            }

            setLikedEmptyTipHidden(tipContainer, false, lst, false);

            if (filteredFavs.length > 0) {
                const proto = cleanNativeLis.find((li) => !li.classList.contains("z-dis") && !li.classList.contains("z-play") && !li.classList.contains("z-pause")) || cleanNativeLis[0];
                const headEl = document.querySelector("#page_mine_like_music .m-plylist .head, .m-plylist_playlist .head, .m-plylist-pl2 .head");
                const headCols = headEl ? Array.from(headEl.children) : [];
                const hTitle = headCols.findIndex((c) => /标题/.test(c.textContent || ""));
                const hArtist = headCols.findIndex((c) => /歌手/.test(c.textContent || ""));
                const hAlbum = headCols.findIndex((c) => /专辑/.test(c.textContent || ""));
                const hDur = headCols.findIndex((c) => /时间|时长/.test(c.textContent || ""));
                const colOffsets = {
                    dArtist: (hTitle >= 0 && hArtist > hTitle) ? (hArtist - hTitle) : 1,
                    dAlbum: (hTitle >= 0 && hAlbum > hTitle) ? (hAlbum - hTitle) : 2,
                    dDur: (hTitle >= 0 && hDur > hTitle) ? (hDur - hTitle) : 3
                };
                cachedLikedRowProto = proto.cloneNode(true);
                cachedLikedColOffsets = colOffsets;

                const nativeById = new Map();
                for (const nli of cleanNativeLis) {
                    const rid = nli.dataset.resId || nli.getAttribute("data-res-id") || "";
                    if (rid) nativeById.set(String(rid), nli);
                }

                const ncmIndexMap = new Map(likedNcmTracksMeta.map((x, i) => [x.id, i]));
                const hasTimestamps = likedNcmTracksMeta.some((x) => x.t > 1000000000000);
                const sortedFavs = [...filteredFavs].sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0));

                const groupedSlots = new Map();
                for (const fav of sortedFavs) {
                    let slotIdx = 0;
                    if (hasTimestamps && fav.addedAt && likedNcmTracksMeta.length > 0) {
                        const found = likedNcmTracksMeta.findIndex((x) => Number(fav.addedAt) >= x.t);
                        slotIdx = found >= 0 ? found : likedNcmTracksMeta.length;
                    } else if (Array.isArray(fav.anchorChain) && fav.anchorChain.length > 0) {
                        let matched = -1;
                        for (const aid of fav.anchorChain) {
                            if (ncmIndexMap.has(String(aid))) {
                                matched = ncmIndexMap.get(String(aid));
                                break;
                            }
                        }
                        slotIdx = matched >= 0 ? matched : 0;
                    }
                    if (!groupedSlots.has(slotIdx)) groupedSlots.set(slotIdx, []);
                    groupedSlots.get(slotIdx).push(fav);
                }

                const slotKeys = Array.from(groupedSlots.keys()).sort((a, b) => b - a);
                for (const slotIdx of slotKeys) {
                    let beforeNode = null;
                    if (slotIdx < cleanNativeLis.length) {
                        const targetMeta = likedNcmTracksMeta[slotIdx];
                        beforeNode = (targetMeta && nativeById.get(targetMeta.id)) || cleanNativeLis[slotIdx];
                    }
                    const items = groupedSlots.get(slotIdx) || [];
                    for (const fav of items) {
                        const row = buildAmPlaylistRow(proto, fav, colOffsets, allFavs);
                        if (beforeNode && beforeNode.parentElement) {
                            beforeNode.parentElement.insertBefore(row, beforeNode);
                        } else {
                            const lastTarget = cleanNativeLis[cleanNativeLis.length - 1]?.parentElement || lst;
                            lastTarget.appendChild(row);
                        }
                    }
                }
            }

            const chunks = Array.from(lst.children).filter((el) => el.classList && el.classList.contains("pl-di"));
            if (chunks.length > 0) {
                const allLis = Array.from(lst.querySelectorAll("li.itm"));
                const neededChunks = Math.max(1, Math.ceil(allLis.length / 20));
                while (chunks.length < neededChunks) {
                    const div = document.createElement("div");
                    div.className = chunks[0].className || "pl-di";
                    lst.appendChild(div);
                    chunks.push(div);
                }
                for (let c = 0; c < neededChunks; c++) {
                    const chunkEl = chunks[c];
                    const slice = allLis.slice(c * 20, (c + 1) * 20);
                    let dirty = chunkEl.children.length !== slice.length;
                    if (!dirty) {
                        for (let k = 0; k < slice.length; k++) {
                            if (chunkEl.children[k] !== slice[k]) {
                                dirty = true;
                                break;
                            }
                        }
                    }
                    if (dirty) {
                        for (const node of slice) {
                            chunkEl.appendChild(node);
                        }
                    }
                }
                for (let c = neededChunks; c < chunks.length; c++) {
                    chunks[c].remove();
                }
                try {
                    window.dispatchEvent(new Event("resize"));
                } catch {}
            }

            try {
                const countSpans = document.querySelectorAll(".m-plylist_playlist .sub span, .m-plylist_playlist .u-info span, .g-mn .head span");
                for (const sp of countSpans) {
                    const m = String(sp.textContent || "").match(/^(\s*歌曲[:：]\s*)(\d+)(.*)$/);
                    if (m) {
                        if (!sp.dataset.amBaseCount || sp.textContent !== sp.dataset.amLastWritten) {
                            sp.dataset.amBaseCount = m[2];
                        }
                        const base = Number(sp.dataset.amBaseCount);
                        if (Number.isFinite(base)) {
                            likedPlaylistBaseCount = base;
                            const want = `${m[1]}${base + allFavs.length}${m[3]}`;
                            if (sp.textContent !== want) sp.textContent = want;
                            sp.dataset.amLastWritten = want;
                        }
                        break;
                    }
                }
                if (likedPlaylistBaseCount <= 0) {
                    likedPlaylistBaseCount = Math.max(likedPlaylistBaseCount, cleanNativeLis.length);
                }
            } catch {}

            if (!q) {
                try {
                    const order = [];
                    lst.querySelectorAll("li.itm").forEach((li) => {
                        if (li.classList.contains("am-fav-item")) {
                            const id = String(li.dataset.amTrackId || "");
                            if (id) order.push({ type: "am", id });
                        } else {
                            const id = String(li.dataset.resId || li.getAttribute("data-res-id") || "");
                            if (id) order.push({ type: "ncm", id });
                        }
                    });
                    if (order.length > 0) cachedLikedMixedOrder = order;
                } catch {}
            }

            lst.dataset.amInjectedSig = sig;
            syncLikedPlaylistPlayingState();
        } finally {
            isMutatingLikedDom = false;
        }
    };

    const toggleFavorite = (track) => {
        if (!track || !track.id) return;
        const idStr = String(track.id);
        const list = getFavorites();
        const idx = list.findIndex((it) => String(it.id) === idStr);
        if (idx >= 0) {
            list.splice(idx, 1);
            saveFavorites(list);
            showToast("已从「我的 AM 喜欢」移除");
        } else {
            list.unshift({
                id: idStr,
                name: track.name || track.trackName || "",
                artistName: track.artistName || "",
                albumName: track.albumName || "",
                durationSec: normalizeDurationSec(track.durationSec || Math.round(track.duration || 0)),
                artworkUrl: track.artworkUrl || "",
                artworkLargeUrl: track.artworkLargeUrl || "",
                addedAt: Date.now(),
                anchorChain: likedNcmTracksMeta.slice(0, 6).map((x) => x.id)
            });
            saveFavorites(list);
            if (wsConnected && bridgeStatus.authorized) {
                showToast("已加入「我的 AM 喜欢」，正在同步到 Apple Music...");
                sendCmd({ action: "loveTrack", reqId: ++searchReqSeq, trackId: idStr });
            } else {
                showToast("已保存在本地「我的 AM 喜欢」");
            }
        }
        renderSearchCard();
        updateDirectPlayerUI();
        syncNativePlayerDom();
        injectAmFavoritesIntoLikedPlaylist(true);
        if (directAmActive && directTrack && String(directTrack.id) === idStr) {
            callNativePlayer("player.setLikeMark", [isFavorite(idStr) ? 1 : 0]);
        }
        notifyConfigUI();
    };

    const notifyConfigUI = () => {
        for (const fn of configListeners) {
            try { fn(); } catch {}
        }
        updateBadge();
    };

    const showToast = (msg, isError = false) => {
        try {
            const el = document.createElement("div");
            el.textContent = msg;
            Object.assign(el.style, {
                position: "fixed",
                left: "20px",
                bottom: "82px",
                zIndex: "999999",
                padding: "8px 14px",
                borderRadius: "8px",
                fontSize: "12px",
                color: "#fff",
                background: isError ? "rgba(210, 45, 70, 0.92)" : "rgba(30, 30, 36, 0.9)",
                boxShadow: "0 4px 14px rgba(0,0,0,0.3)",
                backdropFilter: "blur(8px)",
                transition: "opacity 0.25s ease",
                pointerEvents: "none"
            });
            document.body.appendChild(el);
            setTimeout(() => { el.style.opacity = "0"; }, 2800);
            setTimeout(() => { el.remove(); }, 3100);
        } catch {}
    };

    const updateBadge = () => {};

    const updateDirectPlayerUI = () => {
        try {
            document.getElementById("am-direct-player")?.remove();
        } catch {}
    };

    const stopDirectPlayback = (pauseBridge = true) => {
        setAudioOwner("none", "stopDirectPlayback");
        directAmActive = false;
        directPlaying = false;
        directTrack = null;
        directCurrentTime = 0;
        directDuration = 0;
        directLyricsState = { trackId: null, lines: [], source: "" };
        directLrclibRequestedFor = null;
        lastSyncedSingleTrackId = null;
        standaloneGreyContext = null;
        pauseAmClock();
        resetSeekState();
        stopNativeSyncLoop();
        stopDesktopLyricLoop();
        restoreNativePlayerDom(true);
        restoreRealAudioPlayer();
        syncDesktopLyricsPlayState(false);
        if (pauseBridge) {
            sendCmd({ action: "pause" });
        }
        updateDirectPlayerUI();
        renderSearchCard();
        syncLikedPlaylistPlayingState();
        scheduleNativeBarResync();
    };

    const scheduleNativeBarResync = () => {
        const resyncOnce = () => {
            if (directAmActive || amActive) return;
            try {
                const playing = betterncm.ncm.getPlaying();
                const song = playing?.song || playing?.data;
                if (!song || !song.name) return;
                const songName = song.name || "";
                const artists = (song.artists || song.ar || []).map((a) => a.name).filter(Boolean).join(" / ");
                const albumName = song.album?.name || song.al?.name || "";
                const albumId = song.album?.id || song.al?.id || "";
                const picUrl = song.album?.picUrl || song.al?.picUrl || "";
                const durMs = Math.max(1000, Number(song.duration || song.dt || 0));
                const sid = String(song.id || "");
                const playId = lastSeenNativePlayId || sid;
                const fullTitle = artists ? `${songName} - ${artists}` : songName;

                if (document.title !== fullTitle) document.title = fullTitle;

                const pinfo = document.querySelector(".m-pinfo");
                if (pinfo) {
                    const coverImg = pinfo.querySelector(".cover img");
                    if (coverImg && picUrl) {
                        const curSrc = coverImg.getAttribute("src") || "";
                        if (!curSrc || curSrc.includes("mzstatic.com") || curSrc.includes("127.0.0.1:19688")) {
                            coverImg.setAttribute("src", `orpheus://cache/?${picUrl}?param=64y64`);
                        }
                    }
                }

                const timeAll = document.querySelector("#main-player time.all");
                const durBarStr = formatPlaylistDuration(durMs / 1000);
                if (timeAll && durMs > 0 && timeAll.textContent !== durBarStr) {
                    timeAll.textContent = durBarStr;
                }

                const singleEl = document.querySelector(".g-single");
                if (singleEl) {
                    if (picUrl) {
                        singleEl.querySelectorAll(".cdimg img, .cvr.j-curr img").forEach((img) => {
                            const curSrc = img.getAttribute("src") || "";
                            if (!curSrc || curSrc.includes("mzstatic.com") || curSrc.includes("127.0.0.1:19688")) {
                                img.setAttribute("src", `orpheus://cache/?${picUrl}?param=400y400`);
                            }
                        });
                    }
                    const singleTitle =
                        singleEl.querySelector(".head .inf .title h1 .name .name-inner") ||
                        singleEl.querySelector(".head .inf .title h1 .name") ||
                        singleEl.querySelector(".head .inf .title h1");
                    if (singleTitle && songName && singleTitle.textContent !== songName) {
                        singleTitle.textContent = songName;
                    }
                    singleEl.querySelectorAll(".head .inf .info ul li").forEach((li) => {
                        const anchor = li.querySelector("a");
                        if (!anchor) return;
                        anchor.removeAttribute("data-am-no-nav");
                        const role = li.dataset.amInfoRole || "";
                        const txt = li.textContent || "";
                        if ((role === "album" || (!anchor.getAttribute("href") && txt.includes("专辑"))) && albumName) {
                            if (anchor.textContent !== albumName) anchor.textContent = albumName;
                        } else if ((role === "artist" || (!anchor.getAttribute("href") && txt.includes("歌手"))) && artists) {
                            if (anchor.textContent !== artists) anchor.textContent = artists;
                        }
                    });
                }

                if (window.currentLyrics && String(window.currentLyrics.hash || "").startsWith("am-") &&
                    savedNativeLyricsPayload && Array.isArray(savedNativeLyricsPayload.lyrics) &&
                    savedNativeLyricsPayload.lyrics.length > 0 &&
                    (!sid || extractSongIdPart(savedNativeLyricsPayload.hash) === sid)) {
                    window.currentLyrics = savedNativeLyricsPayload;
                    document.dispatchEvent(new CustomEvent("lyrics-updated", { detail: savedNativeLyricsPayload }));
                }

                callNativePlayer("winhelper.setWindowTitle", [fullTitle]);
                callNativePlayer("trayicon.setToolTip", [fullTitle]);
                const largeCover = picUrl ? `${picUrl}?imageView&enlarge=1&thumbnail=330y330` : "";
                callNativePlayer("player.setInfo", [{
                    playId,
                    songName,
                    albumName,
                    artistName: artists,
                    albumId: albumId ? `album${albumId}` : "",
                    url: picUrl || "",
                    songType: "normal"
                }]);
                if (playId) callNativePlayer("player.setCurrentPlay", [playId]);
                const nativePlaying = !!document.querySelector("#main-player .btnp.btnp-pause");
                callNativePlayer("player.setTotalTime", [durMs]);
                callNativePlayer("player.setMiniPlayerState", [{ playstate: nativePlaying ? 0 : 1 }]);
                if (largeCover) {
                    callNativePlayer("player.setCover", [largeCover, "album"]);
                }
                callNativePlayer("app.setThumbnail", [buildThumbPayload(fullTitle, albumId ? `album${albumId}` : "", largeCover, nativePlaying)]);

                const curLyrics = window.currentLyrics;
                if (curLyrics && Array.isArray(curLyrics.lyrics) && curLyrics.lyrics.length > 0 && !String(curLyrics.hash || "").startsWith("am-")) {
                    const fmtTag = (ms) => {
                        const t = Math.max(0, Math.round(Number(ms) || 0));
                        const m = String(Math.floor(t / 60000)).padStart(2, "0");
                        const s = String(Math.floor((t % 60000) / 1000)).padStart(2, "0");
                        const f = String(t % 1000).padStart(3, "0");
                        return `[${m}:${s}.${f}]`;
                    };
                    const lrc = curLyrics.lyrics.map((ln) => `${fmtTag(ln.time)}${ln.originalLyric || ""}`).join("\n");
                    const tlrc = curLyrics.lyrics.some((ln) => ln.translatedLyric)
                        ? curLyrics.lyrics.filter((ln) => ln.translatedLyric).map((ln) => `${fmtTag(ln.time)}${ln.translatedLyric}`).join("\n")
                        : "";
                    const romalrc = curLyrics.lyrics.some((ln) => ln.romanLyric)
                        ? curLyrics.lyrics.filter((ln) => ln.romanLyric).map((ln) => `${fmtTag(ln.time)}${ln.romanLyric}`).join("\n")
                        : "";
                    callNativePlayer("player.setLyrics", [{ krc: "", yrc: "", lrc, tlrc, romalrc }]);
                }
            } catch {}
        };
        setTimeout(resyncOnce, 40);
        setTimeout(resyncOnce, 220);
        setTimeout(resyncOnce, 600);
    };

    const exitDirectForNativeSwitch = () => {
        if (!directAmActive) return;
        setAudioOwner("ncm", "exitDirectForNativeSwitch");
        directAmActive = false;
        directPlaying = false;
        directTrack = null;
        directCurrentTime = 0;
        directDuration = 0;
        directLyricsState = { trackId: null, lines: [], source: "" };
        directLrclibRequestedFor = null;
        lastSyncedSingleTrackId = null;
        standaloneGreyContext = null;
        pauseAmClock();
        resetSeekState();
        stopNativeSyncLoop();
        stopDesktopLyricLoop();
        restoreNativePlayerDom(false);
        restoreRealAudioPlayer(true);
        sendCmd({ action: "stop" });
        updateDirectPlayerUI();
        renderSearchCard();
        syncLikedPlaylistPlayingState();
        scheduleNativeBarResync();
    };

    const isCohesiveAmQueue = () =>
        directPlayContext === "album" || directPlayContext === "artist" || directPlayContext === "playlist";

    const enqueueAmUpNext = (track) => {
        if (!track || !track.id) return;
        const normalized = {
            id: String(track.id),
            name: track.name || track.trackName || "",
            artistName: track.artistName || "",
            albumName: track.albumName || "",
            artistId: track.artistId || "",
            albumId: track.albumId || "",
            durationSec: normalizeDurationSec(track.durationSec || Math.round(track.duration || 0)),
            artworkUrl: track.artworkUrl || "",
            artworkLargeUrl: track.artworkLargeUrl || track.artworkUrl || ""
        };
        amUpNextQueue = amUpNextQueue.filter((it) => String(it.id) !== normalized.id);
        amUpNextQueue.unshift(normalized);
        if (amUpNextQueue.length > 50) amUpNextQueue.length = 50;
        showToast(`已添加到下一首播放：${normalized.name}（待播 ${amUpNextQueue.length} 首）`);
        notifyConfigUI();
        renderSearchCard();
    };

    const playNextFromUpNextQueue = (fromNativeIntercept = false) => {
        if (amUpNextQueue.length === 0) return false;
        if (directPlayContext !== "upnext") {
            if (fromNativeIntercept || !directAmActive) {
                savedPreUpNextContext = { type: "ncm" };
            } else {
                savedPreUpNextContext = {
                    type: "direct",
                    playlist: Array.isArray(directPlaylist) ? [...directPlaylist] : [],
                    playContext: directPlayContext,
                    anchorTrack: directTrack ? { ...directTrack } : null,
                    standaloneGreyContext: standaloneGreyContext ? { ...standaloneGreyContext } : null
                };
            }
        }
        const nextTrack = amUpNextQueue.shift();
        playDirectTrack(nextTrack, [nextTrack], "upnext", true);
        notifyConfigUI();
        return true;
    };

    const finishUpNextAndResumeOriginal = (delta = 1) => {
        const prevCtx = savedPreUpNextContext;
        savedPreUpNextContext = null;
        if (prevCtx?.type === "direct" && Array.isArray(prevCtx.playlist) && prevCtx.playlist.length > 0 && !inResumeFromUpNext) {
            inResumeFromUpNext = true;
            try {
                directPlaylist = prevCtx.playlist;
                directPlayContext = prevCtx.playContext || "list";
                directTrack = prevCtx.anchorTrack || prevCtx.playlist[0];
                standaloneGreyContext = prevCtx.standaloneGreyContext || null;
                handleDirectPrevNext(delta);
            } finally {
                inResumeFromUpNext = false;
            }
            return;
        }
        markExpectNativeAutoplay();
        exitDirectForNativeSwitch();
        skipNextMixRoll = true;
        clickNativeControl(delta < 0 ? ".btnc-prv" : ".btnc-nxt");
    };

    const playAdjacentDirect = (delta) => {
        if (!directTrack || !Array.isArray(directPlaylist) || directPlaylist.length === 0) return;
        if (directPlaylist.length === 1) {
            replayCurrentDirectTrack();
            return;
        }
        const idx = directPlaylist.findIndex((it) => String(it.id) === String(directTrack.id));
        if (idx < 0) {
            playDirectTrack(directPlaylist[0], directPlaylist, directPlayContext);
            return;
        }
        const nextIdx = (idx + delta + directPlaylist.length) % directPlaylist.length;
        playDirectTrack(directPlaylist[nextIdx], directPlaylist, directPlayContext);
    };

    const playRandomInDirectPlaylist = () => {
        if (!Array.isArray(directPlaylist) || directPlaylist.length === 0) return false;
        if (directPlaylist.length === 1) {
            replayCurrentDirectTrack();
            return true;
        }
        const curId = String(directTrack?.id || "");
        const pool = directPlaylist.filter((it) => String(it.id) !== curId);
        const list = pool.length > 0 ? pool : directPlaylist;
        const next = list[Math.floor(Math.random() * list.length)];
        if (!next) return false;
        playDirectTrack(next, directPlaylist, directPlayContext);
        return true;
    };

    const replayCurrentDirectTrack = () => {
        if (!directTrack || !directTrack.id) return;
        playDirectTrack({ ...directTrack }, directPlaylist, directPlayContext, true);
    };

    const stepInVisibleGreyContextList = (delta) => {
        if (!standaloneGreyContext?.ncmSongId) return false;
        try {
            const rows = Array.from(document.querySelectorAll(
                ".m-plylist:not(.f-hide) li.itm, .m-plylist-pl2:not(.f-hide) li.itm, .srchsongst .item, .m-table tbody tr"
            )).filter((el) => el.offsetParent !== null);
            const curId = String(standaloneGreyContext.ncmSongId);
            const curIdx = rows.findIndex((el) => !el.classList.contains("am-fav-item") && extractDisabledRowSongMeta(el).songId === curId);
            if (curIdx >= 0 && rows.length > 1) {
                const nextRow = rows[(curIdx + delta + rows.length) % rows.length];
                if (nextRow.classList.contains("am-fav-item")) {
                    const tid = String(nextRow.dataset.amTrackId || "");
                    const fav = getFavorites().find((f) => String(f.id) === tid);
                    if (fav) {
                        playDirectTrack(fav, getFavorites(), "liked");
                        return true;
                    }
                } else if (nextRow.classList.contains("z-dis") || nextRow.classList.contains("js-dis") || nextRow.classList.contains("j-dis")) {
                    const { songId, fallbackName } = extractDisabledRowSongMeta(nextRow);
                    if (songId) {
                        playStandaloneGreySong(songId, fallbackName);
                        return true;
                    }
                } else {
                    const prevAid = currentAudioId[0];
                    markExpectNativeAutoplay();
                    exitDirectForNativeSwitch();
                    if (prevAid) {
                        emit("audioplayer.onPlayState", prevAid, `${prevAid}|pause|0`, 2);
                    }
                    skipNextMixRoll = true;
                    nextRow.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, view: window }));
                    return true;
                }
            }
        } catch {}
        return false;
    };

    const stepInLikedOrDirectPlaylist = (delta) => {
        if (!directTrack) return false;
        if (directPlayContext === "grey-direct") {
            return stepInVisibleGreyContextList(delta);
        }
        try {
            if (directPlayContext === "liked" && isViewingLikedPlaylist()) {
                const lst = getLikedPlaylistListEl();
                if (lst) {
                    const allLis = Array.from(lst.querySelectorAll("li.itm"));
                    const curIdx = allLis.findIndex((li) => li.classList.contains("am-fav-item") && li.dataset.amTrackId === String(directTrack.id));
                    if (curIdx >= 0 && allLis.length > 1) {
                        const nextLi = allLis[(curIdx + delta + allLis.length) % allLis.length];
                        if (nextLi.classList.contains("am-fav-item")) {
                            const tid = String(nextLi.dataset.amTrackId || "");
                            const fav = getFavorites().find((f) => String(f.id) === tid);
                            if (fav) {
                                playDirectTrack(fav, getFavorites(), "liked");
                                return true;
                            }
                        } else {
                            const prevAid = currentAudioId[0];
                            markExpectNativeAutoplay();
                            exitDirectForNativeSwitch();
                            if (prevAid) {
                                emit("audioplayer.onPlayState", prevAid, `${prevAid}|pause|0`, 2);
                            }
                            skipNextMixRoll = true;
                            nextLi.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, view: window }));
                            return true;
                        }
                    }
                }
            } else if (directPlayContext === "liked") {
                if (cachedLikedMixedOrder.length > 1) {
                    const curIdx = cachedLikedMixedOrder.findIndex((it) => it.type === "am" && String(it.id) === String(directTrack.id));
                    if (curIdx >= 0) {
                        const nextItem = cachedLikedMixedOrder[(curIdx + delta + cachedLikedMixedOrder.length) % cachedLikedMixedOrder.length];
                        if (nextItem.type === "am") {
                            const fav = getFavorites().find((f) => String(f.id) === String(nextItem.id));
                            if (fav) {
                                playDirectTrack(fav, getFavorites(), "liked");
                                return true;
                            }
                        }
                    }
                }
                return false;
            }
        } catch {}
        if (Array.isArray(directPlaylist) && directPlaylist.length > 1) {
            playAdjacentDirect(delta);
            return true;
        }
        return false;
    };

    const handleDirectPrevNext = (delta) => {
        if (!directAmActive) return;
        if (delta > 0 && amUpNextQueue.length > 0 && !inResumeFromUpNext) {
            playNextFromUpNextQueue(false);
            return;
        }
        if (directPlayContext === "upnext" && !inResumeFromUpNext) {
            finishUpNextAndResumeOriginal(delta);
            return;
        }
        if (isCohesiveAmQueue() && Array.isArray(directPlaylist) && directPlaylist.length > 0) {
            if (directPlaylist.length === 1) {
                replayCurrentDirectTrack();
            } else if (getNcmPlayMode() === "random") {
                playRandomInDirectPlaylist();
            } else {
                playAdjacentDirect(delta);
            }
            return;
        }
        if (!isNcmSingleRepeatMode() && isMixShuffleEnabled() && isNcmShuffleMode()) {
            advanceMixedQueue(delta);
        } else if (!stepInLikedOrDirectPlaylist(delta)) {
            markExpectNativeAutoplay();
            exitDirectForNativeSwitch();
            skipNextMixRoll = true;
            clickNativeControl(delta < 0 ? ".btnc-prv" : ".btnc-nxt");
        }
    };

    const handleDirectPlayPause = () => {
        if (!directAmActive) return;
        if (directPlaying) {
            directPlaying = false;
            setAudioOwner("none", "directPause");
            pauseAmClock();
            sendCmd({ action: "pause" });
        } else {
            const resumeCmd = buildPlayActionCmd();
            directPlaying = true;
            setAudioOwner("am", "directResume");
            resumeAmClock();
            sendCmd(resumeCmd);
        }
        updateDirectPlayerUI();
        syncNativePlayerDom();
        syncDesktopLyricsPlayState(directPlaying);
        tickDesktopLyricLine(true);
        emit(
            "audioplayer.onPlayState",
            currentAudioId[0],
            String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, directPlaying ? "|resume|" : "|pause|"),
            directPlaying ? 1 : 2
        );
    };

    const playDirectTrack = (track, playlist = null, playContext = null, forceReplay = false) => {
        if (!track || !track.id) return;
        if (!forceReplay && directAmActive && directTrack && String(directTrack.id) === String(track.id) && Date.now() - directStartedAt < 600) {
            return;
        }
        if (!wsConnected || !bridgeStatus.ready) {
            showToast("Apple Music 桥接服务正在连接，请稍候", true);
            return;
        }
        if (!bridgeStatus.authorized) {
            showToast("请先登录 Apple Music（已为你打开登录窗口）", true);
            openBridgeWindow();
            return;
        }

        const wasAlreadyDirect = directAmActive;
        if (playContext) {
            directPlayContext = playContext;
        } else if (!wasAlreadyDirect) {
            directPlayContext = "list";
        }
        if (directPlayContext !== "grey-direct") {
            standaloneGreyContext = null;
        }
        if (directPlayContext !== "upnext") {
            savedPreUpNextContext = null;
        }
        ncmSongsSinceLastAm = 0;
        amActive = false;
        amPlaying = false;
        setAudioOwner("am", "playDirectTrack");
        console.log("[AppleMusicBridge] playDirect " + JSON.stringify({
            id: track.id,
            name: track.name || track.trackName || "",
            wasAlreadyDirect,
            wsConnected,
            ready: bridgeStatus.ready,
            authorized: bridgeStatus.authorized
        }));
        if (!wasAlreadyDirect) {
            pauseAllNativeAudio(true);
        } else {
            enforceNoNativeAudioLeak();
        }

        const rawArt = track.artworkUrl || "";
        const largeArt = track.artworkLargeUrl || (rawArt ? rawArt.replace(/\/100x100(bb)?\./i, "/600x600$1.") : "");

        directAmActive = true;
        directTrack = {
            id: String(track.id),
            name: track.name || track.trackName || "",
            artistName: track.artistName || "",
            albumName: track.albumName || "",
            artistId: track.artistId ? String(track.artistId) : "",
            albumId: track.albumId ? String(track.albumId) : "",
            durationSec: normalizeDurationSec(track.durationSec || Math.round(track.duration || 0)),
            artworkUrl: rawArt,
            artworkLargeUrl: largeArt
        };
        closeAmCandidatePopover();
        if (Array.isArray(playlist) && playlist.length > 0) {
            directPlaylist = playlist;
        } else if (directPlaylist.length === 0) {
            directPlaylist = [directTrack];
        }
        lastMixedAmId = directTrack.id;
        amShuffleBag = amShuffleBag.filter((id) => String(id) !== directTrack.id);
        activeNcmSongId = "am:" + directTrack.id;
        if (!wasAlreadyDirect) {
            pausedNcmPlayIdAtDirectStart = lastSeenNativePlayId;
        }
        directStartedAt = Date.now();
        directCurrentTime = 0;
        directDuration = directTrack.durationSec;
        directPlaying = true;
        directLyricsState = { trackId: directTrack.id, lines: [], source: "Apple Music" };
        directLrclibRequestedFor = null;
        lastSyncedSingleTrackId = null;

        const aid = lastKnownAudioId?.[0] || currentAudioId[0] || `am_${directTrack.id}-bitrate-320-am`;
        currentAudioId = [aid, `${aid}|play|0`];

        document.body.classList.add("am-no-comments");
        resetSeekState();
        updateAmClock(0, true);
        installAmProxyPlayer();
        startNativeSyncLoop();
        startDesktopLyricLoop();
        updateBadge();
        updateDirectPlayerUI();
        syncNativePlayerDom();
        syncLikedPlaylistPlayingState();
        renderSearchCard();
        notifyConfigUI();

        activeDesktopTrackKey = null;
        lastDesktopLyricSig = "";
        syncDesktopLyricsMeta(directTrack, directDuration, true, isFavorite(directTrack.id));
        pushLyricsToRnp(directTrack.id, [{ time: 0, duration: 5940000, originalLyric: "正在加载 Apple Music 歌词..." }], "Apple Music");
        emit("audioplayer.onLoad", aid, {
            activeCode: 0,
            code: 0,
            duration: directDuration,
            errorCode: 0,
            errorString: ""
        });
        emit("audioplayer.onPlayProgress", aid, 0, 0);
        emit("audioplayer.onPlayState", aid, `${aid}|resume|0`, 1);
        setTimeout(() => {
            if (directAmActive && directPlaying) {
                emit(
                    "audioplayer.onPlayState",
                    currentAudioId[0],
                    String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|resume|"),
                    1
                );
            }
        }, 90);

        sendCmd({
            action: "playDirect",
            trackId: directTrack.id,
            name: directTrack.name,
            artistName: directTrack.artistName,
            albumName: directTrack.albumName,
            artistId: directTrack.artistId || "",
            albumId: directTrack.albumId || "",
            durationSec: directTrack.durationSec,
            artworkUrl: directTrack.artworkUrl,
            artworkLargeUrl: directTrack.artworkLargeUrl,
            volume: getEffectiveAmVolume()
        });
    };

    const emit = (eventName, ...args) => {
        inSelfEmit = true;
        try {
            try {
                const list = window.registeredCalls?.[eventName];
                if (Array.isArray(list)) {
                    for (const fn of list) {
                        try { fn(...args); } catch {}
                    }
                }
            } catch {}
            try {
                const [ns, method] = eventName.split(".");
                if (ns && method && window.legacyNativeCmder?.triggerRegisterCall) {
                    window.legacyNativeCmder.triggerRegisterCall(method.slice(2), ns, ...args);
                }
            } catch {}
        } finally {
            inSelfEmit = false;
        }
    };

    const sendCmd = (obj) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
            if (obj?.action === "playDirect" || obj?.action === "playSong" || obj?.action === "play") {
                bridgePossiblyPlaying = true;
            } else if (obj?.action === "stop" || (obj?.action === "pause" && obj?.clearTrack)) {
                bridgePossiblyPlaying = false;
            }
            ws.send(JSON.stringify(obj));
            return true;
        }
        return false;
    };

    const checkHealth = async () => {
        try {
            const res = await fetch(`${BRIDGE_HTTP}/health`, { cache: "no-store" });
            if (!res.ok) return null;
            return await res.json();
        } catch {
            return null;
        }
    };

    const ensureBridgeRunning = async (showWindow = false, forceSync = false) => {
        const health = await checkHealth();
        if (health && health.ok) {
            if (showWindow) {
                await fetch(`${BRIDGE_HTTP}/show`, { method: "POST" }).catch(() => {});
            }
            return true;
        }
        const now = Date.now();
        if (!launching && now - launchAttemptedAt > 5000) {
            launching = true;
            launchAttemptedAt = now;
            try {
                const { targetDir, targetExe, targetExists, bundleBridgeDir } = await resolveBridgePaths();
                const args = showWindow ? "--watch-ncm --show" : "--watch-ncm";
                const syncedVer = localStorage.getItem(STORAGE_SYNCED_BRIDGE_VER) || "";
                const needsSync = Boolean(bundleBridgeDir && (!targetExists || forceSync || syncedVer !== PLUGIN_VERSION));
                if (needsSync) {
                    // Always copy bundled bridge outside plugins_runtime so BetterNCM can cleanly recreate plugins_runtime on startup
                    await betterncm.app.exec(
                        `cmd /c robocopy "${bundleBridgeDir}" "${targetDir}" /E /R:2 /W:1 /XD webview-data >nul & start "" "${targetExe}" ${args}`,
                        false,
                        false
                    );
                    localStorage.setItem(STORAGE_SYNCED_BRIDGE_VER, PLUGIN_VERSION);
                } else {
                    const exePath = targetExists ? targetExe : DEFAULT_BRIDGE_EXE;
                    await betterncm.app.exec(`cmd /c start "" "${exePath}" ${args}`, false, false);
                }
            } catch (e) {
                console.error("[AppleMusicBridge] Failed to launch exe:", e);
            } finally {
                launching = false;
            }
        }
        return false;
    };

    const openBridgeWindow = async () => {
        const h = await checkHealth();
        if (h && h.ok) {
            await fetch(`${BRIDGE_HTTP}/show`, { method: "POST" }).catch(() => {});
        } else {
            await ensureBridgeRunning(true);
            setTimeout(() => {
                fetch(`${BRIDGE_HTTP}/show`, { method: "POST" }).catch(() => {});
            }, 2500);
        }
    };

    const hideBridgeWindow = async () => {
        await fetch(`${BRIDGE_HTTP}/hide`, { method: "POST" }).catch(() => {});
    };

    const restartBridgeService = async () => {
        await fetch(`${BRIDGE_HTTP}/exit`, { method: "POST" }).catch(() => {});
        wsConnected = false;
        setTimeout(() => {
            launchAttemptedAt = 0;
            ensureBridgeRunning(false);
        }, 800);
    };

    const connectWs = async () => {
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
        const health = await checkHealth();
        if (!health || !health.ok) {
            await ensureBridgeRunning(false);
            setTimeout(connectWs, 2500);
            return;
        }
        if (health.version !== PLUGIN_VERSION && !autoUpgradeRestartAttempted && !amActive && !directAmActive) {
            autoUpgradeRestartAttempted = true;
            console.log("[AppleMusicBridge] Upgrading background bridge exe:", health.version || "legacy", "->", PLUGIN_VERSION);
            await fetch(`${BRIDGE_HTTP}/exit`, { method: "POST" }).catch(() => {});
            setTimeout(async () => {
                launchAttemptedAt = 0;
                await ensureBridgeRunning(false, true);
                setTimeout(connectWs, 1200);
            }, 900);
            return;
        }

        try {
            ws = new WebSocket(BRIDGE_WS);
        } catch {
            setTimeout(connectWs, 3000);
            return;
        }

        ws.onopen = () => {
            wsConnected = true;
            sendCmd({ action: "getStatus" });
            sendCmd({ action: "volume", volume: getEffectiveAmVolume() });
            notifyConfigUI();
        };

        ws.onclose = () => {
            wsConnected = false;
            ws = null;
            bridgePossiblyPlaying = false;
            lastAmHeartbeat.playing = false;
            if (directAmActive && directPlaying) {
                directPlaying = false;
                pauseAmClock();
                syncNativePlayerDom();
                syncDesktopLyricsPlayState(false);
                syncLikedPlaylistPlayingState();
            }
            if (amActive && amPlaying) {
                amPlaying = false;
                pauseAmClock();
                syncDesktopLyricsPlayState(false);
                emit(
                    "audioplayer.onPlayState",
                    currentAudioId[0],
                    String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|pause|"),
                    2
                );
            }
            notifyConfigUI();
            setTimeout(connectWs, 3000);
        };

        ws.onerror = () => {
            wsConnected = false;
        };

        ws.onmessage = (ev) => {
            let msg;
            try { msg = JSON.parse(ev.data); } catch { return; }
            handleBridgeEvent(msg);
        };
    };

    const triggerFallbackPlayback = (toastMsg) => {
        const savedArgs = fallbackLoadArgs;
        const savedAudioId = [...currentAudioId];
        amActive = false;
        amPlaying = false;
        setAudioOwner("ncm", "fallbackPlayback");
        pauseAmClock();
        stopDesktopLyricLoop();
        resetSeekState();
        restoreRealAudioPlayer();
        fallbackLoadArgs = null;
        currentTrackInfo = null;
        updateBadge();
        if (toastMsg) showToast(toastMsg, true);

        if (savedArgs && fallbackPrev) {
            fallbackPrev.apply(channel, savedArgs);
            const prevFn = fallbackPrev;
            setTimeout(() => {
                if (!amActive && savedAudioId[0]) {
                    prevFn.call(channel, "audioplayer.play", () => {}, [
                        savedAudioId[0],
                        String(savedAudioId[1] || savedAudioId[0]).replace(/\|(\S+)\|/, "|resume|")
                    ]);
                }
            }, 80);
        }
    };

    const handleBridgeEvent = (msg) => {
        switch (msg.event) {
            case "status":
                bridgeStatus = {
                    ready: !!msg.ready,
                    authorized: !!msg.authorized,
                    storefront: msg.storefront || "us"
                };
                if (bridgeStatus.ready) {
                    sendCmd({ action: "volume", volume: getEffectiveAmVolume() });
                }
                notifyConfigUI();
                break;

            case "matchSongResult": {
                const reqIdNum = Number(msg.reqId || 0);
                if (msg.candidatesOnly) {
                    if (reqIdNum !== candidateLookupReqId) return;
                    candidateLookupLoading = false;
                    const list = Array.isArray(msg.results) ? msg.results : [];
                    if (directAmActive && directPlayContext === "grey-direct" && standaloneGreyContext && String(msg.songId || "") === String(standaloneGreyContext.ncmSongId)) {
                        standaloneGreyContext.results = list;
                        if (!standaloneGreyContext.chosenId && directTrack?.id) standaloneGreyContext.chosenId = String(directTrack.id);
                    } else if (amActive && String(msg.songId || "") === String(activeNcmSongId)) {
                        currentSearchResults = list;
                        if (!chosenTrackId && msg.chosen?.id) chosenTrackId = msg.chosen.id;
                    }
                    renderAmCandidatePopover();
                    notifyConfigUI();
                    return;
                }
                const pendingMeta = pendingStandaloneMatches.get(reqIdNum) || null;
                pendingStandaloneMatches.delete(reqIdNum);
                if (reqIdNum !== activeStandaloneMatchReqId) return;
                if (!msg.chosen) {
                    if (Array.isArray(msg.results) && msg.results.length > 0) {
                        standaloneGreyContext = {
                            ncmSongId: String(msg.songId || pendingMeta?.songId || ""),
                            meta: pendingMeta,
                            results: msg.results,
                            chosenId: null
                        };
                        notifyConfigUI();
                        showToast("未自动匹配高置信度版本，可在插件设置中手动选择候选", true);
                    } else {
                        showToast(
                            msg.error === "notAuthorized"
                                ? "请先登录 Apple Music"
                                : "Apple Music 未收录该下架曲目",
                            true
                        );
                    }
                    return;
                }
                const chosen = {
                    ...msg.chosen,
                    artworkUrl: msg.chosen.artworkUrl || pendingMeta?.artworkUrl || "",
                    artworkLargeUrl: msg.chosen.artworkLargeUrl || pendingMeta?.artworkLargeUrl || pendingMeta?.artworkUrl || ""
                };
                if (msg.songId && chosen.id) {
                    setAutoCache(msg.songId, {
                        trackId: chosen.id,
                        trackName: chosen.name || "",
                        artistName: chosen.artistName || "",
                        duration: normalizeDurationSec(chosen.durationSec || 0)
                    });
                }
                standaloneGreyContext = {
                    ncmSongId: String(msg.songId || pendingMeta?.songId || ""),
                    meta: pendingMeta,
                    results: Array.isArray(msg.results) ? msg.results : [],
                    chosenId: String(chosen.id || "")
                };
                playDirectTrack(chosen, [chosen], "grey-direct", true);
                notifyConfigUI();
                break;
            }

            case "searchResults":
                if (msg.songId && String(msg.songId) !== String(activeNcmSongId)) return;
                currentSearchResults = Array.isArray(msg.results) ? msg.results : [];
                chosenTrackId = msg.chosenId || null;
                notifyConfigUI();
                break;

            case "catalogSearchResult":
                if (msg.reqId && Number(msg.reqId) !== activeSearchReqId) return;
                catalogSearching = false;
                catalogSearchError = msg.error || null;
                catalogSearchResults = Array.isArray(msg.songs)
                    ? msg.songs
                    : (Array.isArray(msg.results) ? msg.results : []);
                catalogSearchArtists = Array.isArray(msg.artists) ? msg.artists : [];
                catalogSearchAlbums = Array.isArray(msg.albums) ? msg.albums : [];
                catalogSearchPlaylists = Array.isArray(msg.playlists) ? msg.playlists : [];
                renderSearchCard();
                break;

            case "playlistDetailResult": {
                const pid = String(msg.playlistId || "");
                const detail = msg.error ? null : {
                    playlist: msg.playlist || null,
                    tracks: Array.isArray(msg.tracks) ? msg.tracks : []
                };
                if (!msg.error && detail?.playlist && pid) {
                    if (playlistDetailCache.size >= 40) {
                        const oldK = playlistDetailCache.keys().next().value;
                        if (oldK !== undefined) playlistDetailCache.delete(oldK);
                    }
                    playlistDetailCache.set(pid, detail);
                }
                let updated = false;
                for (const entry of searchDetailStack) {
                    if (entry.type === "playlist" && String(entry.id) === pid) {
                        entry.loading = false;
                        entry.error = msg.error || null;
                        entry.data = detail;
                        updated = true;
                    }
                }
                if (updated) renderSearchCard();
                break;
            }

            case "albumDetailResult": {
                const aid = String(msg.albumId || "");
                const detail = msg.error ? null : {
                    album: msg.album || null,
                    tracks: Array.isArray(msg.tracks) ? msg.tracks : []
                };
                if (!msg.error && detail?.album && aid) {
                    if (albumDetailCache.size >= 40) {
                        const oldK = albumDetailCache.keys().next().value;
                        if (oldK !== undefined) albumDetailCache.delete(oldK);
                    }
                    albumDetailCache.set(aid, detail);
                }
                let updated = false;
                for (const entry of searchDetailStack) {
                    if (entry.type === "album" && String(entry.id) === aid) {
                        entry.loading = false;
                        entry.error = msg.error || null;
                        entry.data = detail;
                        updated = true;
                    }
                }
                if (updated) renderSearchCard();
                break;
            }

            case "artistDetailResult": {
                const arid = String(msg.artistId || "");
                const detail = msg.error ? null : {
                    artist: msg.artist || null,
                    topSongs: Array.isArray(msg.topSongs) ? msg.topSongs : [],
                    albums: Array.isArray(msg.albums) ? msg.albums : []
                };
                if (!msg.error && detail?.artist && arid) {
                    if (artistDetailCache.size >= 40) {
                        const oldK = artistDetailCache.keys().next().value;
                        if (oldK !== undefined) artistDetailCache.delete(oldK);
                    }
                    artistDetailCache.set(arid, detail);
                }
                let updated = false;
                for (const entry of searchDetailStack) {
                    if (entry.type === "artist" && String(entry.id) === arid) {
                        entry.loading = false;
                        entry.error = msg.error || null;
                        entry.data = detail;
                        updated = true;
                    }
                }
                if (updated) renderSearchCard();
                break;
            }

            case "loveResult":
                if (msg.ok) {
                    showToast("已同步到 Apple Music 资料库与喜欢 ♥");
                } else {
                    showToast("已保存在本地「我的 AM 喜欢」" + (msg.error ? `（云端提示: ${msg.error}）` : ""), false);
                }
                break;

            case "directLoaded":
                if (!directAmActive) return;
                if (msg.songId && String(msg.songId) !== String(activeNcmSongId)) return;
                {
                    const normDur = normalizeDurationSec(msg.duration || directTrack?.durationSec || 0);
                    directTrack = {
                        id: String(msg.trackId || directTrack?.id || ""),
                        name: directTrack?.name || msg.trackName || "",
                        artistName: directTrack?.artistName || msg.artistName || "",
                        albumName: directTrack?.albumName || msg.albumName || "",
                        artistId: directTrack?.artistId || msg.artistId || "",
                        albumId: directTrack?.albumId || msg.albumId || "",
                        durationSec: normDur,
                        artworkUrl: directTrack?.artworkUrl || msg.artworkUrl || "",
                        artworkLargeUrl: directTrack?.artworkLargeUrl || msg.artworkLargeUrl || directTrack?.artworkUrl || msg.artworkUrl || ""
                    };
                    directDuration = normDur;
                    if (normDur > 0 && isFavorite(directTrack.id)) {
                        const favs = getFavorites();
                        const idx = favs.findIndex((f) => String(f.id) === String(directTrack.id));
                        if (idx >= 0 && (!favs[idx].durationSec || favs[idx].durationSec > 7200)) {
                            favs[idx].durationSec = Math.round(normDur);
                            saveFavorites(favs);
                            injectAmFavoritesIntoLikedPlaylist(true);
                        }
                    }
                }
                directPlaying = true;
                installAmProxyPlayer();
                enforceNoNativeAudioLeak();
                updateDirectPlayerUI();
                syncNativePlayerDom();
                renderSearchCard();
                syncDesktopLyricsMeta(directTrack, directDuration, directPlaying, isFavorite(directTrack.id));
                if (directDuration > 0) {
                    emit("audioplayer.onLoad", currentAudioId[0], {
                        activeCode: 0,
                        code: 0,
                        duration: directDuration,
                        errorCode: 0,
                        errorString: ""
                    });
                    emit(
                        "audioplayer.onPlayProgress",
                        currentAudioId[0],
                        directCurrentTime,
                        Math.min(1, directCurrentTime / directDuration)
                    );
                    emit(
                        "audioplayer.onPlayState",
                        currentAudioId[0],
                        String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|resume|"),
                        1
                    );
                }
                tickDesktopLyricLine(true);
                break;

            case "directLyrics":
                if (amActive && !directAmActive && msg.songId && String(msg.songId) === String(activeNcmSongId)) {
                    const hasAmLines = Array.isArray(msg.lines) && msg.lines.length > 0;
                    const amIsUnsynced = hasAmLines && !!msg.lines[0]?.unsynced;
                    if (hasAmLines) {
                        const src = msg.source || "Apple Music";
                        amGreyLyricsState = {
                            songId: String(activeNcmSongId),
                            lines: msg.lines,
                            source: src
                        };
                        if (shouldPreferAmLyricsForGrey(activeNcmSongId, msg.lines)) {
                            pushLyricsToRnp(activeNcmSongId, msg.lines, src);
                        } else {
                            tickDesktopLyricLine(true);
                        }
                        if (!amIsUnsynced) {
                            enrichAmLyrics(
                                activeNcmSongId,
                                activeSongMeta?.name || currentTrackInfo?.trackName || "",
                                (activeSongMeta?.artists || [])[0] || currentTrackInfo?.artistName || "",
                                lastDuration || activeDurationSec || 0,
                                msg.lines,
                                src,
                                false
                            );
                        }
                    }
                    if ((!hasAmLines || amIsUnsynced) && (amIsUnsynced || !doesRnpLyricsMatchSong(activeNcmSongId) || !window.currentLyrics?.lyrics || window.currentLyrics.lyrics.length <= 2)) {
                        const targetGreyId = String(activeNcmSongId);
                        const qTitle = activeSongMeta?.name || currentTrackInfo?.trackName || "";
                        const qArtist = (activeSongMeta?.artists || [])[0] || currentTrackInfo?.artistName || "";
                        const qDur = lastDuration || activeDurationSec || 0;
                        if (qTitle) {
                            fetchEnrichmentData(qTitle, qArtist, qDur).then((enrich) => {
                                if (!enrich || !amActive || directAmActive || String(activeNcmSongId) !== targetGreyId) return;
                                let fallbackLines = [];
                                let fallbackSrc = "Apple Music";
                                if (Array.isArray(enrich.krcLines) && enrich.krcLines.length >= 3) {
                                    fallbackLines = enrich.krcLines
                                        .filter((k) => k && k.orig)
                                        .map((k) => ({
                                            time: Number(k.time || 0),
                                            duration: Math.max(300, Number(k.duration || 3000)),
                                            originalLyric: String(k.orig || ""),
                                            translatedLyric: k.trans ? String(k.trans) : undefined,
                                            romanLyric: cleanLatinRoman(k.phonetic) || romanizeHangulLine(k.orig) || romanizeKanaLine(k.orig) || undefined
                                        }));
                                    fallbackSrc = "Kugou / Apple Music";
                                } else if (typeof enrich.lrclibSynced === "string" && enrich.lrclibSynced.trim()) {
                                    fallbackLines = parseLrcLyrics(enrich.lrclibSynced, qDur);
                                    fallbackSrc = "LRCLIB";
                                } else if (typeof enrich.ncmLrc === "string" && enrich.ncmLrc.trim()) {
                                    fallbackLines = parseLrcLyrics(enrich.ncmLrc, qDur);
                                    fallbackSrc = "NetEase";
                                } else if (!amIsUnsynced && typeof enrich.lrclibPlain === "string" && enrich.lrclibPlain.trim()) {
                                    fallbackLines = buildUnsyncedLines(enrich.lrclibPlain);
                                    fallbackSrc = "LRCLIB";
                                }
                                if (fallbackLines.length > 0) {
                                    const enriched = fallbackLines[0]?.unsynced
                                        ? fallbackLines
                                        : applyRomanAndTranslation(fallbackLines, enrich, qDur);
                                    amGreyLyricsState = { songId: targetGreyId, lines: enriched, source: fallbackSrc };
                                    if (shouldPreferAmLyricsForGrey(targetGreyId, enriched)) {
                                        pushLyricsToRnp(targetGreyId, enriched, fallbackSrc);
                                    } else {
                                        tickDesktopLyricLine(true);
                                    }
                                }
                            }).catch(() => {});
                        }
                    }
                    return;
                }
                if (!directAmActive || !directTrack) return;
                if (msg.trackId && String(msg.trackId) !== String(directTrack.id)) return;
                if (Array.isArray(msg.lines) && msg.lines.length > 0 && !msg.lines[0]?.unsynced) {
                    const src = msg.source || "Apple Music";
                    directLyricsState = {
                        trackId: String(directTrack.id),
                        lines: msg.lines,
                        source: src
                    };
                    lastSyncedSingleTrackId = String(directTrack.id);
                    pushLyricsToRnp(directTrack.id, msg.lines, src);
                    enrichAmLyrics(
                        directTrack.id,
                        directTrack.name || "",
                        directTrack.artistName || "",
                        directDuration || directTrack.durationSec || 0,
                        msg.lines,
                        src,
                        true
                    );
                } else {
                    const amUnsynced = (Array.isArray(msg.lines) && msg.lines[0]?.unsynced) ? msg.lines : null;
                    if (amUnsynced) {
                        directLyricsState = {
                            trackId: String(directTrack.id),
                            lines: amUnsynced,
                            source: msg.source || "Apple Music"
                        };
                        lastSyncedSingleTrackId = String(directTrack.id);
                        pushLyricsToRnp(directTrack.id, amUnsynced, msg.source || "Apple Music");
                    }
                    fetchLrclibFallback(directTrack, amUnsynced);
                }
                break;

            case "directError":
                if (!directAmActive) return;
                showToast(
                    msg.reason === "notAuthorized"
                        ? "Apple Music 未登录，请先在插件设置中登录"
                        : `Apple Music 播放失败: ${msg.reason || "未知错误"}`,
                    true
                );
                stopDirectPlayback(false);
                break;

            case "loaded":
                if (!amActive) return;
                if (msg.songId && String(msg.songId) !== String(activeNcmSongId)) return;
                {
                    const resumeSec = Math.max(0, Number(msg.resumeTime || 0));
                    amPlaying = true;
                    updateAmClock(resumeSec, true);
                    installAmProxyPlayer();
                    enforceNoNativeAudioLeak();
                    startDesktopLyricLoop();
                    syncAmSourceBadge();
                    currentTrackInfo = msg;
                    chosenTrackId = msg.trackId || chosenTrackId;
                    lastDuration = normalizeDurationSec(msg.duration || activeDurationSec || 0);
                    lastCurrentTime = resumeSec;
                    playStartTime = performance.now();
                    if (activeNcmSongId && msg.trackId) {
                        setAutoCache(activeNcmSongId, {
                            trackId: msg.trackId,
                            trackName: msg.trackName || "",
                            artistName: msg.artistName || "",
                            duration: lastDuration
                        });
                    }
                    emit("audioplayer.onLoad", currentAudioId[0], {
                        activeCode: 0,
                        code: 0,
                        duration: lastDuration,
                        errorCode: 0,
                        errorString: ""
                    });
                    emit("audioplayer.onPlayProgress", currentAudioId[0], resumeSec, lastDuration > 0 ? Math.min(1, resumeSec / lastDuration) : 0);
                    emit(
                        "audioplayer.onPlayState",
                        currentAudioId[0],
                        String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|resume|"),
                        1
                    );
                    tickDesktopLyricLine(true);
                    notifyConfigUI();
                }
                break;

            case "state":
                if (directAmActive && (!msg.songId || String(msg.songId) === String(activeNcmSongId))) {
                    if (msg.state === "playing") {
                        directPlaying = true;
                        resumeAmClock();
                    } else if (msg.state === "paused") {
                        directPlaying = false;
                        pauseAmClock();
                    }
                    updateDirectPlayerUI();
                    syncNativePlayerDom();
                    syncDesktopLyricsPlayState(directPlaying);
                    emit(
                        "audioplayer.onPlayState",
                        currentAudioId[0],
                        String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, directPlaying ? "|resume|" : "|pause|"),
                        directPlaying ? 1 : 2
                    );
                    return;
                }
                if (!amActive) return;
                if (msg.songId && String(msg.songId) !== String(activeNcmSongId)) return;
                if (msg.state === "playing") {
                    amPlaying = true;
                    resumeAmClock();
                    playStartTime = performance.now();
                    syncDesktopLyricsPlayState(true);
                    emit(
                        "audioplayer.onPlayState",
                        currentAudioId[0],
                        String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|resume|"),
                        1
                    );
                } else if (msg.state === "paused") {
                    amPlaying = false;
                    pauseAmClock();
                    playedTime += Math.max(0, performance.now() - playStartTime);
                    syncDesktopLyricsPlayState(false);
                    emit(
                        "audioplayer.onPlayState",
                        currentAudioId[0],
                        String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|pause|"),
                        2
                    );
                }
                break;

            case "progress":
                if (!amActive && !directAmActive) return;
                if (msg.songId && String(msg.songId) !== String(activeNcmSongId)) return;
                {
                    installAmProxyPlayer();
                    const ct = Number(msg.currentTime || 0);
                    const baseDur = directAmActive ? directDuration : (lastDuration || activeDurationSec || 0);
                    const dur = normalizeDurationSec(msg.duration || baseDur || 0);
                    if (dur > 0) {
                        if (directAmActive) directDuration = dur;
                        else lastDuration = dur;
                    }
                    if (pendingSeekTarget !== null) {
                        if (msg.seekSettled || Math.abs(ct - pendingSeekTarget) <= 3 || Date.now() > pendingSeekUntil) {
                            pendingSeekTarget = null;
                            pendingSeekUntil = 0;
                        } else {
                            return;
                        }
                    }
                    updateAmClock(ct, !!msg.seekSettled);
                    if (directAmActive) {
                        directCurrentTime = ct;
                        updateDirectPlayerUI();
                        syncNativePlayerDom();
                        tickDesktopLyricLine(false);
                        emit(
                            "audioplayer.onPlayProgress",
                            currentAudioId[0],
                            ct,
                            dur > 0 ? Math.min(1, ct / dur) : 0
                        );
                        return;
                    }
                    lastCurrentTime = ct;
                    tickDesktopLyricLine(false);
                    emit(
                        "audioplayer.onPlayProgress",
                        currentAudioId[0],
                        ct,
                        dur > 0 ? Math.min(1, ct / dur) : 0
                    );
                }
                break;

            case "ended":
                if (directAmActive && (!msg.songId || String(msg.songId) === String(activeNcmSongId))) {
                    resetSeekState();
                    if (isNcmSingleRepeatMode()) {
                        replayCurrentDirectTrack();
                    } else if (amUpNextQueue.length > 0) {
                        playNextFromUpNextQueue(false);
                    } else if (directPlayContext === "upnext") {
                        finishUpNextAndResumeOriginal(1);
                    } else if (isCohesiveAmQueue() && Array.isArray(directPlaylist) && directPlaylist.length > 0) {
                        if (directPlaylist.length === 1) {
                            replayCurrentDirectTrack();
                        } else if (getNcmPlayMode() === "random") {
                            playRandomInDirectPlaylist();
                        } else {
                            playAdjacentDirect(1);
                        }
                    } else if (isMixShuffleEnabled() && isNcmShuffleMode()) {
                        advanceMixedQueue(1);
                    } else if (stepInLikedOrDirectPlaylist(1)) {
                        return;
                    } else if (directPlayContext === "liked" || directPlayContext === "grey-direct") {
                        markExpectNativeAutoplay();
                        exitDirectForNativeSwitch();
                        skipNextMixRoll = true;
                        clickNativeControl(".btnc-nxt");
                    } else {
                        directPlaying = false;
                        directCurrentTime = 0;
                        pauseAmClock();
                        updateDirectPlayerUI();
                        syncNativePlayerDom();
                        syncDesktopLyricsPlayState(false);
                    }
                    return;
                }
                if (!amActive) return;
                if (msg.songId && String(msg.songId) !== String(activeNcmSongId)) return;
                expectingNextUntil = Date.now() + 4000;
                amActive = false;
                amPlaying = false;
                bridgePossiblyPlaying = false;
                pauseAmClock();
                stopDesktopLyricLoop();
                resetSeekState();
                restoreRealAudioPlayer(true);
                playedTime += Math.max(0, performance.now() - playStartTime);
                updateBadge();
                emit("audioplayer.onEnd", currentAudioId[0], {
                    activeCode: 0,
                    code: 0,
                    errorCode: 0,
                    errorString: "",
                    playedTime
                });
                emit("audioplayer.onPlayProgress", currentAudioId[0], 0, 0);
                setAudioOwner("none", "greyEnded");
                break;

            case "mediaKey":
                if (directAmActive) {
                    if (msg.action === "play" && !directPlaying) handleDirectPlayPause();
                    else if (msg.action === "pause" && directPlaying) handleDirectPlayPause();
                    else if (msg.action === "prev") handleDirectPrevNext(-1);
                    else if (msg.action === "next") handleDirectPrevNext(1);
                    else if (msg.action === "seek" && typeof msg.time === "number" && Number.isFinite(msg.time)) {
                        const target = queueAmSeek(msg.time, directDuration);
                        syncNativePlayerDom();
                        emit("audioplayer.onSeek", currentAudioId[0], currentAudioId[1] || currentAudioId[0], target, 0, target);
                        emit("audioplayer.onPlayProgress", currentAudioId[0], target, directDuration > 0 ? Math.min(1, target / directDuration) : 0);
                    }
                } else if (amActive) {
                    if (msg.action === "play" && !amPlaying) {
                        const playCmd = buildPlayActionCmd();
                        amPlaying = true;
                        setAudioOwner("am", "smtcPlay");
                        resumeAmClock();
                        sendCmd(playCmd);
                        syncDesktopLyricsPlayState(true);
                        emit("audioplayer.onPlayState", currentAudioId[0], String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|resume|"), 1);
                    } else if (msg.action === "pause" && amPlaying) {
                        amPlaying = false;
                        setAudioOwner("none", "smtcPause");
                        pauseAmClock();
                        sendCmd({ action: "pause" });
                        syncDesktopLyricsPlayState(false);
                        emit("audioplayer.onPlayState", currentAudioId[0], String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|pause|"), 2);
                    } else if (msg.action === "prev") {
                        clickNativeControl(".btnc-prv");
                    } else if (msg.action === "next") {
                        expectingNextUntil = Date.now() + 4000;
                        clickNativeControl(".btnc-nxt");
                    } else if (msg.action === "seek" && typeof msg.time === "number" && Number.isFinite(msg.time)) {
                        const target = queueAmSeek(msg.time, lastDuration);
                        emit("audioplayer.onSeek", currentAudioId[0], currentAudioId[1] || currentAudioId[0], target, 0, target);
                        emit("audioplayer.onPlayProgress", currentAudioId[0], target, lastDuration > 0 ? Math.min(1, target / lastDuration) : 0);
                    }
                }
                break;

            case "stopped":
                lastAmHeartbeat.playing = false;
                break;

            case "heartbeat":
                lastAmHeartbeat = {
                    playing: !!msg.playing,
                    playbackState: Number(msg.playbackState || 0),
                    activeSongId: msg.activeSongId || null,
                    nowPlayingId: msg.nowPlayingId || null,
                    ts: Date.now()
                };
                if (msg.playing) {
                    runDualPlaybackArbiter("amHeartbeat");
                }
                break;

            case "notAuthorized":
                if (!amActive) return;
                if (msg.songId && String(msg.songId) !== String(activeNcmSongId)) return;
                triggerFallbackPlayback("Apple Music 未登录，已回退默认音源（请在插件设置中登录）");
                break;

            case "notFound":
                if (!amActive) return;
                if (msg.songId && String(msg.songId) !== String(activeNcmSongId)) return;
                triggerFallbackPlayback("Apple Music 未找到该曲目，已回退默认音源");
                break;
        }
    };

    const parseSongIdFromAudioId = (audioId) => {
        const m = String(audioId || "").match(/^(\d+)/);
        return m ? m[1] : null;
    };

    const parseSongIdFromUrl = (url) => {
        const m = String(url || "").match(/\/(\d+)\.[a-z0-9]+(?:\?|$)/i);
        return m ? m[1] : null;
    };

    const isOfficialNetEaseStreamUrl = (rawUrl) => {
        const s = String(rawUrl || "").trim();
        if (!s) return true;
        const lower = s.toLowerCase();
        if (lower.startsWith("orpheus:") || lower.startsWith("blob:") || lower.startsWith("file:")) {
            return true;
        }
        if (lower.includes("music.163.com/package/")) {
            return false;
        }
        try {
            const u = new URL(s);
            const h = u.hostname.toLowerCase();
            if (h === "127.0.0.1" || h === "localhost") return false;
            return h.endsWith(".126.net") || h === "126.net" || h.endsWith(".163.com") || h === "163.com";
        } catch {
            return true;
        }
    };

    const isRestrictedTrialLoad = (audioId, info) => {
        if (!info || info.path) return false;
        try {
            const playing = betterncm.ncm.getPlaying();
            const song = playing?.song || playing?.data;
            if (!song) return false;
            const loadSid = String(info.songId || parseSongIdFromUrl(info.musicurl) || parseSongIdFromAudioId(audioId) || "");
            if (loadSid && song.id && String(song.id) !== loadSid) return false;
            if (song.privilege?.cs) return false;
            const fullDurSec = Number(song.duration || song.dt || 0) / 1000;
            if (Number(song.privilege?.st) < 0) return true;
            if (song.freeTrialInfo && typeof song.freeTrialInfo === "object") {
                const dur = Number(song.freeTrialInfo.end || 0) - Number(song.freeTrialInfo.start || 0);
                if (dur > 0 && dur <= 75 && (fullDurSec <= 0 || fullDurSec > dur + 15)) {
                    return true;
                }
            }
            const fee = Number(song.fee ?? song.privilege?.fee ?? 0);
            const fileSize = Number(info.fileSize || 0);
            const rawBitrate = Number(info.bitrate || 0);
            if ((fee === 1 || fee === 4) && fullDurSec > 95 && fileSize > 0 && rawBitrate > 0) {
                const bps = rawBitrate > 10000 ? rawBitrate : rawBitrate * 1000;
                const estClipSec = (fileSize * 8) / bps;
                if (estClipSec >= 10 && estClipSec <= 68 && estClipSec < fullDurSec * 0.45) {
                    return true;
                }
            }
        } catch {}
        return false;
    };

    const extractDisabledRowSongMeta = (row) => {
        if (!row) return { songId: "", fallbackName: "" };
        const hasSelfId = Boolean(
            row.dataset?.resId ||
            row.getAttribute?.("data-res-id") ||
            row.dataset?.id ||
            row.getAttribute?.("data-id")
        );
        const idNode = hasSelfId
            ? row
            : row.querySelector?.("[data-res-type='18'][data-res-id], [data-res-id]");
        const resType =
            idNode?.getAttribute?.("data-res-type") ||
            idNode?.dataset?.resType ||
            row.getAttribute?.("data-res-type") ||
            row.dataset?.resType ||
            "";
        if (resType && String(resType) !== "18") return { songId: "", fallbackName: "" };
        const rawId =
            idNode?.dataset?.resId ||
            idNode?.getAttribute?.("data-res-id") ||
            row.dataset?.resId ||
            row.getAttribute?.("data-res-id") ||
            row.dataset?.id ||
            row.getAttribute?.("data-id") ||
            "";
        const songId = /^\d+$/.test(String(rawId).trim()) ? String(rawId).trim() : "";
        const fallbackName = String(
            row.querySelector?.(".tit .s-fc1, .tit b, .title .tit, .td.w0 .sn .text b, .sn .text, .f-thide a, .tit")?.textContent || ""
        ).trim();
        return { songId, fallbackName };
    };

    const resolveSongMetadata = async (songId) => {
        try {
            const playing = betterncm.ncm.getPlaying();
            const song = playing?.song || playing?.data;
            if (song && (!songId || String(song.id) === String(songId))) {
                const artists = (song.artists || song.ar || []).map((a) => a.name).filter(Boolean);
                const album = song.album?.name || song.al?.name || "";
                const picUrl = song.album?.picUrl || song.al?.picUrl || "";
                const durationSec = Math.round((song.duration || song.dt || 0) / 1000);
                return {
                    songId: String(song.id || songId || ""),
                    name: song.name || "",
                    artists,
                    album,
                    durationSec,
                    artworkUrl: picUrl ? `${picUrl}?param=100y100` : "",
                    artworkLargeUrl: picUrl ? `${picUrl}?param=600y600` : ""
                };
            }
        } catch {}

        if (songId) {
            try {
                const res = await fetch(`https://music.163.com/api/song/detail?ids=[${songId}]`);
                const data = await res.json();
                const song = data?.songs?.[0];
                if (song) {
                    const artists = (song.artists || song.ar || []).map((a) => a.name).filter(Boolean);
                    const album = song.album?.name || song.al?.name || "";
                    const picUrl = song.album?.picUrl || song.al?.picUrl || "";
                    const durationSec = Math.round((song.duration || song.dt || 0) / 1000);
                    return {
                        songId: String(song.id),
                        name: song.name || "",
                        artists,
                        album,
                        durationSec,
                        artworkUrl: picUrl ? `${picUrl}?param=100y100` : "",
                        artworkLargeUrl: picUrl ? `${picUrl}?param=600y600` : ""
                    };
                }
            } catch {}
        }

        return null;
    };

    const playStandaloneGreySong = async (songId, fallbackName = "", manualTrackId = null, forceSearch = false) => {
        if (!songId) return;
        if (!wsConnected || !bridgeStatus.ready) {
            showToast("Apple Music 桥接服务正在连接，请稍候", true);
            return;
        }
        if (!bridgeStatus.authorized) {
            showToast("请先登录 Apple Music（已为你打开登录窗口）", true);
            openBridgeWindow();
            return;
        }
        const reqId = ++standaloneMatchReqSeq;
        activeStandaloneMatchReqId = reqId;
        const meta = (await resolveSongMetadata(songId)) || (fallbackName ? {
            songId: String(songId),
            name: fallbackName,
            artists: [],
            album: "",
            durationSec: 0,
            artworkUrl: "",
            artworkLargeUrl: ""
        } : null);
        if (reqId !== activeStandaloneMatchReqId) return;
        if (!meta || !meta.name) {
            showToast("无法获取该灰歌信息", true);
            return;
        }
        const sid = String(songId);
        const mapId = getManualMap()[sid];
        const cachedId = forceSearch ? null : getAutoCache()[sid]?.trackId;
        const overrideId = manualTrackId || mapId || cachedId || null;
        const isAutoCached = !manualTrackId && !mapId && !!cachedId;
        if (!overrideId) {
            showToast("正在从 Apple Music 匹配灰歌...");
        }
        if (pendingStandaloneMatches.size >= 20) {
            const oldestKey = pendingStandaloneMatches.keys().next().value;
            if (oldestKey !== undefined) pendingStandaloneMatches.delete(oldestKey);
        }
        pendingStandaloneMatches.set(reqId, meta);
        const sent = sendCmd({
            action: "matchSong",
            reqId,
            songId: sid,
            name: meta.name,
            artists: meta.artists,
            album: meta.album,
            durationSec: meta.durationSec,
            artworkUrl: meta.artworkUrl || "",
            artworkLargeUrl: meta.artworkLargeUrl || "",
            manualTrackId: overrideId,
            isAutoCached,
            forceSearch: !!forceSearch
        });
        if (!sent) {
            pendingStandaloneMatches.delete(reqId);
            showToast("Apple Music 桥接未连接，请稍候重试", true);
        }
    };

    const playViaAppleMusic = async (songId, manualTrackId = null, forceSearch = false) => {
        const meta = await resolveSongMetadata(songId);
        if (!meta || !meta.name) {
            triggerFallbackPlayback("无法获取歌曲元数据，已回退默认音源");
            return;
        }
        if (String(activeNcmSongId) !== String(songId)) return;

        activeSongMeta = meta;
        activeDurationSec = meta.durationSec || 0;
        if (!manualTrackId) {
            currentSearchResults = [];
        }
        notifyConfigUI();

        const map = getManualMap();
        const autoCache = getAutoCache();
        const mapId = map[String(meta.songId)];
        const cachedId = forceSearch ? null : autoCache[String(meta.songId)]?.trackId;
        const overrideId = manualTrackId || mapId || cachedId || null;
        const isAutoCached = !manualTrackId && !mapId && !!cachedId;

        const sent = sendCmd({
            action: "playSong",
            songId: meta.songId,
            name: meta.name,
            artists: meta.artists,
            album: meta.album,
            durationSec: meta.durationSec,
            manualTrackId: overrideId,
            isAutoCached,
            forceSearch: !!forceSearch,
            volume: getEffectiveAmVolume()
        });

        if (!sent) {
            triggerFallbackPlayback("Apple Music 桥接未连接，已回退默认音源");
        }
    };

    let rawChannelCall = null;

    const handleChannelCall = (prev, name, callback, args) => {
        const method = String(name || "");
        if (!inAmDesktopCall && (method === "player.setInfo" || method === "player.setCurrentPlay")) {
            const incomingPlayId = method === "player.setCurrentPlay"
                ? String(args?.[0] || "")
                : String(args?.[0]?.playId || "");
            if (incomingPlayId && !incomingPlayId.startsWith("am_")) {
                const incomingSid = extractSongIdPart(incomingPlayId);
                const pausedSid = extractSongIdPart(pausedNcmPlayIdAtDirectStart);
                if (directAmActive && Date.now() - directStartedAt > 350 &&
                    incomingSid && incomingSid !== pausedSid) {
                    lastSeenNativePlayId = incomingPlayId;
                    exitDirectForNativeSwitch();
                } else if (!directAmActive) {
                    lastSeenNativePlayId = incomingPlayId;
                }
            }
        }
        if (directAmActive && !inAmDesktopCall && DESKTOP_LOCKED_METHODS.has(method)) {
            if (typeof callback === "function") callback();
            return;
        }
        if (amActive && !directAmActive && !inAmDesktopCall &&
            (method === "player.setLyrics" || method === "player.setLRC" || method === "player.setLRCEmpty" || method === "player.setKRC")) {
            if (typeof callback === "function") callback();
            setTimeout(() => tickDesktopLyricLine(true), 50);
            return;
        }

        if (name === "audioplayer.load") {
            const [audioId, info] = args || [];
            if (audioId) {
                lastKnownAudioId = [audioId, audioId];
            }
            const isGreyOrTrial = Boolean(
                info &&
                !info.path &&
                (!isOfficialNetEaseStreamUrl(info.musicurl) || isRestrictedTrialLoad(audioId, info))
            );

            const shouldInterceptUpNext =
                !skipNextMixRoll &&
                Date.now() < expectingNextUntil &&
                amUpNextQueue.length > 0;

            const shouldInterceptMix =
                !shouldInterceptUpNext &&
                !skipNextMixRoll &&
                Date.now() < expectingNextUntil &&
                ncmSongsSinceLastAm >= getMixCooldown() &&
                shouldMixAmTrack() &&
                Math.random() < getMixProb();

            skipNextMixRoll = false;
            expectingNextUntil = 0;

            if (shouldInterceptUpNext) {
                const interceptedId = String(info?.playId || info?.songId || parseSongIdFromAudioId(audioId) || "");
                pauseAllNativeAudio(false);
                try {
                    prev.call(channel, "audioplayer.pause", () => {}, ["", ""]);
                } catch {}
                playNextFromUpNextQueue(true);
                if (interceptedId) {
                    lastSeenNativePlayId = interceptedId;
                    pausedNcmPlayIdAtDirectStart = interceptedId;
                }
                return;
            }

            if (shouldInterceptMix) {
                const nextAm = popRandomAmFavorite();
                if (nextAm) {
                    const interceptedId = String(info?.playId || info?.songId || parseSongIdFromAudioId(audioId) || "");
                    pauseAllNativeAudio(false);
                    try {
                        prev.call(channel, "audioplayer.pause", () => {}, ["", ""]);
                    } catch {}
                    playDirectTrack(nextAm, getFavorites(), "liked");
                    if (interceptedId) {
                        lastSeenNativePlayId = interceptedId;
                        pausedNcmPlayIdAtDirectStart = interceptedId;
                    }
                    return;
                }
            }

            const wasDirectAm = directAmActive;
            if (directAmActive) {
                directAmActive = false;
                directPlaying = false;
                directTrack = null;
                directLyricsState = { trackId: null, lines: [], source: "" };
                directLrclibRequestedFor = null;
                lastSyncedSingleTrackId = null;
                pauseAmClock();
                stopNativeSyncLoop();
                stopDesktopLyricLoop();
                restoreNativePlayerDom(false);
                restoreRealAudioPlayer();
                updateDirectPlayerUI();
                renderSearchCard();
                syncLikedPlaylistPlayingState();
                scheduleNativeBarResync();
            }

            console.log("[AppleMusicBridge] audioplayer.load " + JSON.stringify({
                audioId,
                songId: info?.songId,
                hasPath: !!info?.path,
                url: String(info?.musicurl || "").slice(0, 100),
                wsConnected,
                ready: bridgeStatus.ready,
                authorized: bridgeStatus.authorized
            }));

            if (isGreyOrTrial && isEnabled() && wsConnected && bridgeStatus.ready) {
                pauseAllNativeAudio(false);
                try {
                    prev.call(channel, "audioplayer.pause", () => {}, ["", ""]);
                } catch {}

                amActive = true;
                amPlaying = true;
                setAudioOwner("am", "greySongLoad");
                amGreyLyricsState = { songId: null, lines: [], source: "" };
                resetSeekState();
                updateAmClock(0, true);
                installAmProxyPlayer();
                startDesktopLyricLoop();
                currentAudioId = [audioId, audioId];
                fallbackPrev = prev;
                fallbackLoadArgs = [name, callback, args];
                lastDuration = 0;
                lastCurrentTime = 0;
                playedTime = 0;
                playStartTime = performance.now();
                currentTrackInfo = null;

                const songId =
                    info.songId ||
                    parseSongIdFromUrl(info.musicurl) ||
                    parseSongIdFromAudioId(audioId);
                activeNcmSongId = String(songId || audioId || "");
                updateBadge();

                playViaAppleMusic(activeNcmSongId);
                return;
            }

            lastNormalLoadedId = String(info?.songId || parseSongIdFromAudioId(audioId) || "");
            ncmSongsSinceLastAm++;
            setAudioOwner("ncm", "nativeLoad");
            activeNcmSongId = null;
            activeSongMeta = null;
            currentTrackInfo = null;
            currentSearchResults = [];
            chosenTrackId = null;
            standaloneGreyContext = null;
            if (amActive || wasDirectAm || bridgePossiblyPlaying) {
                amActive = false;
                amPlaying = false;
                pauseAmClock();
                stopDesktopLyricLoop();
                resetSeekState();
                restoreRealAudioPlayer(true);
                syncAmSourceBadge();
                updateBadge();
                sendCmd({ action: "stop" });
            }
            syncAmSourceBadge();
            notifyConfigUI();
            return prev.call(channel, name, callback, args);
        }

        if (name === "audioplayer.setVolume") {
            const rawVol = Number(args?.[2]);
            const vol = Number.isFinite(rawVol) ? Math.max(0, Math.min(1, rawVol)) : savedVolume;
            savedVolume = vol;
            sendCmd({ action: "volume", volume: getEffectiveAmVolume(vol) });
            if (amActive || directAmActive) {
                try {
                    const lfp = window.loadedPlugins?.LibFrontendPlay;
                    if (lfp) lfp.volume = vol;
                    if (savedRealAudioPlayer && !savedRealAudioPlayer.__isAmProxy) {
                        savedRealAudioPlayer.volume = Math.max(0, Math.min(1, vol));
                    }
                    if ((!lfp || lfp.temporaryDisabled) && rawChannelCall) {
                        rawChannelCall.call(channel, "audioplayer.setVolume", () => {}, args);
                    }
                } catch {}
                if (typeof callback === "function") callback(true);
                emit("audioplayer.onVolume", currentAudioId[0], "", 0, vol);
                return;
            }
            return prev.call(channel, name, callback, args);
        }

        if (amActive || directAmActive) {
            if (name === "audioplayer.play") {
                const playCmd = buildPlayActionCmd();
                if (args && args.length >= 2 && !directAmActive) {
                    currentAudioId = [args[0], args[1]];
                }
                if (directAmActive) {
                    directPlaying = true;
                    updateDirectPlayerUI();
                    syncNativePlayerDom();
                    syncDesktopLyricsPlayState(true);
                } else {
                    amPlaying = true;
                    syncDesktopLyricsPlayState(true);
                }
                setAudioOwner("am", "amChannelPlay");
                resumeAmClock();
                sendCmd(playCmd);
                emit(
                    "audioplayer.onPlayState",
                    currentAudioId[0],
                    String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|resume|"),
                    1
                );
                if (typeof callback === "function") callback();
                return;
            }
            if (name === "audioplayer.pause") {
                if (directAmActive) {
                    directPlaying = false;
                    updateDirectPlayerUI();
                    syncNativePlayerDom();
                    syncDesktopLyricsPlayState(false);
                } else {
                    amPlaying = false;
                    syncDesktopLyricsPlayState(false);
                }
                pauseAmClock();
                setAudioOwner("none", "channelPause");
                sendCmd({ action: "pause" });
                emit(
                    "audioplayer.onPlayState",
                    currentAudioId[0],
                    String(currentAudioId[1] || currentAudioId[0]).replace(/\|(\S+)\|/, "|pause|"),
                    2
                );
                if (typeof callback === "function") callback();
                return;
            }
            if (name === "audioplayer.seek") {
                const rawTarget = Number(args?.[2] ?? 0);
                const baseDur = directAmActive ? directDuration : lastDuration;
                const targetTime = queueAmSeek(rawTarget, baseDur);
                if (directAmActive) {
                    updateDirectPlayerUI();
                    syncNativePlayerDom();
                }
                if (typeof callback === "function") callback();
                emit("audioplayer.onSeek", ...(args || []), 0, targetTime);
                emit(
                    "audioplayer.onPlayProgress",
                    currentAudioId[0],
                    targetTime,
                    baseDur > 0 ? Math.min(1, targetTime / baseDur) : 0
                );
                return;
            }
        }

        if (name === "audioplayer.play") {
            setAudioOwner("ncm", "nativeChannelPlay");
        } else if (name === "audioplayer.pause") {
            setAudioOwner("none", "channelPause");
        }
        return prev.call(channel, name, callback, args);
    };

    const extractSearchKeyword = () => {
        try {
            const hash = String(location.hash || "");
            const qIdx = hash.indexOf("?");
            if (qIdx >= 0) {
                const params = new URLSearchParams(hash.slice(qIdx + 1));
                for (const key of ["s", "keyword", "keywords", "query"]) {
                    const v = params.get(key);
                    if (v && v.trim()) return v.trim();
                }
            }
        } catch {}
        try {
            const inp = document.querySelector(".m-sch input");
            if (inp && inp.value && inp.value.trim()) return inp.value.trim();
        } catch {}
        return "";
    };

    const triggerCatalogSearch = (term) => {
        if (!term || !wsConnected || !bridgeStatus.ready) return;
        catalogSearching = true;
        catalogSearchError = null;
        const reqId = ++searchReqSeq;
        activeSearchReqId = reqId;
        renderSearchCard();
        sendCmd({ action: "searchCatalog", reqId, term, limit: 12 });
    };

    const pushOrNavigateDetailStack = (type, id, makeEntry) => {
        const sid = String(id || "").trim();
        if (!sid) return null;
        const len = searchDetailStack.length;
        if (len > 0) {
            const top = searchDetailStack[len - 1];
            if (top.type === type && String(top.id) === sid) {
                searchCardCollapsed = false;
                renderSearchCard();
                return null;
            }
        }
        if (len > 1) {
            const prev = searchDetailStack[len - 2];
            if (prev.type === type && String(prev.id) === sid) {
                searchDetailStack.pop();
                searchCardCollapsed = false;
                renderSearchCard();
                return null;
            }
        }
        if (searchDetailStack.length >= 12) {
            searchDetailStack.shift();
        }
        searchCardCollapsed = false;
        const entry = makeEntry();
        searchDetailStack.push(entry);
        renderSearchCard();
        return entry;
    };

    const openAmAlbumDetail = (albumSummary) => {
        const id = String(albumSummary?.id || "").trim();
        if (!id) return;
        const cached = albumDetailCache.get(id) || null;
        const reqId = ++searchReqSeq;
        const entry = pushOrNavigateDetailStack("album", id, () => ({
            type: "album",
            id,
            summary: albumSummary,
            loading: !cached,
            error: null,
            data: cached,
            reqId
        }));
        if (!entry) return;
        if (!cached) {
            if (!wsConnected || !bridgeStatus.ready) {
                entry.loading = false;
                entry.error = "Apple Music 桥接服务未就绪";
                renderSearchCard();
                return;
            }
            sendCmd({ action: "getAlbumDetail", reqId, albumId: id });
        }
    };

    const openAmArtistDetail = (artistSummary) => {
        const id = String(artistSummary?.id || "").trim();
        if (!id) return;
        const cached = artistDetailCache.get(id) || null;
        const reqId = ++searchReqSeq;
        const entry = pushOrNavigateDetailStack("artist", id, () => ({
            type: "artist",
            id,
            summary: artistSummary,
            subTab: "topSongs",
            loading: !cached,
            error: null,
            data: cached,
            reqId
        }));
        if (!entry) return;
        if (!cached) {
            if (!wsConnected || !bridgeStatus.ready) {
                entry.loading = false;
                entry.error = "Apple Music 桥接服务未就绪";
                renderSearchCard();
                return;
            }
            sendCmd({ action: "getArtistDetail", reqId, artistId: id, artistName: artistSummary?.name || "" });
        }
    };

    const openAmPlaylistDetail = (plSummary) => {
        const id = String(plSummary?.id || "").trim();
        if (!id) return;
        const cached = playlistDetailCache.get(id) || null;
        const reqId = ++searchReqSeq;
        const entry = pushOrNavigateDetailStack("playlist", id, () => ({
            type: "playlist",
            id,
            summary: plSummary,
            loading: !cached,
            error: null,
            data: cached,
            reqId
        }));
        if (!entry) return;
        if (!cached) {
            if (!wsConnected || !bridgeStatus.ready) {
                entry.loading = false;
                entry.error = "Apple Music 桥接服务未就绪";
                renderSearchCard();
                return;
            }
            sendCmd({ action: "getPlaylistDetail", reqId, playlistId: id });
        }
    };

    const renderSearchCard = () => {
        const card = document.getElementById("am-search-card");
        if (!card) return;

        const favs = getFavorites();
        const sfLabel = (bridgeStatus.storefront || "tr").toUpperCase();
        const inDetail = searchDetailStack.length > 0;
        const curView = inDetail ? searchDetailStack[searchDetailStack.length - 1] : null;

        card.innerHTML = "";

        const header = document.createElement("div");
        header.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";

        const left = document.createElement("div");
        left.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";
        const dot = document.createElement("span");
        dot.style.cssText = "width:8px;height:8px;border-radius:50%;background:#fa243c;display:inline-block;";
        const title = document.createElement("span");
        title.style.cssText = "font-weight:700;font-size:13px;";
        title.textContent = `Apple Music (${sfLabel}) 直搜`;

        const kwTag = document.createElement("span");
        kwTag.style.cssText = "font-size:11px;opacity:0.75;";
        kwTag.textContent = lastSearchTerm ? `“${lastSearchTerm}”` : "";

        left.appendChild(dot);
        left.appendChild(title);
        if (lastSearchTerm) left.appendChild(kwTag);

        const right = document.createElement("div");
        right.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";

        const makePill = (text, active, onClick) => {
            const b = document.createElement("button");
            b.textContent = text;
            b.style.cssText = `padding:3px 9px;border-radius:999px;border:1px solid ${active ? "#fa243c" : "rgba(128,128,128,0.35)"};background:${active ? "#fa243c" : "transparent"};color:${active ? "#fff" : "inherit"};cursor:pointer;font-size:11px;`;
            b.onclick = onClick;
            return b;
        };

        const switchTab = (tab) => {
            searchCardTab = tab;
            searchDetailStack = [];
            searchCardCollapsed = false;
            renderSearchCard();
        };

        right.appendChild(makePill(`单曲 (${catalogSearchResults.length})`, !inDetail && searchCardTab === "songs", () => switchTab("songs")));
        right.appendChild(makePill(`歌手 (${catalogSearchArtists.length})`, !inDetail && searchCardTab === "artists", () => switchTab("artists")));
        right.appendChild(makePill(`专辑 (${catalogSearchAlbums.length})`, !inDetail && searchCardTab === "albums", () => switchTab("albums")));
        right.appendChild(makePill(`歌单 (${catalogSearchPlaylists.length})`, !inDetail && searchCardTab === "playlists", () => switchTab("playlists")));
        right.appendChild(makePill(`我的喜欢 (${favs.length})`, !inDetail && searchCardTab === "favorites", () => switchTab("favorites")));
        right.appendChild(makePill(searchCardCollapsed ? "展开" : "收起", false, () => {
            searchCardCollapsed = !searchCardCollapsed;
            renderSearchCard();
        }));

        header.appendChild(left);
        header.appendChild(right);
        card.appendChild(header);

        if (searchCardCollapsed) return;

        const body = document.createElement("div");
        body.style.cssText = `margin-top:8px;max-height:${inDetail ? 310 : 265}px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;`;

        const renderSongRow = (item, playlistContext, contextTag, indexLabel = "", showArtwork = true) => {
            const row = document.createElement("div");
            const isPlayingThis = directAmActive && directTrack && String(directTrack.id) === String(item.id);
            const loved = isFavorite(item.id);
            row.style.cssText = `display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:8px;cursor:pointer;border:1px solid ${isPlayingThis ? "#fa243c" : "rgba(128,128,128,0.18)"};background:${isPlayingThis ? "rgba(250,36,60,0.14)" : "rgba(128,128,128,0.06)"};`;

            if (indexLabel) {
                const idxSpan = document.createElement("span");
                idxSpan.style.cssText = "width:20px;text-align:center;font-size:11px;opacity:0.65;flex-shrink:0;";
                idxSpan.textContent = indexLabel;
                row.appendChild(idxSpan);
            }

            if (showArtwork && item.artworkUrl) {
                const img = document.createElement("img");
                img.src = item.artworkUrl;
                img.style.cssText = "width:34px;height:34px;border-radius:5px;object-fit:cover;flex-shrink:0;";
                row.appendChild(img);
            }

            const meta = document.createElement("div");
            meta.style.cssText = "min-width:0;flex:1;";
            const tDiv = document.createElement("div");
            tDiv.style.cssText = `font-weight:${isPlayingThis ? "700" : "600"};font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
            tDiv.textContent = item.name || "";
            const sDiv = document.createElement("div");
            sDiv.style.cssText = "font-size:11px;opacity:0.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            sDiv.textContent = [item.artistName, item.albumName].filter(Boolean).join(" · ");
            meta.appendChild(tDiv);
            meta.appendChild(sDiv);
            row.appendChild(meta);

            const durSpan = document.createElement("span");
            durSpan.style.cssText = "font-size:11px;opacity:0.7;flex-shrink:0;";
            durSpan.textContent = formatTime(item.durationSec);
            row.appendChild(durSpan);

            const nextBtn = document.createElement("button");
            nextBtn.textContent = "⏭";
            nextBtn.title = "下一首播放";
            nextBtn.style.cssText = "padding:3px 7px;border-radius:6px;border:1px solid rgba(128,128,128,0.35);background:transparent;color:inherit;cursor:pointer;font-size:11px;flex-shrink:0;";
            nextBtn.onclick = (e) => {
                e.stopPropagation();
                enqueueAmUpNext(item);
            };
            row.appendChild(nextBtn);

            const playBtn = document.createElement("button");
            playBtn.textContent = isPlayingThis ? "播放中" : "▶ 播放";
            playBtn.style.cssText = `padding:3px 9px;border-radius:6px;border:none;cursor:pointer;font-size:11px;color:#fff;background:${isPlayingThis ? "#d91c32" : "#fa243c"};flex-shrink:0;`;
            playBtn.onclick = (e) => {
                e.stopPropagation();
                playDirectTrack(item, playlistContext, contextTag);
            };
            row.appendChild(playBtn);

            const heartBtn = document.createElement("button");
            heartBtn.textContent = loved ? "♥" : "♡";
            heartBtn.title = loved ? "取消喜欢" : "加入喜欢并同步到 Apple Music";
            heartBtn.style.cssText = `background:none;border:none;cursor:pointer;font-size:16px;padding:0 4px;color:${loved ? "#fa243c" : "inherit"};opacity:${loved ? "1" : "0.75"};flex-shrink:0;`;
            heartBtn.onclick = (e) => {
                e.stopPropagation();
                toggleFavorite(item);
            };
            row.appendChild(heartBtn);

            row.onclick = () => playDirectTrack(item, playlistContext, contextTag);
            return row;
        };

        const renderAlbumRow = (album) => {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:8px;cursor:pointer;border:1px solid rgba(128,128,128,0.18);background:rgba(128,128,128,0.06);";

            if (album.artworkUrl) {
                const img = document.createElement("img");
                img.src = album.artworkUrl;
                img.style.cssText = "width:40px;height:40px;border-radius:6px;object-fit:cover;flex-shrink:0;";
                row.appendChild(img);
            } else {
                const ph = document.createElement("div");
                ph.style.cssText = "width:40px;height:40px;border-radius:6px;background:rgba(250,36,60,0.22);display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0;";
                ph.textContent = "♪";
                row.appendChild(ph);
            }

            const meta = document.createElement("div");
            meta.style.cssText = "min-width:0;flex:1;";
            const tDiv = document.createElement("div");
            tDiv.style.cssText = "font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:6px;";
            const nameSpan = document.createElement("span");
            nameSpan.style.cssText = "overflow:hidden;text-overflow:ellipsis;";
            nameSpan.textContent = album.name || "";
            tDiv.appendChild(nameSpan);
            if (album.isSingle) {
                const tag = document.createElement("span");
                tag.textContent = "Single";
                tag.style.cssText = "font-size:10px;padding:0 4px;border-radius:3px;border:1px solid rgba(128,128,128,0.45);opacity:0.8;flex-shrink:0;";
                tDiv.appendChild(tag);
            }
            const year = album.releaseDate ? String(album.releaseDate).slice(0, 4) : "";
            const countStr = album.trackCount > 0 ? `${album.trackCount} 首` : "";
            const sDiv = document.createElement("div");
            sDiv.style.cssText = "font-size:11px;opacity:0.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            sDiv.textContent = [album.artistName, year, countStr].filter(Boolean).join(" · ");
            meta.appendChild(tDiv);
            meta.appendChild(sDiv);
            row.appendChild(meta);

            const openBtn = document.createElement("button");
            openBtn.textContent = "查看专辑 →";
            openBtn.style.cssText = "padding:3px 9px;border-radius:6px;border:1px solid rgba(250,36,60,0.45);background:transparent;color:inherit;cursor:pointer;font-size:11px;flex-shrink:0;";
            openBtn.onclick = (e) => {
                e.stopPropagation();
                openAmAlbumDetail(album);
            };
            row.appendChild(openBtn);
            row.onclick = () => openAmAlbumDetail(album);
            return row;
        };

        const renderArtistRow = (artist) => {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:8px;cursor:pointer;border:1px solid rgba(128,128,128,0.18);background:rgba(128,128,128,0.06);";

            if (artist.artworkUrl) {
                const img = document.createElement("img");
                img.src = artist.artworkUrl;
                img.style.cssText = "width:38px;height:38px;border-radius:50%;object-fit:cover;flex-shrink:0;";
                row.appendChild(img);
            } else {
                const ph = document.createElement("div");
                ph.style.cssText = "width:38px;height:38px;border-radius:50%;background:#fa243c;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;flex-shrink:0;";
                ph.textContent = String(artist.name || "?").trim().charAt(0).toUpperCase() || "?";
                row.appendChild(ph);
            }

            const meta = document.createElement("div");
            meta.style.cssText = "min-width:0;flex:1;";
            const tDiv = document.createElement("div");
            tDiv.style.cssText = "font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            tDiv.textContent = artist.name || "";
            const sDiv = document.createElement("div");
            sDiv.style.cssText = "font-size:11px;opacity:0.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            sDiv.textContent = (Array.isArray(artist.genres) && artist.genres.length > 0)
                ? artist.genres.join(" / ")
                : "Apple Music 歌手";
            meta.appendChild(tDiv);
            meta.appendChild(sDiv);
            row.appendChild(meta);

            const openBtn = document.createElement("button");
            openBtn.textContent = "查看歌手 →";
            openBtn.style.cssText = "padding:3px 9px;border-radius:6px;border:1px solid rgba(250,36,60,0.45);background:transparent;color:inherit;cursor:pointer;font-size:11px;flex-shrink:0;";
            openBtn.onclick = (e) => {
                e.stopPropagation();
                openAmArtistDetail(artist);
            };
            row.appendChild(openBtn);
            row.onclick = () => openAmArtistDetail(artist);
            return row;
        };

        const renderPlaylistRow = (pl) => {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:8px;cursor:pointer;border:1px solid rgba(128,128,128,0.18);background:rgba(128,128,128,0.06);";

            if (pl.artworkUrl) {
                const img = document.createElement("img");
                img.src = pl.artworkUrl;
                img.style.cssText = "width:40px;height:40px;border-radius:6px;object-fit:cover;flex-shrink:0;";
                row.appendChild(img);
            } else {
                const ph = document.createElement("div");
                ph.style.cssText = "width:40px;height:40px;border-radius:6px;background:rgba(250,36,60,0.22);display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0;";
                ph.textContent = "☰";
                row.appendChild(ph);
            }

            const meta = document.createElement("div");
            meta.style.cssText = "min-width:0;flex:1;";
            const tDiv = document.createElement("div");
            tDiv.style.cssText = "font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            tDiv.textContent = pl.name || "";
            const sDiv = document.createElement("div");
            sDiv.style.cssText = "font-size:11px;opacity:0.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            sDiv.textContent = [pl.curatorName, pl.description].filter(Boolean).join(" · ") || "Apple Music 歌单";
            meta.appendChild(tDiv);
            meta.appendChild(sDiv);
            row.appendChild(meta);

            const openBtn = document.createElement("button");
            openBtn.textContent = "查看歌单 →";
            openBtn.style.cssText = "padding:3px 9px;border-radius:6px;border:1px solid rgba(250,36,60,0.45);background:transparent;color:inherit;cursor:pointer;font-size:11px;flex-shrink:0;";
            openBtn.onclick = (e) => {
                e.stopPropagation();
                openAmPlaylistDetail(pl);
            };
            row.appendChild(openBtn);
            row.onclick = () => openAmPlaylistDetail(pl);
            return row;
        };

        if (inDetail && curView) {
            const topBar = document.createElement("div");
            topBar.style.cssText = "display:flex;align-items:center;gap:8px;padding-bottom:4px;border-bottom:1px solid rgba(128,128,128,0.18);";
            const backBtn = makePill("← 返回", false, () => {
                searchDetailStack.pop();
                renderSearchCard();
            });
            topBar.appendChild(backBtn);
            const crumb = document.createElement("span");
            crumb.style.cssText = "font-size:11px;opacity:0.75;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
            crumb.textContent = curView.type === "album"
                ? `专辑 · ${curView.data?.album?.name || curView.summary?.name || ""}`
                : curView.type === "playlist"
                    ? `歌单 · ${curView.data?.playlist?.name || curView.summary?.name || ""}`
                    : `歌手 · ${curView.data?.artist?.name || curView.summary?.name || ""}`;
            topBar.appendChild(crumb);
            body.appendChild(topBar);

            if (curView.type === "playlist") {
                const pl = curView.data?.playlist || curView.summary || {};
                const tracks = curView.data?.tracks || [];
                const banner = document.createElement("div");
                banner.style.cssText = "display:flex;align-items:center;gap:12px;padding:6px 4px;";
                if (pl.artworkUrl) {
                    const cov = document.createElement("img");
                    cov.src = pl.artworkUrl;
                    cov.style.cssText = "width:52px;height:52px;border-radius:8px;object-fit:cover;flex-shrink:0;";
                    banner.appendChild(cov);
                }
                const info = document.createElement("div");
                info.style.cssText = "min-width:0;flex:1;";
                const plTitle = document.createElement("div");
                plTitle.style.cssText = "font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
                plTitle.textContent = pl.name || "";
                const plSub = document.createElement("div");
                plSub.style.cssText = "font-size:11px;opacity:0.8;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
                plSub.textContent = [pl.curatorName, tracks.length ? `${tracks.length} 首` : ""].filter(Boolean).join(" · ") || "Apple Music 歌单";
                info.appendChild(plTitle);
                info.appendChild(plSub);
                if (pl.description) {
                    const plDesc = document.createElement("div");
                    plDesc.style.cssText = "font-size:11px;opacity:0.65;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
                    plDesc.textContent = pl.description;
                    info.appendChild(plDesc);
                }
                banner.appendChild(info);

                if (tracks.length > 0) {
                    const playAllBtn = document.createElement("button");
                    playAllBtn.textContent = "▶ 播放歌单";
                    playAllBtn.style.cssText = "padding:5px 11px;border-radius:999px;border:none;background:#fa243c;color:#fff;cursor:pointer;font-size:11px;font-weight:600;flex-shrink:0;";
                    playAllBtn.onclick = () => playDirectTrack(tracks[0], tracks, "playlist");
                    banner.appendChild(playAllBtn);
                }
                body.appendChild(banner);

                if (curView.loading) {
                    const msg = document.createElement("div");
                    msg.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                    msg.textContent = "正在加载歌单曲目...";
                    body.appendChild(msg);
                } else if (curView.error) {
                    const msg = document.createElement("div");
                    msg.style.cssText = "font-size:12px;color:#f56c6c;padding:6px 2px;";
                    msg.textContent = `加载失败: ${curView.error}`;
                    body.appendChild(msg);
                } else if (tracks.length === 0) {
                    const msg = document.createElement("div");
                    msg.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                    msg.textContent = "该歌单暂无可播放曲目。";
                    body.appendChild(msg);
                } else {
                    tracks.forEach((t, idx) => {
                        body.appendChild(renderSongRow(t, tracks, "playlist", String(idx + 1), true));
                    });
                }
            } else if (curView.type === "album") {
                const alb = curView.data?.album || curView.summary || {};
                const tracks = curView.data?.tracks || [];
                const banner = document.createElement("div");
                banner.style.cssText = "display:flex;align-items:center;gap:12px;padding:6px 4px;";
                if (alb.artworkUrl) {
                    const cov = document.createElement("img");
                    cov.src = alb.artworkUrl;
                    cov.style.cssText = "width:52px;height:52px;border-radius:8px;object-fit:cover;flex-shrink:0;";
                    banner.appendChild(cov);
                }
                const info = document.createElement("div");
                info.style.cssText = "min-width:0;flex:1;";
                const albTitle = document.createElement("div");
                albTitle.style.cssText = "font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
                albTitle.textContent = alb.name || "";
                const albSub = document.createElement("div");
                albSub.style.cssText = "font-size:11px;opacity:0.8;margin-top:2px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
                if (alb.artistName) {
                    if (alb.artistId) {
                        const aLink = document.createElement("span");
                        aLink.textContent = alb.artistName;
                        aLink.style.cssText = "color:#fa243c;cursor:pointer;text-decoration:underline;";
                        aLink.onclick = () => openAmArtistDetail({ id: alb.artistId, name: alb.artistName });
                        albSub.appendChild(aLink);
                    } else {
                        const aSpan = document.createElement("span");
                        aSpan.textContent = alb.artistName;
                        albSub.appendChild(aSpan);
                    }
                }
                const metaTail = [
                    alb.releaseDate ? String(alb.releaseDate).slice(0, 4) : "",
                    (tracks.length || alb.trackCount) ? `${tracks.length || alb.trackCount} 首` : ""
                ].filter(Boolean).join(" · ");
                if (metaTail) {
                    const mSpan = document.createElement("span");
                    mSpan.textContent = alb.artistName ? `· ${metaTail}` : metaTail;
                    albSub.appendChild(mSpan);
                }
                info.appendChild(albTitle);
                info.appendChild(albSub);
                banner.appendChild(info);

                if (tracks.length > 0) {
                    const playAllBtn = document.createElement("button");
                    playAllBtn.textContent = "▶ 播放专辑";
                    playAllBtn.style.cssText = "padding:5px 11px;border-radius:999px;border:none;background:#fa243c;color:#fff;cursor:pointer;font-size:11px;font-weight:600;flex-shrink:0;";
                    playAllBtn.onclick = () => playDirectTrack(tracks[0], tracks, "album");
                    banner.appendChild(playAllBtn);
                }
                body.appendChild(banner);

                if (curView.loading) {
                    const msg = document.createElement("div");
                    msg.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                    msg.textContent = "正在加载专辑曲目...";
                    body.appendChild(msg);
                } else if (curView.error) {
                    const msg = document.createElement("div");
                    msg.style.cssText = "font-size:12px;color:#f56c6c;padding:6px 2px;";
                    msg.textContent = `加载失败: ${curView.error}`;
                    body.appendChild(msg);
                } else if (tracks.length === 0) {
                    const msg = document.createElement("div");
                    msg.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                    msg.textContent = "该专辑暂无可播放曲目。";
                    body.appendChild(msg);
                } else {
                    tracks.forEach((t, idx) => {
                        body.appendChild(renderSongRow(t, tracks, "album", String(t.trackNumber || idx + 1), false));
                    });
                }
            } else {
                const ar = curView.data?.artist || curView.summary || {};
                const topSongs = curView.data?.topSongs || [];
                const albums = curView.data?.albums || [];
                const banner = document.createElement("div");
                banner.style.cssText = "display:flex;align-items:center;gap:12px;padding:6px 4px;flex-wrap:wrap;";
                if (ar.artworkUrl) {
                    const av = document.createElement("img");
                    av.src = ar.artworkUrl;
                    av.style.cssText = "width:48px;height:48px;border-radius:50%;object-fit:cover;flex-shrink:0;";
                    banner.appendChild(av);
                } else {
                    const ph = document.createElement("div");
                    ph.style.cssText = "width:48px;height:48px;border-radius:50%;background:#fa243c;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;flex-shrink:0;";
                    ph.textContent = String(ar.name || "?").trim().charAt(0).toUpperCase() || "?";
                    banner.appendChild(ph);
                }
                const info = document.createElement("div");
                info.style.cssText = "min-width:0;flex:1;";
                const arTitle = document.createElement("div");
                arTitle.style.cssText = "font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
                arTitle.textContent = ar.name || "";
                const arSub = document.createElement("div");
                arSub.style.cssText = "font-size:11px;opacity:0.75;margin-top:2px;";
                arSub.textContent = (Array.isArray(ar.genres) && ar.genres.length > 0) ? ar.genres.join(" / ") : "Apple Music 歌手";
                info.appendChild(arTitle);
                info.appendChild(arSub);
                banner.appendChild(info);

                if (topSongs.length > 0) {
                    const playTopBtn = document.createElement("button");
                    playTopBtn.textContent = "▶ 播放热门";
                    playTopBtn.style.cssText = "padding:5px 11px;border-radius:999px;border:none;background:#fa243c;color:#fff;cursor:pointer;font-size:11px;font-weight:600;flex-shrink:0;";
                    playTopBtn.onclick = () => playDirectTrack(topSongs[0], topSongs, "artist");
                    banner.appendChild(playTopBtn);
                }
                body.appendChild(banner);

                const subBar = document.createElement("div");
                subBar.style.cssText = "display:flex;align-items:center;gap:6px;padding:0 2px 2px;";
                subBar.appendChild(makePill(`热门单曲 (${topSongs.length})`, curView.subTab !== "albums", () => {
                    curView.subTab = "topSongs";
                    renderSearchCard();
                }));
                subBar.appendChild(makePill(`专辑 (${albums.length})`, curView.subTab === "albums", () => {
                    curView.subTab = "albums";
                    renderSearchCard();
                }));
                body.appendChild(subBar);

                if (curView.loading) {
                    const msg = document.createElement("div");
                    msg.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                    msg.textContent = "正在加载歌手资料...";
                    body.appendChild(msg);
                } else if (curView.error) {
                    const msg = document.createElement("div");
                    msg.style.cssText = "font-size:12px;color:#f56c6c;padding:6px 2px;";
                    msg.textContent = `加载失败: ${curView.error}`;
                    body.appendChild(msg);
                } else if (curView.subTab === "albums") {
                    if (albums.length === 0) {
                        const msg = document.createElement("div");
                        msg.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                        msg.textContent = "未找到该歌手的专辑。";
                        body.appendChild(msg);
                    } else {
                        albums.forEach((alb) => body.appendChild(renderAlbumRow(alb)));
                    }
                } else {
                    if (topSongs.length === 0) {
                        const msg = document.createElement("div");
                        msg.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                        msg.textContent = "未找到该歌手的热门单曲。";
                        body.appendChild(msg);
                    } else {
                        topSongs.forEach((t, idx) => {
                            body.appendChild(renderSongRow(t, topSongs, "artist", String(idx + 1), true));
                        });
                    }
                }
            }

            card.appendChild(body);
            return;
        }

        if (searchCardTab !== "favorites") {
            if (!wsConnected || !bridgeStatus.ready) {
                const msg = document.createElement("div");
                msg.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                msg.textContent = "Apple Music 桥接服务正在初始化，请稍候...";
                body.appendChild(msg);
                card.appendChild(body);
                return;
            }
            if (catalogSearching) {
                const msg = document.createElement("div");
                msg.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                msg.textContent = `正在从 Apple Music (${sfLabel}) 搜索 “${lastSearchTerm}”...`;
                body.appendChild(msg);
                card.appendChild(body);
                return;
            }
            if (catalogSearchError) {
                const msg = document.createElement("div");
                msg.style.cssText = "font-size:12px;color:#f56c6c;padding:6px 2px;";
                msg.textContent = `搜索出错: ${catalogSearchError}`;
                body.appendChild(msg);
                card.appendChild(body);
                return;
            }
        }

        if (searchCardTab === "artists") {
            if (catalogSearchArtists.length === 0) {
                const empty = document.createElement("div");
                empty.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                empty.textContent = lastSearchTerm ? "未找到匹配的 Apple Music 歌手。" : "在上方搜索框输入歌手名即可搜索 Apple Music 歌手。";
                body.appendChild(empty);
            } else {
                catalogSearchArtists.forEach((artist) => body.appendChild(renderArtistRow(artist)));
            }
            card.appendChild(body);
            return;
        }

        if (searchCardTab === "albums") {
            if (catalogSearchAlbums.length === 0) {
                const empty = document.createElement("div");
                empty.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                empty.textContent = lastSearchTerm ? "未找到匹配的 Apple Music 专辑。" : "在上方搜索框输入专辑名即可搜索 Apple Music 专辑。";
                body.appendChild(empty);
            } else {
                catalogSearchAlbums.forEach((album) => body.appendChild(renderAlbumRow(album)));
            }
            card.appendChild(body);
            return;
        }

        if (searchCardTab === "playlists") {
            if (catalogSearchPlaylists.length === 0) {
                const empty = document.createElement("div");
                empty.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
                empty.textContent = lastSearchTerm ? "未找到匹配的 Apple Music 歌单。" : "在上方搜索框输入关键词即可搜索 Apple Music 歌单。";
                body.appendChild(empty);
            } else {
                catalogSearchPlaylists.forEach((pl) => body.appendChild(renderPlaylistRow(pl)));
            }
            card.appendChild(body);
            return;
        }

        const activeList = searchCardTab === "favorites" ? favs : catalogSearchResults;
        if (activeList.length === 0) {
            const empty = document.createElement("div");
            empty.style.cssText = "font-size:12px;opacity:0.75;padding:6px 2px;";
            empty.textContent = searchCardTab === "favorites"
                ? "还没有收藏歌曲，点击右侧 ♡ 即可添加到「我的 AM 喜欢」并同步到 Apple Music 资料库。"
                : "在上方搜索框输入歌名、歌手或专辑即可直搜 Apple Music 曲库。";
            body.appendChild(empty);
            card.appendChild(body);
            return;
        }

        for (const item of activeList) {
            body.appendChild(renderSongRow(item, activeList, searchCardTab === "favorites" ? "favorites" : "search"));
        }

        card.appendChild(body);
    };

    const syncSearchCard = () => {
        const onSearchPage = String(location.hash || "").includes("/search");
        const existingCard = document.getElementById("am-search-card");
        if (!onSearchPage) {
            if (existingCard) existingCard.remove();
            return;
        }

        const container =
            document.querySelector(".m-search div.container.j-flag") ||
            document.querySelector(".m-search");
        if (!container) return;

        let card = existingCard;
        if (!card || !container.contains(card)) {
            if (card) card.remove();
            card = document.createElement("div");
            card.id = "am-search-card";
            card.style.cssText = "margin:0 0 12px 0;padding:10px 12px;border-radius:10px;background:rgba(128,128,128,0.12);backdrop-filter:blur(10px);border:1px solid rgba(250,36,60,0.28);";
            container.prepend(card);
            renderSearchCard();
        }

        const kw = extractSearchKeyword();
        if (kw && kw !== lastSearchTerm) {
            lastSearchTerm = kw;
            catalogSearchResults = [];
            catalogSearchArtists = [];
            catalogSearchAlbums = [];
            catalogSearchPlaylists = [];
            searchDetailStack = [];
            if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
            searchDebounceTimer = setTimeout(() => {
                searchDebounceTimer = null;
                triggerCatalogSearch(kw);
            }, 250);
            renderSearchCard();
        } else if (kw && catalogSearchResults.length === 0 && catalogSearchArtists.length === 0 && catalogSearchAlbums.length === 0 && catalogSearchPlaylists.length === 0 && !catalogSearching && !catalogSearchError && wsConnected && bridgeStatus.ready) {
            triggerCatalogSearch(kw);
        }
    };

    const wrapChannelCall = () => {
        if (typeof channel === "undefined" || !channel || typeof channel.call !== "function" || channel.call.__isAmBridgeWrapped) {
            return;
        }
        const prev = channel.call;
        if (!rawChannelCall && !prev.__isAmBridgeWrapped) {
            rawChannelCall = prev;
        }
        const wrapped = function (name, callback, args) {
            if (inAmCall) {
                return prev.apply(this, arguments);
            }
            inAmCall = true;
            try {
                return handleChannelCall(prev, name, callback, args);
            } finally {
                inAmCall = false;
            }
        };
        wrapped.__isAmBridgeWrapped = true;
        channel.call = wrapped;
    };

    plugin.onAllPluginsLoaded(() => {
        try { document.getElementById("am-direct-player")?.remove(); } catch {}
        updateBadge();
        connectWs();
        wrapChannelCall();
        setInterval(wrapChannelCall, 500);
        window.addEventListener("hashchange", syncSearchCard);
        setInterval(syncSearchCard, 600);
        window.addEventListener("hashchange", () => setTimeout(() => injectAmFavoritesIntoLikedPlaylist(true), 120));
        setInterval(() => injectAmFavoritesIntoLikedPlaylist(false), 700);
        let likedSearchDebounce = null;
        document.addEventListener("input", (e) => {
            if (e.target?.matches?.(".m-plylist_playlist .u-sch input, .m-plylist-pl2 .u-sch input, input[placeholder*='搜索歌单']")) {
                if (likedSearchDebounce) clearTimeout(likedSearchDebounce);
                likedSearchDebounce = setTimeout(() => {
                    likedSearchDebounce = null;
                    injectAmFavoritesIntoLikedPlaylist(true);
                }, 120);
            }
        }, true);
        document.addEventListener("mousedown", (e) => {
            if (!e.target?.closest?.("#am-context-menu")) closeAmContextMenu();
            if (!e.target?.closest?.("#am-candidate-popover") && !e.target?.closest?.(".am-source-pill")) closeAmCandidatePopover();
        }, true);
        document.addEventListener("scroll", closeAmContextMenu, true);
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                closeAmContextMenu();
                closeAmCandidatePopover();
            }
        }, true);
        window.addEventListener("hashchange", closeAmContextMenu);
        window.addEventListener("hashchange", closeAmCandidatePopover);
        window.addEventListener("blur", closeAmContextMenu);
        window.addEventListener("blur", closeAmCandidatePopover);

        const attachLfpHook = () => {
            const lfp = window.loadedPlugins?.LibFrontendPlay;
            if (!lfp || lfp.__amLfpHooked) return !!lfp;
            lfp.__amLfpHooked = true;
            if (lfp.currentAudioPlayer && !lfp.currentAudioPlayer.__isAmProxy) trackRealAudioElement(lfp.currentAudioPlayer);
            if (lfp.previousAudioPlayer && !lfp.previousAudioPlayer.__isAmProxy) trackRealAudioElement(lfp.previousAudioPlayer);
            lfp.addEventListener("updateCurrentAudioPlayer", (ev) => {
                const detail = ev?.detail;
                if (detail && !detail.__isAmProxy) {
                    savedRealAudioPlayer = detail;
                    trackRealAudioElement(detail);
                    try {
                        if (lfp.currentAudioContext?.state === "suspended" &&
                            (navigator.userActivation?.hasBeenActive || Date.now() - lastUserDblClickNcmAt < 3000)) {
                            lfp.currentAudioContext.resume().catch(() => {});
                        }
                    } catch {}
                    if (directAmActive && Date.now() - directStartedAt > 250) {
                        exitDirectForNativeSwitch();
                    } else if (directAmActive || amActive) {
                        try { detail.pause(); } catch {}
                    }
                    const hasCrossfadeStuckRisk =
                        !!window.loadedPlugins?.["crossfade-lfp"] &&
                        (!lfp.previousAudioPlayer || lfp.previousAudioPlayer.paused || lfp.previousAudioPlayer.ended);
                    if (Date.now() - lastUserDblClickNcmAt < 3000 || hasCrossfadeStuckRisk) {
                        const ensureAutoplay = () => {
                            if (directAmActive || amActive || userExplicitlyPausedNcm) return;
                            if (lfp.currentAudioPlayer !== detail) return;
                            try {
                                if (lfp.currentAudioContext?.state === "suspended") {
                                    lfp.currentAudioContext.resume().catch(() => {});
                                }
                                const wantVol = Number(lfp.volume || savedVolume || 0.8);
                                if (detail.volume === 0 && wantVol > 0) {
                                    detail.volume = wantVol;
                                }
                                if (detail.paused) {
                                    detail.play().catch(() => {});
                                }
                            } catch {}
                        };
                        detail.addEventListener("canplay", () => setTimeout(ensureAutoplay, 60), { once: true });
                        setTimeout(ensureAutoplay, 650);
                    }
                }
            });
            return true;
        };
        if (!attachLfpHook()) {
            const lfpTimer = setInterval(() => {
                if (attachLfpHook()) clearInterval(lfpTimer);
            }, 300);
        }

        document.addEventListener("dblclick", (e) => {
            if (!e.isTrusted) return;
            const disRow = e.target?.closest?.(".z-dis:not(.am-fav-item), .js-dis:not(.am-fav-item), .j-dis:not(.am-fav-item)");
            if (disRow && isEnabled() && wsConnected && bridgeStatus.ready) {
                if (e.target?.closest?.("a[href*='/artist'], a[href*='/album'], a[href*='/mv']")) return;
                const { songId, fallbackName } = extractDisabledRowSongMeta(disRow);
                if (songId) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    playStandaloneGreySong(songId, fallbackName);
                    return;
                }
            }
            const row = e.target?.closest?.("li.itm:not(.am-fav-item), .m-plylist .itm:not(.am-fav-item)");
            if (!row) return;
            lastUserDblClickNcmAt = Date.now();
            userExplicitlyPausedNcm = false;
            setAudioOwner("ncm", "nativeDblClick");
            try {
                const lfp = window.loadedPlugins?.LibFrontendPlay;
                if (lfp?.currentAudioContext?.state === "suspended") {
                    lfp.currentAudioContext.resume().catch(() => {});
                }
            } catch {}
            if (directAmActive) {
                const prevAid = currentAudioId[0];
                exitDirectForNativeSwitch();
                if (prevAid) {
                    emit("audioplayer.onPlayState", prevAid, `${prevAid}|pause|0`, 2);
                }
            }
        }, true);

        document.addEventListener("lyrics-updated", (ev) => {
            try {
                const isAmHash = String(ev?.detail?.hash || "").startsWith("am-");
                if (!isAmHash && ev?.detail && Array.isArray(ev.detail.lyrics)) {
                    savedNativeLyricsPayload = ev.detail;
                }
                if (directAmActive && !isAmHash && Date.now() - directStartedAt > 300) {
                    const playingNow = betterncm.ncm.getPlaying();
                    const sidNow = String(playingNow?.song?.id || playingNow?.data?.id || "");
                    const pausedSid = extractSongIdPart(pausedNcmPlayIdAtDirectStart);
                    if (sidNow && sidNow !== pausedSid) {
                        exitDirectForNativeSwitch();
                    }
                    return;
                }
                if (directAmActive || isAmHash) return;
                if (!wsConnected || !bridgeStatus.ready || !bridgeStatus.authorized || !isEnabled()) return;
                const playing = betterncm.ncm.getPlaying();
                const song = playing?.song || playing?.data;
                if (!song || !song.id || !song.name) return;
                const sid = String(song.id);
                if (sid === lastNormalLoadedId || sid === String(activeNcmSongId)) return;
                if (getManualMap()[sid] || getAutoCache()[sid]) return;
                const artists = (song.artists || song.ar || []).map((a) => a.name).filter(Boolean);
                const album = song.album?.name || song.al?.name || "";
                const durationSec = Math.round((song.duration || song.dt || 0) / 1000);
                sendCmd({
                    action: "prefetchSong",
                    songId: sid,
                    name: song.name,
                    artists,
                    album,
                    durationSec
                });
            } catch {}
        });

        try {
            if (window.legacyNativeCmder?.appendRegisterCall) {
                legacyNativeCmder.appendRegisterCall("End", "audioplayer", () => {
                    expectingNextUntil = Date.now() + 4000;
                    if (!inSelfEmit) nativeCppPlaying = false;
                });
                legacyNativeCmder.appendRegisterCall("PlayState", "audioplayer", (_id, _info, state) => {
                    if (inSelfEmit) return;
                    const st = Number(state);
                    nativeCppPlaying = (st === 1);
                    if (st === 1) {
                        runDualPlaybackArbiter("nativePlayState");
                    }
                });
                legacyNativeCmder.appendRegisterCall("thumbnailaction", "player", (actionId) => {
                    if (!directAmActive) return;
                    const code = Number(actionId);
                    if (code === 300) {
                        handleDirectPrevNext(-1);
                    } else if (code === 301 || code === 302) {
                        handleDirectPlayPause();
                    } else if (code === 303) {
                        handleDirectPrevNext(1);
                    }
                });
            }
        } catch {}

        document.addEventListener("mousedown", (e) => {
            if (!e.isTrusted || e.button !== 0 || !directAmActive) return;
            if (e.target?.closest?.(AM_LOVE_BTN_SELECTOR)) {
                e.stopPropagation();
                e.stopImmediatePropagation();
                return;
            }
            const prg = e.target?.closest?.("#main-player .prg");
            if (!prg) return;
            e.preventDefault();
            e.stopPropagation();

            const trackEl = prg.querySelector(".track") || prg;
            const dur = Math.max(0, Number(directDuration || directTrack?.durationSec || 0));
            const calcTime = (clientX) => {
                const rect = trackEl.getBoundingClientRect();
                if (!rect || rect.width <= 0) return directCurrentTime;
                const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                return dur > 0 ? ratio * dur : 0;
            };

            directDraggingSeek = true;
            let lastScrubTime = calcTime(e.clientX);
            directCurrentTime = lastScrubTime;
            updateAmClock(lastScrubTime, true);
            syncNativePlayerDom();
            tickDesktopLyricLine(true);

            const onMove = (mv) => {
                if (!directAmActive) return;
                lastScrubTime = calcTime(mv.clientX);
                directCurrentTime = lastScrubTime;
                updateAmClock(lastScrubTime, true);
                syncNativePlayerDom();
                tickDesktopLyricLine(false);
            };
            const onUp = (up) => {
                window.removeEventListener("mousemove", onMove, true);
                window.removeEventListener("mouseup", onUp, true);
                directDraggingSeek = false;
                if (!directAmActive) return;
                lastScrubTime = calcTime(up.clientX);
                const target = queueAmSeek(lastScrubTime, dur);
                updateDirectPlayerUI();
                syncNativePlayerDom();
                emit("audioplayer.onSeek", currentAudioId[0], currentAudioId[1] || currentAudioId[0], target, 0, target);
                emit(
                    "audioplayer.onPlayProgress",
                    currentAudioId[0],
                    target,
                    dur > 0 ? Math.min(1, target / dur) : 0
                );
            };
            window.addEventListener("mousemove", onMove, true);
            window.addEventListener("mouseup", onUp, true);
        }, true);

        document.addEventListener("mouseup", (e) => {
            if (!e.isTrusted || e.button !== 0 || !directAmActive) return;
            if (e.target?.closest?.(AM_LOVE_BTN_SELECTOR)) {
                e.stopPropagation();
                e.stopImmediatePropagation();
            }
        }, true);

        document.addEventListener("wheel", (e) => {
            if (!directAmActive || !isSingleViewOpen()) return;
            if (e.target?.closest?.(".lyric, [class*='rnp-lyrics'], [class*='lyric']")) return;
            e.preventDefault();
            e.stopPropagation();
        }, { capture: true, passive: false });

        document.addEventListener("keydown", (e) => {
            if (!directAmActive) return;
            const isMediaKey = e.key === "MediaPlayPause" || e.key === "MediaTrackNext" || e.key === "MediaTrackPrevious";
            if (!isMediaKey) {
                const t = e.target;
                const tag = t?.tagName ? t.tagName.toUpperCase() : "";
                if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable) return;
            }
            if (e.key === "MediaPlayPause" || (e.code === "Space" && !e.ctrlKey && !e.altKey && !e.metaKey)) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                handleDirectPlayPause();
            } else if (e.key === "MediaTrackNext" || (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.key === "ArrowRight")) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                handleDirectPrevNext(1);
            } else if (e.key === "MediaTrackPrevious" || (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.key === "ArrowLeft")) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                handleDirectPrevNext(-1);
            }
        }, true);

        document.addEventListener("click", (e) => {
            if (inSelfSyntheticClick) return;
            const navBtn = e.target?.closest?.(".btnc-nxt, .btnc-prv");
            if (navBtn) {
                const isPrev = navBtn.matches(".btnc-prv");
                if (directAmActive) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    handleDirectPrevNext(isPrev ? -1 : 1);
                } else if (!isPrev && !skipNextMixRoll) {
                    expectingNextUntil = Date.now() + 4000;
                }
                return;
            }
            if (!e.isTrusted) return;
            if (directAmActive && e.target?.closest?.("#main-player .prg")) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                return;
            }
            if (directAmActive) {
                const navEl = e.target?.closest?.("[data-am-nav]");
                if (navEl) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    navigateToAmEntity(navEl.dataset.amNav === "album" ? "album" : "artist", directTrack);
                    return;
                }
                const mirrorArtist = e.target?.closest?.(".m-pinfo .am-pinfo-mirror[data-am-role='artist']");
                if (mirrorArtist) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    navigateToAmEntity("artist", directTrack);
                    return;
                }
            }
            if (directAmActive && e.target?.closest?.("[data-am-no-nav='1'], .m-pinfo a[href*='/artist'], .m-pinfo a[href*='/album'], .m-pinfo a[href*='/song']")) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                return;
            }
            const loveBtn = e.target?.closest?.(AM_LOVE_BTN_SELECTOR);
            if (loveBtn) {
                if (directAmActive) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    toggleFavorite(directTrack);
                    return;
                }
                const wasLoved = loveBtn.classList.contains("icn-loved") || loveBtn.classList.contains("loved");
                if (amActive && currentTrackInfo?.trackId && wsConnected && bridgeStatus.authorized && !wasLoved) {
                    sendCmd({ action: "loveTrack", reqId: ++searchReqSeq, trackId: String(currentTrackInfo.trackId) });
                }
                setTimeout(() => {
                    try {
                        const nowLoved = loveBtn.classList.contains("icn-loved") || loveBtn.classList.contains("loved");
                        if (!nowLoved) return;
                        const sid = String(betterncm.ncm.getPlaying()?.song?.id || "");
                        if (sid && likedNcmTracksMeta[0]?.id !== sid) {
                            likedNcmTracksMeta = [{ id: sid, t: Date.now() }, ...likedNcmTracksMeta.filter((x) => x.id !== sid)];
                            localStorage.setItem(STORAGE_LIKED_TOP_IDS, JSON.stringify(likedNcmTracksMeta.slice(0, 40).map((x) => x.id)));
                        }
                    } catch {}
                }, 150);
                return;
            }
            const btn = e.target?.closest?.(".btnp-play, .btnp-pause, .btnp");
            if (!btn) return;
            if (!directAmActive && !amActive) {
                userExplicitlyPausedNcm = btn.classList.contains("btnp-pause");
                setAudioOwner(userExplicitlyPausedNcm ? "none" : "ncm", userExplicitlyPausedNcm ? "nativeBtnPause" : "nativeBtnPlay");
            } else if (directAmActive) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                handleDirectPlayPause();
            }
        }, true);

        const stopBridgeOnUnload = () => {
            if (amActive || directAmActive || bridgePossiblyPlaying) {
                sendCmd({ action: "pause" });
            }
        };
        window.addEventListener("beforeunload", stopBridgeOnUnload);
        window.addEventListener("pagehide", stopBridgeOnUnload);
        document.addEventListener("play", (e) => {
            if (e.target instanceof HTMLMediaElement && !e.target.__isAmProxy) {
                trackRealAudioElement(e.target);
                runDualPlaybackArbiter("domMediaPlay");
            }
        }, true);
        setInterval(() => runDualPlaybackArbiter("timer"), 500);
    });

    plugin.onConfig(() => {
        const root = document.createElement("div");
        root.style.cssText = "padding: 12px; font-size: 13px; line-height: 1.6; color: inherit;";

        const render = () => {
            const enabled = isEnabled();
            const mapCount = Object.keys(getManualMap()).length;
            const autoCacheCount = Object.keys(getAutoCache()).length;
            const statusText = wsConnected
                ? (bridgeStatus.ready
                    ? (bridgeStatus.authorized ? `已连接 · 已登录 (${bridgeStatus.storefront.toUpperCase()})` : "已连接 · 未登录 Apple Music")
                    : "已连接 · 网页加载中...")
                : "未连接（正在后台启动或未运行）";

            const statusColor = wsConnected && bridgeStatus.ready && bridgeStatus.authorized
                ? "#19b36b"
                : (wsConnected ? "#e6a23c" : "#f56c6c");

            root.innerHTML = "";

            const header = document.createElement("div");
            header.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;padding:10px 12px;border-radius:8px;background:rgba(128,128,128,0.12);";
            header.innerHTML = `
                <div>
                    <div style="font-weight:700;font-size:14px;">Apple Music 网页桥接播放器</div>
                    <div style="margin-top:2px;font-size:12px;">服务状态：<span style="color:${statusColor};font-weight:600;">${statusText}</span></div>
                </div>
            `;
            root.appendChild(header);

            const switchRow = document.createElement("label");
            switchRow.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px;";
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.checked = enabled;
            cb.onchange = () => setEnabled(cb.checked);
            const cbText = document.createElement("span");
            cbText.textContent = "启用「所有灰歌优先通过内置 Apple Music 播放」（未登录或无曲目时自动回退波点）";
            switchRow.appendChild(cb);
            switchRow.appendChild(cbText);
            root.appendChild(switchRow);

            const btnRow = document.createElement("div");
            btnRow.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;";
            const makeBtn = (text, primary, onClick) => {
                const b = document.createElement("button");
                b.textContent = text;
                b.style.cssText = `padding:6px 12px;border-radius:6px;border:none;cursor:pointer;font-size:12px;color:#fff;background:${primary ? "#fa243c" : "#555"};`;
                b.onclick = onClick;
                return b;
            };
            btnRow.appendChild(makeBtn("打开 Apple Music 窗口（登录 / 手动控制）", true, () => openBridgeWindow()));
            btnRow.appendChild(makeBtn("隐藏窗口到后台", false, () => hideBridgeWindow()));
            btnRow.appendChild(makeBtn("重启桥接服务", false, () => restartBridgeService()));
            if (mapCount > 0) {
                btnRow.appendChild(makeBtn(`清除手动匹配记忆 (${mapCount})`, false, () => clearManualMap()));
            }
            if (autoCacheCount > 0) {
                btnRow.appendChild(makeBtn(`清除自动匹配缓存 (${autoCacheCount})`, false, () => clearAutoCache()));
            }
            const useStandaloneGrey = Boolean(standaloneGreyContext && (directAmActive || !amActive));
            if ((amActive && activeNcmSongId) || (useStandaloneGrey && standaloneGreyContext?.ncmSongId) || (activeSongMeta && activeNcmSongId && !directAmActive)) {
                btnRow.appendChild(makeBtn("重新搜索当前灰歌候选版本", false, () => {
                    if (useStandaloneGrey && standaloneGreyContext?.ncmSongId) {
                        playStandaloneGreySong(standaloneGreyContext.ncmSongId, standaloneGreyContext.meta?.name || "", null, true);
                        return;
                    }
                    if (!amActive) {
                        pauseAllNativeAudio(true);
                        amActive = true;
                        amPlaying = true;
                        setAudioOwner("am", "manualRescan");
                        installAmProxyPlayer();
                        startDesktopLyricLoop();
                    }
                    playViaAppleMusic(activeNcmSongId, null, true);
                }));
            }
            btnRow.appendChild(makeBtn("导出备份", false, () => {
                try {
                    const payload = {
                        version: 1,
                        exportedAt: new Date().toISOString(),
                        favorites: getFavorites(),
                        manualMap: getManualMap(),
                        autoCache: getAutoCache(),
                        mixShuffle: isMixShuffleEnabled(),
                        mixOnlyRandom: isMixOnlyRandom(),
                        mixProb: getMixProbSetting(),
                        mixCooldown: getMixCooldown(),
                        amVolumeScale: getAmVolumeScale()
                    };
                    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `AppleMusicBridge-backup-${new Date().toISOString().slice(0, 10)}.json`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                    showToast("已导出备份 JSON 文件");
                } catch (err) {
                    showToast(`导出失败: ${err?.message || err}`, true);
                }
            }));
            btnRow.appendChild(makeBtn("导入备份", false, () => {
                const inp = document.createElement("input");
                inp.type = "file";
                inp.accept = ".json,application/json";
                inp.onchange = async () => {
                    try {
                        const file = inp.files?.[0];
                        if (!file) return;
                        const text = await file.text();
                        const data = JSON.parse(text);
                        if (!data || typeof data !== "object") throw new Error("格式无效");
                        if (Array.isArray(data.favorites)) {
                            const cur = getFavorites();
                            const byId = new Map(cur.map((it) => [String(it.id), it]));
                            let added = 0;
                            for (const it of data.favorites) {
                                if (!it || !it.id) continue;
                                const k = String(it.id);
                                if (!byId.has(k)) {
                                    byId.set(k, { ...it, id: k, durationSec: normalizeDurationSec(it.durationSec || 0) });
                                    added++;
                                }
                            }
                            const merged = Array.from(byId.values()).sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0));
                            saveFavorites(merged);
                            showToast(`已导入备份（新增 ${added} 首喜欢）`);
                        } else {
                            showToast("已导入备份配置");
                        }
                        if (data.manualMap && typeof data.manualMap === "object") {
                            localStorage.setItem(STORAGE_MANUAL_MAP, JSON.stringify({ ...getManualMap(), ...data.manualMap }));
                        }
                        if (data.autoCache && typeof data.autoCache === "object") {
                            localStorage.setItem(STORAGE_AUTO_CACHE, JSON.stringify({ ...getAutoCache(), ...data.autoCache }));
                        }
                        if (typeof data.mixShuffle === "boolean") localStorage.setItem(STORAGE_MIX_SHUFFLE, data.mixShuffle ? "true" : "false");
                        if (typeof data.mixOnlyRandom === "boolean") localStorage.setItem(STORAGE_MIX_ONLY_RANDOM, data.mixOnlyRandom ? "true" : "false");
                        if (data.mixProb !== undefined) localStorage.setItem(STORAGE_MIX_PROB, String(data.mixProb));
                        if (data.mixCooldown !== undefined) localStorage.setItem(STORAGE_MIX_COOLDOWN, String(Math.max(0, Math.min(10, Math.floor(Number(data.mixCooldown) || 0)))));
                        if (data.amVolumeScale !== undefined) applyAmVolumeScale(Number(data.amVolumeScale), false);
                        injectAmFavoritesIntoLikedPlaylist(true);
                        renderSearchCard();
                        notifyConfigUI();
                    } catch (err) {
                        showToast(`导入失败: ${err?.message || err}`, true);
                    }
                };
                inp.click();
            }));
            root.appendChild(btnRow);

            const volBox = document.createElement("div");
            volBox.style.cssText = "margin-bottom:12px;padding:10px 12px;border-radius:8px;background:rgba(128,128,128,0.1);display:flex;flex-direction:column;gap:8px;";
            const volTitle = document.createElement("div");
            volTitle.style.cssText = "font-weight:600;font-size:12px;";
            volTitle.textContent = "音量平衡（调节 Apple Music 相对网易云的响度，默认 65%）";
            volBox.appendChild(volTitle);

            const curScale = getAmVolumeScale();
            const volSliderRow = document.createElement("div");
            volSliderRow.style.cssText = "display:flex;align-items:center;gap:10px;font-size:12px;";
            const volSlider = document.createElement("input");
            volSlider.type = "range";
            volSlider.min = "25";
            volSlider.max = "100";
            volSlider.step = "1";
            volSlider.value = String(Math.round(curScale * 100));
            volSlider.style.cssText = "flex:1;accent-color:#fa243c;cursor:pointer;";
            const volLabel = document.createElement("span");
            volLabel.style.cssText = "min-width:190px;text-align:right;opacity:0.88;";
            const updateVolLabel = (pct) => {
                const effPct = Math.round(Math.max(0, Math.min(1, Number(savedVolume || 0) * (pct / 100))) * 100);
                volLabel.textContent = `当前比例：${pct}%（实际 AM 音量 ${effPct}%）`;
            };
            updateVolLabel(Math.round(curScale * 100));
            volSlider.oninput = () => {
                const pct = Number(volSlider.value);
                updateVolLabel(pct);
                applyAmVolumeScale(pct / 100, false);
            };
            volSlider.onchange = () => {
                applyAmVolumeScale(Number(volSlider.value) / 100, true);
            };
            volSliderRow.appendChild(volSlider);
            volSliderRow.appendChild(volLabel);
            volBox.appendChild(volSliderRow);

            const volPresetRow = document.createElement("div");
            volPresetRow.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;";
            const volPresetLabel = document.createElement("span");
            volPresetLabel.textContent = "快捷预设：";
            volPresetRow.appendChild(volPresetLabel);
            for (const preset of [
                { v: 0.5, label: "50%" },
                { v: 0.65, label: "65% (默认)" },
                { v: 0.75, label: "75%" },
                { v: 0.85, label: "85%" },
                { v: 1.0, label: "100% (原始)" }
            ]) {
                const pb = document.createElement("button");
                pb.textContent = preset.label;
                const active = Math.abs(curScale - preset.v) < 0.01;
                pb.style.cssText = `padding:2px 8px;border-radius:999px;border:1px solid ${active ? "#fa243c" : "rgba(128,128,128,0.35)"};background:${active ? "#fa243c" : "transparent"};color:${active ? "#fff" : "inherit"};cursor:pointer;font-size:11px;`;
                pb.onclick = () => applyAmVolumeScale(preset.v, true);
                volPresetRow.appendChild(pb);
            }
            volBox.appendChild(volPresetRow);
            root.appendChild(volBox);

            const mixBox = document.createElement("div");
            mixBox.style.cssText = "margin-bottom:12px;padding:10px 12px;border-radius:8px;background:rgba(128,128,128,0.1);display:flex;flex-direction:column;gap:8px;";
            const mixTitle = document.createElement("div");
            mixTitle.style.cssText = "font-weight:600;font-size:12px;";
            mixTitle.textContent = "混合随机播放（将「我的 AM 喜欢」混入网易云随机播放流）";
            mixBox.appendChild(mixTitle);

            const mixToggleRow = document.createElement("label");
            mixToggleRow.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;";
            const mixCb = document.createElement("input");
            mixCb.type = "checkbox";
            mixCb.checked = isMixShuffleEnabled();
            mixCb.onchange = () => setMixShuffleEnabled(mixCb.checked);
            const mixSpan = document.createElement("span");
            mixSpan.textContent = "开启混合随机播放（自动不重复洗牌）";
            mixToggleRow.appendChild(mixCb);
            mixToggleRow.appendChild(mixSpan);
            mixBox.appendChild(mixToggleRow);

            const onlyRandomRow = document.createElement("label");
            onlyRandomRow.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;";
            const onlyRandomCb = document.createElement("input");
            onlyRandomCb.type = "checkbox";
            onlyRandomCb.checked = isMixOnlyRandom();
            onlyRandomCb.onchange = () => setMixOnlyRandom(onlyRandomCb.checked);
            const onlyRandomSpan = document.createElement("span");
            onlyRandomSpan.textContent = "仅在网易云处于随机播放模式下混入";
            onlyRandomRow.appendChild(onlyRandomCb);
            onlyRandomRow.appendChild(onlyRandomSpan);
            mixBox.appendChild(onlyRandomRow);

            const probRow = document.createElement("div");
            probRow.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;";
            const probLabel = document.createElement("span");
            probLabel.textContent = "混入 AM 概率：";
            probRow.appendChild(probLabel);
            const curProbSetting = getMixProbSetting();
            const autoProbPct = Math.round(getAutoMixProb() * 100);
            for (const p of ["auto", 0.05, 0.1, 0.15, 0.25, 0.4]) {
                const pb = document.createElement("button");
                pb.textContent = p === "auto" ? `按比例(约${autoProbPct}%)` : `${Math.round(p * 100)}%`;
                const active = p === "auto"
                    ? curProbSetting === "auto"
                    : (typeof curProbSetting === "number" && Math.abs(curProbSetting - p) < 0.01);
                pb.style.cssText = `padding:2px 8px;border-radius:999px;border:1px solid ${active ? "#fa243c" : "rgba(128,128,128,0.35)"};background:${active ? "#fa243c" : "transparent"};color:${active ? "#fff" : "inherit"};cursor:pointer;font-size:11px;`;
                pb.onclick = () => setMixProb(p);
                probRow.appendChild(pb);
            }
            mixBox.appendChild(probRow);

            const cooldownRow = document.createElement("div");
            cooldownRow.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;";
            const cooldownLabel = document.createElement("span");
            cooldownLabel.textContent = "防连播间隔：";
            cooldownRow.appendChild(cooldownLabel);
            const curCooldown = getMixCooldown();
            for (const c of [0, 1, 2, 3]) {
                const cbBtn = document.createElement("button");
                cbBtn.textContent = c === 0 ? "不限制" : `隔${c}首`;
                const active = curCooldown === c;
                cbBtn.style.cssText = `padding:2px 8px;border-radius:999px;border:1px solid ${active ? "#fa243c" : "rgba(128,128,128,0.35)"};background:${active ? "#fa243c" : "transparent"};color:${active ? "#fff" : "inherit"};cursor:pointer;font-size:11px;`;
                cbBtn.onclick = () => setMixCooldown(c);
                cooldownRow.appendChild(cbBtn);
            }
            mixBox.appendChild(cooldownRow);
            root.appendChild(mixBox);

            const displayMeta = useStandaloneGrey ? standaloneGreyContext.meta : activeSongMeta;
            const displayTrackInfo = (useStandaloneGrey && directAmActive && directTrack)
                ? { trackName: directTrack.name, artistName: directTrack.artistName }
                : (useStandaloneGrey ? null : currentTrackInfo);
            if (displayMeta) {
                const curBox = document.createElement("div");
                curBox.style.cssText = "margin-bottom:10px;padding:8px 10px;border-radius:6px;background:rgba(128,128,128,0.1);font-size:12px;";
                curBox.textContent = `当前网易云歌曲：${displayMeta.name} - ${(displayMeta.artists || []).join(", ")}${displayTrackInfo ? `  ⇒  AM: ${displayTrackInfo.trackName} - ${displayTrackInfo.artistName}` : ""}`;
                root.appendChild(curBox);
            }

            const candResults = useStandaloneGrey ? standaloneGreyContext.results : currentSearchResults;
            const candChosenId = useStandaloneGrey ? standaloneGreyContext.chosenId : chosenTrackId;
            const candNcmId = useStandaloneGrey ? standaloneGreyContext.ncmSongId : activeNcmSongId;
            if (candResults.length > 0 && candNcmId) {
                const listTitle = document.createElement("div");
                listTitle.style.cssText = "font-weight:600;margin-bottom:6px;font-size:12px;";
                listTitle.textContent = "Apple Music 候选版本（点击可切换并记住该歌曲的对应版本）：";
                root.appendChild(listTitle);

                const list = document.createElement("div");
                list.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:260px;overflow-y:auto;";
                for (const item of candResults) {
                    const row = document.createElement("div");
                    const isChosen = String(item.id) === String(candChosenId);
                    row.style.cssText = `display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border-radius:6px;cursor:pointer;border:1px solid ${isChosen ? "#fa243c" : "rgba(128,128,128,0.25)"};background:${isChosen ? "rgba(250,36,60,0.12)" : "transparent"};`;
                    const infoDiv = document.createElement("div");
                    infoDiv.innerHTML = `<div style="font-weight:${isChosen ? "700" : "500"};">${escHtml(item.name)}</div><div style="font-size:11px;opacity:0.78;">${escHtml(item.artistName)} · ${escHtml(item.albumName)} · ${escHtml(normalizeDurationSec(item.durationSec))}s</div>`;
                    const tag = document.createElement("span");
                    tag.style.cssText = "font-size:11px;color:#fa243c;font-weight:600;";
                    tag.textContent = isChosen ? "当前使用" : "切换";
                    row.appendChild(infoDiv);
                    row.appendChild(tag);
                    row.onclick = () => {
                        setManualTrack(candNcmId, item.id);
                        if (useStandaloneGrey) {
                            standaloneGreyContext.chosenId = String(item.id);
                            playDirectTrack(item, [item], "grey-direct", true);
                            notifyConfigUI();
                            return;
                        }
                        if (!amActive) {
                            pauseAllNativeAudio(true);
                            amActive = true;
                            amPlaying = true;
                            setAudioOwner("am", "manualCandidateSwitch");
                            installAmProxyPlayer();
                            startDesktopLyricLoop();
                        }
                        chosenTrackId = item.id;
                        playViaAppleMusic(candNcmId, item.id);
                    };
                    list.appendChild(row);
                }
                root.appendChild(list);
            }

            if (amUpNextQueue.length > 0) {
                const upBox = document.createElement("div");
                upBox.style.cssText = "margin-bottom:12px;padding:10px 12px;border-radius:8px;background:rgba(128,128,128,0.1);";
                const upHead = document.createElement("div");
                upHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;";
                const upTitle = document.createElement("span");
                upTitle.style.cssText = "font-weight:600;font-size:12px;";
                upTitle.textContent = `下一首待播队列 (${amUpNextQueue.length})`;
                const clearBtn = document.createElement("button");
                clearBtn.textContent = "清空队列";
                clearBtn.style.cssText = "padding:2px 8px;border-radius:5px;border:1px solid rgba(128,128,128,0.35);background:transparent;color:inherit;cursor:pointer;font-size:11px;";
                clearBtn.onclick = () => {
                    amUpNextQueue = [];
                    notifyConfigUI();
                };
                upHead.appendChild(upTitle);
                upHead.appendChild(clearBtn);
                upBox.appendChild(upHead);

                const upList = document.createElement("div");
                upList.style.cssText = "display:flex;flex-direction:column;gap:4px;max-height:160px;overflow-y:auto;";
                amUpNextQueue.forEach((item, idx) => {
                    const row = document.createElement("div");
                    row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 8px;border-radius:6px;cursor:pointer;background:rgba(128,128,128,0.08);font-size:12px;";
                    const txt = document.createElement("span");
                    txt.style.cssText = "min-width:0;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
                    txt.textContent = `${idx + 1}. ${item.name || ""}${item.artistName ? " - " + item.artistName : ""}`;
                    const rm = document.createElement("button");
                    rm.textContent = "×";
                    rm.title = "从待播队列移除";
                    rm.style.cssText = "background:none;border:none;cursor:pointer;font-size:14px;color:inherit;opacity:0.7;flex-shrink:0;";
                    rm.onclick = (e) => {
                        e.stopPropagation();
                        amUpNextQueue.splice(idx, 1);
                        notifyConfigUI();
                    };
                    row.appendChild(txt);
                    row.appendChild(rm);
                    row.onclick = () => {
                        amUpNextQueue.splice(idx, 1);
                        playDirectTrack(item, [item], "upnext", true);
                        notifyConfigUI();
                    };
                    upList.appendChild(row);
                });
                upBox.appendChild(upList);
                root.appendChild(upBox);
            }

            const favs = getFavorites();
            const favHeader = document.createElement("div");
            favHeader.style.cssText = "font-weight:600;margin:12px 0 6px;font-size:12px;";
            favHeader.textContent = `我的 AM 喜欢 (${favs.length})（点击播放并同步到 Apple Music 资料库）：`;
            root.appendChild(favHeader);

            if (favs.length === 0) {
                const emptyFav = document.createElement("div");
                emptyFav.style.cssText = "font-size:11px;opacity:0.75;";
                emptyFav.textContent = "在网易云搜索页顶部的「Apple Music 直搜」卡片中点击 ♡ 即可收藏。";
                root.appendChild(emptyFav);
            } else {
                const favList = document.createElement("div");
                favList.style.cssText = "display:flex;flex-direction:column;gap:5px;max-height:220px;overflow-y:auto;";
                for (const item of favs) {
                    const row = document.createElement("div");
                    const isPlayingThis = directAmActive && directTrack && String(directTrack.id) === String(item.id);
                    row.style.cssText = `display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:6px;cursor:pointer;border:1px solid ${isPlayingThis ? "#fa243c" : "rgba(128,128,128,0.22)"};background:${isPlayingThis ? "rgba(250,36,60,0.12)" : "transparent"};`;
                    const infoDiv = document.createElement("div");
                    infoDiv.style.cssText = "min-width:0;flex:1;";
                    const nDiv = document.createElement("div");
                    nDiv.style.cssText = `font-weight:${isPlayingThis ? "700" : "500"};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
                    nDiv.textContent = item.name || "";
                    const aDiv = document.createElement("div");
                    aDiv.style.cssText = "font-size:11px;opacity:0.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
                    aDiv.textContent = `${item.artistName || ""} · ${item.albumName || ""}`;
                    infoDiv.appendChild(nDiv);
                    infoDiv.appendChild(aDiv);
                    row.appendChild(infoDiv);

                    const rmBtn = document.createElement("button");
                    rmBtn.textContent = "♥ 移除";
                    rmBtn.style.cssText = "background:none;border:none;cursor:pointer;font-size:11px;color:#fa243c;flex-shrink:0;";
                    rmBtn.onclick = (e) => {
                        e.stopPropagation();
                        toggleFavorite(item);
                    };
                    row.appendChild(rmBtn);
                    row.onclick = () => playDirectTrack(item, favs, "favorites");
                    favList.appendChild(row);
                }
                root.appendChild(favList);
            }

            const footer = document.createElement("div");
            footer.style.cssText = "margin-top:14px;padding-top:10px;border-top:1px solid rgba(128,128,128,0.22);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:12px;";
            const footLeft = document.createElement("span");
            footLeft.style.cssText = "opacity:0.75;";
            footLeft.textContent = "AppleMusicBridge · MIT License";
            const footRight = document.createElement("div");
            footRight.style.cssText = "display:flex;gap:8px;";
            footRight.appendChild(makeBtn("源码仓库 (GitHub)", false, () => openExternalUrl(REPO_URL)));
            footRight.appendChild(makeBtn("问题反馈 (Issues)", false, () => openExternalUrl(ISSUES_URL)));
            footer.appendChild(footLeft);
            footer.appendChild(footRight);
            root.appendChild(footer);
        };

        configListeners.clear();
        configListeners.add(render);
        render();
        return root;
    });
})();
