import type { ReactNode } from 'react'

interface AuthShellProps {
  title: ReactNode
  description?: ReactNode
  /** Formun altındaki satır (ör. "Hesabınız yok mu? Kayıt Ol") */
  footer?: ReactNode
  /** Başlığın üstünde gösterilecek simge (ör. başarı ekranı) */
  icon?: ReactNode
  children?: ReactNode
}

/**
 * Giriş Yap / Kayıt Ol formlarının başlık + içerik + alt satır düzeni.
 * Sayfa iskeleti (logo alanı, tam ekran) app/layouts/auth-layout.tsx içinde.
 */
export function AuthShell({ title, description, footer, icon, children }: AuthShellProps) {
  return (
    <section>
      <header className="mb-5 space-y-1.5">
        {icon}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </header>
      {children}
      {footer && <p className="mt-5 border-t pt-4 text-center text-sm text-muted-foreground">{footer}</p>}
    </section>
  )
}
