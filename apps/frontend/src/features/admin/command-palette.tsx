import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ChartColumnIcon,
  ClipboardCheckIcon,
  FlagIcon,
  FolderTreeIcon,
  HistoryIcon,
  ImageIcon,
  LayoutDashboardIcon,
  PackageIcon,
  SearchIcon,
  SettingsIcon,
  ShieldCheckIcon,
  UserIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react'
import {
  LISTING_STATUS_LABELS,
  PACKAGE_STATUS_LABELS,
  USER_STATUS_LABELS,
  can,
  type AdminSearchResult,
  type ListingStatus,
  type PackageStatus,
  type Permission,
  type SessionUser,
  type UserStatus,
} from '@sepotto/shared'
import { api } from '@/lib/api'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { Kbd } from './ui'

/*
 * Karar #93 · yönetimde her yerden arama (Ctrl + K) ve kısayollar penceresi (?). Sayfalar istemcide süzülür; sipariş, ilan ve kişi
 * sunucudan (GET /admin/search, yazmayı bırakınca). Ok tuşlarıyla gezilir, Enter açar; seçim çubuğu satırdan satıra kayar.
 */

interface Item {
  key: string
  group: string
  icon: LucideIcon
  thumb?: string | null
  title: string
  sub?: string
  to: string
}

const PAGES: { title: string; to: string; icon: LucideIcon; permission?: Permission; adminOnly?: boolean; words: string }[] = [
  { title: 'Genel bakış', to: '/yonetim', icon: LayoutDashboardIcon, words: 'ana panel özet' },
  { title: 'İlanlar', to: '/yonetim/ilanlar', icon: ClipboardCheckIcon, permission: 'listing.view', words: 'onay kuyruk' },
  { title: 'Şikâyetler', to: '/yonetim/sikayetler', icon: FlagIcon, permission: 'report.view', words: 'sikayet bildirim' },
  { title: 'Kategoriler', to: '/yonetim/kategoriler', icon: FolderTreeIcon, permission: 'category.view', words: 'kategori' },
  { title: 'Siparişler', to: '/yonetim/siparisler', icon: PackageIcon, permission: 'order.view', words: 'siparis kargo iade itiraz' },
  {
    title: 'Kargo süresi geçen siparişler',
    to: '/yonetim/siparisler?dikkat=gecikme',
    icon: PackageIcon,
    permission: 'order.view',
    words: 'gecikme geciken',
  },
  { title: 'Karar bekleyen siparişler', to: '/yonetim/siparisler?dikkat=itiraz', icon: PackageIcon, permission: 'order.view', words: 'itiraz anlasmazlik iade ulasmayan' },
  { title: 'Kullanıcılar', to: '/yonetim/kullanicilar', icon: UsersIcon, permission: 'user.view', words: 'hesap uye' },
  { title: 'Roller ve yetkiler', to: '/yonetim/roller', icon: ShieldCheckIcon, adminOnly: true, words: 'rol yetki izin moderator' },
  {
    title: 'Yetki istekleri',
    to: '/yonetim/roller?gorunum=istekler',
    icon: ShieldCheckIcon,
    adminOnly: true,
    words: 'yetki istek ozel',
  },
  {
    title: 'Raporlar',
    to: '/yonetim/raporlar',
    icon: ChartColumnIcon,
    permission: 'statistics.view',
    words: 'rapor istatistik grafik satis uye ilan sayi csv',
  },
  { title: 'İşlem geçmişi', to: '/yonetim/islem-gecmisi', icon: HistoryIcon, permission: 'audit.view', words: 'gecmis kayit' },
  { title: 'Ayarlar', to: '/yonetim/ayarlar', icon: SettingsIcon, permission: 'setting.update', words: 'ayar sinir fotograf aciklama' },
]

const fold = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/[şŞ]/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')

