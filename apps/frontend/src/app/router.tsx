import { createBrowserRouter } from 'react-router'
import { AppLayout } from './layouts/app-layout'
import { AuthLayout } from './layouts/auth-layout'
import { GuestOnly } from './guards/guest-only'
import { RequireAuth } from './guards/require-auth'
import { SetupCheckPage } from '@/features/home/setup-check-page'

/**
 * Bütün sayfalar burada tanımlanır. Adresler:
 *   /kayit, /giris, /sifremi-unuttum
 *   /ilan-ver, /ilanlarim, /ilan/:no
 *   /yonetim/...  (RequireAuth roles=[MODERATOR, ADMIN])
 *
 * İki iskelet var: AuthLayout (üst menüsüz, tam ekran giriş/kayıt) ve AppLayout (üst menülü, diğer her şey).
 * Sayfalar `lazy` ile yüklenir: her sayfanın kodu yalnız o sayfa açılınca indirilir,
 * uygulamanın ilk açılışı küçük kalır. İskelet ve guard'lar doğrudan import edilir.
 */
export const router = createBrowserRouter([
  {
    element: <AuthLayout />,
    // İlk açılışta lazy sayfa inerken (birkaç milisaniye) gösterilecek içerik
    HydrateFallback: () => null,
    children: [
      {
        // Oturumu açık kullanıcı bu sayfalara gelirse rolüne göre yönlendirilir
        element: <GuestOnly />,
        children: [
          {
            path: '/kayit',
            lazy: () => import('@/features/auth/register-page').then((m) => ({ Component: m.RegisterPage })),
          },
          {
            path: '/giris',
            lazy: () => import('@/features/auth/login-page').then((m) => ({ Component: m.LoginPage })),
          },
          { path: '/sifremi-unuttum', element: <p>Şifremi Unuttum</p> },
        ],
      },
    ],
  },
  {
    element: <AppLayout />,
    HydrateFallback: () => null,
    children: [
      { path: '/', element: <SetupCheckPage /> },
      {
        path: '/kullanim-kosullari',
        lazy: () => import('@/features/legal/legal-pages').then((m) => ({ Component: m.TermsPage })),
      },
      {
        path: '/aydinlatma-metni',
        lazy: () => import('@/features/legal/legal-pages').then((m) => ({ Component: m.PrivacyNoticePage })),
      },
      {
        element: <RequireAuth />,
        children: [{ path: '/ilanlarim', element: <p>İlanlarım</p> }],
      },
      {
        element: <RequireAuth roles={['MODERATOR', 'ADMIN']} />,
        children: [{ path: '/yonetim', element: <p>Yönetim Paneli</p> }],
      },
      { path: '*', element: <p>Sayfa bulunamadı.</p> },
    ],
  },
])
