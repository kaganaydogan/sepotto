import type { ReactNode } from 'react'
import { useDocumentTitle } from '@/lib/document-title'

interface AuthShellProps {
  /** Başlık; tarayıcı sekmesinin adı da olur */
  title: string
  description?: ReactNode
  /** Formun altındaki satır (ör. "Hesabınız yok mu? Kayıt Ol") */
  footer?: ReactNode
  /** Başlığın üstünde gösterilecek simge (ör. başarı ekranı) */
  icon?: ReactNode
  children?: ReactNode
}

/**
 * Giriş Yap / Kayıt Ol ve benzeri ekranların başlık + içerik + alt satır düzeni.
 * Sayfa iskeleti (fotoğraf alanı, tam ekran) app/layouts/auth-layout.tsx içinde.
 */
export function AuthShell({ title, description, footer, icon, children }: AuthShellProps) {
  useDocumentTitle(title)
  return (
    <section className="auth-shell">
      <header className="space-y-2">
        {icon}
        <h1 className="auth-title leading-tight font-semibold tracking-[-0.03em]">{title}</h1>
        {description && <p className="text-[0.95rem] leading-relaxed text-muted-foreground">{description}</p>}
      </header>
      {children}
      {footer && <footer className="text-center text-[0.95rem] text-muted-foreground">{footer}</footer>}
    </section>
  )
}
