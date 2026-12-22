import { ChevronDownIcon, ShieldCheckIcon, UserCogIcon, UserIcon, UsersIcon, type LucideIcon } from 'lucide-react'
import { ROLE_LABELS, type LoginInput, type Role } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

/**
 * GEÇİCİ · YAYINDAN ÖNCE SİLİNECEK: bu dosya ve login-form.tsx'teki kullanımı.
 * Deneme hesapları menüsü: hesap seçilince form dolar ve giriş yapılır. Şifre burada açık yazılıdır; bu yüzden yalnız
 * `pnpm dev`'de çizilir (`import.meta.env.DEV`) ve derlenen siteye hiç girmez (denetleyen test: e2e/auth.spec.ts).
 * Hesaplar `pnpm db:seed` ile kurulur.
 */
const PASSWORD = 'OrnekSifre1'
const ACCOUNTS: { email: string; name: string; role: Role; icon: LucideIcon }[] = [
  { email: 'uye@sepotto.test', name: 'Ayşe Yılmaz', role: 'MEMBER', icon: UserIcon },
  { email: 'uye2@sepotto.test', name: 'Mehmet Deneme', role: 'MEMBER', icon: UserIcon },
  { email: 'moderator@sepotto.test', name: 'Zeynep Moderatör', role: 'MODERATOR', icon: ShieldCheckIcon },
  { email: 'yonetici@sepotto.test', name: 'Ali Yönetici', role: 'ADMIN', icon: UserCogIcon },
]

export function DevAccounts({ disabled, onSelect }: { disabled: boolean; onSelect: (values: LoginInput) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="lg" disabled={disabled} className="group h-10 w-full justify-between px-3">
          <span className="flex items-center gap-2">
            <UsersIcon className="text-muted-foreground" aria-hidden />
            Deneme hesapları
          </span>
          <ChevronDownIcon
            className="text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
            aria-hidden
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width) p-1.5">
        {ACCOUNTS.map(({ email, name, role, icon: Icon }) => (
          <DropdownMenuItem key={email} className="gap-2.5 px-2 py-2" onSelect={() => onSelect({ email, password: PASSWORD })}>
            <Icon className="text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{ROLE_LABELS[role]}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
