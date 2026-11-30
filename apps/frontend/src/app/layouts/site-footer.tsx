import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpIcon, HandshakeIcon, ShieldCheckIcon, UsersIcon } from 'lucide-react'
import { useMe } from '@/features/auth/use-me'
import { readFilters, searchPageHref } from '@/features/search/search-params'
import { BrandLogo } from '@/components/brand-logo'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { WIDE } from './wide'
import './site-footer.css'

/**
 * Alt bilgi (karar #76): koyu zemin; solda marka, kısa tanım ve "Başa dön"; dört sütun (Alışveriş,
 * Satış, Hesap, Yasal); altta telif ve iletişim notu; en altta sayfanın altından taşan büyük marka yazısı (yalnız süs, ekran
 * okuyucuya kapalı). Hesap sütunu misafirde Giriş Yap / Kayıt Ol, üyede Profilim. `wide`: ana sayfanın geniş alanıyla aynı hiza.
 */
export function SiteFooter({ wide = false }: { wide?: boolean }) {
  const area = wide ? WIDE : 'mx-auto max-w-7xl px-4 sm:px-6'
  const { data: me } = useMe()
  const [year] = useState(() => new Date().getFullYear())
  const all = readFilters(new URLSearchParams())

  return (
    <footer className="relative overflow-hidden bg-footer text-sm text-white">
      <div className={cn(area, 'grid grid-cols-2 gap-x-8 gap-y-9 pt-14 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]')}>
        <div className="col-span-full lg:col-span-1">
          <BrandLogo tone="inverse" className="h-10" />
          <p className="mt-4 max-w-[22rem] leading-relaxed text-white/65">
            Üyelerin güvenle alışveriş yaptığı, her ilanın moderatör onayından geçtiği alışveriş platformu.
          </p>
          <button
            type="button"
            onClick={backToTop}
            className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[0.85rem] font-semibold ring-1 ring-white/25 transition-shadow outline-none ring-inset hover:ring-white focus-visible:ring-2 focus-visible:ring-cta"
          >
            <ArrowUpIcon className="size-4" aria-hidden />
            Başa dön
          </button>
        </div>

        <FooterColumn title="Alışveriş">
          <FooterLink to="/ilanlar">Tüm ilanlar</FooterLink>
          <FooterLink to={searchPageHref({ ...all, durum: 'NEW' })}>Sıfır ürünler</FooterLink>
          <FooterLink to={searchPageHref({ ...all, durum: 'USED' })}>İkinci el</FooterLink>
        </FooterColumn>
        <FooterColumn title="Satış">
          <FooterLink to="/ilan-ver">İlan Ver</FooterLink>
          <FooterLink to="/ilanlarim">İlanlarım</FooterLink>
        </FooterColumn>
        <FooterColumn title="Hesap">
          {me ? (
            <FooterLink to="/profilim">Profilim</FooterLink>
          ) : (
            <>
              <FooterLink to="/giris">Giriş Yap</FooterLink>
              <FooterLink to="/kayit">Kayıt Ol</FooterLink>
            </>
          )}
        </FooterColumn>
        <FooterColumn title="Yasal">
          <FooterLink to="/kullanim-kosullari">Kullanım Koşulları</FooterLink>
          <FooterLink to="/aydinlatma-metni">Aydınlatma Metni</FooterLink>
        </FooterColumn>
      </div>

      <div className={cn(area, 'mt-12')}>
        <div className="flex flex-wrap justify-between gap-x-6 gap-y-1.5 border-t border-white/10 py-5 text-xs text-white/60">
          <p>
            © {year} {BRAND.name}
          </p>
          <p>{BRAND.support}</p>
        </div>
      </div>

      {/* Sayfanın altından taşan büyük marka yazısı: yalnız süs. Harfin üzerine gelince hafifçe kalkar (site-footer.css) */}
      <p aria-hidden className="footer-word">
        {[...BRAND.name.toLocaleLowerCase('tr')].map((letter, i) => (
          <span key={i}>{letter}</span>
        ))}
      </p>
    </footer>
  )
}

/** Sayfanın başına yumuşakça döner; odak sayfanın başına (içerik alanına) taşınır: klavye kullanan aşağıda kalmaz */
function backToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
  document.getElementById('icerik')?.focus({ preventScroll: true })
}

const FACTS = [
  { icon: UsersIcon, text: 'Doğrulanmış üyeler' },
  { icon: ShieldCheckIcon, text: 'Moderatör onaylı' },
  { icon: HandshakeIcon, text: 'Güvenli alışveriş' },
]

/** İnce alt bilgi: kaydırmasız sayfalarda (yasal metinler) büyük alt bilginin yerine tek satır. */
export function CompactFooter() {
  const [year] = useState(() => new Date().getFullYear())

  return (
    <footer className="border-t border-white/10 bg-footer text-xs text-white">
      <div className="mx-auto flex max-w-7xl flex-col items-center gap-x-6 gap-y-1 px-4 py-2.5 short:py-1.5 sm:px-6 sm:not-short:py-3 xl:flex-row xl:justify-between">
        <BrandLogo tone="inverse" className="hidden h-7 xl:block" />
        <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-white/80 max-[359px]:gap-x-2 max-[359px]:text-[0.6875rem] sm:gap-x-7">
          {FACTS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-2 whitespace-nowrap">
              <Icon className="hidden size-4 text-cta sm:block" aria-hidden />
              {text}
            </li>
          ))}
        </ul>
        <p className="text-center text-white/60 xl:text-right">
          © {year} {BRAND.name}
          <span className="mt-0.5 hidden xl:block">{BRAND.support}</span>
        </p>
      </div>
    </footer>
  )
}

function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId()
  return (
    <div className="min-w-0">
      <p id={id} className="mb-3.5 text-[0.9rem] font-semibold">
        {title}
      </p>
      <ul aria-labelledby={id} className="grid gap-2.5">
        {children}
      </ul>
    </div>
  )
}

function FooterLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <li>
      <Link
        to={to}
        className="rounded-sm break-words text-white/70 transition-colors outline-none hover:text-white hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-cta"
      >
        {children}
      </Link>
    </li>
  )
}
