import { useState } from 'react';
import { Check, Loader2, Plus, X, Youtube } from 'lucide-react';
import type { Playlist, Track, YouTubePlaylist } from '../types/music';
import { TrackArtwork } from './TrackArtwork';

interface PlaylistModalProps {
  track: Track;
  playlists: Playlist[];
  youtubePlaylists?: YouTubePlaylist[];
  onClose: () => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onCreatePlaylist: (name: string, description: string, initialTrack?: Track) => void;
  onAddToYouTubePlaylist?: (ytPlaylist: YouTubePlaylist, track: Track) => Promise<void>;
}

export function PlaylistModal({
  track,
  playlists,
  youtubePlaylists = [],
  onClose,
  onAddToPlaylist,
  onCreatePlaylist,
  onAddToYouTubePlaylist,
}: PlaylistModalProps) {
  const [newName, setNewName] = useState('');
  const [addedId, setAddedId] = useState<string | null>(null);
  const [savingYtId, setSavingYtId] = useState<string | null>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreatePlaylist(newName.trim(), '', track);
    setNewName('');
    onClose();
  };

  const handlePick = (playlistId: string) => {
    onAddToPlaylist(playlistId, track);
    setAddedId(playlistId);
    window.setTimeout(() => onClose(), 380);
  };

  const handlePickYouTube = async (pl: YouTubePlaylist) => {
    if (!onAddToYouTubePlaylist || savingYtId) return;
    setSavingYtId(pl.id);
    try {
      await onAddToYouTubePlaylist(pl, track);
      setAddedId(`yt:${pl.id}`);
      window.setTimeout(() => onClose(), 420);
    } finally {
      setSavingYtId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-md p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Añadir a playlist"
      data-tv-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#141417] border border-white/[0.1] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <TrackArtwork
              src={track.coverArt || track.thumbnail}
              videoId={track.coverArt ? undefined : track.id}
              alt={track.cleanTitle || track.title}
              className="w-12 h-12 rounded-lg shrink-0"
            />
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-lg text-white">Guardar en playlist</h2>
              <p className="text-xs text-zinc-400 truncate mt-0.5">{track.cleanTitle || track.title}</p>
            </div>
          </div>
          <button
            type="button"
            data-tv-focus="true"
            onClick={onClose}
            aria-label="Cerrar"
            className="tv-focusable-subtle w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Create new playlist inline */}
        <form onSubmit={handleCreate} className="mt-5 flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nombre de la nueva playlist local"
            maxLength={60}
            className="flex-1 min-w-0 rounded-xl bg-white/[0.06] border border-white/[0.1] px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
          />
          <button
            type="submit"
            data-tv-focus="true"
            disabled={!newName.trim()}
            className="tv-focusable-subtle px-4 py-2.5 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] disabled:opacity-40 text-sm font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Crear</span>
          </button>
        </form>

        {/* Existing local & YouTube playlists */}
        <div className="mt-5 max-h-72 overflow-y-auto tv-scroll flex flex-col gap-1.5 pr-1">
          {playlists.length === 0 ? (
            <p className="text-sm text-zinc-400 py-5 text-center">
              Aún no tienes playlists locales. Crea la primera arriba.
            </p>
          ) : (
            playlists.map((pl) => {
              const alreadyIn = pl.tracks.some((t) => t.id === track.id) || addedId === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  data-tv-focus="true"
                  onClick={() => handlePick(pl.id)}
                  className="tv-focusable-subtle w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-sm text-white truncate">{pl.name}</div>
                    <div className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                      {pl.tracks.length} {pl.tracks.length === 1 ? 'canción' : 'canciones'}
                    </div>
                  </div>
                  {alreadyIn && <Check className="w-4 h-4 text-[#FF2D46] shrink-0" />}
                </button>
              );
            })
          )}

          {onAddToYouTubePlaylist && youtubePlaylists.length > 0 && (
            <div className="mt-4 pt-3 border-t border-white/[0.08] flex flex-col gap-1.5">
              <div className="px-1 pb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                <Youtube className="w-3.5 h-3.5 text-[#FF2D46]" />
                <span>Guardar en YouTube / YouTube Music</span>
              </div>
              {youtubePlaylists.map((pl) => {
                const isSaving = savingYtId === pl.id;
                const done = addedId === `yt:${pl.id}`;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    data-tv-focus="true"
                    disabled={Boolean(savingYtId)}
                    onClick={() => void handlePickYouTube(pl)}
                    className="tv-focusable-subtle w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-60 text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-white truncate">{pl.title}</div>
                      <div className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                        YouTube · {pl.itemCount} {pl.itemCount === 1 ? 'canción' : 'canciones'}
                      </div>
                    </div>
                    {isSaving ? (
                      <Loader2 className="w-4 h-4 animate-spin text-zinc-300 shrink-0" />
                    ) : done ? (
                      <Check className="w-4 h-4 text-[#FF2D46] shrink-0" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

