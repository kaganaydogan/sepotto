import { QueryClient } from '@tanstack/react-query'
import { ApiRequestError } from './api'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // 4xx hatalarında tekrar deneme (yetki yok, bulunamadı...); ağ hatalarında 2 kez dene
      retry: (count, error) => !(error instanceof ApiRequestError && error.status < 500) && count < 2,
    },
  },
})
