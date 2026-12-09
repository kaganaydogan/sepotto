/**
 * Sepete ekleme onaylanınca ürün fotoğrafı üst menüdeki sepete kavisle uçar, rozet yaylanır (karar #83).
 * Yalnız konum ve saydamlık (ekran kartı çizer), sayfa düzeni oynamaz; animasyon bitince kopya kalkar. Kaynak ya da hedef yoksa
 * (fotoğrafsız ilan, gizli simge) hemen biter. İstenen geçiş: hareket azaltma ayarına bakmaz (karar #60).
 */
const target = () => [...document.querySelectorAll<HTMLElement>('[data-cart-icon]')].find((e) => e.getClientRects().length > 0)

export function flyToCart(source: HTMLElement | null | undefined): Promise<void> {
  const to = target()
  const img = source instanceof HTMLImageElement ? source : source?.querySelector('img')
  if (!img || !to || typeof img.animate !== 'function' || !img.complete) return Promise.resolve()
  const a = img.getBoundingClientRect()
  const b = to.getBoundingClientRect()
  if (!a.width || !a.height) return Promise.resolve()
  const size = Math.min(a.width, a.height, 160)
  const ghost = document.createElement('img')
  ghost.src = img.currentSrc || img.src
  ghost.alt = ''
  ghost.setAttribute('aria-hidden', 'true')
  Object.assign(ghost.style, {
    position: 'fixed',
    zIndex: '60',
    left: `${a.left + (a.width - size) / 2}px`,
    top: `${a.top + (a.height - size) / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    objectFit: 'cover',
    borderRadius: '8px',
    pointerEvents: 'none',
    boxShadow: '0 12px 24px -10px rgba(0,0,0,.35)',
  })
  document.body.append(ghost)
  const dx = b.left + b.width / 2 - (a.left + a.width / 2)
  const dy = b.top + b.height / 2 - (a.top + a.height / 2)
  const s = 22 / size
  return ghost
    .animate(
      [
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: `translate(${dx * 0.45}px,${dy * 0.45 - 60}px) scale(${(1 + s) / 2.4})`, opacity: 0.95, offset: 0.5 },
        { transform: `translate(${dx}px,${dy}px) scale(${s})`, opacity: 0.35 },
      ],
      { duration: 620, easing: 'cubic-bezier(.5,0,.2,1)' },
    )
    .finished.then(
      () => ghost.remove(),
      () => ghost.remove(),
    )
}

/** Rozet bir kez yaylanır (sayı değişince) */
export function bumpCartBadge() {
  target()
    ?.querySelector('[data-cart-badge]')
    ?.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.45)', offset: 0.35 },
        { transform: 'scale(.92)', offset: 0.7 },
        { transform: 'scale(1)' },
      ],
      { duration: 520, easing: 'cubic-bezier(.34,1.45,.64,1)' },
    )
}
