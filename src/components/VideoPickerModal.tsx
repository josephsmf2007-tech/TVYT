import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Play, Search, X } from 'lucide-react';
import { searchVideoCandidates } from '../services/musicApi';
import type { Track, TrackVideoPreference, VideoCandidate } from '../types/music';

interface VideoPickerModalProps {
  track: Track;
  currentPref: TrackVideoPreference;
  onSelect: (pref: TrackVideoPreference) => void;
  onClose: () => void;
}

export function VideoPickerModal({
  track,
  currentPref,
  onSelect,
  onClose,
}: VideoPickerModalProps) {
  const defaultQuery = `${track.cleanTitle || track.title} ${track.artist}`.trim();
  const [query, setQuery] = useState(defaultQuery);
  const [videos, setVideos] = useState<VideoCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const runSearch = useCallback(async (searchText: string) => {
    const trimmed = searchText.trim();
    if (!trimmed) return;
    setLoading(true);
    setHasSearched(true);
    try {
      const results = await searchVideoCandidates(trimmed);
      setVideos(results);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runSearch(defaultQuery);
  }, [defaultQuery, runSearch]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const isAuto = currentPref.mode === 'auto';
  const isNone = currentPref.mode === 'none';
  const customVideoId = currentPref.mode === 'custom' ? currentPref.videoId : null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Elegir video para esta canción"
      data-tv-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[86vh] flex flex-col rounded-3xl bg-[#141417] border border-white/[0.12] p-5 shadow-[0_30px_90px_rgba(0,0,0,0.9)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Search Input (pre-filled with song title + artist, editable to find any video) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
          className="flex items-center gap-2 shrink-0"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar video oficial o relacionado..."
              className="w-full h-11 rounded-full bg-white/[0.08] border border-white/[0.1] pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
            />
          </div>
          <button
            type="submit"
            data-tv-focus="true"
            className="tv-focusable-subtle h-11 px-4 rounded-full bg-[#FF2D46] hover:bg-[#ff4259] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Buscar
          </button>
          <button
            type="button"
            data-tv-focus="true"
            onClick={onClose}
            aria-label="Cerrar"
            className="tv-focusable-subtle w-10 h-10 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </form>

        {/* Scrollable options */}
        <div className="mt-4 flex-1 min-h-0 overflow-y-auto tv-scroll flex flex-col gap-2 pr-1">
          {/* Option 1: Automatic official video matching */}
          <button
            type="button"
            data-tv-focus="true"
            onClick={() => onSelect({ mode: 'auto' })}
            className={`tv-focusable-subtle w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border text-left transition-colors cursor-pointer ${
              isAuto
                ? 'bg-white/[0.12] border-white/[0.22]'
                : 'bg-white/[0.05] hover:bg-white/[0.09] border-white/[0.06]'
            }`}
          >
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm text-white">
                Dejar que Sonido TV lo encuentre
              </div>
              <div className="text-xs text-zinc-400 mt-0.5">
                El video oficial cuando exista
              </div>
            </div>
            {isAuto && (
              <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shrink-0">
                <Check className="w-3.5 h-3.5 stroke-[2.8]" />
              </span>
            )}
          </button>

          {/* Option 2: No video (cover art only) */}
          <button
            type="button"
            data-tv-focus="true"
            onClick={() => onSelect({ mode: 'none' })}
            className={`tv-focusable-subtle w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border text-left transition-colors cursor-pointer ${
              isNone
                ? 'bg-white/[0.12] border-white/[0.22]'
                : 'bg-white/[0.05] hover:bg-white/[0.09] border-white/[0.06]'
            }`}
          >
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm text-white">
                Sin video
              </div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Esta canción solo mostrará su portada
              </div>
            </div>
            {isNone && (
              <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shrink-0">
                <Check className="w-3.5 h-3.5 stroke-[2.8]" />
              </span>
            )}
          </button>

          {/* Related / Official YouTube Videos */}
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2.5 text-sm text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Buscando videos en YouTube...</span>
            </div>
          ) : videos.length > 0 ? (
            <div className="mt-1 flex flex-col gap-2">
              {videos.map((vid) => {
                const selected = customVideoId === vid.id;
                return (
                  <button
                    key={vid.id}
                    type="button"
                    data-tv-focus="true"
                    onClick={() =>
                      onSelect({
                        mode: 'custom',
                        videoId: vid.id,
                        title: vid.title,
                        channel: vid.channel,
                        thumbnail: vid.thumbnail,
                      })
                    }
                    className={`tv-focusable-subtle group w-full flex items-center gap-3.5 p-2.5 rounded-2xl border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-white/[0.12] border-white/[0.24]'
                        : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.05]'
                    }`}
                  >
                    <div className="relative w-28 sm:w-32 aspect-video rounded-xl overflow-hidden bg-zinc-900 shrink-0 border border-white/[0.08]">
                      <img
                        src={vid.thumbnail}
                        alt={vid.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <Play className="w-5 h-5 text-white fill-current" />
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="font-display font-medium text-sm text-white leading-snug line-clamp-2">
                        {vid.title}
                      </div>
                      <div className="text-xs text-zinc-400 mt-1 truncate tabular-nums">
                        {vid.channel}
                        {vid.duration && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{vid.duration}</span>
                          </>
                        )}
                      </div>
                      {vid.isOfficial && (
                        <div className="text-[11px] text-[#FF6B7D] font-medium mt-0.5">
                          Video oficial
                        </div>
                      )}
                    </div>

                    {selected && (
                      <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shrink-0 mr-1">
                        <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : hasSearched ? (
            <p className="text-sm text-zinc-400 py-8 text-center">
              No encontramos videos para “{query}”. Prueba con otras palabras.
            </p>
          ) : null}
        </div>

        {/* Bottom full-width action button */}
        <div className="mt-4 pt-3 border-t border-white/[0.08] shrink-0">
          <button
            type="button"
            data-tv-focus="true"
            onClick={onClose}
            className="tv-focusable-subtle w-full h-11 rounded-full bg-white/[0.18] hover:bg-white/[0.26] text-white font-semibold text-sm cursor-pointer"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
