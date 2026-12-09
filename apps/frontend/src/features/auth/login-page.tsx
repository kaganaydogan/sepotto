import { Link, useLocation } from 'react-router'
import type { Notice } from '@/components/form-notice'
import { AuthShell } from './auth-shell'
import { LoginForm } from './login-form'
import type { LoginRedirectState } from './redirect'

/** Giriş Yap. Form `login-form.tsx`'te (sepetin misafir ekranı da onu kullanır, karar #83). */
export function LoginPage() {
  const redirectState = useLocation().state as LoginRedirectState | null
  const initialNotice: Notice | null = redirectState?.passwordChanged
    ? { tone: 'success', message: 'Şifreniz güncellendi. Yeni şifrenizle giriş yapabilirsiniz.' }
    : redirectState?.from
      ? { tone: 'info', message: 'Bu sayfayı görmek için giriş yapın.' }
      : null

  return (
    <AuthShell
      title="Giriş Yap"
      description="E-posta adresiniz ve şifrenizle giriş yapın."
      footer={
        <>
          Hesabınız yok mu?{' '}
          <Link to="/kayit" viewTransition className="font-medium text-primary underline-offset-4 hover:underline">
            Kayıt Ol
          </Link>
        </>
      }
    >
      <LoginForm initialNotice={initialNotice} />
    </AuthShell>
  )
}
