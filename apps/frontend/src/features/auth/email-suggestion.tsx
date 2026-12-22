/** Öneri olarak verilen yaygın posta adresleri */
const COMMON = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'icloud.com', 'yandex.com']
/** Bir harf farkla benzeyen ama gerçekten var olan adresler: bunlara öneri çıkmaz */
const REAL = new Set([...COMMON, 'mail.com', 'ymail.com', 'gmx.com'])

/** Bir harf eksik, fazla, yanlış ya da yan yana iki harf yer değiştirmiş mi? */
function isOneTypo(a: string, b: string): boolean {
  if (a === b) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const x = a.slice(i)
  const y = b.slice(i)
  return (
    x.slice(1) === y.slice(1) ||
    x.slice(1) === y ||
    x === y.slice(1) ||
    (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
  )
}

/** `ad@gmial.com` → `ad@gmail.com`; yazım hatası görünmüyorsa null */
function suggestEmail(value: string): string | null {
  const at = value.lastIndexOf('@')
  if (at < 1) return null
  const domain = value.slice(at + 1).trim().toLowerCase()
  if (REAL.has(domain)) return null
  const match = COMMON.find((d) => isOneTypo(domain, d))
  return match ? `${value.slice(0, at).trim()}@${match}` : null
}

/**
 * Kayıtta yanlış yazılan posta adresi: doğrulama e-postası hiç ulaşmaz ve hesap açılamaz. Yalnız önerir, kendisi değiştirmez.
 */
export function EmailSuggestion({ value, onAccept }: { value: string; onAccept: (email: string) => void }) {
  const suggestion = suggestEmail(value)
  if (!suggestion) return null
  return (
    <p role="status" className="auth-reveal text-sm text-muted-foreground">
      Bunu mu demek istediniz:{' '}
      <button
        type="button"
        onClick={() => onAccept(suggestion)}
        className="rounded-sm font-medium break-all text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {suggestion}
      </button>
    </p>
  )
}
