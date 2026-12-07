// Yeni iç mekan tanımları (veri güdümlü). Oda ölçüsü physics.ts VENUES'te.
// x/z odanın merkezine göre ofsettir; `y` zeminden yükseklik (taban).
import type { VenueId } from './physics';

export type Item =
  | { k: 'box'; w: number; h: number; d: number; x: number; y: number; z: number; color: number; rough?: number; metal?: number; ry?: number; solid?: boolean }
  | { k: 'prop'; name: string; h: number; x: number; z: number; ry?: number; y?: number; solid?: boolean }
  | { k: 'sign'; text: string; bg: string; fg: string; w: number };

export interface RoomDef {
  /** Zemin dama renkleri (koyu/açık). */
  floor: [string, string];
  wall: number;
  items: Item[];
}

const sign = (text: string, bg: string, fg: string, w: number): Item => ({ k: 'sign', text, bg, fg, w });
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, solid = false, ry = 0): Item => ({ k: 'box', w, h, d, x, y, z, color, solid, ry });
const prop = (name: string, h: number, x: number, z: number, ry = 0, y = 0): Item => ({ k: 'prop', name, h, x, z, ry, y });

export const ROOMS: Partial<Record<VenueId, RoomDef>> = {
  hospital: {
    floor: ['#eef2f6', '#c9d6e4'], wall: 0xe8eef4,
    items: [
      sign('DEVLET HASTANESİ', '#eaf4ff', '#0a4a8a', 8),
      box(9, 1.0, 1.2, 0, 0.5, -5.0, 0xe6edf3, true),
      box(9, 0.05, 1.2, 0, 1.02, -5.0, 0xb8c4d0),
      prop('f_computerScreen', 0.45, 2.4, -5.0, Math.PI, 1.05),
      prop('f_chairModernCushion', 0.85, -4.2, -4.4),
      prop('f_chairModernCushion', 0.85, -5.4, -4.4),
      prop('f_bedDouble', 0.7, -8.6, -4.0, Math.PI / 2),
      prop('f_bedDouble', 0.7, -8.6, 0.0, Math.PI / 2),
      prop('f_bedDouble', 0.7, -8.6, 4.0, Math.PI / 2),
      box(0.1, 2.4, 0.1, -6.4, 1.2, -4.0, 0xb8c8d8),
      box(0.1, 2.4, 0.1, -6.4, 1.2, 0.0, 0xb8c8d8),
      box(0.1, 2.4, 0.1, -6.4, 1.2, 4.0, 0xb8c8d8),
      prop('f_cabinetBedDrawerTable', 0.6, -7.4, -4.0),
      prop('f_cabinetBedDrawerTable', 0.6, -7.4, 0.0),
      prop('f_bookcaseOpen', 1.9, 8.9, -6.0, -Math.PI / 2),
      prop('f_chairModernCushion', 0.85, 8.0, 0.0, -Math.PI / 2),
      prop('f_chairModernCushion', 0.85, 8.0, 1.6, -Math.PI / 2),
      prop('f_chairModernCushion', 0.85, 8.0, 3.2, -Math.PI / 2),
      prop('f_plantSmall1', 0.6, 9.0, 7.4),
      prop('f_pottedPlant', 1.3, -9.4, 7.6),
    ],
  },
  bank: {
    floor: ['#2e3540', '#3c4656'], wall: 0x39414f,
    items: [
      sign('NEON BANK', '#0f172a', '#7dd3fc', 6),
      box(3.2, 2.6, 1.0, 0, 1.3, -8.4, 0x111827, true),
      box(2.2, 2.0, 0.2, 0, 1.0, -7.8, 0x1f2937),
      box(1.6, 1.6, 0.12, 0, 0.8, -7.68, 0x374151),
      box(3.4, 1.1, 1.0, -5, 0.55, -4.4, 0x1f2937, true),
      box(3.4, 1.1, 1.0, 0, 0.55, -4.4, 0x1f2937, true),
      box(3.4, 1.1, 1.0, 5, 0.55, -4.4, 0x1f2937, true),
      box(3.4, 0.05, 1.0, -5, 1.12, -4.4, 0x475569),
      box(3.4, 0.05, 1.0, 0, 1.12, -4.4, 0x475569),
      box(3.4, 0.05, 1.0, 5, 1.12, -4.4, 0x475569),
      box(3.2, 0.7, 0.06, -5, 1.5, -4.4, 0x64748b),
      box(3.2, 0.7, 0.06, 5, 1.5, -4.4, 0x64748b),
      prop('f_computerScreen', 0.45, -4.4, -4.4, Math.PI, 1.15),
      prop('f_computerScreen', 0.45, 5.6, -4.4, Math.PI, 1.15),
      box(1.2, 1.6, 0.8, 9.0, 0.8, 2.0, 0x1f2937, true),
      box(0.7, 0.5, 0.05, 9.0, 1.0, 2.42, 0x38bdf8),
      box(1.2, 1.6, 0.8, 9.0, 0.8, 4.2, 0x1f2937, true),
      box(0.7, 0.5, 0.05, 9.0, 1.0, 4.62, 0x38bdf8),
      prop('f_chairModernCushion', 0.85, -5, -2.6),
      prop('f_chairModernCushion', 0.85, 0, -2.6),
      prop('f_chairModernCushion', 0.85, 5, -2.6),
      prop('f_loungeSofa', 0.85, -6, 5.0, Math.PI / 2),
      prop('f_tableCoffee', 0.4, -4.2, 5.0),
      prop('f_pottedPlant', 1.4, -9.4, 7.6),
      prop('f_pottedPlant', 1.4, 9.4, 7.6),
    ],
  },
  restaurant: {
    floor: ['#7a4a2a', '#8f5a34'], wall: 0x8a6a4a,
    items: [
      sign('RISTORANTE COSTA', '#3a1c10', '#ffd9a0', 7),
      prop('f_kitchenStove', 0.95, -6.0, -8.0),
      prop('f_kitchenSink', 0.95, -4.6, -8.0),
      prop('f_kitchenFridgeBuiltIn', 1.9, -8.0, -8.0),
      prop('f_kitchenCabinet', 0.95, -3.2, -8.0),
      box(9, 0.95, 1.0, -5.4, 0.48, -6.8, 0x5a3a22, true),
      prop('f_kitchenCoffeeMachine', 0.45, -2.0, -6.8, 0, 0.95),
      prop('f_tableRound', 0.75, -6, -3.0),
      prop('f_chairModernCushion', 0.85, -7.4, -3.0, Math.PI / 2),
      prop('f_chairModernCushion', 0.85, -4.6, -3.0, -Math.PI / 2),
      prop('k_pizza', 0.16, -6, -3.0, 0, 0.76),
      prop('f_tableRound', 0.75, -6, 3.0),
      prop('f_chairModernCushion', 0.85, -7.4, 3.0, Math.PI / 2),
      prop('f_chairModernCushion', 0.85, -4.6, 3.0, -Math.PI / 2),
      prop('k_cake', 0.2, -6, 3.0, 0, 0.76),
      prop('f_tableRound', 0.75, 6, -3.0),
      prop('f_chairModernCushion', 0.85, 4.6, -3.0, Math.PI / 2),
      prop('f_chairModernCushion', 0.85, 7.4, -3.0, -Math.PI / 2),
      prop('f_tableRound', 0.75, 6, 3.0),
      prop('f_chairModernCushion', 0.85, 4.6, 3.0, Math.PI / 2),
      prop('f_chairModernCushion', 0.85, 7.4, 3.0, -Math.PI / 2),
      prop('f_desk', 0.75, 6.4, 7.4, Math.PI),
      prop('f_computerScreen', 0.45, 6.4, 7.4, Math.PI, 0.76),
      prop('f_pottedPlant', 1.4, -9.4, 7.4),
      prop('f_pottedPlant', 1.4, 9.4, -7.4),
    ],
  },
  market: {
    floor: ['#dfe6ee', '#b9c6d4'], wall: 0xb8c4d4,
    items: [
      sign('NEON MARKET', '#0f2a1a', '#7dffb0', 6),
      box(1.0, 1.5, 7.0, -7.5, 0.75, -1.0, 0x6b7280, true),
      box(1.0, 1.5, 7.0, -2.5, 0.75, -1.0, 0x6b7280, true),
      box(1.0, 1.5, 7.0, 2.5, 0.75, -1.0, 0x6b7280, true),
      box(1.0, 1.5, 7.0, 7.5, 0.75, -1.0, 0x6b7280, true),
      prop('k_burger', 0.22, -7.5, -3.0, 0, 0.78),
      prop('k_pizza', 0.18, -7.5, -1.0, 0, 0.78),
      prop('k_donut', 0.16, -7.5, 1.0, 0, 0.78),
      prop('k_fries', 0.2, -2.5, -3.0, 0, 0.78),
      prop('k_hot_dog', 0.2, -2.5, -1.0, 0, 0.78),
      prop('k_taco', 0.18, -2.5, 1.0, 0, 0.78),
      prop('k_ice_cream', 0.24, 2.5, -3.0, 0, 0.78),
      prop('k_cupcake', 0.2, 2.5, -1.0, 0, 0.78),
      prop('k_cake', 0.22, 2.5, 1.0, 0, 0.78),
      box(3.0, 2.2, 0.6, 0, 1.1, -8.4, 0x3b82f6, true),
      prop('f_desk', 0.75, 5.0, 5.4, Math.PI),
      prop('f_computerScreen', 0.45, 5.0, 5.4, Math.PI, 0.76),
      prop('f_chairDesk', 0.95, 5.0, 6.8, Math.PI),
      prop('f_pottedPlant', 1.3, -9.4, 7.4),
    ],
  },
  barber: {
    floor: ['#2a2a34', '#3c3c48'], wall: 0x35354a,
    items: [
      sign('BERBER SALİH', '#1c1c2a', '#9ec7ff', 6),
      prop('f_bathroomMirror', 1.8, -4, -8.4, 0, 0.7),
      prop('f_bathroomMirror', 1.8, 4, -8.4, 0, 0.7),
      box(3.4, 0.9, 0.9, -4, 0.45, -7.6, 0x1f2937, true),
      box(3.4, 0.9, 0.9, 4, 0.45, -7.6, 0x1f2937, true),
      prop('f_bathroomSink', 0.85, -4, -7.4, 0, 0.9),
      prop('f_bathroomSink', 0.85, 4, -7.4, 0, 0.9),
      prop('f_chairDesk', 0.95, -4, -5.6),
      prop('f_chairDesk', 0.95, 4, -5.6),
      prop('f_chairModernCushion', 0.85, -4, -3.0),
      prop('f_chairModernCushion', 0.85, 4, -3.0),
      prop('f_loungeSofa', 0.85, 0, 5.4),
      prop('f_tableCoffee', 0.4, 0, 3.6),
      prop('f_pottedPlant', 1.3, -9.4, 7.4),
      prop('f_pottedPlant', 1.3, 9.4, 7.4),
    ],
  },
  gym: {
    floor: ['#2b2b2b', '#3a3a3a'], wall: 0x2f2f36,
    items: [
      sign('IRON COAST GYM', '#101014', '#ffcf6a', 7),
      box(4.2, 0.9, 1.2, -6.4, 0.45, -5.0, 0x1f2937, true),
      box(0.5, 0.25, 0.25, -7.6, 1.0, -5.0, 0x111827),
      box(0.5, 0.25, 0.25, -6.8, 1.0, -5.0, 0x111827),
      box(0.5, 0.25, 0.25, -6.0, 1.0, -5.0, 0x111827),
      box(0.5, 0.25, 0.25, -5.2, 1.0, -5.0, 0x111827),
      box(2.4, 0.45, 0.8, -6.4, 0.22, -2.4, 0x374151, true),
      box(1.6, 0.35, 2.6, -1.6, 0.18, -6.4, 0x111827, true),
      box(1.6, 0.35, 2.6, 1.6, 0.18, -6.4, 0x111827, true),
      box(1.6, 0.35, 2.6, 4.8, 0.18, -6.4, 0x111827, true),
      box(1.2, 0.6, 0.2, -1.6, 0.6, -5.2, 0x374151),
      box(1.2, 0.6, 0.2, 1.6, 0.6, -5.2, 0x374151),
      box(1.2, 0.6, 0.2, 4.8, 0.6, -5.2, 0x374151),
      prop('f_bathroomMirror', 1.8, 9.6, -2.0, -Math.PI / 2, 0.7),
      prop('f_bathroomMirror', 1.8, 9.6, 1.6, -Math.PI / 2, 0.7),
      box(2.0, 0.02, 1.0, -2.0, 0.01, 2.0, 0x2563eb),
      box(2.0, 0.02, 1.0, 0.6, 0.01, 2.0, 0xdb2777),
      prop('f_pottedPlant', 1.3, -9.4, 7.4),
    ],
  },
};
