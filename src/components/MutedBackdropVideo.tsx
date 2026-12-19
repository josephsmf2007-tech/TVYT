import { useCallback, useEffect, useRef, useState } from 'react';

interface MutedBackdropVideoProps {
  videoId: string;
  playing: boolean;
  visible: boolean;
  initialTimeSec?: number;
  seekTarget?: { time: number; seq: number } | null;
  rightOffsetPx?: number;
}

const VALID_ID = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_ORIGINS = new Set([
  'https://www.youtube.com',
  'https://www.youtube-nocookie.com',
  'https://youtube.com',
]);

function buildMutedBackdropUrl(videoId: string, startSec = 0): string {
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    disablekb: '1',
    enablejsapi: '1',
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
    iv_load_policy: '3',
    fs: '0',
    cc_load_policy: '0',
    loop: '1',
    playlist: videoId,
  });

  if (startSec >= 2) {
    params.set('start', String(Math.floor(startSec)));
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    if (window.location.origin.startsWith('http')) {
      params.set('origin', window.location.origin);
    }
    if (window.location.href.startsWith('http')) {
      params.set('widget_referrer', window.location.href);
    }
  }

  return `https://www.youtube.com/embed/${videoId}?${params.toString()}`;
}

export function MutedBackdropVideo({
  videoId,
  playing,
  visible,
  initialTimeSec = 0,
  seekTarget = null,
  rightOffsetPx = 0,
}: MutedBackdropVideoProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const widgetIdRef = useRef('sonido-yt-bg-muted');
  const playingRef = useRef(playing);
  const lastStateRef = useRef<number>(-1);
  const revealTimerRef = useRef<number | null>(null);
  const captionTimersRef = useRef<number[]>([]);
  const lastSeekSeqRef = useRef<number>(0);

  const [isVideoVisible, setIsVideoVisible] = useState(false);
  const [isNearEnd, setIsNearEnd] = useState(false);
  const [iframeSrc, setIframeSrc] = useState(() =>
    VALID_ID.test(videoId) ? buildMutedBackdropUrl(videoId, initialTimeSec) : ''
  );

  playingRef.current = playing;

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
      // Ignore transient cross-origin postMessage errors
    }
  }, []);

  const sendListening = useCallback(() => {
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

  const enforceSilence = useCallback(() => {
    sendCommand('mute');
    sendCommand('setVolume', [0]);
  }, [sendCommand]);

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

  const hideNow = useCallback(() => {
    clearRevealTimer();
    setIsVideoVisible(false);
  }, [clearRevealTimer]);

  const scheduleReveal = useCallback(() => {
    clearRevealTimer();
    revealTimerRef.current = window.setTimeout(() => {
      revealTimerRef.current = null;
      if (lastStateRef.current === 1 && playingRef.current) {
        setIsVideoVisible(true);
      }
    }, 1500);
  }, [clearRevealTimer]);

  useEffect(
    () => () => {
      clearCaptionTimers();
      clearRevealTimer();
    },
    [clearCaptionTimers, clearRevealTimer]
  );

  // Reset iframe source cleanly if the selected custom videoId changes
  useEffect(() => {
    if (!VALID_ID.test(videoId)) {
      setIframeSrc('');
      hideNow();
      return;
    }
    lastStateRef.current = -1;
    setIsNearEnd(false);
    hideNow();
    setIframeSrc(buildMutedBackdropUrl(videoId, initialTimeSec));
    // Intentionally only rebuild src when videoId changes; seeks are handled via postMessage below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, hideNow]);

  // Mirror play / pause from the original song audio player
  useEffect(() => {
    if (!iframeSrc) return;
    enforceSilence();
    if (playing && visible) {
      sendCommand('playVideo');
    } else {
      hideNow();
      sendCommand('pauseVideo');
    }
  }, [playing, visible, iframeSrc, enforceSilence, sendCommand, hideNow]);

  // Mirror user seeks onto the silent background video
  useEffect(() => {
    if (!iframeSrc || !seekTarget || seekTarget.seq === lastSeekSeqRef.current) return;
    lastSeekSeqRef.current = seekTarget.seq;
    enforceSilence();
    sendCommand('seekTo', [Math.max(0, seekTarget.time), true]);
  }, [seekTarget, iframeSrc, enforceSilence, sendCommand]);

  // Listen to player state strictly to drive clean visual fade-in/out & keep it permanently muted
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!ALLOWED_ORIGINS.has(event.origin)) return;
      if (iframeRef.current && event.source !== iframeRef.current.contentWindow) return;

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

      if (msg.event === 'onReady') {
        enforceSilence();
        scheduleDisableCaptions();
        if (playingRef.current) sendCommand('playVideo');
        else sendCommand('pauseVideo');
        return;
      }

      if (msg.event === 'onStateChange' && typeof msg.info === 'number') {
        const state = msg.info;
        const prev = lastStateRef.current;
        lastStateRef.current = state;
        enforceSilence();
        if (state === 1) {
          if (prev !== 1) {
            scheduleDisableCaptions();
            scheduleReveal();
          }
        } else if (state === 2 || state === 5 || state === -1 || state === 0) {
          hideNow();
        }
        return;
      }

      if (
        (msg.event === 'infoDelivery' || msg.event === 'initialDelivery') &&
        msg.info &&
        typeof msg.info === 'object'
      ) {
        const info = msg.info as Record<string, unknown>;
        if (typeof info.playerState === 'number') {
          const state = info.playerState;
          const prev = lastStateRef.current;
          lastStateRef.current = state;
          if (state === 1) {
            enforceSilence();
            if (prev !== 1) {
              scheduleDisableCaptions();
              scheduleReveal();
            }
          } else if (state === 2 || state === 5 || state === 0) {
            hideNow();
          }
        }
        if (typeof info.currentTime === 'number' || typeof info.duration === 'number') {
          const current = typeof info.currentTime === 'number' ? info.currentTime : 0;
          const dur = typeof info.duration === 'number' ? info.duration : 0;
          if (dur > 45 && current > 5) {
            setIsNearEnd(dur - current <= 18);
          }
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [enforceSilence, sendCommand, scheduleDisableCaptions, scheduleReveal, hideNow]);

  if (!iframeSrc) return null;

  const showClean = visible && playing && isVideoVisible && !isNearEnd;
  const transitionCss = !isVideoVisible
    ? 'none'
    : isNearEnd
      ? 'opacity 1000ms ease'
      : 'opacity 600ms ease';

  return (
    <div
      aria-hidden="true"
      className={
        visible
          ? 'fixed inset-0 z-[41] bg-black overflow-hidden pointer-events-none'
          : 'fixed bottom-2 left-2 w-[160px] h-[90px] z-[4] opacity-[0.001] pointer-events-none overflow-hidden'
      }
      style={
        visible
          ? {
              top: 0,
              left: 0,
              bottom: 0,
              right: `${Math.max(0, rightOffsetPx)}px`,
              opacity: showClean ? 1 : 0.001,
              transition: `${transitionCss}, right 260ms cubic-bezier(0.22,1,0.36,1)`,
              transform: 'translateZ(0)',
            }
          : undefined
      }
    >
      <iframe
        ref={iframeRef}
        src={iframeSrc}
        title="Video de fondo sin audio"
        onLoad={() => {
          sendListening();
          enforceSilence();
          window.setTimeout(() => {
            sendListening();
            enforceSilence();
            scheduleDisableCaptions();
            if (playingRef.current) sendCommand('playVideo');
            else sendCommand('pauseVideo');
          }, 300);
        }}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        style={
          visible
            ? {
                position: 'absolute',
                top: '-150px',
                left: 0,
                width: '100%',
                height: 'calc(100% + 300px)',
              }
            : undefined
        }
        className="w-full h-full border-0 pointer-events-none"
        tabIndex={-1}
      />
    </div>
  );
}
