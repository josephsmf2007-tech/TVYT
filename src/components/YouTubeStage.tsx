import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

export interface YouTubePlayerHandle {
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
}

interface YouTubeStageProps {
  videoId: string | null;
  volume: number;
  muted: boolean;
  visible: boolean;
  backdropMode?: boolean;
  anchorSelector?: string;
  onStateChange: (state: { playing: boolean; buffering: boolean }) => void;
  onProgress: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onError: (code: number) => void;
}

const VALID_ID = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_ORIGINS = new Set([
  'https://www.youtube.com',
  'https://www.youtube-nocookie.com',
  'https://youtube.com',
]);

function buildEmbedUrl(videoId: string): string {
  const params = new URLSearchParams({
    autoplay: '1',
    controls: '0',
    disablekb: '1',
    enablejsapi: '1',
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
    iv_load_policy: '3',
    fs: '0',
    cc_load_policy: '0',
  });

  if (typeof window !== 'undefined' && window.location?.origin?.startsWith('http')) {
    params.set('origin', window.location.origin);
  }

  return `https://www.youtube.com/embed/${videoId}?${params.toString()}`;
}

export const YouTubeStage = forwardRef<YouTubePlayerHandle, YouTubeStageProps>(
  function YouTubeStage(
    {
      videoId,
      volume,
      muted,
      visible,
      backdropMode = false,
      anchorSelector = '[data-yt-anchor="true"]',
      onStateChange,
      onProgress,
      onEnded,
      onError,
    },
    ref
  ) {
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const widgetIdRef = useRef<string | number>('sonido-yt-1');
    const listeningRef = useRef(false);
    const desiredPlayingRef = useRef(true);
    const lastVideoIdRef = useRef<string | null>(null);
    const videoIdRef = useRef<string | null>(videoId);
    const iframeSrcRef = useRef<string>('');
    const callbacksRef = useRef({ onStateChange, onProgress, onEnded, onError });
    const volumeRef = useRef(volume);
    const mutedRef = useRef(muted);
    const endedGuardRef = useRef<string | null>(null);
    const captionTimersRef = useRef<number[]>([]);
    const revealTimerRef = useRef<number | null>(null);
    const playRetryTimerRef = useRef<number | null>(null);
    const recoveryTimerRef = useRef<number | null>(null);
    const lastStateRef = useRef<number>(-1);
    const lastProgressAtRef = useRef<number>(0);
    const pausedAtRef = useRef<number>(0);

    const [iframeSrc, setIframeSrc] = useState<string>('');
    const [reloadNonce, setReloadNonce] = useState(0);
    const [isVideoVisible, setIsVideoVisible] = useState(false);
    const [isNearEnd, setIsNearEnd] = useState(false);
    const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);

    callbacksRef.current = { onStateChange, onProgress, onEnded, onError };
    volumeRef.current = volume;
    mutedRef.current = muted;
    videoIdRef.current = videoId;
    iframeSrcRef.current = iframeSrc;

    const sendCommand = useCallback((func: string, args: unknown[] = []) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      try {
        win.postMessage(
          JSON.stringify({
            event: 'command',
            func,
            args,
            id: widgetIdRef.current,
            channel: 'widget',
          }),
          'https://www.youtube.com'
        );
      } catch {
        // Ignore cross-origin transient timing errors
      }
    }, []);

    const sendListeningHandshake = useCallback(() => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      try {
        win.postMessage(
          JSON.stringify({
            event: 'listening',
            id: widgetIdRef.current,
            channel: 'widget',
          }),
          'https://www.youtube.com'
        );
      } catch {
        // Ignore handshake errors
      }
    }, []);

    const clearPlayTimers = useCallback(() => {
      if (playRetryTimerRef.current !== null) {
        window.clearTimeout(playRetryTimerRef.current);
        playRetryTimerRef.current = null;
      }
      if (recoveryTimerRef.current !== null) {
        window.clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = null;
      }
    }, []);

    const clearCaptionTimers = useCallback(() => {
      captionTimersRef.current.forEach((t) => window.clearTimeout(t));
      captionTimersRef.current = [];
    }, []);

    const disableCaptions = useCallback(() => {
      sendCommand('unloadModule', ['captions']);
      sendCommand('unloadModule', ['cc']);
      sendCommand('setOption', ['captions', 'track', {}]);
      sendCommand('setOption', ['cc', 'track', {}]);
    }, [sendCommand]);

    const scheduleDisableCaptions = useCallback(() => {
      clearCaptionTimers();
      disableCaptions();
      captionTimersRef.current.push(
        window.setTimeout(disableCaptions, 450),
        window.setTimeout(disableCaptions, 1200)
      );
    }, [clearCaptionTimers, disableCaptions]);

    const clearRevealTimer = useCallback(() => {
      if (revealTimerRef.current !== null) {
        window.clearTimeout(revealTimerRef.current);
        revealTimerRef.current = null;
      }
    }, []);

    const hideBackdropNow = useCallback(() => {
      clearRevealTimer();
      setIsVideoVisible(false);
    }, [clearRevealTimer]);

    const scheduleRevealBackdrop = useCallback(() => {
      clearRevealTimer();
      // Wait for YouTube's center play/pause bezel and "Más videos" bar to fully finish before fading in
      revealTimerRef.current = window.setTimeout(() => {
        revealTimerRef.current = null;
        if (lastStateRef.current === 1 && desiredPlayingRef.current) {
          setIsVideoVisible(true);
        }
      }, 1500);
    }, [clearRevealTimer]);

    const forceReloadIframe = useCallback(
      (targetVideoId: string) => {
        if (!VALID_ID.test(targetVideoId)) return;
        listeningRef.current = false;
        lastStateRef.current = -1;
        lastVideoIdRef.current = targetVideoId;
        desiredPlayingRef.current = true;
        setIframeSrc(buildEmbedUrl(targetVideoId));
        setReloadNonce((n) => n + 1);
      },
      []
    );

    useEffect(
      () => () => {
        clearCaptionTimers();
        clearRevealTimer();
        clearPlayTimers();
      },
      [clearCaptionTimers, clearRevealTimer, clearPlayTimers]
    );

    useImperativeHandle(ref, () => ({
      play: () => {
        const targetId = videoIdRef.current || lastVideoIdRef.current;
        desiredPlayingRef.current = true;
        clearPlayTimers();

        if (!targetId || !VALID_ID.test(targetId)) {
          callbacksRef.current.onStateChange({ playing: false, buffering: false });
          return;
        }

        if (!iframeSrcRef.current) {
          forceReloadIframe(targetId);
          return;
        }

        sendListeningHandshake();
        sendCommand('setVolume', [Math.max(0, Math.min(100, volumeRef.current))]);
        if (mutedRef.current) sendCommand('mute');
        else sendCommand('unMute');
        sendCommand('playVideo');

        // Retry once quickly in case the iframe was waking up from idle
        const startedAt = Date.now();
        playRetryTimerRef.current = window.setTimeout(() => {
          playRetryTimerRef.current = null;
          if (!desiredPlayingRef.current || lastStateRef.current === 1) return;
          sendListeningHandshake();
          sendCommand('playVideo');
        }, 300);

        // If the iframe ignores play completely (dead handshake), cleanly remount it once
        recoveryTimerRef.current = window.setTimeout(() => {
          recoveryTimerRef.current = null;
          if (!desiredPlayingRef.current) return;
          const progressedRecently = lastProgressAtRef.current >= startedAt;
          if (lastStateRef.current !== 1 && lastStateRef.current !== 3 && !progressedRecently) {
            const activeId = videoIdRef.current || lastVideoIdRef.current;
            if (activeId && VALID_ID.test(activeId)) {
              forceReloadIframe(activeId);
            } else {
              callbacksRef.current.onStateChange({ playing: false, buffering: false });
            }
          }
        }, 2400);
      },
      pause: () => {
        desiredPlayingRef.current = false;
        pausedAtRef.current = Date.now();
        clearPlayTimers();
        // Hide video BEFORE sending pauseVideo so YouTube's center pause bezel & "Más videos" never flash
        hideBackdropNow();
        lastStateRef.current = 2;
        sendCommand('pauseVideo');
        // Always update UI immediately so Pause never feels frozen if YouTube drops a state event
        callbacksRef.current.onStateChange({ playing: false, buffering: false });
      },
      seekTo: (seconds: number) => {
        sendCommand('seekTo', [Math.max(0, seconds), true]);
      },
      setVolume: (nextVol: number) => {
        sendCommand('setVolume', [Math.max(0, Math.min(100, nextVol))]);
      },
      setMuted: (nextMuted: boolean) => {
        sendCommand(nextMuted ? 'mute' : 'unMute');
      },
    }));

    // Handle track changes without unmounting the iframe
    useEffect(() => {
      if (!videoId || !VALID_ID.test(videoId)) {
        lastVideoIdRef.current = null;
        desiredPlayingRef.current = false;
        clearPlayTimers();
        hideBackdropNow();
        if (iframeSrcRef.current) sendCommand('pauseVideo');
        return;
      }

      if (videoId === lastVideoIdRef.current) return;
      endedGuardRef.current = null;
      lastStateRef.current = -1;
      desiredPlayingRef.current = true;
      setIsNearEnd(false);
      hideBackdropNow();
      clearPlayTimers();

      const hadSrc = Boolean(iframeSrcRef.current);
      lastVideoIdRef.current = videoId;

      if (!hadSrc || !listeningRef.current) {
        listeningRef.current = false;
        setIframeSrc(buildEmbedUrl(videoId));
        setReloadNonce((n) => n + 1);
      } else {
        // Reuse the active iframe so autoplay stays unlocked across songs
        sendListeningHandshake();
        sendCommand('loadVideoById', [videoId]);
        sendCommand('setVolume', [volumeRef.current]);
        if (mutedRef.current) sendCommand('mute');
        else sendCommand('unMute');
        sendCommand('playVideo');
        scheduleDisableCaptions();
      }
    }, [videoId, sendCommand, sendListeningHandshake, scheduleDisableCaptions, hideBackdropNow, clearPlayTimers]);

    // Sync volume changes
    useEffect(() => {
      if (!iframeSrc) return;
      sendCommand('setVolume', [Math.max(0, Math.min(100, volume))]);
    }, [volume, iframeSrc, sendCommand]);

    // Sync mute changes
    useEffect(() => {
      if (!iframeSrc) return;
      sendCommand(muted ? 'mute' : 'unMute');
    }, [muted, iframeSrc, sendCommand]);

    // Listen to YouTube IFrame postMessage telemetry (works even if iframe_api script is blocked)
    useEffect(() => {
      const handleMessage = (event: MessageEvent) => {
        if (!ALLOWED_ORIGINS.has(event.origin)) return;
        if (iframeRef.current && event.source && event.source !== iframeRef.current.contentWindow) {
          return;
        }

        let payload: unknown = event.data;
        if (typeof payload === 'string') {
          try {
            payload = JSON.parse(payload);
          } catch {
            return;
          }
        }
        if (!payload || typeof payload !== 'object') return;
        const msg = payload as Record<string, unknown>;

        if (typeof msg.id === 'string' || typeof msg.id === 'number') {
          widgetIdRef.current = msg.id;
        }

        if (msg.event === 'onReady') {
          listeningRef.current = true;
          sendCommand('setVolume', [volumeRef.current]);
          if (mutedRef.current) sendCommand('mute');
          else sendCommand('unMute');
          scheduleDisableCaptions();
          if (desiredPlayingRef.current) {
            sendCommand('playVideo');
          }
          return;
        }

        if (msg.event === 'onError' && typeof msg.info === 'number') {
          clearPlayTimers();
          hideBackdropNow();
          callbacksRef.current.onError(msg.info);
          return;
        }

        if (msg.event === 'onStateChange' && typeof msg.info === 'number') {
          listeningRef.current = true;
          const state = msg.info;
          if (state === 1 && !desiredPlayingRef.current && Date.now() - pausedAtRef.current < 900) {
            return;
          }
          const prevState = lastStateRef.current;
          lastStateRef.current = state;
          if (state === 1) {
            clearPlayTimers();
            desiredPlayingRef.current = true;
            if (prevState !== 1) {
              scheduleDisableCaptions();
              scheduleRevealBackdrop();
            }
            callbacksRef.current.onStateChange({ playing: true, buffering: false });
          } else if (state === 3) {
            callbacksRef.current.onStateChange({ playing: false, buffering: true });
          } else if (state === 2 || state === 5 || state === -1) {
            hideBackdropNow();
            callbacksRef.current.onStateChange({ playing: false, buffering: false });
          } else if (state === 0) {
            clearPlayTimers();
            desiredPlayingRef.current = false;
            hideBackdropNow();
            callbacksRef.current.onStateChange({ playing: false, buffering: false });
            if (lastVideoIdRef.current && endedGuardRef.current !== lastVideoIdRef.current) {
              endedGuardRef.current = lastVideoIdRef.current;
              callbacksRef.current.onEnded();
            }
          }
          return;
        }

        if ((msg.event === 'infoDelivery' || msg.event === 'initialDelivery') && msg.info && typeof msg.info === 'object') {
          listeningRef.current = true;
          const info = msg.info as Record<string, unknown>;

          if (typeof info.playerState === 'number') {
            const state = info.playerState;
            const stalePlay =
              state === 1 && !desiredPlayingRef.current && Date.now() - pausedAtRef.current < 900;
            if (!stalePlay) {
              const prevState = lastStateRef.current;
              lastStateRef.current = state;
              if (state === 1) {
                clearPlayTimers();
                desiredPlayingRef.current = true;
                if (prevState !== 1) {
                  scheduleDisableCaptions();
                  scheduleRevealBackdrop();
                }
                callbacksRef.current.onStateChange({ playing: true, buffering: false });
              } else if (state === 3) {
                callbacksRef.current.onStateChange({ playing: false, buffering: true });
              } else if (state === 2 || state === 5) {
                hideBackdropNow();
                callbacksRef.current.onStateChange({ playing: false, buffering: false });
              } else if (state === 0) {
                clearPlayTimers();
                desiredPlayingRef.current = false;
                hideBackdropNow();
                callbacksRef.current.onStateChange({ playing: false, buffering: false });
                if (lastVideoIdRef.current && endedGuardRef.current !== lastVideoIdRef.current) {
                  endedGuardRef.current = lastVideoIdRef.current;
                  callbacksRef.current.onEnded();
                }
              }
            }
          }

          if (typeof info.currentTime === 'number' || typeof info.duration === 'number') {
            const current = typeof info.currentTime === 'number' ? info.currentTime : 0;
            const dur = typeof info.duration === 'number' ? info.duration : 0;
            if (current > 0) lastProgressAtRef.current = Date.now();
            if (dur > 45 && current > 5) {
              setIsNearEnd(dur - current <= 18);
            }
            callbacksRef.current.onProgress(current, dur);
          }

          if (typeof info.errorCode === 'number') {
            clearPlayTimers();
            hideBackdropNow();
            callbacksRef.current.onError(info.errorCode);
          }
        }
      };

      window.addEventListener('message', handleMessage);
      return () => window.removeEventListener('message', handleMessage);
    }, [sendCommand, scheduleDisableCaptions, hideBackdropNow, scheduleRevealBackdrop, clearPlayTimers]);

    // Periodic handshake retry until iframe confirms listening
    useEffect(() => {
      if (!iframeSrc) return;
      const timer = window.setInterval(() => {
        if (!listeningRef.current) {
          sendListeningHandshake();
        }
      }, 600);
      return () => window.clearInterval(timer);
    }, [iframeSrc, reloadNonce, sendListeningHandshake]);

    // Measure anchor box synchronously so video snaps cleanly over NowPlaying stage
    useLayoutEffect(() => {
      if (!visible) {
        setRect(null);
        return;
      }

      const measure = () => {
        const anchor = document.querySelector(anchorSelector);
        if (!anchor) return;
        const r = anchor.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          setRect((prev) => {
            if (
              prev &&
              Math.abs(prev.top - r.top) < 1 &&
              Math.abs(prev.left - r.left) < 1 &&
              Math.abs(prev.width - r.width) < 1 &&
              Math.abs(prev.height - r.height) < 1
            ) {
              return prev;
            }
            return { top: r.top, left: r.left, width: r.width, height: r.height };
          });
        }
      };

      measure();
      const anchor = document.querySelector(anchorSelector);
      const ro = anchor && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
      if (anchor && ro) ro.observe(anchor);

      const raf = window.requestAnimationFrame(measure);
      const interval = window.setInterval(measure, 300);
      window.addEventListener('resize', measure);

      return () => {
        ro?.disconnect();
        window.cancelAnimationFrame(raf);
        window.clearInterval(interval);
        window.removeEventListener('resize', measure);
      };
    }, [visible, anchorSelector]);

    if (!iframeSrc) return null;

    const isShown = visible && rect !== null;
    const showCleanBackdrop = backdropMode && isShown && isVideoVisible && !isNearEnd;
    const transitionCss = !isVideoVisible
      ? 'none'
      : isNearEnd
        ? 'opacity 1000ms ease'
        : 'opacity 600ms ease';

    return (
      <div
        className={
          isShown
            ? backdropMode
              ? 'fixed z-[41] bg-black overflow-hidden pointer-events-none'
              : 'fixed z-[45] bg-black rounded-2xl overflow-hidden shadow-2xl border border-white/[0.1]'
            : 'fixed bottom-2 right-2 w-[220px] h-[124px] z-[5] opacity-[0.001] pointer-events-none overflow-hidden'
        }
        style={
          isShown
            ? backdropMode
              ? {
                  top: `${rect.top}px`,
                  left: `${rect.left}px`,
                  width: `${rect.width}px`,
                  height: `${rect.height}px`,
                  opacity: showCleanBackdrop ? 1 : 0.001,
                  transition: `${transitionCss}, width 260ms cubic-bezier(0.22,1,0.36,1)`,
                  transform: 'translateZ(0)',
                }
              : {
                  top: `${rect.top}px`,
                  left: `${rect.left}px`,
                  width: `${rect.width}px`,
                  height: `${rect.height}px`,
                }
            : undefined
        }
        aria-hidden={!isShown}
      >
        <iframe
          key={reloadNonce}
          ref={iframeRef}
          src={iframeSrc}
          title="Reproductor de YouTube Music"
          onLoad={() => {
            sendListeningHandshake();
            window.setTimeout(() => {
              sendListeningHandshake();
              sendCommand('setVolume', [volumeRef.current]);
              if (mutedRef.current) sendCommand('mute');
              else sendCommand('unMute');
              scheduleDisableCaptions();
              if (desiredPlayingRef.current) {
                sendCommand('playVideo');
              }
            }, 300);
          }}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          style={
            backdropMode && isShown
              ? {
                  position: 'absolute',
                  top: '-150px',
                  left: 0,
                  width: '100%',
                  height: 'calc(100% + 300px)',
                }
              : undefined
          }
          className={
            backdropMode && isShown
              ? 'border-0 pointer-events-none'
              : 'w-full h-full border-0'
          }
          tabIndex={backdropMode ? -1 : 0}
        />
      </div>
    );
  }
);
