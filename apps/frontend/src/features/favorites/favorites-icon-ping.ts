/**
 * Favoriye ekleme sunucuda onaylanınca üst menüdeki (telefonda alt çubuktaki) Favorilerim kalbi bir kez dolu kırmızı olup hafifçe
 * büyür, sonra kırmızı yumuşakça soluklaşarak normal hâline döner (~1,4 sn): "eklendi, burada duruyor". Adedi kalbin
 * üstündeki rozet gösterir (karar #85; `site-header.tsx` › FavoritesLink).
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
    // Dolgu rengi kademeli geçemez (bir anda kaybolur, "bozuldu" hissi verir): dolgu baştan sona kırmızı kalır, görünürlüğü
    // (`fill-opacity`) ve çizgi rengi sonda yumuşakça normale döner; kalp "yerine yerleşir"
    running.set(
      icon,
      icon.animate(
        [
          { transform: 'scale(1)', color: red, fill: red, fillOpacity: 1, easing: 'ease-out' },
          { transform: 'scale(1.3)', color: red, fill: red, fillOpacity: 1, offset: 0.18, easing: 'ease-in-out' },
          { transform: 'scale(0.95)', color: red, fill: red, fillOpacity: 1, offset: 0.32, easing: 'ease-out' },
          { transform: 'scale(1)', color: red, fill: red, fillOpacity: 1, offset: 0.45, easing: 'ease-in-out' },
          { transform: 'scale(1)', color: red, fill: red, fillOpacity: 1, offset: 0.6, easing: 'ease-in-out' },
          { transform: 'scale(1)', fill: red, fillOpacity: 0 },
        ],
        { duration: 1400 },
      ),
    )
  }
}
