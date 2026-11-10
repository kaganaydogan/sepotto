import { createBrowserRouter } from 'react-router'
import { AppLayout } from './layouts/app-layout'
import { RequireAuth } from './guards/require-auth'
import { SetupCheckPage } from '@/features/home/setup-check-page'

/**
 * Bütün sayfalar burada tanımlanır. Adresler:
 *   /giris, /kayit, /sifremi-unuttum
 *   /ilan-ver, /ilanlarim, /ilan/:no
 *   /yonetim/...  (RequireAuth roles=[MODERATOR, ADMIN])
 */
export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { path: '/', element: <SetupCheckPage /> },
      { path: '/giris', element: <p>Giriş Yap</p> },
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
