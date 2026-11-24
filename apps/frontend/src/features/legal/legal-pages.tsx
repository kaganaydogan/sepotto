import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { ArrowLeftIcon, ArrowRightIcon, CalendarIcon, ChevronDownIcon, XIcon } from 'lucide-react'
import { BrandBackdrop } from '@/components/brand-backdrop'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { LEGAL_DOCS, LEGAL_UPDATED, PRIVACY, TERMS, type LegalDoc, type LegalSection } from './legal-content'

/**
 * Kullanım Koşulları ve Aydınlatma Metni (kayıt formu ve alt bilgi). Karar tablosu #15, #59.
 * Sözler legal-content.ts'te. Sayfa kaydırmasız: ortada başlık ve metin seçimi, altında tek kart; solda bölümler
 * (telefonda açılır menü), sağda yalnız seçilen bölüm ve Önceki / Sonraki. Seçim adreste (`#yasakli-ilanlar`).
 * Rotalar `fullBleed` + `compactFooter`: ince alt bilgi, tek ekrana sığar.
 */
function LegalPage({ doc }: { doc: LegalDoc }) {
  const { hash } = useLocation()
  const index = Math.max(
    0,
    doc.sections.findIndex((s) => `#${s.id}` === hash),
  )
  const section = doc.sections[index]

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

        <SectionMenu doc={doc} current={section} index={index} />
        {/* Boyu sabit: bölüm değişince kart büyüyüp küçülmez */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-2xl bg-card shadow-2xl shadow-black/30 sm:max-h-120 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <SectionList doc={doc} current={section} />
          <SectionPanel doc={doc} section={section} index={index} />
        </div>
      </article>
    </div>
  )
}

/** Bölüm bağlantısı: yalnız adresin `#` kısmı değişir; sayfa yerinde kalır, geri tuşu bölüm bölüm geri gitmez. */
const sectionLink = (s: LegalSection) => ({ to: { hash: s.id }, replace: true, preventScrollReset: true })

