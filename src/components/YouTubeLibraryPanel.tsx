import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CloudDownload,
  Globe,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  Lock,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  createYouTubePlaylist,
  deleteYouTubePlaylist,
  fetchMyLikedVideos,
  fetchYouTubePlaylistItems,
  removeYouTubePlaylistItem,
  YouTubeApiError,
  type YouTubePlaylistTrack,
} from '../services/youtubeApi';
import type {
  Track,
  YouTubeChannelInfo,
  YouTubePlaylist,
  YouTubePlaylistPrivacy,
} from '../types/music';
import { ConfirmDialog } from './ConfirmDialog';
import { GoogleSignInButton } from './GoogleSignInButton';
import { TrackArtwork } from './TrackArtwork';

interface YouTubeLibraryPanelProps {
  user: User | null;
  accessToken: string | null;
  isSigningIn: boolean;
  authNotice: string | null;
  channel: YouTubeChannelInfo | null;
  playlists: YouTubePlaylist[];
  playlistsLoading: boolean;
  playlistsError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onRefreshPlaylists: () => void;
  onAuthExpired: () => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onImportPlaylistToLocal: (name: string, tracks: Track[], description?: string) => void;
  onImportLikesToFavorites: (tracks: Track[]) => void;
  onAddToLocalPlaylist: (track: Track) => void;
  onNotice: (message: string) => void;
  onPlaylistsChange: (updater: (prev: YouTubePlaylist[]) => YouTubePlaylist[]) => void;
}

function privacyLabel(p: YouTubePlaylistPrivacy): { label: string; Icon: typeof Lock } {
  if (p === 'public') return { label: 'Pública', Icon: Globe };
  if (p === 'unlisted') return { label: 'No listada', Icon: Link2 };
  return { label: 'Privada', Icon: Lock };
}

