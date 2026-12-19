import type { MoodChannel } from '../types/music';

export const HERO_BACKDROP = '/src/assets/images/tv_hero_concert_1797657544414.jpg';

export const MOOD_CHANNELS: MoodChannel[] = [
  {
    id: 'urbano',
    title: 'Urbano y Reggaetón',
    subtitle: 'Éxitos latinos y estrenos',
    query: 'reggaeton urbano latino exitos',
    image: '/src/assets/images/mood_latino_urbano_1797657545865.jpg',
    accentFrom: '#2b1014',
    accentTo: '#121215',
  },
  {
    id: 'chill',
    title: 'Lo-Fi y Noche',
    subtitle: 'Beats cálidos para relajarse',
    query: 'lofi chill beats noche instrumental',
    image: '/src/assets/images/mood_chill_lofi_1797657545795.jpg',
    accentFrom: '#241c13',
    accentTo: '#121215',
  },
  {
    id: 'rock',
    title: 'Rock en Vivo',
    subtitle: 'Clásicos, guitarras y conciertos',
    query: 'rock en espanol clasicos en vivo',
    image: '/src/assets/images/mood_rock_live_1797657546039.jpg',
    accentFrom: '#2b1114',
    accentTo: '#0f0f12',
  },
  {
    id: 'electronic',
    title: 'Electrónica',
    subtitle: 'House melódico y sesiones',
    query: 'melodic techno house set',
    image: '/src/assets/images/mood_electronic_night_1797657546148.jpg',
    accentFrom: '#1f1620',
    accentTo: '#0f1014',
  },
  {
    id: 'pop',
    title: 'Pop en Español',
    subtitle: 'Los temas más escuchados',
    query: 'pop en espanol exitos',
    accentFrom: '#291519',
    accentTo: '#131317',
  },
  {
    id: 'baladas',
    title: 'Baladas y Acústicos',
    subtitle: 'Voces para escuchar de cerca',
    query: 'baladas romanticas acustico en espanol',
    accentFrom: '#1b1d26',
    accentTo: '#101014',
  },
  {
    id: 'jazz',
    title: 'Jazz de Medianoche',
    subtitle: 'Sesiones instrumentales en vinilo',
    query: 'late night jazz vinyl instrumental',
    accentFrom: '#201b16',
    accentTo: '#111114',
  },
  {
    id: 'featured',
    title: 'Tendencias Globales',
    subtitle: 'Videos musicales destacados',
    query: 'top music hits official video',
    accentFrom: '#2d1216',
    accentTo: '#121215',
  },
];

export const QUICK_SEARCH_SUGGESTIONS: string[] = [
  'Bad Bunny',
  'Soda Stereo',
  'Karol G',
  'The Weeknd',
  'Shakira',
  'Luis Miguel',
  'Lofi Radio',
  'Queen Live',
];
