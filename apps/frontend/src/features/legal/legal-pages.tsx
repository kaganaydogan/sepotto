import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useMatches } from 'react-router'
import { ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, MailIcon, PrinterIcon } from 'lucide-react'
import { LEGAL_VERSION } from '@sepotto/shared'
import { useMenuBand } from '@/app/layouts/menu-band'
import { useSiteHeader } from '@/features/search/search-motion'
import { Button } from '@/components/ui/button'
import { BRAND } from '@/lib/brand'
import { useDocumentTitle } from '@/lib/document-title'
import { cn } from '@/lib/utils'
import { LegalArticle } from './legal-article'
import { LEGAL_DOCS, LEGAL_UPDATED, type LegalDoc } from './legal-content'
import './legal.css'

/**
 * Yasal sayfalar (karar #77; #59'daki kaydırmasız kartın yerine): Kullanım Koşulları, Aydınlatma Metni, Çerez Politikası,
 * Satış ve İade Koşulları. Büyük e-ticaret sitelerinin yasal sayfaları gibi tam metin, baştan sona okunur ve yazdırılır:
 * - üstte vitrin bandı (konum, başlık, tek satır özet, son güncelleme, Yazdır),
 * - solda belge listesi (telefonda yana kayan sekmeler), ortada metin, en sağda "Bu sayfada" (okunan bölüm işaretlenir;
 *   dar ekranda metnin üstünde açılır liste), sonda önceki / sonraki belge.
 * Bölüm adresi paylaşılabilir (`/kullanim-kosullari#yasakli-urunler`). Rota `fullBleed` + `plain`: beyaz zemin, bant kenardan kenara.
 */
export function LegalDocPage() {
  const path = useMatches()
    .map((m) => (m.handle as { legalPath?: string } | undefined)?.legalPath)
    .find(Boolean)
  const doc = LEGAL_DOCS.find((d) => d.path === path) ?? LEGAL_DOCS[0]
  useDocumentTitle(doc.title)
  // Belge değişince her şey baştan kurulur: "Bu sayfada" işareti ilk bölümden, paylaşılan bölüm adresi yeniden uygulanır
  return <LegalDocument key={doc.path} doc={doc} />
}

function LegalDocument({ doc }: { doc: LegalDoc }) {
  const index = LEGAL_DOCS.indexOf(doc)
  const header = useSiteHeader()
  // Yapışan sütunlar üst menünün altında durur (1,5rem pay; rem: büyük yazıda pay da büyür); menü gizlenince yukarı çıkar
  const stickyTop = `calc(${header.hidden ? 0 : header.height}px + 1.5rem)`
  useScrollToHash()

  return (
    <>
      <Band doc={doc} />
      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-x-12 px-4 pt-6 pb-16 sm:px-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:pt-10 xl:grid-cols-[15rem_minmax(0,1fr)_13.5rem]">
        <DocNav current={doc} top={stickyTop} />
        <article aria-labelledby="belge-baslik" className="min-w-0 max-w-[46rem]">
          <TocMenu doc={doc} />
          <LegalArticle doc={doc} />
          <PrevNext prev={LEGAL_DOCS[index - 1]} next={LEGAL_DOCS[index + 1]} />
        </article>
        <Toc doc={doc} top={stickyTop} />
      </div>
    </>
  )
}

function Band({ doc }: { doc: LegalDoc }) {
  const ref = useRef<HTMLElement>(null)
  useMenuBand(ref)
  return (
    <section ref={ref} aria-label="Belge başlığı" className="legal-band">
      <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-10">
        <nav aria-label="Konum" className="text-[0.8125rem] text-muted-foreground print:hidden">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li>
              <Link to="/" className="hover:text-foreground hover:underline">
                Ana sayfa
              </Link>
            </li>
            <li aria-hidden>›</li>
            <li>Yasal bilgiler</li>
            <li aria-hidden>›</li>
            <li aria-current="page" className="text-foreground">
              {doc.title}
            </li>
          </ol>
        </nav>
        <h1
          id="belge-baslik"
          className="mt-3 text-[2rem] leading-[1.1] font-bold tracking-[-0.03em] break-words text-foreground sm:text-[2.5rem]"
        >
          {doc.title}
        </h1>
        <p className="mt-2 max-w-2xl text-base text-muted-foreground">{doc.summary}</p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.8125rem] text-muted-foreground">
          <p>
            Son güncelleme:{' '}
            <time dateTime={LEGAL_VERSION} className="font-semibold text-foreground">
              {LEGAL_UPDATED}
            </time>
          </p>
          <Button type="button" variant="outline" size="sm" className="bg-card print:hidden" onClick={() => window.print()}>
            <PrinterIcon aria-hidden />
            Yazdır
          </Button>
        </div>
      </div>
    </section>
  )
}

