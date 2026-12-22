import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import type { Notice } from '@/components/form-notice'
import { AuthShell } from './auth-shell'
import { FrozenAccount } from './frozen-account'
import { frozenTitle, type FrozenState } from './frozen-state'
import { LoginForm } from './login-form'
import type { LoginRedirectState } from './redirect'

/** Giriş Yap. Form `login-form.tsx`'te (sepetin misafir ekranı da onu kullanır, karar #83). */
export function LoginPage() {
  const redirectState = useLocation().state as LoginRedirectState | null
  const [email, setEmail] = useState(redirectState?.email ?? '')
  const [frozen, setFrozen] = useState<FrozenState | null>(null)
  const initialNotice: Notice | null = redirectState?.passwordChanged
    ? { tone: 'success', message: 'Şifreniz güncellendi. Yeni şifrenizle giriş yapabilirsiniz.' }
    : redirectState?.from
      ? { tone: 'info', message: 'Bu sayfayı görmek için giriş yapın.' }
      : null

  if (frozen) {
    return (
      <AuthShell title={frozenTitle(frozen)}>
        <FrozenAccount state={frozen} titled onBack={() => setFrozen(null)} />
      </AuthShell>
    )
  }
  return (
    <AuthShell
      title="Giriş Yap"
      footer={
        <>
          Hesabınız yok mu?{' '}
          <Link
            to="/kayit"
            viewTransition
            state={{ from: redirectState?.from, email: email.trim() } satisfies LoginRedirectState}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Kayıt Ol
          </Link>
        </>
      }
    >
      <LoginForm initialNotice={initialNotice} defaultEmail={email} onEmailChange={setEmail} onFrozen={setFrozen} />
    </AuthShell>
  )
}
