import { Compass, Home, Library, MoonStar, Search, Settings, UserCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { NavSection } from '../types/music';

interface SidebarAccount {
  name: string;
  photoURL?: string | null;
}

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  onOpenAmbient: () => void;
  hasTrack: boolean;
  googleAccount?: SidebarAccount | null;
  onOpenAccount?: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'explore', label: 'Explorar', icon: Compass },
  { id: 'search', label: 'Buscar', icon: Search },
  { id: 'library', label: 'Biblioteca', icon: Library },
  { id: 'settings', label: 'Ajustes', icon: Settings },
];

export function Sidebar({
  activeSection,
  onSelect,
  onOpenAmbient,
  hasTrack,
  googleAccount,
  onOpenAccount,
}: SidebarProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [googleAccount?.photoURL]);

  return (
    <aside
      aria-label="Navegación principal"
      className="w-[88px] xl:w-[228px] shrink-0 h-full flex flex-col justify-between bg-[#0d0d10]/95 border-r border-white/[0.06] py-6 px-3 xl:px-4 z-30"
    >
      <div>
        {/* Single-line Brand Wordmark */}
        <button
          type="button"
          data-tv-focus="true"
          onClick={() => onSelect('home')}
          className="tv-focusable-subtle w-full flex items-center justify-center xl:justify-start gap-3 px-2 py-2.5 rounded-xl mb-8 text-left whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="w-9 h-9 rounded-full bg-[#FF2D46] flex items-center justify-center shrink-0">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="6" stroke="white" strokeWidth="1.5" strokeOpacity="0.85" />
              <path d="M6.5 5.4L10.8 8L6.5 10.6V5.4Z" fill="white" />
            </svg>
          </span>
          <span className="hidden xl:inline font-display font-bold text-xl tracking-tight text-white">
            Sonido TV
          </span>
        </button>

        {/* Primary TV Destinations */}
        <nav className="flex flex-col gap-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-tv-focus="true"
                onClick={() => onSelect(item.id)}
                className={`tv-focusable-subtle w-full flex items-center justify-center xl:justify-start gap-3.5 px-3 py-3 rounded-xl text-[15px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white/[0.1] text-white'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon
                  className={`w-[21px] h-[21px] shrink-0 ${active ? 'text-[#FF2D46]' : ''}`}
                  strokeWidth={active ? 2.2 : 1.75}
                />
                <span className="hidden xl:inline truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom utilities: Google / YouTube account + Ambient Screensaver */}
      <div className="flex flex-col gap-1.5">
        {onOpenAccount && (
          <button
            type="button"
            data-tv-focus="true"
            onClick={onOpenAccount}
            className="tv-focusable-subtle w-full flex items-center justify-center xl:justify-start gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] whitespace-nowrap shrink-0 cursor-pointer"
            title={googleAccount ? googleAccount.name : 'Conectar cuenta de Google'}
          >
            {googleAccount ? (
              <>
                <span className="w-7 h-7 rounded-full overflow-hidden bg-white/[0.1] flex items-center justify-center shrink-0">
                  {googleAccount.photoURL && !avatarFailed ? (
                    <img
                      src={googleAccount.photoURL}
                      alt={googleAccount.name}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xs font-bold text-white">
                      {googleAccount.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </span>
                <span className="hidden xl:inline truncate text-xs text-zinc-200">
                  {googleAccount.name}
                </span>
              </>
            ) : (
              <>
                <UserCircle2 className="w-[20px] h-[20px] shrink-0 text-zinc-400" strokeWidth={1.75} />
                <span className="hidden xl:inline truncate">Conectar Google</span>
              </>
            )}
          </button>
        )}

        {hasTrack && (
          <button
            type="button"
            data-tv-focus="true"
            onClick={onOpenAmbient}
            className="tv-focusable-subtle w-full flex items-center justify-center xl:justify-start gap-3 px-3 py-3 rounded-xl text-sm font-medium text-zinc-400 hover:text-white hover:bg-white/[0.05] whitespace-nowrap shrink-0 cursor-pointer"
            title="Activar modo ambiente"
          >
            <MoonStar className="w-[19px] h-[19px] shrink-0" strokeWidth={1.75} />
            <span className="hidden xl:inline truncate">Modo ambiente</span>
          </button>
        )}
      </div>
    </aside>
  );
}