function useDebounced(value: string, ms: number) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function CommandPalette({ me, open, onOpenChange }: { me: SessionUser; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="admin-palette top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[36rem]">
        <DialogTitle className="sr-only">Yönetimde ara</DialogTitle>
        <DialogDescription className="sr-only">
          Sipariş, ilan, kişi ya da sayfa arayın; ok tuşlarıyla seçip Enter ile açın.
        </DialogDescription>
        {open && <Palette me={me} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function Palette({ me, onClose }: { me: SessionUser; onClose: () => void }) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [picked, setActive] = useState(0)
  const term = useDebounced(q.trim(), 180)
  const remote = useQuery({
    queryKey: ['admin-search', term],
    queryFn: () => api<AdminSearchResult>(`/admin/search?q=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
    staleTime: 30_000,
  })

  const items = useMemo<Item[]>(() => {
    const f = fold(q.trim())
    const allowed = PAGES.filter((p) => (!p.permission || can(me, p.permission)) && (!p.adminOnly || me.role === 'ADMIN'))
    const pages = allowed.filter((p) => !f || fold(`${p.title} ${p.words}`).includes(f)).map((p) => ({
      key: `p:${p.to}`,
      group: 'Sayfalar',
      icon: p.icon,
      title: p.title,
      to: p.to,
    }))
    const r = term.length >= 2 ? remote.data : undefined
    const orders: Item[] = (r?.orders ?? []).map((o) => ({
      key: `o:${o.number}`,
      group: 'Siparişler',
      icon: PackageIcon,
      title: o.number,
      sub: `${o.title}, ${o.buyer} → ${o.seller}, ${PACKAGE_STATUS_LABELS[o.status as PackageStatus] ?? ''}`,
      to: `/yonetim/siparisler/${o.number}`,
    }))
    const listings: Item[] = (r?.listings ?? []).map((l) => ({
      key: `l:${l.id}`,
      group: 'İlanlar',
      icon: ImageIcon,
      thumb: l.thumbUrl,
      title: l.title,
      sub: `No ${l.number}, ${LISTING_STATUS_LABELS[l.status as ListingStatus] ?? ''}`,
      to: `/yonetim/ilanlar/${l.id}`,
    }))
    const users: Item[] = (r?.users ?? []).map((u) => ({
      key: `u:${u.id}`,
      group: 'Kişiler',
      icon: UserIcon,
      title: u.name,
      sub: `${u.email}, ${USER_STATUS_LABELS[u.status as UserStatus] ?? ''}`,
      to: `/yonetim/kullanicilar/${u.id}`,
    }))
    // Bir şey yazılmışsa önce kayıtlar, sonra sayfalar
    return f ? [...orders, ...listings, ...users, ...pages] : pages
  }, [q, term, remote.data, me])

  // Sonuçlar gelince liste kısalabilir: seçim listenin içinde kalır
  const active = Math.max(0, Math.min(picked, items.length - 1))

  const go = (it: Item | undefined) => {
    if (!it) return
    onClose()
    void navigate(it.to)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive(Math.min(items.length - 1, active + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(Math.max(0, active - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      go(items[active])
    }
  }

  // Seçili satır görünür kalsın; seçim çubuğu satırın yerine kayar
  const listRef = useRef<HTMLUListElement>(null)
  const barRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)
    const bar = barRef.current
    if (!row || !bar) {
      if (bar) bar.style.opacity = '0'
      return
    }
    row.scrollIntoView({ block: 'nearest' })
    bar.style.opacity = '1'
    bar.style.height = `${row.offsetHeight}px`
    bar.style.transform = `translateY(${row.offsetTop}px)`
  }, [active, items])

  const searching = term.length >= 2 && remote.isFetching
  return (
    <div onKeyDown={onKey}>
      <label className="flex items-center gap-3 border-b px-4">
        <SearchIcon className={cn('size-4.5 shrink-0 text-muted-foreground', searching && 'animate-pulse')} aria-hidden />
        <span className="sr-only">Ara</span>
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setActive(0)
          }}
          placeholder="Sipariş no, ilan, kişi ya da sayfa"
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={items[active] ? `palette-${active}` : undefined}
          className="h-13 flex-1 bg-transparent text-[0.95rem] outline-none placeholder:text-muted-foreground"
        />
        <span className="hidden sm:contents">
          <Kbd>Esc</Kbd>
        </span>
      </label>
      <ul id="palette-list" ref={listRef} role="listbox" className="relative max-h-[min(60vh,26rem)] overflow-y-auto p-2">
        <span
          ref={barRef}
          aria-hidden
          className="admin-palette-bar pointer-events-none absolute inset-x-2 top-0 rounded-md bg-accent opacity-0"
        />
        {items.length === 0 ? (
          <li className="px-3 py-8 text-center text-sm text-muted-foreground">
            {term.length >= 2 && remote.isFetching ? 'Aranıyor…' : 'Sonuç yok'}
          </li>
        ) : (
          items.map((it, i) => {
            const head = it.group !== items[i - 1]?.group ? it.group : null
            const Icon = it.icon
            return (
              <li key={it.key} className="contents">
                {head && <p className="relative px-3 pt-2.5 pb-1 text-xs font-semibold text-muted-foreground first:pt-1">{head}</p>}
                <div
                  id={`palette-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => i !== active && setActive(i)}
                  onClick={() => go(it)}
                  className="admin-palette-row relative flex cursor-pointer items-center gap-3 rounded-md px-3 py-1.5"
                >
                  {it.thumb !== undefined ? (
                    <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-muted ring-1 ring-border">
                      {it.thumb ? (
                        <img src={it.thumb} alt="" className="size-full object-cover" />
                      ) : (
                        <ImageIcon className="size-3.5 text-muted-foreground" aria-hidden />
                      )}
                    </span>
                  ) : (
                    <span className="grid w-8 shrink-0 place-items-center text-muted-foreground">
                      <Icon className="size-4.5" strokeWidth={1.75} aria-hidden />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{it.title}</span>
                    {it.sub && <span className="block truncate text-[0.8125rem] text-muted-foreground">{it.sub}</span>}
                  </span>
                </div>
              </li>
            )
          })
        )}
      </ul>
      <div aria-hidden className="hidden items-center gap-4 border-t px-4 py-2.5 text-[0.8125rem] text-muted-foreground sm:flex">
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          <span className="ml-1">gez</span>
        </span>
        <span className="flex items-center gap-2">
          <Kbd>Enter</Kbd>
          aç
        </span>
      </div>
    </div>
  )
}

