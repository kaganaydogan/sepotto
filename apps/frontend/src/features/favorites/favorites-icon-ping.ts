/**
 * Favoriye ekleme sunucuda onaylanınca üst menüdeki (telefonda alt çubuktaki) Favorilerim kalbi bir kez dolu kırmızı olup hafifçe
 * büyür ve yerine oturur: "eklendi, burada duruyor". Kalıcı sayı ya da renk yok (rozet okunmamış iş içindir: zil, sepet).
 *
 * Hız: React yeniden çizilmez, durum tutulmaz. Simge `data-favorites-icon` ile işaretlidir; tarayıcının animasyon arayüzü
 * (Web Animations) büyütmeyi ekran kartında yapar, bitince animasyon kendiliğinden kalkar. Art arda eklemede önceki iptal edilir,
 * yenisi baştan başlar. Animasyonu desteklemeyen tarayıcıda sessizce hiçbir şey olmaz. İstenen geçiş olduğu için
 * hareket azaltma ayarına bakılmaz (karar #60); hareket küçük ve tek seferliktir.
 */
const running = new WeakMap<Element, Animation>()

export function pingFavoritesIcon() {
  for (const icon of document.querySelectorAll<SVGElement>('[data-favorites-icon]')) {
    if (typeof icon.animate !== 'function' || icon.getClientRects().length === 0) continue // gizli (ör. telefonda üst menüdeki)
    running.get(icon)?.cancel()
    const red = 'var(--color-favorite)'
    running.set(
      icon,
      icon.animate(
        [
          { transform: 'scale(1)', color: red, fill: red },
          { transform: 'scale(1.32)', color: red, fill: red, offset: 0.3 },
          { transform: 'scale(0.94)', color: red, fill: red, offset: 0.55 },
          { transform: 'scale(1)', color: red, fill: red, offset: 0.8 },
          { transform: 'scale(1)' },
        ],
        { duration: 900, easing: 'ease-out' },
      ),
    )
  }
}
