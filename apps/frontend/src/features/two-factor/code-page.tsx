import { useState } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ServerUnavailable } from '@/app/guards/server-unavailable'
import { AuthShell } from '@/features/auth/auth-shell'
import { TWO_FACTOR_SETUP_PATH, afterLoginPath, type LoginRedirectState } from '@/features/auth/redirect'
import { ME_QUERY_KEY, useRawSession } from '@/features/auth/use-me'
import { LogoutLine } from './parts'
import { TwoFactorForm, type TwoFactorView } from './two-factor-form'

const DESCRIPTION: Record<TwoFactorView, string | undefined> = {
  code: 'Doğrulama uygulamanızdaki 6 haneli kodu yazın.',
  backup: 'Kurulumda sakladığınız kodlardan birini yazın.',
  locked: undefined,
}

/** Karar #110 · Girişin ikinci adımı. Kod doğruysa kişi geldiği sayfaya ya da panele gider. */
export function TwoFactorCodePage() {
  const { data: me, isPending, isError, isFetching, refetch } = useRawSession()
  const { state } = useLocation() as { state: LoginRedirectState | null }
  const queryClient = useQueryClient()
  const [view, setView] = useState<TwoFactorView>('code')

  if (isPending) return null
  if (isError && me === undefined) return <ServerUnavailable onRetry={() => void refetch()} retrying={isFetching} />
  if (!me) return <Navigate to="/giris" replace state={state} />
  if (me.twoFactor === 'setup') return <Navigate to={TWO_FACTOR_SETUP_PATH} replace state={state} />
  if (me.twoFactor !== 'code') return <Navigate to={afterLoginPath(me, state?.from)} replace />
  return (
    <AuthShell
      title={view === 'backup' ? 'Yedek kod' : 'Doğrulama kodu'}
      description={DESCRIPTION[view]}
      footer={<LogoutLine />}
    >
      <TwoFactorForm onView={setView} onDone={(user) => queryClient.setQueryData(ME_QUERY_KEY, user)} />
    </AuthShell>
  )
}
