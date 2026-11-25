import { useEffect, useRef, type HTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import type { LegalDoc, LegalSection } from './legal-content'

/**
 * Yasal metnin bölüm bölüm okunan parçaları (karar #59): bölüm listesi, dar ekrandaki açılır menü ve seçilen bölüm.
 * İki yerde kullanılır: yasal sayfalar (legal-pages.tsx) ve Kayıt Ol penceresi (legal-dialog.tsx).
 */
interface SectionsProps {
  doc: LegalDoc
  current: LegalSection
  /** Verilirse seçim buraya bildirilir (pencere). Verilmezse seçim adreste durur (sayfa). */
  onPick?: (section: LegalSection) => void
}

interface SectionLinkProps extends HTMLAttributes<HTMLElement> {
  section: LegalSection
  onPick?: (section: LegalSection) => void
}

/**
 * Bölüm seçen öğe. Sayfada bağlantı: yalnız adresin `#` kısmı değişir; sayfa yerinde kalır, geri tuşu bölüm bölüm geri
 * gitmez. Pencerede düğme: adres değişmez, yarım kalan kayıt formuna dokunulmaz.
 */
function SectionLink({ section, onPick, onClick, ...props }: SectionLinkProps) {
  if (!onPick) return <Link to={{ hash: section.id }} replace preventScrollReset onClick={onClick} {...props} />
  return (
    <button
      type="button"
      onClick={(event) => {
        onClick?.(event) // açılır menü öğesinin kendi işi (menüyü kapatmak)
        onPick(section)
      }}
      {...props}
    />
  )
}

/** Geniş ekran: bölümler solda */
export function SectionList({ doc, current, onPick }: SectionsProps) {
  return (
    <nav aria-label="Bölümler" className="hidden overflow-y-auto border-r bg-muted/50 p-3 lg:block">
      <ol className="not-short:space-y-1">
        {doc.sections.map((s) => {
          const Icon = s.icon
          const active = s === current
          return (
            <li key={s.id}>
              <SectionLink
                section={s}
                onPick={onPick}
                aria-current={active ? 'location' : undefined}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors outline-none [@media(max-height:38.75em)]:py-1.5 focus-visible:ring-3 focus-visible:ring-ring/50',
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
              </SectionLink>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** Telefon ve tablet: bölümler açılır menüde */
export function SectionMenu({ doc, current, onPick }: SectionsProps) {
  return (
    <div className="lg:hidden">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="lg" className="group h-11 w-full justify-between bg-card px-3.5" aria-label={`Bölüm seç: ${current.title}`}>
            <span className="truncate">{current.title}</span>
            <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground tabular-nums">
              {doc.sections.indexOf(current) + 1} / {doc.sections.length}
              <ChevronDownIcon className="transition-transform group-data-[state=open]:rotate-180" aria-hidden />
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="p-1.5">
          {doc.sections.map((s) => {
            const Icon = s.icon
            return (
              <DropdownMenuItem key={s.id} asChild className="gap-2.5 px-2 py-2.5">
                <SectionLink
                  section={s}
                  onPick={onPick}
                  aria-current={s === current ? 'location' : undefined}
                  className="w-full text-left aria-[current]:font-semibold aria-[current]:text-primary"
                >
                  <Icon className="text-muted-foreground" aria-hidden />
                  {s.title}
                </SectionLink>
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

interface SectionPanelProps extends SectionsProps {
  /** Pencerenin başlığı h2 olduğu için oradaki bölüm başlığı h3'tür */
  headingAs?: 'h2' | 'h3'
  /** Son bölümde "Sonraki"nin yerinde duran öğe */
  end?: ReactNode
}

/**
 * Seçilen bölüm. Yalnız içerik her seçimde yeniden kurulur (key): yandan yumuşakça gelir, kaydırma başa döner.
 * Önceki / Sonraki yerinde kalır: klavyeyle basınca odak kaybolmaz. Yeni bölüm ekran okuyucuya bildirilir.
 */
export function SectionPanel({ doc, current, onPick, headingAs: Heading = 'h2', end }: SectionPanelProps) {
  const { id, title, icon: Icon, text, items, forbidden } = current
  const index = doc.sections.indexOf(current)
  const prev = doc.sections[index - 1]
  const next = doc.sections[index + 1]
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(id)

  // İlk bölümde "Önceki" (pencerede son bölümde "Sonraki") kaybolur: odak onunla kaybolduysa başlığa geçer
  // (sayfa açılışında değil)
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
        src={BRAND.mark}
        alt=""
        aria-hidden
        className="pointer-events-none absolute right-6 -bottom-10 -z-10 hidden size-72 opacity-[0.07] grayscale-[30%] lg:block"
      />
      <div aria-live="polite" className="flex min-h-0 flex-1 flex-col">
        <div
          key={id}
          className="min-h-0 flex-1 animate-in overflow-y-auto p-3.5 duration-300 ease-out fade-in slide-in-from-right-4 sm:not-short:p-7 sm:short:px-6 sm:short:py-3.5"
        >
          <div className="flex items-center gap-3 max-lg:not-lockable:sr-only max-sm:short:sr-only">
            <span
              className={cn(
                'grid size-9 shrink-0 place-items-center rounded-lg sm:not-short:size-11 sm:not-short:rounded-xl',
                forbidden ? 'bg-destructive-soft text-destructive' : 'bg-primary/8 text-primary',
              )}
            >
              <Icon className="size-4.5 sm:size-5.5" aria-hidden />
            </span>
            <Heading
              ref={heading}
              id={`${id}-baslik`}
              tabIndex={-1}
              className="text-lg font-semibold tracking-tight outline-none sm:text-xl"
            >
              {title}
            </Heading>
          </div>
          <div className="mt-3 text-[0.9375rem] leading-6 text-foreground/80 max-lg:not-lockable:mt-0 max-sm:short:mt-0 sm:not-short:mt-5 sm:text-base sm:leading-7.5 sm:[@media(max-height:32.5em)]:text-[0.9375rem] sm:[@media(max-height:32.5em)]:leading-6">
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
            <SectionLink section={prev} onPick={onPick}>
              <ArrowLeftIcon aria-hidden /> Önceki
            </SectionLink>
          </Button>
        ) : (
          <span />
        )}
        {next ? (
          <Button asChild variant="outline">
            <SectionLink section={next} onPick={onPick}>
              Sonraki <ArrowRightIcon aria-hidden />
            </SectionLink>
          </Button>
        ) : (
          end
        )}
      </nav>
    </section>
  )
}
