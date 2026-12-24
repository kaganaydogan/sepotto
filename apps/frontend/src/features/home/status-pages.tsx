import { Link } from 'react-router'
import { CompassIcon, HomeIcon, SearchIcon, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/lib/document-title'

/** Ortak boş sayfa düzeni: simge + başlık + açıklama + düğmeler. */
function StatusPage({
  icon: Icon,
  eyebrow,
  title,
  text,
  children,
}: {
  icon: LucideIcon
  eyebrow?: string
  title: string
  text: string
  children?: React.ReactNode
}) {
  useDocumentTitle(title)
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center py-12 text-center sm:py-20">
      <span className="grid size-16 place-items-center rounded-2xl bg-card text-primary shadow-sm ring-1 ring-border">
        <Icon className="size-8" aria-hidden />
      </span>
      {eyebrow && <p className="mt-6 text-sm font-semibold tracking-wide text-primary/70 uppercase">{eyebrow}</p>}
      <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      <p className="mt-3 text-muted-foreground">{text}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">{children}</div>
    </div>
  )
}

/** Adres yanlış ya da sayfa kaldırılmış. */
export function NotFoundPage() {
  return (
    <StatusPage
      icon={CompassIcon}
      eyebrow="404"
      title="Aradığınız sayfa bulunamadı"
      text="Bağlantı hatalı olabilir ya da sayfa kaldırılmış olabilir. Ana sayfadan devam edebilir veya ilanlarda arama yapabilirsiniz."
    >
      <Button asChild size="lg" className="h-10 px-5">
        <Link to="/">
          <HomeIcon aria-hidden />
          Ana sayfa
        </Link>
      </Button>
      <Button asChild variant="outline" size="lg" className="h-10 px-5">
        <Link to="/ilanlar">
          <SearchIcon aria-hidden />
          İlan Ara
        </Link>
      </Button>
    </StatusPage>
  )
}
