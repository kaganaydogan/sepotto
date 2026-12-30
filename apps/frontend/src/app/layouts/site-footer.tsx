import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpIcon } from 'lucide-react'
import { useMe } from '@/features/auth/use-me'
import { readFilters, searchPageHref } from '@/features/search/search-params'
import { BrandLogo, BrandWordmark } from '@/components/brand-logo'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { LEGAL_LINKS } from './legal-links'
import { WIDE } from './wide'
import './site-footer.css'

/**
 * Alt bilgi (karar #76): koyu zemin; solda marka, kısa tanım ve "Başa dön"; dört sütun (Alışveriş,
 * Satış, Hesap, Yasal); altta telif ve iletişim notu; en altta sayfanın altından taşan büyük marka yazısı (yalnız süs, ekran
 * okuyucuya kapalı). Hesap sütunu misafirde Giriş Yap / Kayıt Ol, üyede Hesabım. `wide`: ana sayfanın geniş alanıyla aynı hiza.
 * Dar ekranda iki sütun; sütun 7rem'den daralacaksa (tarayıcıda büyük yazı, ör. 320 px'de %200) tek sütuna iner, yana taşmaz.
 */
export function SiteFooter({ wide = false, className }: { wide?: boolean; className?: string }) {
  const area = wide ? WIDE : 'mx-auto max-w-7xl px-4 sm:px-6'
  const { data: me } = useMe()
  const [year] = useState(() => new Date().getFullYear())
  const all = readFilters(new URLSearchParams())

  return (
    <footer className={cn('relative overflow-hidden bg-footer text-sm text-white print:hidden', className)}>
      <div
        className={cn(
          area,
          'grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(7rem,calc((100%_-_2rem)/2))),1fr))] gap-x-8 gap-y-9 pt-14 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]',
        )}
      >
        <div className="col-span-full lg:col-span-1">
          <BrandLogo tone="inverse" className="h-10 max-w-full" />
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
          <FooterLink to="/satislarim">Satışlarım</FooterLink>
        </FooterColumn>
        <FooterColumn title="Hesap">
          {me ? (
            <>
              <FooterLink to="/hesabim">Hesabım</FooterLink>
              <FooterLink to="/siparislerim">Siparişlerim</FooterLink>
            </>
          ) : (
            <>
              <FooterLink to="/giris">Giriş Yap</FooterLink>
              <FooterLink to="/kayit">Kayıt Ol</FooterLink>
            </>
          )}
        </FooterColumn>
        <FooterColumn title="Yasal">
          {LEGAL_LINKS.map(({ path, title }) => (
            <FooterLink key={path} to={path}>
              {title}
            </FooterLink>
          ))}
        </FooterColumn>
      </div>

      <div className={cn(area, 'mt-12')}>
        <div className="flex flex-wrap justify-between gap-x-6 gap-y-1.5 border-t border-white/10 py-5 text-xs text-white/60">
          <p>
            © {year} {BRAND.name}
            <span aria-hidden> · </span>
            <Link
              to="/lisanslar"
              className="rounded-sm outline-none hover:text-white hover:underline focus-visible:ring-2 focus-visible:ring-cta"
            >
              Lisanslar
            </Link>
          </p>
          <p>
            Sorularınız için{' '}
            <a href={`mailto:${BRAND.supportEmail}`} className="font-semibold [overflow-wrap:anywhere] text-white/80 hover:text-white hover:underline">
              {BRAND.supportEmail}
            </a>
          </p>
        </div>
      </div>

      {/* Sayfanın altından taşan büyük marka yazısı: yalnız süs. Harfin üzerine gelince hafifçe kalkar (site-footer.css) */}
      <BrandWordmark className="footer-word" letterClassName="footer-word-letter" />
    </footer>
  )
}

/** Sayfanın başına yumuşakça döner; odak sayfanın başına (içerik alanına) taşınır: klavye kullanan aşağıda kalmaz */
function backToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
  document.getElementById('icerik')?.focus({ preventScroll: true })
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
