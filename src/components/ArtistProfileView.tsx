import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Disc3,
  Heart,
  ListPlus,
  Loader2,
  Play,
  Shuffle,
} from 'lucide-react';
import { fetchAlbumDetail, fetchArtistProfile } from '../services/musicApi';
import type {
  AlbumDetailResponse,
  AlbumRelease,
  ArtistProfileResponse,
  DiscographyTrack,
  Track,
} from '../types/music';
import { TrackArtwork } from './TrackArtwork';

interface ArtistProfileViewProps {
  artistId: string;
  initialReleaseId?: string | null;
  currentTrack: Track | null;
  isFavorite: (id: string) => boolean;
  onBack: () => void;
  onPlayTrack: (track: Track, listContext: Track[]) => void;
  onToggleFavorite: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
}

type DiscographyTab = 'all' | 'albums' | 'eps' | 'singles';

function formatFans(fans: number): string {
  if (!fans || fans <= 0) return '';
  if (fans >= 1_000_000) return `${(fans / 1_000_000).toFixed(1).replace('.', ',')} M fans`;
  if (fans >= 1_000) return `${Math.round(fans / 1_000).toLocaleString('es-ES')} mil fans`;
  return `${fans.toLocaleString('es-ES')} fans`;
}

function toQueueTrack(dt: DiscographyTrack): Track {
  return {
    id: dt.id,
    title: dt.title,
    cleanTitle: dt.title,
    artist: dt.artist,
    artistId: dt.artistId,
    album: dt.album || undefined,
    albumId: dt.albumId,
    releaseType: dt.releaseType,
    releaseYear: dt.releaseYear,
    duration: dt.duration,
    durationSec: dt.durationSec,
    studioDurationSec: dt.durationSec || undefined,
    views: '',
    thumbnail: dt.coverArt,
    coverArt: dt.coverArt,
    isAudioTrack: true,
    needsResolve: true,
  };
}

