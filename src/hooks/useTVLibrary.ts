import { useCallback, useEffect, useState } from 'react';
import type { Playlist, Track, TrackVideoPreference, TVSettings } from '../types/music';

const KEYS = {
  favorites: 'sonido_tv_favorites_v1',
  playlists: 'sonido_tv_playlists_v1',
  history: 'sonido_tv_history_v1',
  settings: 'sonido_tv_settings_v2',
  videoPrefs: 'sonido_tv_video_prefs_v1',
};

const DEFAULT_SETTINGS: TVSettings = {
  autoplayRadio: true,
  defaultDisplayMode: 'artwork',
  overscanSafeMargin: false,
  highContrastFocus: false,
  lyricsSize: 'large',
  ambientIdleMinutes: 5,
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully on constrained TV boxes
  }
}

export function useTVLibrary() {
  const [favorites, setFavorites] = useState<Track[]>(() => readStorage<Track[]>(KEYS.favorites, []));
  const [playlists, setPlaylists] = useState<Playlist[]>(() => readStorage<Playlist[]>(KEYS.playlists, []));
  const [history, setHistory] = useState<Track[]>(() => readStorage<Track[]>(KEYS.history, []));
  const [settings, setSettings] = useState<TVSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...readStorage<Partial<TVSettings>>(KEYS.settings, {}),
  }));
  const [videoPrefs, setVideoPrefs] = useState<Record<string, TrackVideoPreference>>(() =>
    readStorage<Record<string, TrackVideoPreference>>(KEYS.videoPrefs, {})
  );

  useEffect(() => {
    writeStorage(KEYS.favorites, favorites);
  }, [favorites]);

  useEffect(() => {
    writeStorage(KEYS.playlists, playlists);
  }, [playlists]);

  useEffect(() => {
    writeStorage(KEYS.history, history);
  }, [history]);

  useEffect(() => {
    writeStorage(KEYS.settings, settings);
  }, [settings]);

  useEffect(() => {
    writeStorage(KEYS.videoPrefs, videoPrefs);
  }, [videoPrefs]);

  const isFavorite = useCallback(
    (trackId: string) => favorites.some((t) => t.id === trackId),
    [favorites]
  );

  const toggleFavorite = useCallback((track: Track) => {
    setFavorites((prev) => {
      const exists = prev.some((t) => t.id === track.id);
      if (exists) return prev.filter((t) => t.id !== track.id);
      return [track, ...prev];
    });
  }, []);

  const recordHistory = useCallback((track: Track) => {
    setHistory((prev) => {
      const deduped = prev.filter((t) => t.id !== track.id);
      return [track, ...deduped].slice(0, 40);
    });
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  const createPlaylist = useCallback((name: string, description = '', initialTrack?: Track) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const newPlaylist: Playlist = {
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmed,
      description: description.trim(),
      tracks: initialTrack ? [initialTrack] : [],
      createdAt: Date.now(),
    };
    setPlaylists((prev) => [newPlaylist, ...prev]);
    return newPlaylist;
  }, []);

  const deletePlaylist = useCallback((playlistId: string) => {
    setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
  }, []);

  const addTrackToPlaylist = useCallback((playlistId: string, track: Track) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        if (pl.tracks.some((t) => t.id === track.id)) return pl;
        return { ...pl, tracks: [...pl.tracks, track] };
      })
    );
  }, []);

  const removeTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        return { ...pl, tracks: pl.tracks.filter((t) => t.id !== trackId) };
      })
    );
  }, []);

  const importPlaylist = useCallback((name: string, tracks: Track[], description = '') => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const seen = new Set<string>();
    const deduped: Track[] = [];
    for (const track of tracks) {
      if (seen.has(track.id)) continue;
      seen.add(track.id);
      deduped.push(track);
    }
    const newPlaylist: Playlist = {
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmed.slice(0, 80),
      description: description.trim().slice(0, 300),
      tracks: deduped,
      createdAt: Date.now(),
    };
    setPlaylists((prev) => [newPlaylist, ...prev]);
    return newPlaylist;
  }, []);

  const importFavorites = useCallback((tracks: Track[]) => {
    let added = 0;
    setFavorites((prev) => {
      const ids = new Set(prev.map((t) => t.id));
      const fresh = tracks.filter((t) => {
        if (ids.has(t.id)) return false;
        ids.add(t.id);
        return true;
      });
      added = fresh.length;
      return fresh.length > 0 ? [...fresh, ...prev] : prev;
    });
    return added;
  }, []);

  const importFullBackup = useCallback(
    (incomingPlaylists: { name: string; description: string; tracks: Track[] }[], incomingFavorites: Track[]) => {
      if (incomingPlaylists.length > 0) {
        const now = Date.now();
        const created: Playlist[] = incomingPlaylists.map((pl, idx) => ({
          id: `pl_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          name: pl.name.trim().slice(0, 80) || `Playlist ${idx + 1}`,
          description: (pl.description || '').trim().slice(0, 300),
          tracks: pl.tracks,
          createdAt: now + idx,
        }));
        setPlaylists((prev) => [...created, ...prev]);
      }
      if (incomingFavorites.length > 0) {
        setFavorites((prev) => {
          const ids = new Set(prev.map((t) => t.id));
          const fresh = incomingFavorites.filter((t) => {
            if (ids.has(t.id)) return false;
            ids.add(t.id);
            return true;
          });
          return fresh.length > 0 ? [...fresh, ...prev] : prev;
        });
      }
    },
    []
  );

  const getVideoPref = useCallback(
    (trackId: string): TrackVideoPreference => videoPrefs[trackId] || { mode: 'auto' },
    [videoPrefs]
  );

  const setVideoPref = useCallback((trackId: string, pref: TrackVideoPreference) => {
    setVideoPrefs((prev) => {
      if (pref.mode === 'auto') {
        if (!(trackId in prev)) return prev;
        const next = { ...prev };
        delete next[trackId];
        return next;
      }
      return { ...prev, [trackId]: pref };
    });
  }, []);

  const updateSettings = useCallback((partial: Partial<TVSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
  }, []);

  return {
    favorites,
    playlists,
    history,
    settings,
    videoPrefs,
    isFavorite,
    toggleFavorite,
    recordHistory,
    clearHistory,
    createPlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    importPlaylist,
    importFavorites,
    importFullBackup,
    getVideoPref,
    setVideoPref,
    updateSettings,
  };
}
