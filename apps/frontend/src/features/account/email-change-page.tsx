import { Link, useLocation } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { CircleCheckIcon, LinkIcon, LoaderCircleIcon } from 'lucide-react'
import { api, ApiRequestError } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { AuthShell } from '@/features/auth/auth-shell'
import { ME_QUERY_KEY } from '@/features/auth/use-me'

/**
 * Karar #91 · E-posta değişikliği bağlantısı: /eposta-degistir#<token> (`#` sonrası sunucuya ve kayıtlara gitmez). Sayfa açılınca bağlantı
 * bir kez onaylanır; oturum gerekmez (bağlantı yeni posta kutusuna erişimi kanıtlar, istek şifreyle yapılmıştı).
 */
export function EmailChangePage() {
  const token = useLocation().hash.slice(1)
  const qc = useQueryClient()
  const confirm = useQuery({
    queryKey: ['email-change', token],
    queryFn: () => api<{ email: string }>('/auth/email-change/confirm', { method: 'POST', body: { token } }),
    enabled: token.length >= 20,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

  // Oturum açıksa üst menüdeki e-posta da yenisini göstersin
  useEffect(() => {
    if (confirm.isSuccess) void qc.invalidateQueries({ queryKey: ME_QUERY_KEY })
  }, [confirm.isSuccess, qc])

  if (token.length >= 20 && confirm.isPending) {
    return (
      <AuthShell
        title="E-posta adresiniz doğrulanıyor"
        icon={<LoaderCircleIcon className="size-8 animate-spin text-primary" aria-hidden />}
      >
        <span className="sr-only" role="status">
          Bekleyin
        </span>
      </AuthShell>
    )
  }

  if (confirm.isSuccess) {
    return (
      <AuthShell title="E-posta adresiniz değişti" icon={<CircleCheckIcon className="size-8 text-success" aria-hidden />}>
        <p className="text-[0.95rem]">
          Girişte artık <b className="font-semibold break-words">{confirm.data.email}</b> adresini kullanacaksınız.
        </p>
        <Button asChild className="mt-6 h-10 w-full">
          <Link to="/hesabim/guvenlik">Giriş ve güvenlik</Link>
        </Button>
      </AuthShell>
    )
  }

  const message =
    confirm.error instanceof ApiRequestError && !confirm.error.fieldErrors
      ? confirm.error.message
      : 'Bağlantı eksik veya hatalı. E-postadaki bağlantıyı eksiksiz açın ya da Giriş ve güvenlik’ten yeni bağlantı isteyin.'
  return (
    <AuthShell title="Bağlantı kullanılamıyor" icon={<LinkIcon className="size-8 text-destructive" aria-hidden />}>
      <p className="text-[0.95rem] text-foreground/85">{message}</p>
      <Button asChild variant="outline" className="mt-6 h-10 w-full">
        <Link to="/hesabim/guvenlik">Giriş ve güvenlik</Link>
      </Button>
    </AuthShell>
  )
}
