import { Download, ExternalLink, LogOut, Trash2, Upload } from 'lucide-react';
import type { PlayerDisplayMode, TVSettings } from '../types/music';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SettingsViewProps {
  settings: TVSettings;
  historyCount: number;
  googleEmail?: string | null;
  isSigningInGoogle?: boolean;
  onGoogleSignIn?: () => void;
  onGoogleSignOut?: () => void;
  onExportBackup?: () => void;
  onImportBackup?: () => void;
  onUpdate: (partial: Partial<TVSettings>) => void;
  onClearHistory: () => void;
}

const SHORTCUTS = [
  { key: 'Flechas', desc: 'Mover selección entre tarjetas y menús' },
  { key: 'Enter', desc: 'Reproducir o confirmar acción' },
  { key: 'Espacio', desc: 'Pausar o reanudar música' },
  { key: 'Escape', desc: 'Volver atrás o cerrar el reproductor' },
  { key: 'V', desc: 'Cambiar entre portada original y video oficial' },
  { key: 'L', desc: 'Abrir letras sincronizadas' },
  { key: 'M', desc: 'Silenciar o activar sonido' },
  { key: 'F', desc: 'Alternar pantalla completa' },
];

export function SettingsView({
  settings,
  historyCount,
  googleEmail,
  isSigningInGoogle = false,
  onGoogleSignIn,
  onGoogleSignOut,
  onExportBackup,
  onImportBackup,
  onUpdate,
  onClearHistory,
}: SettingsViewProps) {
  return (
    <div className="max-w-4xl pb-16">
      <header className="mb-10">
        <h1 className="font-display font-bold text-3xl lg:text-4xl text-white tracking-tight">
          Ajustes de TV
        </h1>
        <p className="mt-2 text-zinc-400">
          Personaliza la reproducción, el enfoque del control remoto y la pantalla de tu salón.
        </p>
      </header>

      <div className="flex flex-col divide-y divide-white/[0.08]">
        {/* Default display mode */}
        <section className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-lg text-white">Vista inicial al reproducir</h2>
            <p className="text-sm text-zinc-400 mt-1">
              Elige si prefieres abrir el video musical, la portada o las letras al iniciar un tema.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] shrink-0">
            {(
              [
                { id: 'artwork', label: 'Portada' },
                { id: 'video', label: 'Video' },
                { id: 'lyrics', label: 'Letras' },
              ] as { id: PlayerDisplayMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-tv-focus="true"
                onClick={() => onUpdate({ defaultDisplayMode: opt.id })}
                className={`tv-focusable-subtle px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer ${
                  settings.defaultDisplayMode === opt.id
                    ? 'bg-white text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Autoplay Radio */}
        <section className="py-6 flex items-center justify-between gap-6">
          <div>
            <h2 className="font-display font-semibold text-lg text-white">Radio automática</h2>
            <p className="text-sm text-zinc-400 mt-1">
              Añade canciones relacionadas de YouTube Music cuando termine tu cola actual.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoplayRadio}
            data-tv-focus="true"
            onClick={() => onUpdate({ autoplayRadio: !settings.autoplayRadio })}
            className={`tv-focusable-subtle w-14 h-8 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
              settings.autoplayRadio ? 'bg-[#FF2D46]' : 'bg-white/[0.15]'
            }`}
          >
            <span
              className={`block w-6 h-6 rounded-full bg-white transition-transform ${
                settings.autoplayRadio ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </section>

        {/* Lyrics Size */}
        <section className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-lg text-white">Tamaño de letras</h2>
            <p className="text-sm text-zinc-400 mt-1">
              Ajusta la lectura de las letras sincronizadas para tu distancia al televisor.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] shrink-0">
            {[
              { id: 'normal', label: 'Normal' },
              { id: 'large', label: 'Grande' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-tv-focus="true"
                onClick={() => onUpdate({ lyricsSize: opt.id as 'normal' | 'large' })}
                className={`tv-focusable-subtle px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer ${
                  settings.lyricsSize === opt.id
                    ? 'bg-white text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* TV Overscan safe margin */}
        <section className="py-6 flex items-center justify-between gap-6">
          <div>
            <h2 className="font-display font-semibold text-lg text-white">Margen seguro de TV</h2>
            <p className="text-sm text-zinc-400 mt-1">
              Añade un borde adicional para evitar recortes en televisores con overscan activado.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.overscanSafeMargin}
            data-tv-focus="true"
            onClick={() => onUpdate({ overscanSafeMargin: !settings.overscanSafeMargin })}
            className={`tv-focusable-subtle w-14 h-8 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
              settings.overscanSafeMargin ? 'bg-[#FF2D46]' : 'bg-white/[0.15]'
            }`}
          >
            <span
              className={`block w-6 h-6 rounded-full bg-white transition-transform ${
                settings.overscanSafeMargin ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </section>

        {/* High contrast remote focus */}
        <section className="py-6 flex items-center justify-between gap-6">
          <div>
            <h2 className="font-display font-semibold text-lg text-white">Enfoque de alto contraste</h2>
            <p className="text-sm text-zinc-400 mt-1">
              Hace más visible el contorno de selección al navegar con el control remoto.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.highContrastFocus}
            data-tv-focus="true"
            onClick={() => onUpdate({ highContrastFocus: !settings.highContrastFocus })}
            className={`tv-focusable-subtle w-14 h-8 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
              settings.highContrastFocus ? 'bg-[#FF2D46]' : 'bg-white/[0.15]'
            }`}
          >
            <span
              className={`block w-6 h-6 rounded-full bg-white transition-transform ${
                settings.highContrastFocus ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </section>

        {/* Ambient idle timeout */}
        <section className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-lg text-white">Modo ambiente automático</h2>
            <p className="text-sm text-zinc-400 mt-1">
              Activa el salvapantallas musical tras un tiempo sin interacción mientras suena música.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] shrink-0">
            {(
              [
                { value: 0, label: 'Nunca' },
                { value: 2, label: '2 min' },
                { value: 5, label: '5 min' },
                { value: 10, label: '10 min' },
              ] as { value: 0 | 2 | 5 | 10; label: string }[]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                data-tv-focus="true"
                onClick={() => onUpdate({ ambientIdleMinutes: opt.value })}
                className={`tv-focusable-subtle px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap tabular-nums cursor-pointer ${
                  settings.ambientIdleMinutes === opt.value
                    ? 'bg-white text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* History management */}
        <section className="py-6 flex items-center justify-between gap-6">
          <div>
            <h2 className="font-display font-semibold text-lg text-white">Historial reciente</h2>
            <p className="text-sm text-zinc-400 mt-1 tabular-nums">
              {historyCount} {historyCount === 1 ? 'reproducción guardada' : 'reproducciones guardadas'} localmente en este dispositivo.
            </p>
          </div>
          <button
            type="button"
            data-tv-focus="true"
            disabled={historyCount === 0}
            onClick={onClearHistory}
            className="tv-focusable-subtle px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-sm font-medium text-zinc-100 flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Borrar historial</span>
          </button>
        </section>

        {/* Google & YouTube Music account */}
        {onGoogleSignIn && (
          <section className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-semibold text-lg text-white">
                Cuenta de Google y YouTube Music
              </h2>
              <p className="text-sm text-zinc-400 mt-1">
                {googleEmail
                  ? `Conectado como ${googleEmail}. Sincroniza tus playlists y Me gusta.`
                  : 'Conecta tu cuenta para cargar, crear, importar y exportar playlists con YouTube Music.'}
              </p>
            </div>
            <div className="shrink-0">
              {googleEmail && onGoogleSignOut ? (
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={onGoogleSignOut}
                  className="tv-focusable-subtle h-11 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-white flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Desconectar</span>
                </button>
              ) : (
                <GoogleSignInButton
                  onClick={onGoogleSignIn}
                  loading={isSigningInGoogle}
                  label="Conectar Google"
                />
              )}
            </div>
          </section>
        )}

        {/* Full library JSON backup import/export */}
        {onExportBackup && onImportBackup && (
          <section className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-semibold text-lg text-white">
                Respaldo e importación de repertorios
              </h2>
              <p className="text-sm text-zinc-400 mt-1">
                Exporta tus playlists y favoritos en un archivo JSON o importa listas (.json, .m3u8, .txt).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-tv-focus="true"
                onClick={onImportBackup}
                className="tv-focusable-subtle px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-white flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Importar</span>
              </button>
              <button
                type="button"
                data-tv-focus="true"
                onClick={onExportBackup}
                className="tv-focusable-subtle px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-white flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Exportar</span>
              </button>
            </div>
          </section>
        )}

        {/* Standalone HTML Version Export */}
        <section className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-lg text-white">Versión HTML independiente</h2>
            <p className="text-sm text-zinc-400 mt-1">
              Abre o descarga un único archivo HTML listo para probar en cualquier navegador o TV Box.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/sonido-tv.html"
              target="_blank"
              rel="noopener noreferrer"
              data-tv-focus="true"
              className="tv-focusable-subtle px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-sm font-medium text-white flex items-center gap-2 whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Abrir HTML</span>
            </a>
            <a
              href="/sonido-tv.html"
              download="sonido-tv.html"
              data-tv-focus="true"
              className="tv-focusable-subtle px-4 py-2.5 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-sm font-semibold text-white flex items-center gap-2 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Descargar</span>
            </a>
          </div>
        </section>

        {/* Remote Shortcuts Reference */}
        <section className="pt-8">
          <h2 className="font-display font-semibold text-lg text-white mb-4">
            Atajos de control remoto y teclado
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {SHORTCUTS.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 py-2.5 border-b border-white/[0.06]"
              >
                <span className="text-sm text-zinc-300">{item.desc}</span>
                <span className="font-mono text-xs text-white bg-white/[0.08] px-2.5 py-1 rounded-md whitespace-nowrap shrink-0">
                  {item.key}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