export function ArtistProfileView({
  artistId,
  initialReleaseId = null,
  currentTrack,
  isFavorite,
  onBack,
  onPlayTrack,
  onToggleFavorite,
  onAddToPlaylist,
}: ArtistProfileViewProps) {
  const [profile, setProfile] = useState<ArtistProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [discTab, setDiscTab] = useState<DiscographyTab>('all');
  const [portraitFailed, setPortraitFailed] = useState(false);

  // Selected Album / EP / Single drill-in
  const [selectedReleaseId, setSelectedReleaseId] = useState<string | null>(initialReleaseId);
  const [albumDetail, setAlbumDetail] = useState<AlbumDetailResponse | null>(null);
  const [albumLoading, setAlbumLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSelectedReleaseId(initialReleaseId || null);
    setAlbumDetail(null);
    setDiscTab('all');
    setPortraitFailed(false);

    fetchArtistProfile(artistId)
      .then((data) => {
        if (!active) return;
        setProfile(data);
      })
      .catch(() => {
        if (!active) return;
        setError('No pudimos cargar el perfil y la discografía de este artista.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [artistId, initialReleaseId]);

  useEffect(() => {
    if (!selectedReleaseId) {
      setAlbumDetail(null);
      return;
    }
    let active = true;
    setAlbumLoading(true);
    fetchAlbumDetail(selectedReleaseId)
      .then((data) => {
        if (!active) return;
        setAlbumDetail(data);
      })
      .catch(() => {
        if (!active) return;
        setAlbumDetail(null);
      })
      .finally(() => {
        if (active) setAlbumLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedReleaseId]);

  const isTrackPlaying = (dt: DiscographyTrack): boolean => {
    if (!currentTrack) return false;
    if (currentTrack.id === dt.id) return true;
    return (
      (currentTrack.cleanTitle || currentTrack.title).toLowerCase() === dt.title.toLowerCase() &&
      currentTrack.artist.toLowerCase().includes(dt.artist.split(',')[0].trim().toLowerCase())
    );
  };

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="w-6 h-6 animate-spin text-[#FF2D46]" />
        <span className="text-sm">Cargando perfil y discografía...</span>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="flex flex-col gap-6 pb-14">
        <button
          type="button"
          data-tv-focus="true"
          onClick={onBack}
          className="tv-focusable-subtle self-start px-3 py-2 rounded-xl text-sm text-zinc-300 hover:text-white hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a buscar</span>
        </button>
        <div className="py-16 text-center rounded-2xl border border-white/[0.08] bg-[#141417]/70">
          <p className="text-zinc-200 font-medium">{error || 'Artista no disponible.'}</p>
        </div>
      </div>
    );
  }

  // Album / EP / Single Tracklist Subview
  if (selectedReleaseId) {
    return (
      <div className="flex flex-col gap-8 pb-14">
        <button
          type="button"
          data-tv-focus="true"
          onClick={() => setSelectedReleaseId(null)}
          className="tv-focusable-subtle self-start px-3 py-2 rounded-xl text-sm text-zinc-300 hover:text-white hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a {profile.artist.name}</span>
        </button>

        {albumLoading || !albumDetail ? (
          <div className="py-20 flex items-center justify-center gap-3 text-zinc-400">
            <Loader2 className="w-5 h-5 animate-spin text-[#FF2D46]" />
            <span>Cargando canciones del lanzamiento...</span>
          </div>
        ) : (
          (() => {
            const queueTracks = albumDetail.tracks.map(toQueueTrack);
            return (
              <>
                <header className="flex flex-col sm:flex-row items-start sm:items-end gap-6 lg:gap-8">
                  <div className="w-40 h-40 sm:w-48 sm:h-48 lg:w-56 lg:h-56 rounded-2xl overflow-hidden bg-[#141417] border border-white/[0.08] shadow-2xl shrink-0">
                    <TrackArtwork
                      src={albumDetail.album.coverArt}
                      alt={albumDetail.album.title}
                      fallbackLabel={albumDetail.album.title}
                      className="w-full h-full"
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                      {albumDetail.album.releaseType}
                    </p>
                    <h1 className="mt-1.5 font-display font-bold text-3xl sm:text-4xl lg:text-5xl text-white tracking-tight leading-tight text-balance">
                      {albumDetail.album.title}
                    </h1>
                    <p className="mt-3 text-sm lg:text-base text-zinc-300">
                      <span className="font-medium text-white">{albumDetail.album.artist}</span>
                      {albumDetail.album.releaseYear && (
                        <>
                          <span aria-hidden="true" className="text-zinc-500"> · </span>
                          <span className="tabular-nums">{albumDetail.album.releaseYear}</span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-zinc-500"> · </span>
                      <span className="tabular-nums">
                        {albumDetail.tracks.length}{' '}
                        {albumDetail.tracks.length === 1 ? 'canción' : 'canciones'}
                      </span>
                      <span aria-hidden="true" className="text-zinc-500"> · </span>
                      <span className="tabular-nums text-zinc-400">
                        {albumDetail.album.totalDuration}
                      </span>
                    </p>

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      {queueTracks.length > 0 && (
                        <>
                          <button
                            type="button"
                            data-tv-focus="true"
                            onClick={() => onPlayTrack(queueTracks[0], queueTracks)}
                            className="tv-focusable-subtle h-12 px-6 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                          >
                            <Play className="w-4 h-4 fill-current" />
                            <span>Reproducir</span>
                          </button>

                          <button
                            type="button"
                            data-tv-focus="true"
                            onClick={() => {
                              const shuffled = [...queueTracks].sort(() => Math.random() - 0.5);
                              onPlayTrack(shuffled[0], shuffled);
                            }}
                            className="tv-focusable-subtle h-12 px-5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-white font-medium text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                          >
                            <Shuffle className="w-4 h-4" />
                            <span>Mezclar</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </header>

                <section className="flex flex-col divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  {albumDetail.tracks.map((dt, idx) => {
                    const qTrack = queueTracks[idx];
                    const active = isTrackPlaying(dt);
                    const fav = isFavorite(dt.id);

                    return (
                      <div
                        key={dt.id}
                        className="group py-2.5 px-2 flex items-center justify-between gap-4 hover:bg-white/[0.03] rounded-xl transition-colors"
                      >
                        <button
                          type="button"
                          data-tv-focus="true"
                          onClick={() => onPlayTrack(qTrack, queueTracks)}
                          className="tv-focusable-subtle flex items-center gap-4 min-w-0 flex-1 text-left p-1.5 rounded-xl cursor-pointer"
                        >
                          <span
                            className={`w-7 text-center text-sm tabular-nums shrink-0 ${
                              active ? 'text-[#FF2D46] font-semibold' : 'text-zinc-500'
                            }`}
                          >
                            {dt.trackNumber}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div
                              className={`font-display font-medium text-base truncate ${
                                active ? 'text-[#FF2D46]' : 'text-zinc-100'
                              }`}
                            >
                              {dt.title}
                            </div>
                            <div className="text-xs text-zinc-400 truncate mt-0.5">
                              {dt.artist}
                            </div>
                          </div>
                          <span className="text-xs text-zinc-400 tabular-nums shrink-0 pr-2">
                            {dt.duration}
                          </span>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            data-tv-focus="true"
                            onClick={() => onToggleFavorite(qTrack)}
                            aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                            className={`tv-focusable-subtle w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                              fav ? 'text-[#FF2D46]' : 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                            }`}
                          >
                            <Heart className={`w-4 h-4 ${fav ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            data-tv-focus="true"
                            onClick={() => onAddToPlaylist(qTrack)}
                            aria-label="Añadir a playlist"
                            className="tv-focusable-subtle w-9 h-9 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <ListPlus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              </>
            );
          })()
        )}
      </div>
    );
  }

  // Main Artist Profile & Discography View
  const { artist, topTracks, albums, eps, singles, allReleases } = profile;
  const topQueueTracks = topTracks.map(toQueueTrack);

  let visibleReleases: AlbumRelease[] = allReleases;
  if (discTab === 'albums') visibleReleases = albums;
  else if (discTab === 'eps') visibleReleases = eps;
  else if (discTab === 'singles') visibleReleases = singles;

  const tabs: Array<{ id: DiscographyTab; label: string; count: number }> = [
    { id: 'all', label: 'Todo', count: allReleases.length },
    { id: 'albums', label: 'Álbumes', count: albums.length },
    { id: 'eps', label: 'EPs', count: eps.length },
    { id: 'singles', label: 'Singles', count: singles.length },
  ].filter((t) => t.id === 'all' || t.count > 0) as Array<{
    id: DiscographyTab;
    label: string;
    count: number;
  }>;

  const fansLabel = formatFans(artist.fans);

  return (
    <div className="flex flex-col gap-10 pb-14">
      <button
        type="button"
        data-tv-focus="true"
        onClick={onBack}
        className="tv-focusable-subtle self-start px-3 py-2 rounded-xl text-sm text-zinc-300 hover:text-white hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Volver a buscar</span>
      </button>

      {/* Artist Hero Header */}
      <header className="flex flex-col sm:flex-row items-start sm:items-center gap-6 lg:gap-8">
        <div className="w-32 h-32 sm:w-36 sm:h-36 lg:w-44 lg:h-44 rounded-full overflow-hidden bg-[#18181d] border border-white/[0.1] shadow-2xl shrink-0 flex items-center justify-center">
          {artist.picture && !portraitFailed ? (
            <img
              src={artist.picture}
              alt={artist.name}
              referrerPolicy="no-referrer"
              onError={() => setPortraitFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="font-display font-bold text-5xl text-zinc-400">
              {artist.name.charAt(0).toUpperCase()}
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            Artista
          </p>
          <h1 className="mt-1 font-display font-bold text-3xl sm:text-4xl lg:text-5xl text-white tracking-tight leading-tight">
            {artist.name}
          </h1>
          <p className="mt-2.5 text-sm lg:text-base text-zinc-300 tabular-nums">
            {fansLabel && <span>{fansLabel}</span>}
            {fansLabel && allReleases.length > 0 && (
              <span aria-hidden="true" className="text-zinc-500"> · </span>
            )}
            {allReleases.length > 0 && (
              <span className="text-zinc-400">
                {allReleases.length}{' '}
                {allReleases.length === 1 ? 'lanzamiento' : 'lanzamientos'}
              </span>
            )}
          </p>

          {topQueueTracks.length > 0 && (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => onPlayTrack(topQueueTracks[0], topQueueTracks)}
                className="tv-focusable-subtle h-11 px-6 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Reproducir</span>
              </button>

              <button
                type="button"
                data-tv-focus="true"
                onClick={() => {
                  const shuffled = [...topQueueTracks].sort(() => Math.random() - 0.5);
                  onPlayTrack(shuffled[0], shuffled);
                }}
                className="tv-focusable-subtle h-11 px-5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-white font-medium text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Shuffle className="w-4 h-4" />
                <span>Mezclar</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Top Songs */}
      {topTracks.length > 0 && (
        <section aria-label="Canciones populares">
          <div className="flex items-baseline justify-between gap-4 mb-4">
            <h2 className="font-display font-semibold text-xl lg:text-2xl text-white tracking-tight">
              Canciones populares
            </h2>
            <p className="text-xs text-zinc-400 tabular-nums">
              {topTracks.length} canciones
            </p>
          </div>

          <div className="flex flex-col divide-y divide-white/[0.06] border-t border-white/[0.06]">
            {topTracks.map((dt, idx) => {
              const qTrack = topQueueTracks[idx];
              const active = isTrackPlaying(dt);
              const fav = isFavorite(dt.id);

              return (
                <div
                  key={dt.id}
                  className="group py-2 px-1 flex items-center justify-between gap-4 hover:bg-white/[0.03] rounded-xl transition-colors"
                >
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => onPlayTrack(qTrack, topQueueTracks)}
                    className="tv-focusable-subtle flex items-center gap-4 min-w-0 flex-1 text-left p-1.5 rounded-xl cursor-pointer"
                  >
                    <span
                      className={`w-6 text-center text-sm tabular-nums shrink-0 ${
                        active ? 'text-[#FF2D46] font-semibold' : 'text-zinc-500'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <TrackArtwork
                      src={dt.coverArt}
                      alt={dt.title}
                      fallbackLabel={dt.artist}
                      className="w-12 h-12 rounded-lg shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div
                        className={`font-display font-medium text-base truncate ${
                          active ? 'text-[#FF2D46]' : 'text-zinc-100'
                        }`}
                      >
                        {dt.title}
                      </div>
                      <div className="text-xs text-zinc-400 truncate mt-0.5">
                        {dt.album || dt.artist}
                      </div>
                    </div>
                    <span className="text-xs text-zinc-400 tabular-nums shrink-0 pr-2">
                      {dt.duration}
                    </span>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onToggleFavorite(qTrack)}
                      aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                      className={`tv-focusable-subtle w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                        fav ? 'text-[#FF2D46]' : 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${fav ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onAddToPlaylist(qTrack)}
                      aria-label="Añadir a playlist"
                      className="tv-focusable-subtle w-9 h-9 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <ListPlus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Full Discography */}
      {allReleases.length > 0 && (
        <section aria-label="Discografía">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display font-semibold text-xl lg:text-2xl text-white tracking-tight">
                Discografía
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Abre cualquier álbum, EP o single para ver y reproducir sus canciones.
              </p>
            </div>

            {tabs.length > 1 && (
              <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] shrink-0 self-start sm:self-auto">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    data-tv-focus="true"
                    onClick={() => setDiscTab(tab.id)}
                    className={`tv-focusable-subtle px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap tabular-nums cursor-pointer ${
                      discTab === tab.id ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-5 gap-y-7">
            {visibleReleases.map((release) => (
              <button
                key={release.id}
                type="button"
                data-tv-focus="true"
                onClick={() => setSelectedReleaseId(release.id)}
                className="tv-focusable group flex flex-col text-left rounded-2xl cursor-pointer"
              >
                <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-[#141417] border border-white/[0.06]">
                  <TrackArtwork
                    src={release.coverArt}
                    alt={release.title}
                    fallbackLabel={release.title}
                    className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="w-11 h-11 rounded-full bg-[#FF2D46] text-white flex items-center justify-center shadow-xl">
                      <Disc3 className="w-5 h-5" />
                    </span>
                  </div>
                </div>
                <h3 className="mt-3 font-display font-semibold text-sm text-zinc-100 leading-snug line-clamp-1 group-hover:text-white">
                  {release.title}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-400 truncate">
                  {release.releaseType}
                  {release.releaseYear && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">{release.releaseYear}</span>
                    </>
                  )}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
