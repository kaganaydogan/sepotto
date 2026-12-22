import type { Plugin } from 'vite'

/**
 * Ana sayfanın ilk açılışı (karar #99): tarayıcı ana sayfanın kodunu ve vitrin fotoğrafını ancak sitenin ana paketi inip çalışınca
 * fark ediyordu. Derlemede index.html'e iki şey yazılır: her sayfada yazı tipi, yalnız "/" adresinde bu dosyalar ana paketle AYNI
 * ANDA istenir (başka sayfada boşa inmez). Dosya adları paketten okunur; bulunamazsa derleme hata verir.
 */
export function homePreload(): Plugin {
  return {
    name: 'home-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, { filename, bundle }) {
        if (!bundle || !filename.endsWith('index.html')) return undefined
        const files = Object.values(bundle)
        const asset = (start: string) => {
          const found = files.find((f) => f.type === 'asset' && f.names.some((n) => n === start))
          if (!found) throw new Error(`Ön yükleme: ${start} pakette yok`)
          return `/${found.fileName}`
        }
        const page = files.find((f) => f.type === 'chunk' && f.facadeModuleId?.endsWith('/features/home/home-page.tsx'))
        if (page?.type !== 'chunk') throw new Error('Ön yükleme: ana sayfanın kodu pakette yok')
        const links = [
          {
            rel: 'preload',
            as: 'image',
            fetchPriority: 'high',
            // hero-carousel.tsx'teki ilk fotoğrafla aynı olmalı, yoksa iki kez iner
            imageSrcset: `${asset('vitrin-oda-sm.webp')} 800w, ${asset('vitrin-oda-lg.webp')} 1600w`,
            imageSizes: '(min-width: 48rem) 70vw, 125vw',
          },
          ...[page.fileName, ...page.imports].map((f) => ({ rel: 'modulepreload', href: `/${f}` })),
          // crossOrigin: Vite stil dosyasını böyle ister; tutmazsa tarayıcı ikinci kez indirir
          ...[...(page.viteMetadata?.importedCss ?? [])].map((f) => ({ rel: 'preload', as: 'style', crossOrigin: '', href: `/${f}` })),
        ]
        return [
          ...['latin', 'latin-ext'].map((set) => ({
            tag: 'link',
            attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href: asset(`libre-franklin-${set}-wght-normal.woff2`) },
            injectTo: 'head' as const,
          })),
          {
            tag: 'script',
            children: `if(location.pathname==='/')for(const l of ${JSON.stringify(links)})document.head.append(Object.assign(document.createElement('link'),l))`,
            injectTo: 'head-prepend' as const,
          },
        ]
      },
    },
  }
}