/** Kısayollar penceresi (?): panelin bütün kısayolları tek yerde */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  // `plus`: tuşlara birlikte basılır
  const rows: { keys: string[]; plus?: boolean; label: string }[] = [
    { keys: ['Ctrl', 'K'], plus: true, label: 'Her yerden ara' },
    { keys: ['?'], label: 'Bu pencere' },
    { keys: ['J', 'K'], label: 'Listede satırlar arasında gez' },
    { keys: ['Enter'], label: 'Seçili satırı aç' },
    { keys: ['1', '2', '3'], label: 'İlan incelemede karar seç' },
    { keys: ['Ctrl', 'Enter'], plus: true, label: 'Kararı gönder' },
    { keys: ['Ctrl', 'S'], plus: true, label: 'Değişiklikleri kaydet' },
    { keys: ['Esc'], label: 'Pencereyi kapat' },
  ]
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-3 sm:max-w-[26rem]">
        <DialogTitle>Kısayollar</DialogTitle>
        <DialogDescription className="sr-only">Yönetim panelinin klavye kısayolları</DialogDescription>
        <dl className="divide-y text-sm">
          {rows.map(({ keys, plus, label }) => (
            <div key={label} className="flex items-center justify-between gap-4 py-2">
              <dt className="text-foreground/85">{label}</dt>
              <dd className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                {keys.map((k, i) => (
                  <Fragment key={k}>
                    {plus && i > 0 && '+'}
                    <Kbd>{k}</Kbd>
                  </Fragment>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
