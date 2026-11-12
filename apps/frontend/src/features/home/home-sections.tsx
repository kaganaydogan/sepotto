import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import {
  CameraIcon,
  ChevronRightIcon,
  MessagesSquareIcon,
  PackageOpenIcon,
  PlusIcon,
  SearchIcon,
  ShieldCheckIcon,
  type LucideIcon,
} from 'lucide-react'
import type { CategoryOption } from '@sepotto/shared'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { searchHref, type useCategoryOptions } from '@/features/catalog/queries'
import { Button } from '@/components/ui/button'
import { BRAND } from '@/lib/brand'

/*
 * Ana sayfanın bölümleri. Sayfa düzeni (hangi bölüm hangi sırada) home-page.tsx'te.
 * Tasarım değişikliği çoğunlukla yalnız bu dosyada yapılır; renkler index.css'teki
 * --primary (lacivert), --cta (altın sarısı, yalnız ana eylem) ve --brand-deep (koyu zemin) değişkenlerinden gelir.
 */

/**
 * Son eklenen ilanlar. Moderatörün onayladığı son ilanların kartları buraya gelecek
 * (kart bileşeni sonra yazılır). Şimdilik yalnız boş durum.
 */
export function LatestListings() {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-primary/20 bg-card px-6 py-14 text-center">
      <span className="grid size-14 place-items-center rounded-2xl bg-primary/8 text-primary">
        <PackageOpenIcon className="size-7" aria-hidden />
      </span>
      <div className="space-y-1.5">
        <h3 className="text-lg font-semibold">Henüz yayında ilan yok</h3>
        <p className="max-w-md text-sm text-muted-foreground">
          Moderatörün onayladığı ilanlar burada en yeniden eskiye listelenir. İlk ilanı vermek ister misin?
        </p>
      </div>
      <Button asChild variant="cta" size="lg" className="h-10 px-5">
        <Link to="/ilan-ver">
          <PlusIcon className="size-4.5" aria-hidden />
          İlan Ver
        </Link>
      </Button>
    </div>
  )
}

export function HeroSearch({ categories }: { categories: CategoryOption[] }) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [kategori, setKategori] = useState('')

  return (
    <form
      role="search"
      aria-label="İlan ara"
      onSubmit={(e) => {
        e.preventDefault()
        navigate(searchHref({ q, kategori }))
      }}
      className="flex flex-col gap-2 rounded-2xl bg-card p-2 shadow-xl shadow-black/20 sm:flex-row sm:items-center"
    >
      <label className="relative flex flex-1 items-center">
        <span className="sr-only">Aranacak kelime</span>
        <SearchIcon className="pointer-events-none absolute left-3.5 size-5 text-muted-foreground" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ne arıyorsun? Örn. bisiklet, kiralık daire"
          className="h-12 w-full rounded-xl bg-transparent pr-3 pl-11 text-[0.95rem] text-foreground outline-none placeholder:text-muted-foreground focus-visible:bg-muted/60"
        />
      </label>
      <span aria-hidden className="hidden h-8 w-px bg-border sm:block" />
      <label className="sm:w-52">
        <span className="sr-only">Kategori</span>
        <select
          value={kategori}
          onChange={(e) => setKategori(e.target.value)}
          className="h-12 w-full cursor-pointer rounded-xl bg-transparent px-3 text-sm text-foreground outline-none focus-visible:bg-muted/60"
        >
          <option value="">Tüm kategoriler</option>
          {categories.map((c) => (
            <optgroup key={c.id} label={c.name}>
              <option value={c.id}>Tüm {c.name}</option>
              {c.children.map((child) => (
                <option key={child.id} value={child.id}>
                  {child.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <Button type="submit" size="lg" className="h-12 rounded-xl px-6 text-[0.95rem]">
        <SearchIcon className="size-4.5" aria-hidden />
        İlan Ara
      </Button>
    </form>
  )
}

/** Vitrindeki hızlı bağlantılar: her ana kategorinin ilk alt kategorisi. */
export function PopularLinks({ categories }: { categories: CategoryOption[] }) {
  const links = categories.flatMap((c) => c.children.slice(0, 1)).slice(0, 6)
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-white/60">Hızlı erişim:</span>
      {links.map((l) => (
        <Link
          key={l.id}
          to={searchHref({ kategori: l.id })}
          className="rounded-full border border-white/15 bg-white/8 px-3 py-1 text-white/85 transition-colors hover:border-white/30 hover:bg-white/15 hover:text-white"
        >
          {l.name}
        </Link>
      ))}
    </div>
  )
}

/** Vitrinin sağındaki "satmak istediğin bir şey mi var?" kartı. */
export function SellCard() {
  return (
    <div className="rounded-2xl border border-white/12 bg-white/6 p-6 text-white backdrop-blur-sm">
      <span className="grid size-11 place-items-center rounded-xl bg-cta text-cta-foreground">
        <CameraIcon className="size-5.5" aria-hidden />
      </span>
      <h2 className="mt-4 text-lg font-semibold">Satmak istediğin bir şey mi var?</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-white/70">
        Fotoğraflarını yükle, birkaç dakikada ilanını oluştur. Moderatör onayından sonra bütün üyeler görür.
      </p>
      <Button asChild variant="cta" size="lg" className="mt-5 h-11 w-full">
        <Link to="/ilan-ver">
          <PlusIcon className="size-4.5" aria-hidden />
          Hemen İlan Ver
        </Link>
      </Button>
    </div>
  )
}

export function CategoryGrid({ query }: { query: ReturnType<typeof useCategoryOptions> }) {
  if (query.isPending) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5" aria-busy>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-44 animate-pulse rounded-2xl bg-card ring-1 ring-border" />
        ))}
      </div>
    )
  }
  if (query.isError) {
    return (
      <p className="rounded-xl bg-card p-6 text-sm text-muted-foreground ring-1 ring-border">
        Kategoriler yüklenemedi. Sayfayı yenilemeyi deneyin.
      </p>
    )
  }
  if (query.data.length === 0) {
    return (
      <p className="rounded-xl bg-card p-6 text-sm text-muted-foreground ring-1 ring-border">
        Şu an ilan verilebilecek kategori yok.
      </p>
    )
  }
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
      {query.data.map((c) => {
        return (
          <article
            key={c.id}
            className="group relative flex flex-col rounded-2xl bg-card p-4 ring-1 sm:p-5 ring-border transition-shadow hover:shadow-lg hover:shadow-primary/8 hover:ring-primary/25"
          >
            <span className="grid size-12 place-items-center rounded-xl bg-primary/8 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
              <CategoryIcon name={c.name} className="size-6" />
            </span>
            <h3 className="mt-4 font-semibold">
              {/* Kartın tamamı tıklanabilir; alt kategori bağlantıları üstte kalır */}
              <Link to={searchHref({ kategori: c.id })} className="after:absolute after:inset-0 after:rounded-2xl">
                {c.name}
              </Link>
            </h3>
            <ul className="relative mt-2 space-y-1 text-sm text-muted-foreground">
              {c.children.slice(0, 3).map((child) => (
                <li key={child.id}>
                  <Link
                    to={searchHref({ kategori: child.id })}
                    className="transition-colors hover:text-primary hover:underline"
                  >
                    {child.name}
                  </Link>
                </li>
              ))}
              {c.children.length > 3 && <li className="text-xs">+{c.children.length - 3} alt kategori daha</li>}
            </ul>
          </article>
        )
      })}
    </div>
  )
}

