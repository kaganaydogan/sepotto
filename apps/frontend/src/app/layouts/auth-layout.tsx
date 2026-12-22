import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { ArrowLeftIcon } from 'lucide-react'
import { BrandLogo } from '@/components/brand-logo'
import loginLarge from '@/features/auth/images/giris-lg.webp'
import loginSmall from '@/features/auth/images/giris-sm.webp'
import registerLarge from '@/features/auth/images/kayit-lg.webp'
import registerSmall from '@/features/auth/images/kayit-sm.webp'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import './auth-layout.css'
import './auth-transition.css'

/** Açılış hareketi bitince işaret kalkar: sonradan gelen uyarı ve sayfalar baştan oynamasın */
const INTRO_MS = 1400

/**
 * Giriş Yap, Kayıt Ol, şifre ve e-posta bağlantısı ekranlarının tam ekran iskeleti (üst menü yok, karar #98). Geniş ekranda solda
 * boydan boya fotoğraf, sağda form; dar ekranda fotoğraf üstte alçak bir şerit olur. Ölçüler ve açılış hareketi: auth-layout.css.
 */
export function AuthLayout() {
  // Giriş ↔ Kayıt geçişi: auth-transition.css (form, bulunduğu sayfanın adıyla işaretlenir; yön oradan gelir)
  const { pathname } = useLocation()
  const [intro, setIntro] = useState(true)
  // Açılış sürerken başka sayfaya geçilirse yeni form yalnız yana kayar, bir de yükselmez
  const [firstPath] = useState(pathname)
  useEffect(() => {
    const timer = setTimeout(() => setIntro(false), INTRO_MS)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div className="auth-page grid min-h-svh bg-background" data-intro={intro || undefined}>
      <PhotoPanel register={pathname === '/kayit'} />

      <div className="flex min-w-0 flex-col px-5 pb-2 sm:px-8 lg:px-12 lg:pt-4 lg:pb-3">
        <BackToSite className="hidden self-end text-muted-foreground hover:text-foreground lg:inline-flex" />
        <main className="auth-main flex flex-1 lg:items-center">
          <div
            key={pathname}
            data-intro={(intro && pathname === firstPath) || undefined}
            className={cn(
              'mx-auto w-full max-w-[26.25rem]',
              pathname === '/giris' ? 'auth-form-giris' : 'auth-form-diger',
              // View Transitions olmayan tarayıcıda yumuşak belirme
              'not-supports-[view-transition-name:none]:animate-in not-supports-[view-transition-name:none]:duration-300 not-supports-[view-transition-name:none]:fade-in',
            )}
          >
            <Outlet />
          </div>
        </main>
        <LegalLinks />
      </div>
    </div>
  )
}

/** Fotoğraf alanı. Kayıt fotoğrafı ötekinin üstüne yumuşakça gelir; görünmeyen fotoğraf ancak görünen indikten sonra istenir. */
function PhotoPanel({ register }: { register: boolean }) {
  const [ready, setReady] = useState(false)
  const onLoad = () => setReady(true)
  return (
    <header className="auth-photo relative isolate overflow-hidden bg-brand-green text-white">
      {(!register || ready) && <Photo large={loginLarge} small={loginSmall} shown onLoad={onLoad} />}
      {(register || ready) && <Photo large={registerLarge} small={registerSmall} shown={register} register onLoad={onLoad} />}
      <div className={cn('auth-photo-shade absolute inset-0', register && 'auth-photo-shade-soft')} aria-hidden />

      <div className="relative flex h-full flex-col justify-between">
        <div className="flex items-center justify-between gap-4">
          <Link
            to="/"
            aria-label={`${BRAND.name} – Ana Sayfa`}
            className="rounded-md outline-offset-8 focus-visible:outline-2 focus-visible:outline-white"
          >
            <BrandLogo tone="inverse" animate className="h-8 lg:h-12" />
          </Link>
          <BackToSite className="-my-1.5 text-white/90 hover:text-white focus-visible:outline-white lg:hidden" />
        </div>
        <div>
          <p className="auth-slogan font-semibold">
            {BRAND.slogan.split(' ').map((word, i) => (
              // Kelimeler arasındaki boşluk metinde kalır: ekran okuyucu ve kopyalama cümleyi bütün görür
              <span key={i}>
                {i > 0 && ' '}
                <span className="auth-word">
                  <span style={{ animationDelay: `${200 + i * 70}ms` }}>{word}</span>
                </span>
              </span>
            ))}
          </p>
          <p className="auth-caption mt-4 hidden text-white/90 lg:block">Doğrulanmış üyeler, moderatör onaylı ilanlar.</p>
        </div>
      </div>
    </header>
  )
}

interface PhotoProps {
  large: string
  small: string
  shown: boolean
  register?: boolean
  onLoad: () => void
}

function Photo({ large, small, shown, register, onLoad }: PhotoProps) {
  const [loaded, setLoaded] = useState(false)
  return (
    // Yalnız süs: açılışta kutusundan taşarak yerine oturur
    <picture aria-hidden="true">
      <source media="(min-width: 64rem)" srcSet={large} />
      <img
        src={small}
        alt=""
        onLoad={() => {
          setLoaded(true)
          onLoad()
        }}
        className={cn(
          'auth-photo-img absolute inset-0 size-full object-cover',
          register && 'auth-photo-top',
          !(loaded && shown) && 'opacity-0',
        )}
      />
    </picture>
  )
}

function BackToSite({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      className={cn(
        'group inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm transition-colors focus-visible:outline-2 focus-visible:outline-primary',
        className,
      )}
    >
      <ArrowLeftIcon className="size-4 transition-transform duration-300 ease-out group-hover:-translate-x-0.5" aria-hidden />
      Siteye dön
    </Link>
  )
}

function LegalLinks() {
  const link =
    'inline-flex min-h-11 items-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary'
  return (
    <nav className="flex flex-wrap justify-center gap-x-6 text-sm" aria-label="Yasal metinler">
      <Link to="/kullanim-kosullari" className={link}>
        Kullanım Koşulları
      </Link>
      <Link to="/aydinlatma-metni" className={link}>
        Aydınlatma Metni
      </Link>
    </nav>
  )
}