/** Geniş ekran: bölümler solda */
function SectionList({ doc, current }: { doc: LegalDoc; current: LegalSection }) {
  return (
    <nav aria-label="Bölümler" className="hidden overflow-y-auto border-r bg-muted/50 p-3 lg:block">
      <ol className="not-short:space-y-1">
        {doc.sections.map((s) => {
          const Icon = s.icon
          const active = s === current
          return (
            <li key={s.id}>
              <Link
                {...sectionLink(s)}
                aria-current={active ? 'location' : undefined}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors outline-none [@media(max-height:38.75em)]:py-1.5 focus-visible:ring-3 focus-visible:ring-ring/50',
                  active
                    ? 'bg-card font-semibold text-primary shadow-xs ring-1 ring-border'
                    : 'text-muted-foreground hover:bg-card/70 hover:text-foreground',
                )}
              >
                <Icon
                  className={cn('size-4 shrink-0', active && (s.forbidden ? 'text-destructive' : 'text-primary'))}
                  aria-hidden
                />
                {s.title}
              </Link>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** Telefon ve tablet: bölümler açılır menüde */
function SectionMenu({ doc, current, index }: { doc: LegalDoc; current: LegalSection; index: number }) {
  return (
    <div className="lg:hidden">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="lg" className="group h-11 w-full justify-between bg-card px-3.5" aria-label={`Bölüm seç: ${current.title}`}>
            <span className="truncate">{current.title}</span>
            <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground tabular-nums">
              {index + 1} / {doc.sections.length}
              <ChevronDownIcon className="transition-transform group-data-[state=open]:rotate-180" aria-hidden />
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="p-1.5">
          {doc.sections.map((s) => {
            const Icon = s.icon
            return (
              <DropdownMenuItem key={s.id} asChild className="gap-2.5 px-2 py-2.5">
                <Link {...sectionLink(s)} aria-current={s === current ? 'location' : undefined} className="aria-[current]:font-semibold aria-[current]:text-primary">
                  <Icon className="text-muted-foreground" aria-hidden />
                  {s.title}
                </Link>
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * Seçilen bölüm. Yalnız içerik her seçimde yeniden kurulur (key): yandan yumuşakça gelir, kaydırma başa döner.
 * Önceki / Sonraki yerinde kalır: klavyeyle basınca odak kaybolmaz. Yeni bölüm ekran okuyucuya bildirilir.
 */
function SectionPanel({ doc, section, index }: { doc: LegalDoc; section: LegalSection; index: number }) {
  const { id, title, icon: Icon, text, items, forbidden } = section
  const prev = doc.sections[index - 1]
  const next = doc.sections[index + 1]
  const other = LEGAL_DOCS.find((d) => d !== doc) ?? doc
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(id)

  // İlk bölüme dönünce "Önceki" kaybolur: odak onunla birlikte kaybolduysa başlığa geçer (sayfa açılışında değil)
  useEffect(() => {
    if (shown.current === id) return
    shown.current = id
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true })
  }, [id])

  return (
    <section
      aria-labelledby={`${id}-baslik`}
      className="relative isolate flex min-h-0 min-w-0 flex-col overflow-hidden"
    >
      {/* Silik logo filigranı: kısa bölümlerde kart boş durmasın */}
      <img
        src={BRAND.logo}
        alt=""
        aria-hidden
        className="pointer-events-none absolute right-6 -bottom-10 -z-10 hidden size-72 opacity-[0.07] grayscale-[30%] lg:block"
      />
      <div aria-live="polite" className="flex min-h-0 flex-1 flex-col">
        <div
          key={id}
          className="min-h-0 flex-1 animate-in overflow-y-auto p-3.5 duration-300 ease-out fade-in slide-in-from-right-4 sm:not-short:p-7 sm:short:px-6 sm:short:py-3.5"
        >
          <div className="flex items-center gap-3 max-sm:short:sr-only">
            <span
              className={cn(
                'grid size-9 shrink-0 place-items-center rounded-lg sm:not-short:size-11 sm:not-short:rounded-xl',
                forbidden ? 'bg-destructive-soft text-destructive' : 'bg-primary/8 text-primary',
              )}
            >
              <Icon className="size-4.5 sm:size-5.5" aria-hidden />
            </span>
            <h2
              ref={heading}
              id={`${id}-baslik`}
              tabIndex={-1}
              className="text-lg font-semibold tracking-tight outline-none sm:text-xl"
            >
              {title}
            </h2>
          </div>
          <div className="mt-3 text-[0.9375rem] leading-6 text-foreground/80 max-sm:short:mt-0 sm:not-short:mt-5 sm:text-base sm:leading-7.5 sm:[@media(max-height:32.5em)]:text-[0.9375rem] sm:[@media(max-height:32.5em)]:leading-6">
            {text && <p className="max-w-3xl">{text}</p>}
            {items &&
              (forbidden ? (
                <ul className="grid grid-cols-1 gap-1 text-sm leading-5 sm:grid-cols-2 sm:not-short:gap-2.5 sm:text-[0.9375rem]">
                  {items.map((item) => (
                    <li
                      key={item}
                      className="flex gap-2.5 rounded-lg bg-destructive-soft px-3 py-1.5 text-foreground sm:px-4 [@media(max-height:32.5em)]:py-0.5 sm:not-short:py-3 sm:last:odd:col-span-2"
                    >
                      <XIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                      {item}
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="max-w-3xl space-y-2.5 [@media(max-height:32.5em)]:space-y-1">
                  {items.map((item) => (
                    <li key={item} className="flex gap-3">
                      <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-cta sm:mt-3" aria-hidden />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ))}
          </div>
        </div>
      </div>

      <nav aria-label="Bölümler arası" className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-2.5 short:py-1.5 sm:px-6 sm:not-short:py-3">
        {prev ? (
          <Button asChild variant="ghost">
            <Link {...sectionLink(prev)}>
              <ArrowLeftIcon aria-hidden /> Önceki
            </Link>
          </Button>
        ) : (
          <span />
        )}
        {/* Son bölümde aynı düğme öteki metne götürür */}
        <Button asChild variant="outline">
          <Link {...(next ? sectionLink(next) : { to: other.path })}>
            {next ? 'Sonraki' : other.title} <ArrowRightIcon aria-hidden />
          </Link>
        </Button>
      </nav>
    </section>
  )
}

/** Metnin son güncellenme tarihi (Kayıt Ol penceresinin altında). */
export function LegalUpdatedNote() {
  return <p className="border-t pt-4 text-xs text-muted-foreground">Son güncelleme: {LEGAL_UPDATED}</p>
}

/** Kayıt Ol penceresindeki sade görünüm: bütün bölümler alt alta. */
function DialogText({ doc }: { doc: LegalDoc }) {
  return doc.sections.map((s) =>
    // Giriş yazısı pencerede başlıksız durur
    s.intro ? (
      <p key={s.id}>{s.text}</p>
    ) : (
      <section key={s.id} className="space-y-2">
        <h2 className="text-base font-semibold">{s.title}</h2>
        {s.text && <p>{s.text}</p>}
        {s.items && (
          <ul className="list-disc space-y-1 pl-5">
            {s.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </section>
    ),
  )
}

/** Kullanım Koşulları metni (Kayıt Ol penceresi). */
export function TermsContent() {
  return <DialogText doc={TERMS} />
}

/** Aydınlatma Metni (Kayıt Ol penceresi). */
export function PrivacyNoticeContent() {
  return <DialogText doc={PRIVACY} />
}

export function TermsPage() {
  return <LegalPage doc={TERMS} />
}

export function PrivacyNoticePage() {
  return <LegalPage doc={PRIVACY} />
}