export function Feature({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="rounded-2xl bg-card p-6 ring-1 ring-border">
      <span className="grid size-11 place-items-center rounded-xl bg-primary/8 text-primary">
        <Icon className="size-5.5" aria-hidden />
      </span>
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{text}</p>
    </div>
  )
}

/** Koyu lacivert vitrin şeridi; sağda logonun soluk büyük bir kopyası. */
export function Hero({ children }: { children: React.ReactNode }) {
  return (
    <section className="relative isolate overflow-hidden bg-brand-deep text-white">
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[radial-gradient(60rem_30rem_at_15%_-10%,oklch(0.42_0.12_262/0.55),transparent),radial-gradient(40rem_25rem_at_100%_120%,oklch(0.82_0.15_78/0.12),transparent)]"
      />
      <img
        src={BRAND.logo}
        alt=""
        aria-hidden
        className="pointer-events-none absolute top-1/2 -right-24 -z-10 hidden size-[30rem] -translate-y-1/2 opacity-[0.06] lg:block"
      />
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:py-16">{children}</div>
    </section>
  )
}

export function HeroHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <p className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1 text-xs font-medium text-white/80">
        <ShieldCheckIcon className="size-3.5 text-cta" aria-hidden />
        Yalnız üyelere özel
      </p>
      <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl lg:text-[2.75rem]">
        Güvenle al, sat, kirala.
      </h1>
      <p className="max-w-2xl text-base leading-relaxed text-white/70 sm:text-lg">{children}</p>
    </div>
  )
}

export function SectionHeading({ id, title, action }: { id: string; title: string; action?: { to: string; label: string } }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <h2 id={id} className="text-xl font-bold tracking-tight sm:text-2xl">
        {title}
      </h2>
      {action && (
        <Link
          to={action.to}
          className="flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          {action.label}
          <ChevronRightIcon className="size-4" aria-hidden />
        </Link>
      )}
    </div>
  )
}

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: CameraIcon,
    title: 'İlanını oluştur',
    text: 'Kategoriyi seç, fotoğrafları yükle, fiyatı ve açıklamayı yaz.',
  },
  {
    icon: ShieldCheckIcon,
    title: 'Moderatör onaylar',
    text: 'İlanın kurallara uygunluğu kontrol edilir ve yayına alınır.',
  },
  {
    icon: MessagesSquareIcon,
    title: 'Mesajlaş ve anlaş',
    text: 'İlgilenen üyeler sana platform içinden mesaj gönderir.',
  },
]

export function HowItWorks() {
  return (
    <section aria-labelledby="nasil-calisir" className="rounded-3xl bg-card p-6 ring-1 ring-border sm:p-10">
      <h2 id="nasil-calisir" className="text-xl font-bold tracking-tight sm:text-2xl">
        Nasıl çalışır?
      </h2>
      <ol className="mt-6 grid gap-6 md:grid-cols-3 md:gap-10">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <li key={title} className="flex gap-4">
            <span className="relative grid size-12 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground">
              <Icon className="size-5.5" aria-hidden />
              <span className="absolute -top-1.5 -right-1.5 grid size-5.5 place-items-center rounded-full bg-cta text-[11px] font-bold text-cta-foreground ring-2 ring-card">
                {i + 1}
              </span>
            </span>
            <div>
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