/** Belgeler: geniş ekranda solda yapışan liste (kısa açıklamalı) ve destek kutusu; dar ekranda yana kayan sekmeler */
function DocNav({ current, top }: { current: LegalDoc; top: string }) {
  return (
    <aside className="min-w-0 print:hidden">
      <div style={{ top }} className="transition-[top] duration-300 lg:sticky">
        <nav aria-labelledby="yasal-belgeler">
          {/* Dar ekranda görünmez ama listenin adı olarak okunur */}
          <h2 id="yasal-belgeler" className="mb-3 hidden text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase lg:block">
            Yasal bilgiler
          </h2>
          <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:mx-0 lg:block lg:space-y-0.5 lg:overflow-visible lg:px-0 lg:pb-0">
            {LEGAL_DOCS.map((d) => {
              const active = d === current
              return (
                <li key={d.path} className="shrink-0">
                  <Link
                    to={d.path}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'block rounded-full px-4 py-2 text-sm font-medium whitespace-nowrap ring-1 transition-colors outline-none ring-inset focus-visible:ring-3 focus-visible:ring-ring/50',
                      'lg:rounded-md lg:px-3 lg:py-2.5 lg:whitespace-normal lg:ring-0',
                      active
                        ? 'bg-primary text-primary-foreground ring-primary lg:bg-accent lg:text-accent-foreground lg:shadow-[inset_3px_0_0_var(--primary)]'
                        : 'text-foreground ring-border hover:bg-muted',
                    )}
                  >
                    <span className="lg:block lg:font-semibold">{d.title}</span>{' '}
                    <span
                      className={cn(
                        'mt-0.5 hidden text-[0.8125rem] leading-snug font-normal lg:block',
                        active ? 'text-accent-foreground/80' : 'text-muted-foreground',
                      )}
                    >
                      {d.summary}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
        <div className="mt-6 hidden rounded-md border p-4 text-[0.8125rem] leading-relaxed text-muted-foreground lg:block">
          <p className="mb-1 flex items-center gap-2 text-sm font-semibold text-foreground">
            <MailIcon className="size-4 text-primary" aria-hidden />
            Sorunuz mu var?
          </p>
          Bu metinlerle ilgili her soru için
          <a
            href={`mailto:${BRAND.supportEmail}`}
            className="mt-0.5 block font-semibold [overflow-wrap:anywhere] text-primary hover:underline"
          >
            {BRAND.supportEmail}
          </a>
        </div>
      </div>
    </aside>
  )
}

/** Geniş ekranda sağda yapışan içindekiler; okunan bölüm işaretlenir */
function Toc({ doc, top }: { doc: LegalDoc; top: string }) {
  const active = useActiveSection(doc)
  return (
    <nav
      aria-labelledby="bu-sayfada"
      style={{ top }}
      className="sticky hidden max-h-[calc(100svh-8rem)] self-start overflow-y-auto transition-[top] duration-300 xl:block print:hidden"
    >
      <h2 id="bu-sayfada" className="mb-3 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
        Bu sayfada
      </h2>
      <ol className="border-l">
        {doc.sections.map((s) => (
          <li key={s.id}>
            <SectionLink
              id={s.id}
              aria-current={s.id === active ? 'location' : undefined}
              className="-ml-px block border-l-2 border-transparent py-1.5 pl-3.5 text-[0.8125rem] leading-snug text-muted-foreground transition-colors hover:text-foreground aria-[current]:border-primary aria-[current]:font-semibold aria-[current]:text-primary"
            >
              {s.title}
            </SectionLink>
          </li>
        ))}
      </ol>
    </nav>
  )
}

/** Dar ekranda içindekiler metnin üstünde, açılır liste */
function TocMenu({ doc }: { doc: LegalDoc }) {
  return (
    <details className="group mb-6 rounded-md border xl:hidden print:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        Bu sayfada
        <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
          {doc.sections.length} bölüm
          <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </span>
      </summary>
      <ol className="list-decimal border-t py-2 pr-4 pl-9 text-sm leading-relaxed marker:text-muted-foreground">
        {doc.sections.map((s) => (
          <li key={s.id}>
            <SectionLink id={s.id} className="block py-1.5 text-muted-foreground hover:text-foreground hover:underline">
              {s.title}
            </SectionLink>
          </li>
        ))}
      </ol>
    </details>
  )
}

/**
 * Bölüme götüren bağlantı. Adres `#bölüm` olur (paylaşılabilir); geçmişe eklenmez (`replace`): geri tuşu bölüm bölüm değil,
 * önceki sayfaya döner. Kaydırmayı ScrollRestoration yapar (bölümdeki `scroll-mt` üst menünün payını bırakır).
 */
function SectionLink({ id, ...props }: { id: string } & Omit<React.ComponentProps<typeof Link>, 'to'>) {
  return <Link to={{ hash: id }} replace {...props} />
}

function PrevNext({ prev, next }: { prev?: LegalDoc; next?: LegalDoc }) {
  const card =
    'group flex flex-1 flex-col rounded-md border px-4 py-3.5 transition-colors outline-none hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50'
  return (
    <nav aria-label="Diğer belgeler" className="mt-12 flex flex-col gap-3 border-t pt-6 sm:flex-row print:hidden">
      {prev ? (
        <Link to={prev.path} className={card}>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ArrowLeftIcon className="size-3.5" aria-hidden /> Önceki
          </span>
          <span className="mt-0.5 font-semibold">{prev.title}</span>
        </Link>
      ) : (
        <span className="hidden flex-1 sm:block" />
      )}
      {next ? (
        <Link to={next.path} className={cn(card, 'sm:items-end sm:text-right')}>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Sonraki <ArrowRightIcon className="size-3.5" aria-hidden />
          </span>
          <span className="mt-0.5 font-semibold">{next.title}</span>
        </Link>
      ) : (
        <span className="hidden flex-1 sm:block" />
      )}
    </nav>
  )
}

/**
 * Okunan bölüm: başlığı ekranın üst üçte birindeki çizgiyi geçmiş son bölüm; hiçbiri geçmediyse (sayfanın başı) ilk bölüm, sayfa
 * en alttaysa son bölüm (kısa son bölüm çizgiye hiç ulaşamaz). Kaydırmada kare başına en çok bir ölçüm (requestAnimationFrame).
 */
function useActiveSection(doc: LegalDoc) {
  const [active, setActive] = useState(doc.sections[0].id)
  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const line = window.innerHeight / 3
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      let current = doc.sections[0].id
      for (const s of doc.sections) {
        const el = document.getElementById(s.id)
        if (el && el.getBoundingClientRect().top <= line) current = s.id
      }
      setActive(atEnd && window.scrollY > 0 ? doc.sections.at(-1)!.id : current)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [doc])
  return active
}

/** Paylaşılan bölüm adresiyle açılınca o bölüme gider (sayfa tembel yüklenir: ScrollRestoration çalıştığında bölüm henüz yok) */
function useScrollToHash() {
  const { hash, pathname } = useLocation()
  const first = useRef(true)
  useEffect(() => {
    if (!first.current) return
    first.current = false
    // Bölüm kimlikleri ASCII: çözmeye gerek yok (bozuk bir "%" dizisi decodeURIComponent'i hataya düşürürdü)
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash, pathname])
}
