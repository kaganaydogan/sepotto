import { Fragment } from 'react'
import { Link } from 'react-router'
import { CheckIcon, XIcon } from 'lucide-react'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import type { LegalDoc, LegalSection, TermItem } from './legal-content'

/**
 * Yasal metnin gövdesi (karar #77): "Kısaca" kutusu ve numaralı bölümler. Sayfa (legal-pages.tsx) ve Kayıt Ol penceresi
 * (legal-dialog.tsx) aynı parçayı kullanır; metin legal-content.ts'te.
 */
interface LegalArticleProps {
  doc: LegalDoc
  /** Sayfada bölüm başlığı h2; pencerenin başlığı h2 olduğu için orada h3 */
  headingAs?: 'h2' | 'h3'
  /** Pencerede bağlantılar yeni sekmede açılır: yarım kalan kayıt formu kaybolmasın */
  newTab?: boolean
}

export function LegalArticle({ doc, headingAs = 'h2', newTab = false }: LegalArticleProps) {
  return (
    <div className="text-[0.9375rem] leading-7 text-foreground/85 sm:text-base sm:leading-[1.8]">
      <Highlights doc={doc} headingAs={headingAs} />
      {doc.sections.map((section, i) => (
        <Section key={section.id} section={section} no={i + 1} headingAs={headingAs} newTab={newTab} />
      ))}
    </div>
  )
}

function Highlights({ doc, headingAs: Heading }: { doc: LegalDoc; headingAs: 'h2' | 'h3' }) {
  return (
    <section aria-labelledby="kisaca" className="mb-10 rounded-md border bg-muted/60 px-5 py-5 sm:px-6">
      <Heading id="kisaca" className="text-[0.9375rem] font-bold text-foreground">
        Kısaca
      </Heading>
      <ul className="mt-3 space-y-2">
        {doc.highlights.map((text) => (
          <li key={text} className="flex gap-3 text-[0.9375rem] leading-6 text-foreground">
            <span
              className="mt-[0.2rem] grid size-4 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"
              aria-hidden
            >
              <CheckIcon className="size-2.5" strokeWidth={3.5} />
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[0.8125rem] leading-5 text-muted-foreground">
        Bağlayıcı olan aşağıdaki tam metindir.
      </p>
    </section>
  )
}

function Section({
  section,
  no,
  headingAs: Heading,
  newTab,
}: {
  section: LegalSection
  no: number
  headingAs: 'h2' | 'h3'
  newTab: boolean
}) {
  const { id, title, intro, paragraphs, items, forbidden, table, after } = section
  const text = (value: string) => <RichText text={value} newTab={newTab} />
  // Madde düz yazı ya da kalın terimle başlayan yazı olabilir (her iki liste türünde de)
  const item = (value: string | TermItem) =>
    typeof value === 'string' ? (
      text(value)
    ) : (
      <>
        <b className="font-semibold">{value.term}:</b> {text(value.text)}
      </>
    )
  const itemKey = (value: string | TermItem) => (typeof value === 'string' ? value : value.term)
  return (
    <section id={id} aria-labelledby={`${id}-baslik`} className="mb-9 scroll-mt-24 lg:scroll-mt-32">
      <Heading
        id={`${id}-baslik`}
        className="mb-3 flex items-baseline gap-3 text-[1.25rem] leading-snug font-semibold tracking-[-0.015em] text-foreground sm:text-[1.3125rem]"
      >
        <span className="min-w-[1.6em] text-sm font-bold text-primary tabular-nums" aria-hidden>
          {no}.
        </span>
        <span className="min-w-0 break-words">{title}</span>
      </Heading>
      {intro && <p className="mb-3.5">{text(intro)}</p>}
      {paragraphs?.map((p) => (
        <p key={p} className="mb-3.5">
          {text(p)}
        </p>
      ))}
      {table && (
        <div className="mb-3.5 rounded-md border">
          {/* Telefonda tablo yerine her satır alt alta: yana kaydırma olmasın */}
          <dl className="divide-y text-sm leading-6 sm:hidden">
            {table.rows.map((row) => (
              <div key={row[0]} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-3.5 py-3">
                {row.map((cell, i) => (
                  <Fragment key={i}>
                    <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{table.head[i]}</dt>
                    <dd className="text-foreground">
                      {i === 0 ? <code className="rounded bg-muted px-1.5 py-0.5 text-[0.8125rem]">{cell}</code> : cell}
                    </dd>
                  </Fragment>
                ))}
              </div>
            ))}
          </dl>
          <table className="w-full border-collapse text-sm leading-6 max-sm:hidden">
            <caption className="sr-only">{table.caption}</caption>
            <thead className="bg-muted/70 text-left text-xs tracking-wide text-muted-foreground uppercase">
              <tr>
                {table.head.map((h) => (
                  <th key={h} scope="col" className="px-3.5 py-2.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row[0]} className="border-t align-top">
                  {row.map((cell, i) => (
                    <td key={i} className="px-3.5 py-2.5 text-foreground">
                      {i === 0 ? <code className="rounded bg-muted px-1.5 py-0.5 text-[0.8125rem]">{cell}</code> : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items &&
        (forbidden ? (
          <ul className="mb-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {items.map((value) => (
              <li
                key={itemKey(value)}
                className="flex gap-2.5 rounded-md bg-destructive-soft px-3.5 py-2.5 text-[0.9375rem] leading-6 text-destructive-strong ring-1 ring-destructive/10"
              >
                <XIcon className="mt-1 size-4 shrink-0 text-destructive" aria-hidden />
                <span className="min-w-0">{item(value)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="mb-3.5 space-y-2">
            {items.map((value) => (
              <li key={itemKey(value)} className="flex gap-3">
                <span className="mt-[0.7rem] size-1.5 shrink-0 rounded-full bg-primary sm:mt-3" aria-hidden />
                <span className="min-w-0 [&>b]:text-foreground">{item(value)}</span>
              </li>
            ))}
          </ul>
        ))}
      {after?.map((p) => (
        <p key={p} className="mb-3.5">
          {text(p)}
        </p>
      ))}
    </section>
  )
}

/** `[yazı](/yol)` → site içi bağlantı; destek adresi → e-posta bağlantısı. Metin HTML olarak yorumlanmaz. */
const TOKEN = new RegExp(`\\[([^\\]]+)\\]\\((/[^)\\s]*)\\)|(${BRAND.supportEmail.replace(/[.]/g, '\\.')})`, 'g')

const linkClass = 'font-semibold text-primary underline decoration-primary/30 underline-offset-[0.2em] hover:decoration-primary'

export function RichText({ text, newTab = false }: { text: string; newTab?: boolean }) {
  const parts: React.ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(TOKEN)) {
    parts.push(text.slice(last, match.index))
    const [whole, label, path, email] = match
    if (email) {
      parts.push(
        <a key={match.index} href={`mailto:${email}`} className={cn(linkClass, '[overflow-wrap:anywhere]')}>
          {email}
        </a>,
      )
    } else {
      parts.push(
        <Link key={match.index} to={path} className={linkClass} {...(newTab && { target: '_blank', rel: 'noreferrer' })}>
          {label}
        </Link>,
      )
    }
    last = match.index + whole.length
  }
  parts.push(text.slice(last))
  return <Fragment>{parts}</Fragment>
}
