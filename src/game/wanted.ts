/**
 * Kademeli aranma seviyesi: tek bir suçtan beş yıldıza fırlamak yerine, seviye
 * hedefe doğru birer birer yükselir. Polis görüşü sürdükçe `Game` bu yardımcıyı
 * çağırır; görüş kesilirse düşer.
 */
export function nextWantedLevel(current: number, target: number) {
  const now = Math.max(0, Math.min(5, Math.floor(current)));
  const goal = Math.max(now, Math.min(5, Math.ceil(target)));
  return now < goal ? now + 1 : now;
}