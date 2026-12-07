// Ses sınırı (saf mantık, test edilebilir). Kategori tavanı dolduğunda yeni sesin
// çalınıp çalınmayacağına ve hangi sesin kesileceğine karar verir.
export interface VoiceSlot { prio: number }

/** Tavan dolu: en düşük öncelikli sesin indeksini döndürür (yeni ses daha öncelikliyse),
 *  aksi halde -1 (yeni ses çalınmaz). Boş listede -1. */
export function pickVictim(slots: VoiceSlot[], incoming: number): number {
  if (!slots.length) return -1;
  let k = 0;
  for (let i = 1; i < slots.length; i++) if (slots[i].prio < slots[k].prio) k = i;
  return slots[k].prio < incoming ? k : -1;
}

/** Öncelik: taban + dinleyiciye yakınlık (0..10). */
export function voicePriority(base: number, dist: number): number {
  const near = Math.max(0, Math.min(10, 10 - dist / 12));
  return base + near;
}
