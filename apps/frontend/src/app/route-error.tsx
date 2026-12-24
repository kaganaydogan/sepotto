import { useEffect } from 'react'
import { useRouteError } from 'react-router'
import { HomeIcon, RotateCwIcon, TriangleAlertIcon } from 'lucide-react'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/lib/document-title'

/**
 * Bir sayfa çizilirken yakalanmamış hata olursa (beklenmeyen yanıt biçimi, yüklenemeyen sayfa kodu vb.) bütün uygulama boş
 * ekrana ya da React Router'ın geliştirici sayfasına düşmez: bu ekran çıkar. Sayfaların kendi yükleniyor / boş / hata durumları
 * yine önce gelir; burası son güvenlik ağıdır. İskeletin (üst menü) kendisi de hata vermiş olabileceği için bağımsız çizilir.
 * Ayrıntı yalnız tarayıcı konsoluna yazılır, kullanıcıya gösterilmez.
 */
export function RouteErrorPage() {
  const error = useRouteError()
  useEffect(() => {
    console.error('Sayfa hatası:', error)
  }, [error])
  // Yeni sürüm yayınlanınca eski sayfa parçası bulunamaz: yenilemek yeter
  const stale = error instanceof Error && /dynamically imported module|Importing a module script failed/i.test(error.message)

  useDocumentTitle(stale ? 'Site güncellendi' : 'Sayfa açılamadı')

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
      <a href="/" aria-label="Sepotto ana sayfa">
        <BrandLogo className="h-8" />
      </a>
      <span className="mt-10 grid size-16 place-items-center rounded-2xl bg-card text-warning shadow-sm ring-1 ring-border">
        <TriangleAlertIcon className="size-8" aria-hidden />
      </span>
      <div role="alert" className="mt-6">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          {stale ? 'Site güncellendi' : 'Bu sayfa şu an açılamadı'}
        </h1>
        <p className="mt-3 text-muted-foreground">
          {stale
            ? 'Sayfanın yeni sürümünü yüklemek için yenileyin.'
            : 'Beklenmeyen bir sorun oluştu. Sayfayı yenileyin; düzelmezse biraz sonra yeniden deneyin.'}
        </p>
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button size="lg" className="h-10 px-5" onClick={() => window.location.reload()}>
          <RotateCwIcon aria-hidden />
          Sayfayı yenile
        </Button>
        {/* Tam sayfa geçiş: bozuk durumdaki uygulama belleği de sıfırlanır */}
        <Button asChild variant="outline" size="lg" className="h-10 px-5">
          <a href="/">
            <HomeIcon aria-hidden />
            Ana sayfa
          </a>
        </Button>
      </div>
    </main>
  )
}
