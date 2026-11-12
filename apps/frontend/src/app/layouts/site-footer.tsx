import { useState } from 'react'
import { Link } from 'react-router'
import { ShieldCheckIcon } from 'lucide-react'
import { useMe } from '@/features/auth/use-me'
import { BrandLogo } from '@/components/brand-logo'
import { BRAND } from '@/lib/brand'

/** Alt bilgi: site, sayfa bağlantıları, yasal metinler, iletişim. */
export function SiteFooter() {
  const { data: me } = useMe()
  const [year] = useState(() => new Date().getFullYear())
  const linkClass = 'text-white/65 transition-colors hover:text-white hover:underline'

  return (
    <footer className="bg-brand-deep text-sm text-white">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-[2fr_1fr_1fr_1.4fr]">
        <div className="space-y-3">
          <BrandLogo tone="inverse" />
          <p className="max-w-sm leading-relaxed text-white/65">
            {BRAND.organization} üyelerinin kendi aralarında güvenle alışveriş yaptığı, her ilanın moderatör
            onayından geçtiği ilan platformu.
          </p>
        </div>

        <FooterColumn title="Platform">
          {me ? (
            <>
              <Link to="/ilanlar" className={linkClass}>
                İlan Ara
              </Link>
              <Link to="/ilan-ver" className={linkClass}>
                İlan Ver
              </Link>
              <Link to="/ilanlarim" className={linkClass}>
                İlanlarım
              </Link>
            </>
          ) : (
            <>
              <Link to="/giris" className={linkClass}>
                Giriş Yap
              </Link>
              <Link to="/kayit" className={linkClass}>
                Kayıt Ol
              </Link>
            </>
          )}
        </FooterColumn>

        <FooterColumn title="Yasal">
          <Link to="/kullanim-kosullari" className={linkClass}>
            Kullanım Koşulları
          </Link>
          <Link to="/aydinlatma-metni" className={linkClass}>
            Aydınlatma Metni
          </Link>
        </FooterColumn>

        <FooterColumn title="Yardım">
          <p className="leading-relaxed text-white/65">
            Hesap ve teknik sorunlar için site yönetimine başvurabilirsiniz.
          </p>
        </FooterColumn>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-white/50 sm:px-6">
          <span>
            © {year} {BRAND.organization}. Yalnız üyelerin kullanımı içindir.
          </span>
          <span className="flex items-center gap-1.5">
            <ShieldCheckIcon className="size-3.5" aria-hidden />
            Ticari faaliyet amacıyla kullanılamaz
          </span>
        </div>
      </div>
    </footer>
  )
}

function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold tracking-wider text-white/45 uppercase">{title}</p>
      <div className="flex flex-col items-start gap-2">{children}</div>
    </div>
  )
}
