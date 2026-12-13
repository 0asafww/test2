// Tek çizgi SVG ikon seti. Emoji yerine: renk `currentColor`'dan gelir, boyut props ile,
// her platformda aynı görünür. Tek `path` içinde alt yollar (M ...) kullanılır.
export type IconName =
  | 'map' | 'phone' | 'message' | 'people' | 'car' | 'target' | 'bank' | 'gear'
  | 'star' | 'sun' | 'moon' | 'fuel' | 'radio' | 'waves' | 'pin' | 'locate'
  | 'flag' | 'home' | 'close' | 'check' | 'play' | 'pause' | 'reload' | 'gun'
  | 'knife' | 'horn' | 'run' | 'volume' | 'volumeOff' | 'heart' | 'shield'
  | 'coin' | 'warn' | 'info' | 'trash' | 'save' | 'download' | 'upload' | 'eye'
  | 'frame' | 'droplet' | 'swap' | 'chevron' | 'plus' | 'minus' | 'bell' | 'hand' | 'door';

const PATH: Record<IconName, string> = {
  map: 'M3 6.6 9 4l6 2.6L21 4v13.4L15 20l-6-2.6L3 20z M9 4v13.4 M15 6.6V20',
  phone: 'M6.4 3.6h3.1l1.5 4-2 1.4a11.2 11.2 0 0 0 6 6l1.4-2 4 1.5v3.1a1.9 1.9 0 0 1-2.1 1.9A17.2 17.2 0 0 1 4.5 5.7a1.9 1.9 0 0 1 1.9-2.1z',
  message: 'M4 5.5h16v10.5H9.5L4 20z M8 9h8 M8 12.5h5',
  people: 'M8.5 11.2a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M2.6 20c0-3.1 2.6-5.2 5.9-5.2s5.9 2.1 5.9 5.2 M15.6 5.6a3 3 0 0 1 0 5.8 M17.4 14.9c2.4.5 4 2.3 4 5.1',
  car: 'M3.8 16.2h16.4v-4L18 7.5H6.4L3.8 12.2z M3.8 12.2h16.4 M7 16.2v2.2 M17 16.2v2.2 M6.6 14.2h.01 M17.4 14.2h.01',
  target: 'M12 4.4a7.6 7.6 0 1 0 0 15.2 7.6 7.6 0 0 0 0-15.2z M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z M12 1.5v3 M12 19.5v3 M1.5 12h3 M19.5 12h3',
  bank: 'M3 9.2 12 4l9 5.2 M5.4 9.6v9h13.2v-9 M9.4 18.6v-5 M14.6 18.6v-5 M3 20.4h18',
  gear: 'M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z M12 3.4v2.2 M12 18.4v2.2 M4.6 12H2.4 M21.6 12h-2.2 M6.8 6.8 5.2 5.2 M18.8 18.8l-1.6-1.6 M6.8 17.2l-1.6 1.6 M18.8 5.2l-1.6 1.6',
  star: 'M12 3.4l2.7 5.6 6.1.9-4.4 4.3 1.1 6.1L12 17.4l-5.5 2.9 1.1-6.1L3.2 9.9l6.1-.9z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2.6v2 M12 19.4v2 M2.6 12h2 M19.4 12h2 M5.4 5.4l1.4 1.4 M17.2 17.2l1.4 1.4 M5.4 18.6l1.4-1.4 M17.2 6.8l1.4-1.4',
  moon: 'M20.2 14.6A8.2 8.2 0 1 1 9.4 3.8a6.6 6.6 0 0 0 10.8 10.8z',
  fuel: 'M4.4 20.4V4.6h8.2v15.8 M4.4 11.4h8.2 M12.6 12.6h2.8l3 3v4.4a1.6 1.6 0 0 1-3.2 0v-3.6 M6.6 7.2h3.6',
  radio: 'M3.6 9.2h16.8v10.4H3.6z M7.8 15.4a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M14 12h4 M14 15h4 M7 5.4l10-1.4',
  waves: 'M2 9.4c2.5-2.2 4.5 2.2 7 0s4.5 2.2 7 0 4.5 2.2 6 0 M2 15.4c2.5-2.2 4.5 2.2 7 0s4.5 2.2 7 0 4.5 2.2 6 0',
  pin: 'M12 21s7-6.6 7-11.4a7 7 0 1 0-14 0C5 14.4 12 21 12 21z M12 11.6a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  locate: 'M12 3.6a8.4 8.4 0 1 0 0 16.8 8.4 8.4 0 0 0 0-16.8z M12 1.2v3 M12 19.8v3 M1.2 12h3 M19.8 12h3 M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z',
  flag: 'M6.2 3.4v17.2 M6.2 4.4h11.4l-2.1 4.4 2.1 4.4H6.2',
  home: 'M3 11.2 12 4l9 7.2 M6.2 10.2v10.2h11.6V10.2',
  close: 'M6.2 6.2l11.6 11.6 M17.8 6.2 6.2 17.8',
  check: 'M4.4 12.6 9 17.2l10.6-10.4',
  play: 'M8.2 4.8l11.6 7.2-11.6 7.2z',
  pause: 'M8.4 5v14 M15.6 5v14',
  reload: 'M20 12.4a8 8 0 1 1-2.6-5.9 M20 4.2v5.2h-5.2',
  gun: 'M3.4 8.6h11.2l1.6 3.2h4.2 M8.8 11.8v4.6h4v-4.6 M5.2 8.6V6.4 M3.4 8.6V11',
  knife: 'M5.6 18.4 18.4 5.6l2 2L7.6 20.4z M3.4 20.6l3-3',
  horn: 'M3.6 10v4h3.8l6.2 4V6l-6.2 4z M17 9.2a4.2 4.2 0 0 1 0 5.6',
  run: 'M13.6 4.4a1.8 1.8 0 1 0 0 .1 M9.2 20.6l3.2-5.2-2.2-3 4.2-2.2 2.8 4 3.2-1 M6.8 11.6l3.2-3.2 3 1',
  volume: 'M4 9.8h3.2L12.4 6v12l-5.2-3.8H4z M16 9.4a4 4 0 0 1 0 5.2 M18.6 6.6a7.6 7.6 0 0 1 0 10.8',
  volumeOff: 'M4 9.8h3.2L12.4 6v12l-5.2-3.8H4z M16.2 9.8l5 4.4 M21.2 9.8l-5 4.4',
  heart: 'M12 20.2s-7.4-4.6-7.4-9.8A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.4 3.2c0 5.2-7.4 9.8-7.4 9.8z',
  shield: 'M12 3.2 19 6.2v5.6c0 5.2-4.2 8.2-7 9.2-2.8-1-7-4-7-9.2V6.2z',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v10 M14.4 9.2h-3a1.9 1.9 0 0 0 0 3.8h2.2a1.9 1.9 0 0 1 0 3.8H10',
  warn: 'M12 4 21 20H3z M12 10v4.4 M12 17.2h.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 11v6 M12 7.6h.01',
  trash: 'M4 7h16 M9.4 7V4.8h5.2V7 M6.2 7l1 13h9.6l1-13 M10 11v5 M14 11v5',
  save: 'M5 4.4h10.6L19 7.8v11.8H5z M8.4 4.4v5.8h6.4V4.4 M8.4 13.6h7.2v6H8.4z',
  download: 'M12 3.8v10.4 M8 10.2l4 4 4-4 M4.4 20.2h15.2',
  upload: 'M12 20.2V9.8 M8 13.8l4-4 4 4 M4.4 3.8h15.2',
  eye: 'M2.4 12S6.4 6.2 12 6.2 21.6 12 21.6 12 17.6 17.8 12 17.8 2.4 12 2.4 12z M12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
  frame: 'M4 8.4V4h4.4 M20 8.4V4h-4.4 M4 15.6V20h4.4 M20 15.6V20h-4.4',
  droplet: 'M12 3.4c0 0 6 6.5 6 10.6a6 6 0 0 1-12 0c0-4.1 6-10.6 6-10.6z',
  swap: 'M4 8h13.2l-3.2-3.2 M20 16H6.8l3.2 3.2',
  chevron: 'M9.4 5.6 15.2 12l-5.8 6.4',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  bell: 'M12 3.8a5 5 0 0 1 5 5v3.8l2 3.2H5l2-3.2V8.8a5 5 0 0 1 5-5z M10 19.2a2 2 0 0 0 4 0',
  hand: 'M9 12.4V6.6a1.6 1.6 0 0 1 3.2 0v4.6 M12.2 11.2V5.4a1.6 1.6 0 0 1 3.2 0v5.8 M15.4 11.4V7.8a1.6 1.6 0 0 1 3.2 0v6.2a6 6 0 0 1-6 6h-1.2a6 6 0 0 1-6-6v-3.6a1.6 1.6 0 0 1 3.2 0v2',
  door: 'M15.4 3.2v17.6 M15.4 3.2 5.2 5.4v13.2l10.2 2.2 M11.4 12h.01',
};

/** Dolu (fill) çizilen ikonlar: yıldız, oynat ve para. */
const FILLED = new Set<IconName>(['star', 'play', 'coin']);

export function Icon({ name, size = 22, className = '', strokeWidth = 1.7 }: { name: IconName; size?: number; className?: string; strokeWidth?: number }) {
  const filled = FILLED.has(name);
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true" focusable="false"
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={filled ? 0 : strokeWidth}
      strokeLinecap="round" strokeLinejoin="round">
      <path d={PATH[name]} />
    </svg>
  );
}