export function YouTubeLibraryPanel({
  user,
  accessToken,
  isSigningIn,
  authNotice,
  channel,
  playlists,
  playlistsLoading,
  playlistsError,
  onSignIn,
  onSignOut,
  onRefreshPlaylists,
  onAuthExpired,
  onPlayTrack,
  onImportPlaylistToLocal,
  onImportLikesToFavorites,
  onAddToLocalPlaylist,
  onNotice,
  onPlaylistsChange,
}: YouTubeLibraryPanelProps) {
  const [subTab, setSubTab] = useState<'playlists' | 'likes'>('playlists');
  const [selectedPlaylist, setSelectedPlaylist] = useState<YouTubePlaylist | null>(null);
  const [items, setItems] = useState<YouTubePlaylistTrack[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsError, setItemsError] = useState<string | null>(null);

  const [likedTracks, setLikedTracks] = useState<(Track & { categoryId: string })[]>([]);
  const [likesLoading, setLikesLoading] = useState(false);
  const [likesError, setLikesError] = useState<string | null>(null);
  const [onlyMusicLikes, setOnlyMusicLikes] = useState(true);

  const [newTitle, setNewTitle] = useState('');
  const [newPrivacy, setNewPrivacy] = useState<YouTubePlaylistPrivacy>('private');
  const [creating, setCreating] = useState(false);

  const [pendingDeletePlaylist, setPendingDeletePlaylist] = useState<YouTubePlaylist | null>(null);
  const [pendingRemoveItem, setPendingRemoveItem] = useState<YouTubePlaylistTrack | null>(null);
  const [pendingSignOut, setPendingSignOut] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.photoURL, channel?.thumbnail]);

  const loadPlaylistItems = useCallback(
    async (playlist: YouTubePlaylist) => {
      if (!accessToken) return;
      setSelectedPlaylist(playlist);
      setItemsLoading(true);
      setItemsError(null);
      try {
        const fetched = await fetchYouTubePlaylistItems(accessToken, playlist.id, 100);
        setItems(fetched);
      } catch (err) {
        if (err instanceof YouTubeApiError && err.isAuthError) {
          onAuthExpired();
          return;
        }
        setItemsError(err instanceof Error ? err.message : 'No pudimos cargar esta playlist.');
      } finally {
        setItemsLoading(false);
      }
    },
    [accessToken, onAuthExpired]
  );

  const loadLikes = useCallback(async () => {
    if (!accessToken) return;
    setLikesLoading(true);
    setLikesError(null);
    try {
      const fetched = await fetchMyLikedVideos(accessToken, 50);
      setLikedTracks(fetched);
    } catch (err) {
      if (err instanceof YouTubeApiError && err.isAuthError) {
        onAuthExpired();
        return;
      }
      setLikesError(err instanceof Error ? err.message : 'No pudimos cargar tus Me gusta.');
    } finally {
      setLikesLoading(false);
    }
  }, [accessToken, onAuthExpired]);

  useEffect(() => {
    if (user && accessToken && subTab === 'likes' && likedTracks.length === 0 && !likesLoading && !likesError) {
      void loadLikes();
    }
  }, [user, accessToken, subTab, likedTracks.length, likesLoading, likesError, loadLikes]);

  // Signed-out state: clean connect card (never fake playlists/avatars!)
  if (!user || !accessToken) {
    return (
      <div className="max-w-2xl rounded-2xl border border-white/[0.1] bg-[#141417]/85 p-8 lg:p-10">
        <div className="flex items-center gap-3.5 mb-5">
          <span className="w-12 h-12 rounded-2xl bg-[#FF2D46]/15 text-[#FF2D46] flex items-center justify-center shrink-0">
            <ListMusic className="w-6 h-6" />
          </span>
          <div>
            <h2 className="font-display font-bold text-2xl text-white tracking-tight">
              Conecta tu cuenta de Google
            </h2>
            <p className="text-sm text-zinc-400 mt-0.5">
              Sincroniza tus listas de YouTube y YouTube Music
            </p>
          </div>
        </div>

        <p className="text-sm text-zinc-300 leading-relaxed">
          Al iniciar sesión con Google, Sonido TV accede con tu permiso a tu cuenta de YouTube y YouTube Music para:
        </p>

        <ul className="mt-4 space-y-2.5 text-sm text-zinc-300">
          <li className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF2D46] shrink-0" />
            <span>Cargar tus playlists guardadas y canciones con “Me gusta”.</span>
          </li>
          <li className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF2D46] shrink-0" />
            <span>Crear nuevas listas directamente en tu cuenta de YouTube.</span>
          </li>
          <li className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF2D46] shrink-0" />
            <span>Importar repertorios a Sonido TV y exportar tus listas locales.</span>
          </li>
        </ul>

        <div className="mt-7 flex flex-wrap items-center gap-4">
          <GoogleSignInButton
            onClick={onSignIn}
            loading={isSigningIn}
            label="Iniciar sesión con Google"
          />
        </div>

        {authNotice && (
          <p className="mt-4 text-xs text-[#FF6B7D] bg-[#FF2D46]/10 border border-[#FF2D46]/25 rounded-xl px-4 py-2.5">
            {authNotice}
          </p>
        )}
      </div>
    );
  }

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || creating) return;
    setCreating(true);
    try {
      const created = await createYouTubePlaylist(accessToken, newTitle.trim(), '', newPrivacy);
      onPlaylistsChange((prev) => [created, ...prev]);
      setNewTitle('');
      onNotice(`Playlist “${created.title}” creada en YouTube.`);
    } catch (err) {
      if (err instanceof YouTubeApiError && err.isAuthError) {
        onAuthExpired();
        return;
      }
      onNotice(err instanceof Error ? err.message : 'No pudimos crear la playlist.');
    } finally {
      setCreating(false);
    }
  };

  const confirmDeletePlaylist = async () => {
    if (!pendingDeletePlaylist) return;
    setConfirmBusy(true);
    try {
      await deleteYouTubePlaylist(accessToken, pendingDeletePlaylist.id);
      onPlaylistsChange((prev) => prev.filter((p) => p.id !== pendingDeletePlaylist.id));
      if (selectedPlaylist?.id === pendingDeletePlaylist.id) {
        setSelectedPlaylist(null);
        setItems([]);
      }
      onNotice(`Playlist “${pendingDeletePlaylist.title}” eliminada de YouTube.`);
      setPendingDeletePlaylist(null);
    } catch (err) {
      if (err instanceof YouTubeApiError && err.isAuthError) {
        onAuthExpired();
        return;
      }
      onNotice(err instanceof Error ? err.message : 'No pudimos eliminar la playlist.');
    } finally {
      setConfirmBusy(false);
    }
  };

  const confirmRemoveItem = async () => {
    if (!pendingRemoveItem || !selectedPlaylist) return;
    setConfirmBusy(true);
    try {
      await removeYouTubePlaylistItem(accessToken, pendingRemoveItem.playlistItemId);
      setItems((prev) => prev.filter((i) => i.playlistItemId !== pendingRemoveItem.playlistItemId));
      onPlaylistsChange((prev) =>
        prev.map((pl) =>
          pl.id === selectedPlaylist.id
            ? { ...pl, itemCount: Math.max(0, pl.itemCount - 1) }
            : pl
        )
      );
      onNotice('Canción quitada de la playlist de YouTube.');
      setPendingRemoveItem(null);
    } catch (err) {
      if (err instanceof YouTubeApiError && err.isAuthError) {
        onAuthExpired();
        return;
      }
      onNotice(err instanceof Error ? err.message : 'No pudimos quitar la canción.');
    } finally {
      setConfirmBusy(false);
    }
  };

  const filteredLikes = onlyMusicLikes
    ? likedTracks.filter((t) => t.categoryId === '10')
    : likedTracks;
  const avatarSrc = channel?.thumbnail || user.photoURL || '';
  const displayName = channel?.title || user.displayName || 'Cuenta de Google';

  return (
    <div className="flex flex-col gap-6">
      {/* Connected account header */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#141417]/80 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-full overflow-hidden bg-white/[0.08] border border-white/[0.12] flex items-center justify-center shrink-0">
            {avatarSrc && !avatarFailed ? (
              <img
                src={avatarSrc}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-display font-bold text-lg text-white">
                {displayName.charAt(0).toUpperCase()}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-semibold text-base text-white truncate">
              {displayName}
            </h2>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              {user.email || channel?.customUrl || 'Conectado con Google'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-tv-focus="true"
            onClick={() => {
              onRefreshPlaylists();
              if (subTab === 'likes') void loadLikes();
            }}
            className="tv-focusable-subtle h-10 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-sm font-medium text-zinc-200 flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${playlistsLoading || likesLoading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            data-tv-focus="true"
            onClick={() => setPendingSignOut(true)}
            className="tv-focusable-subtle h-10 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-sm font-medium text-zinc-200 flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Desconectar</span>
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] w-fit">
        <button
          type="button"
          data-tv-focus="true"
          onClick={() => {
            setSubTab('playlists');
          }}
          className={`tv-focusable-subtle px-4 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer ${
            subTab === 'playlists' ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
          }`}
        >
          Mis playlists ({playlists.length})
        </button>
        <button
          type="button"
          data-tv-focus="true"
          onClick={() => {
            setSubTab('likes');
            setSelectedPlaylist(null);
          }}
          className={`tv-focusable-subtle px-4 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer ${
            subTab === 'likes' ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
          }`}
        >
          Me gusta en YouTube
        </button>
      </div>

      {/* PLAYLISTS VIEW */}
      {subTab === 'playlists' &&
        (selectedPlaylist ? (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
              <div>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => {
                    setSelectedPlaylist(null);
                    setItems([]);
                  }}
                  className="tv-focusable-subtle text-sm text-zinc-400 hover:text-white mb-2 px-1 py-0.5 rounded cursor-pointer"
                >
                  ← Volver a playlists de YouTube
                </button>
                <h3 className="font-display font-bold text-2xl lg:text-3xl text-white">
                  {selectedPlaylist.title}
                </h3>
                <p className="text-sm text-zinc-400 mt-1 tabular-nums flex items-center gap-2">
                  <span>
                    {items.length || selectedPlaylist.itemCount}{' '}
                    {(items.length || selectedPlaylist.itemCount) === 1 ? 'canción' : 'canciones'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{privacyLabel(selectedPlaylist.privacyStatus).label}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {items.length > 0 && (
                  <>
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onPlayTrack(items[0], items)}
                      className="tv-focusable-subtle h-10 px-5 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Reproducir</span>
                    </button>
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() =>
                        onImportPlaylistToLocal(
                          selectedPlaylist.title,
                          items,
                          selectedPlaylist.description
                        )
                      }
                      className="tv-focusable-subtle h-10 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-white text-sm font-medium flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <CloudDownload className="w-4 h-4" />
                      <span>Importar a Sonido TV</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => setPendingDeletePlaylist(selectedPlaylist)}
                  className="tv-focusable-subtle h-10 px-4 rounded-xl bg-white/[0.06] hover:bg-[#FF2D46]/20 hover:text-[#FF6B7D] text-zinc-200 text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Eliminar</span>
                </button>
              </div>
            </div>

            {itemsLoading ? (
              <div className="py-16 flex items-center justify-center gap-3 text-zinc-400">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Cargando canciones de YouTube...</span>
              </div>
            ) : itemsError ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#141417] p-6 text-center">
                <p className="text-sm text-[#FF6B7D]">{itemsError}</p>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => void loadPlaylistItems(selectedPlaylist)}
                  className="tv-focusable-subtle mt-4 h-10 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm text-white cursor-pointer"
                >
                  Reintentar
                </button>
              </div>
            ) : items.length === 0 ? (
              <p className="text-sm text-zinc-400 py-12 text-center">
                Esta playlist de YouTube todavía no tiene canciones disponibles.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-white/[0.06]">
                {items.map((track) => (
                  <div
                    key={`${track.playlistItemId}-${track.id}`}
                    className="py-3 flex items-center justify-between gap-4"
                  >
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onPlayTrack(track, items)}
                      className="tv-focusable-subtle flex items-center gap-4 min-w-0 flex-1 text-left rounded-xl p-1 cursor-pointer"
                    >
                      <TrackArtwork
                        src={track.thumbnail}
                        videoId={track.id}
                        alt={track.cleanTitle || track.title}
                        className="w-12 h-12 rounded-lg shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-display font-medium text-base text-white truncate">
                          {track.cleanTitle || track.title}
                        </div>
                        <div className="text-xs text-zinc-400 mt-0.5 truncate tabular-nums">
                          {track.artist}
                          {track.duration !== '0:00' && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{track.duration}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        data-tv-focus="true"
                        onClick={() => onAddToLocalPlaylist(track)}
                        aria-label="Guardar en playlist local"
                        className="tv-focusable-subtle w-9 h-9 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.1] flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        data-tv-focus="true"
                        onClick={() => setPendingRemoveItem(track)}
                        aria-label="Quitar de YouTube"
                        className="tv-focusable-subtle w-9 h-9 rounded-full text-zinc-400 hover:text-[#FF6B7D] hover:bg-white/[0.1] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {/* Inline create YouTube playlist form */}
            <form onSubmit={handleCreatePlaylist} className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Nueva playlist en YouTube / YouTube Music..."
                maxLength={120}
                className="flex-1 min-w-[220px] h-12 rounded-xl bg-[#141417] border border-white/[0.12] px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/50"
              />
              <select
                value={newPrivacy}
                onChange={(e) => setNewPrivacy(e.target.value as YouTubePlaylistPrivacy)}
                aria-label="Privacidad de la playlist"
                className="h-12 rounded-xl bg-[#141417] border border-white/[0.12] px-3.5 text-sm text-zinc-200 focus:outline-none focus:border-white/50 cursor-pointer"
              >
                <option value="private">Privada</option>
                <option value="unlisted">No listada</option>
                <option value="public">Pública</option>
              </select>
              <button
                type="submit"
                data-tv-focus="true"
                disabled={creating || !newTitle.trim()}
                className="tv-focusable-subtle h-12 px-5 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] disabled:opacity-40 text-sm font-semibold text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>Crear en YouTube</span>
              </button>
            </form>

            {playlistsLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="animate-pulse rounded-2xl bg-[#141417] overflow-hidden">
                    <div className="aspect-square bg-white/[0.06]" />
                    <div className="p-4">
                      <div className="h-4 w-3/4 rounded bg-white/[0.06]" />
                      <div className="mt-2 h-3 w-1/2 rounded bg-white/[0.04]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : playlistsError ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#141417] p-8 text-center">
                <p className="text-sm text-[#FF6B7D]">{playlistsError}</p>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={onRefreshPlaylists}
                  className="tv-focusable-subtle mt-4 h-10 px-5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm text-white cursor-pointer"
                >
                  Reintentar
                </button>
              </div>
            ) : playlists.length === 0 ? (
              <div className="py-16 text-center border border-white/[0.08] rounded-2xl bg-[#141417]/60">
                <p className="font-display text-xl font-semibold text-white">
                  No se encontraron playlists en esta cuenta
                </p>
                <p className="text-sm text-zinc-400 mt-2">
                  Crea una nueva arriba o exporta cualquiera de tus listas locales hacia YouTube.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {playlists.map((pl) => {
                  const priv = privacyLabel(pl.privacyStatus);
                  const PrivIcon = priv.Icon;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      data-tv-focus="true"
                      onClick={() => void loadPlaylistItems(pl)}
                      className="tv-focusable rounded-2xl overflow-hidden bg-[#141417] border border-white/[0.08] text-left cursor-pointer"
                    >
                      <TrackArtwork
                        src={pl.thumbnail}
                        alt={pl.title}
                        fallbackLabel={pl.title}
                        className="w-full aspect-square"
                      />
                      <div className="p-4">
                        <h3 className="font-display font-semibold text-base text-white truncate">
                          {pl.title}
                        </h3>
                        <p className="text-xs text-zinc-400 mt-1 tabular-nums flex items-center gap-1.5">
                          <PrivIcon className="w-3 h-3 shrink-0" />
                          <span>
                            {pl.itemCount} {pl.itemCount === 1 ? 'canción' : 'canciones'}
                          </span>
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ))}

      {/* LIKED VIDEOS VIEW */}
      {subTab === 'likes' && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.05]">
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => setOnlyMusicLikes(true)}
                className={`tv-focusable-subtle px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  onlyMusicLikes ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                }`}
              >
                Solo música
              </button>
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => setOnlyMusicLikes(false)}
                className={`tv-focusable-subtle px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  !onlyMusicLikes ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                }`}
              >
                Todos ({likedTracks.length})
              </button>
            </div>

            {filteredLikes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => onPlayTrack(filteredLikes[0], filteredLikes)}
                  className="tv-focusable-subtle h-10 px-4 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-white font-semibold text-sm flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Reproducir</span>
                </button>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => onImportLikesToFavorites(filteredLikes)}
                  className="tv-focusable-subtle h-10 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-sm font-medium flex items-center gap-2 cursor-pointer"
                >
                  <Heart className="w-4 h-4" />
                  <span>Importar a Favoritos</span>
                </button>
              </div>
            )}
          </div>

          {likesLoading ? (
            <div className="py-16 flex items-center justify-center gap-3 text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Cargando tus Me gusta...</span>
            </div>
          ) : likesError ? (
            <div className="rounded-2xl border border-white/[0.08] bg-[#141417] p-8 text-center">
              <p className="text-sm text-[#FF6B7D]">{likesError}</p>
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => void loadLikes()}
                className="tv-focusable-subtle mt-4 h-10 px-5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm text-white cursor-pointer"
              >
                Reintentar
              </button>
            </div>
          ) : filteredLikes.length === 0 ? (
            <div className="py-14 text-center border border-white/[0.08] rounded-2xl bg-[#141417]/60">
              <p className="font-display text-lg font-semibold text-white">
                {onlyMusicLikes
                  ? 'No encontramos videos de música recientes con Me gusta'
                  : 'Todavía no tienes Me gusta en esta cuenta'}
              </p>
              {onlyMusicLikes && likedTracks.length > 0 && (
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => setOnlyMusicLikes(false)}
                  className="tv-focusable-subtle mt-3 text-sm text-[#FF2D46] hover:underline cursor-pointer"
                >
                  Ver todos los {likedTracks.length} videos con Me gusta
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-white/[0.06]">
              {filteredLikes.map((track) => (
                <div key={track.id} className="py-3 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => onPlayTrack(track, filteredLikes)}
                    className="tv-focusable-subtle flex items-center gap-4 min-w-0 flex-1 text-left rounded-xl p-1 cursor-pointer"
                  >
                    <TrackArtwork
                      src={track.thumbnail}
                      videoId={track.id}
                      alt={track.cleanTitle || track.title}
                      className="w-12 h-12 rounded-lg shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-display font-medium text-base text-white truncate">
                        {track.cleanTitle || track.title}
                      </div>
                      <div className="text-xs text-zinc-400 mt-0.5 truncate tabular-nums">
                        {track.artist}
                        {track.duration !== '0:00' && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{track.duration}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => onAddToLocalPlaylist(track)}
                    aria-label="Guardar en playlist local"
                    className="tv-focusable-subtle w-9 h-9 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.1] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Confirmation Dialogs (mandatory for all destructive/mutating YouTube actions) */}
      {pendingDeletePlaylist && (
        <ConfirmDialog
          destructive
          busy={confirmBusy}
          title={`¿Eliminar “${pendingDeletePlaylist.title}” de YouTube?`}
          description={`Esta acción borrará la playlist y sus ${pendingDeletePlaylist.itemCount} canciones de tu cuenta de YouTube y YouTube Music. No se puede deshacer.`}
          confirmLabel="Eliminar de YouTube"
          onConfirm={() => void confirmDeletePlaylist()}
          onCancel={() => setPendingDeletePlaylist(null)}
        />
      )}

      {pendingRemoveItem && selectedPlaylist && (
        <ConfirmDialog
          destructive
          busy={confirmBusy}
          title="¿Quitar canción de la playlist?"
          description={`Se quitará “${pendingRemoveItem.cleanTitle || pendingRemoveItem.title}” de “${selectedPlaylist.title}” en tu cuenta de YouTube.`}
          confirmLabel="Quitar canción"
          onConfirm={() => void confirmRemoveItem()}
          onCancel={() => setPendingRemoveItem(null)}
        />
      )}

      {pendingSignOut && (
        <ConfirmDialog
          title="¿Desconectar cuenta de Google?"
          description="Tu biblioteca local en Sonido TV permanecerá intacta, pero tendrás que volver a iniciar sesión para sincronizar con YouTube."
          confirmLabel="Desconectar"
          onConfirm={() => {
            setPendingSignOut(false);
            onSignOut();
          }}
          onCancel={() => setPendingSignOut(false)}
        />
      )}
    </div>
  );
}
