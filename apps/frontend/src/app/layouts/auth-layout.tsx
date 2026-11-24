import { Link, Outlet, useLocation } from 'react-router'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import './auth-transition.css'

/**
 * Giriş Yap, Kayıt Ol ve Şifremi Unuttum ekranlarının tam ekran iskeleti (üst menü yok).
 * Lacivert zemin, arkada büyük ve bulanık logo; ortada tek kart: solda marka alanı, sağda form.
 * Mobilde kartın sol alanı gizlenir, logo formun üstüne geçer.
 */
export function AuthLayout() {
  // Giriş ↔ Kayıt geçişi: auth-transition.css (form, bulunduğu sayfanın adıyla işaretlenir; yön oradan gelir)
  const { pathname } = useLocation()
  return (
    <div className="relative isolate flex min-h-svh flex-col items-center justify-center overflow-clip bg-[oklch(0.25_0.07_266)] px-4 py-4">
      <Backdrop />

      <div className="auth-card grid w-full max-w-5xl overflow-hidden rounded-2xl border border-white/40 bg-card shadow-2xl shadow-primary/20 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <BrandPanel />
        <main className="px-5 py-6 sm:px-10 lg:py-7">
          {/* İlk açılışta yumuşakça belirir; sayfalar arası geçişte yalnız içteki form değişir */}
          <div className="mx-auto w-full max-w-md animate-in duration-300 ease-out fade-in slide-in-from-bottom-3 motion-reduce:animate-none">
            <MobileBrand />
            <div
              key={pathname}
              className={cn(
                pathname === '/giris' ? 'auth-form-giris' : 'auth-form-diger',
                // View Transitions olmayan tarayıcıda eski belirme efekti
                'not-supports-[view-transition-name:none]:animate-in not-supports-[view-transition-name:none]:duration-300 not-supports-[view-transition-name:none]:fade-in',
              )}
            >
              <Outlet />
            </div>
          </div>
        </main>
      </div>

      <LegalLinks />
    </div>
  )
}

/** Arka plandaki büyük, bulanık logo. Yalnız süs; ekran okuyucu görmez. */
function Backdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center" aria-hidden>
      <img src={BRAND.logo} alt="" className="size-[135vmin] max-w-none object-contain opacity-35 blur-[6px] saturate-150" />
      {/* Kenarlara doğru koyulaşan geçiş: kart öne çıksın */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_20%,oklch(0.2_0.06_266/0.85)_75%)]" />
    </div>
  )
}

function BrandPanel() {
  return (
    <aside className="auth-panel relative hidden overflow-hidden rounded-l-[calc(var(--radius)*1.8-1px)] bg-primary text-primary-foreground lg:flex">
      <div className="pointer-events-none absolute -top-32 -left-32 size-80 rounded-full border border-white/10" aria-hidden />
      <div className="pointer-events-none absolute -right-24 -bottom-40 size-96 rounded-full border border-white/10" aria-hidden />

      <div className="auth-brand relative m-auto flex max-w-xs flex-col items-center px-8 py-10 text-center">
        <img src={BRAND.logo} alt="Logo" className="size-28 rounded-full shadow-xl ring-4 ring-white/15" />
        <h2 className="mt-6 text-2xl font-semibold tracking-tight">{BRAND.organization}</h2>
        <p className="mt-1 text-white/80">{BRAND.product}</p>
        <div className="my-5 h-px w-14 bg-white/25" aria-hidden />
        <p className="text-sm leading-relaxed text-white/70">
          Üyelere özel, yönetici onaylı ve güvenli ilan platformu.
        </p>
      </div>
    </aside>
  )
}

/** Mobilde sol alan gizli: logo ve ad formun üstünde. */
function MobileBrand() {
  return (
    <div className="auth-mobile-brand mb-6 flex items-center gap-3 lg:hidden">
      <img src={BRAND.logo} alt="Logo" className="size-12" />
      <div className="leading-tight">
        <p className="font-semibold">{BRAND.organization}</p>
        <p className="text-sm text-muted-foreground">{BRAND.product}</p>
      </div>
    </div>
  )
}

function LegalLinks() {
  const link = 'text-white/60 hover:text-white'
  return (
    <nav className="auth-legal mt-4 flex justify-center gap-4 text-xs" aria-label="Yasal metinler">
      <Link to="/kullanim-kosullari" className={link}>
        Kullanım Koşulları
      </Link>
      <Link to="/aydinlatma-metni" className={link}>
        Aydınlatma Metni
      </Link>
    </nav>
  )
}
