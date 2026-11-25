import { Link, useLocation } from 'react-router'
import { ArrowRightIcon, CalendarIcon } from 'lucide-react'
import { BrandBackdrop } from '@/components/brand-backdrop'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LEGAL_DOCS, LEGAL_UPDATED, PRIVACY, TERMS, type LegalDoc } from './legal-content'
import { SectionList, SectionMenu, SectionPanel } from './legal-sections'

/**
 * Kullanım Koşulları ve Aydınlatma Metni (kayıt formu ve alt bilgi). Karar tablosu #15, #59.
 * Sözler legal-content.ts'te. Sayfa kaydırmasız: ortada başlık ve metin seçimi, altında tek kart; solda bölümler
 * (telefonda açılır menü), sağda yalnız seçilen bölüm ve Önceki / Sonraki. Seçim adreste (`#yasakli-ilanlar`).
 * Bölüm parçaları legal-sections.tsx'te (Kayıt Ol penceresiyle ortak).
 * Rotalar `fullBleed` + `compactFooter`: ince alt bilgi, tek ekrana sığar.
 */
function LegalPage({ doc }: { doc: LegalDoc }) {
  const { hash } = useLocation()
  const section = doc.sections.find((s) => `#${s.id}` === hash) ?? doc.sections[0]
  const other = LEGAL_DOCS.find((d) => d !== doc) ?? doc

  return (
    <div className="relative isolate flex min-h-0 flex-1 flex-col overflow-clip bg-brand-deep">
      <BrandBackdrop />
      <article className="mx-auto flex min-h-0 w-full max-w-[min(72rem,var(--container-7xl))] flex-1 flex-col justify-center gap-2.5 px-4 py-2.5 sm:px-6 sm:not-short:gap-5 sm:not-short:py-5">
        <header className="flex shrink-0 flex-col items-center gap-2.5 text-center sm:not-short:gap-4 sm:short:flex-row sm:short:justify-between">
          <div className="sm:short:text-left">
            <h1 className="text-2xl font-bold tracking-tight text-white max-sm:short:sr-only sm:not-short:text-3xl">{doc.title}</h1>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-white/70 max-sm:short:mt-0 sm:text-sm sm:short:justify-start">
              <CalendarIcon className="size-3.5 shrink-0" aria-hidden />
              Son güncelleme: {LEGAL_UPDATED}
            </p>
          </div>
          <nav aria-label="Yasal metin seçimi" className="flex rounded-full bg-white/10 p-1 ring-1 ring-white/15 backdrop-blur-sm">
            {LEGAL_DOCS.map((d) => (
              <Link
                key={d.path}
                to={d.path}
                aria-current={d === doc ? 'page' : undefined}
                className={cn(
                  'rounded-full px-4 py-1.5 text-sm font-medium transition-colors max-[359px]:px-3 max-[359px]:text-[0.8125rem] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-6 sm:py-2',
                  d === doc ? 'bg-white text-primary' : 'text-white/75 hover:text-white',
                )}
              >
                {d.title}
              </Link>
            ))}
          </nav>
        </header>

        <SectionMenu doc={doc} current={section} />
        {/* Boyu sabit: bölüm değişince kart büyüyüp küçülmez */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-2xl bg-card shadow-2xl shadow-black/30 sm:max-h-120 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <SectionList doc={doc} current={section} />
          <SectionPanel
            doc={doc}
            current={section}
            end={
              // Son bölümde aynı düğme öteki metne götürür
              <Button asChild variant="outline">
                <Link to={other.path}>
                  {other.title} <ArrowRightIcon aria-hidden />
                </Link>
              </Button>
            }
          />
        </div>
      </article>
    </div>
  )
}

export function TermsPage() {
  return <LegalPage doc={TERMS} />
}

export function PrivacyNoticePage() {
  return <LegalPage doc={PRIVACY} />
}
