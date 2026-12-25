import { useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ChevronDownIcon } from 'lucide-react'
import { useMenuBand } from '@/app/layouts/menu-band'
import { useDocumentTitle } from '@/lib/document-title'
import { PHOTOGRAPHERS } from './photographers'
import fontLicense from '../../../node_modules/@fontsource-variable/libre-franklin/LICENSE?raw'
import tailwindLicense from '../../../node_modules/tailwindcss/LICENSE?raw'
import animateLicense from '../../../node_modules/tw-animate-css/LICENSE?raw'
import './legal.css'

/** Derlemenin yazdığı dosya (vite.config.ts · `build.license`): siteye giren her paketin adı, sürümü ve lisans metni */
interface PackageLicense {
  name: string
  version?: string
  identifier: string | null
  text?: string
}

/** Yalnız stil olarak giren paketler: derleme, metinleri burada kullanıldığı için bunları da listesine alır */
const STYLE_PACKAGES: PackageLicense[] = [
  { name: 'Libre Franklin', identifier: 'OFL-1.1', text: fontLicense },
  { name: 'tailwindcss', identifier: 'MIT', text: tailwindLicense },
  { name: 'tw-animate-css', identifier: 'MIT', text: animateLicense },
]

async function loadPackages(): Promise<PackageLicense[]> {
  const res = await fetch('/lisanslar.json')
  // Geliştirme sunucusunda dosya yoktur (her adrese index.html döner): yalnız STYLE_PACKAGES görünür
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) return STYLE_PACKAGES
  return (await res.json()) as PackageLicense[]
}

/**
 * Karar #111 · Lisanslar: fotoğrafçılar, yazı tipi ve siteye giren açık kaynak paketler. Alt bilgideki küçük bağlantıdan açılır; yasal
 * belgelerden (LEGAL_LINKS) ayrıdır: üye bunu onaylamaz, metin sürümünü değiştirmez.
 */
export function LicensesPage() {
  useDocumentTitle('Lisanslar')
  const band = useRef<HTMLElement>(null)
  useMenuBand(band)
  const packages = useQuery({ queryKey: ['licenses'], queryFn: loadPackages, staleTime: Infinity }).data ?? STYLE_PACKAGES

  return (
    <>
      <section ref={band} aria-label="Sayfa başlığı" className="legal-band">
        <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-10">
          <nav aria-label="Konum" className="text-[0.8125rem] text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-1.5">
              <li>
                <Link to="/" className="hover:text-foreground hover:underline">
                  Ana sayfa
                </Link>
              </li>
              <li aria-hidden>›</li>
              <li aria-current="page" className="text-foreground">
                Lisanslar
              </li>
            </ol>
          </nav>
          <h1 className="mt-3 text-[2rem] leading-[1.1] font-bold tracking-[-0.03em] text-foreground sm:text-[2.5rem]">Lisanslar</h1>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-7xl gap-12 px-4 pt-8 pb-16 sm:px-6 lg:pt-10">
        <section aria-labelledby="lisans-paketler">
          <Heading id="lisans-paketler" title="Yazılım ve yazı tipi" count={packages.length} />
          <ul className="mt-4 grid items-start gap-x-10 border-t md:grid-cols-2">
            {packages.map((p) => (
              <li key={`${p.name}@${p.version ?? ''}`} className="min-w-0 border-b">
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-3 rounded-sm py-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
                      {p.name} <span className="font-normal text-muted-foreground tabular-nums">{p.version}</span>
                    </span>
                    <span className="shrink-0 text-[0.8125rem] text-muted-foreground">{p.identifier}</span>
                    <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <pre className="mb-4 max-h-80 overflow-y-auto rounded-md bg-muted p-4 font-sans text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                    {p.text ?? p.identifier}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="lisans-fotograflar">
          <Heading id="lisans-fotograflar" title="Fotoğraflar" count={PHOTOGRAPHERS.length} />
          <p className="mt-1 text-sm text-muted-foreground">
            <a href="https://unsplash.com/license" target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">
              Unsplash Lisansı
            </a>
          </p>
          <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-6 gap-y-2 text-sm">
            {PHOTOGRAPHERS.map((name) => (
              <li key={name} className="min-w-0">
                <a
                  href={`https://unsplash.com/@${name}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-foreground/80 [overflow-wrap:anywhere] hover:text-foreground hover:underline"
                >
                  {name}
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )
}

function Heading({ id, title, count }: { id: string; title: string; count: number }) {
  return (
    <h2 id={id} className="text-xl font-semibold tracking-[-0.015em]">
      {title} <span className="text-base font-normal text-muted-foreground tabular-nums">{count}</span>
    </h2>
  )
}
