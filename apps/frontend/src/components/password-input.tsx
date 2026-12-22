import { useState, type ComponentProps, type KeyboardEvent } from 'react'
import { EyeIcon, EyeOffIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/** Göster/gizle düğmeli şifre alanı (Kayıt Ol, Giriş Yap, Yeni Şifre, Ayarlar). Caps Lock açıkken altında uyarır. */
export function PasswordInput({ className, onBlur, ...props }: Omit<ComponentProps<'input'>, 'type' | 'onKeyDown' | 'onKeyUp'>) {
  const [visible, setVisible] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  // Tarayıcının otomatik doldurması da tuş olayı gönderebilir ama içinde tuş bilgisi olmaz
  const checkCaps = ({ nativeEvent: e }: KeyboardEvent) => setCapsLock(e instanceof globalThis.KeyboardEvent && e.getModifierState('CapsLock'))

  return (
    <div>
      <div className="relative">
        <Input
          {...props}
          onKeyDown={checkCaps}
          onKeyUp={checkCaps}
          onBlur={(e) => {
            setCapsLock(false)
            onBlur?.(e)
          }}
          type={visible ? 'text' : 'password'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={cn('pr-9', className)}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground"
          aria-label={visible ? 'Şifreyi gizle' : 'Şifreyi göster'}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </Button>
      </div>
      {capsLock && (
        <p role="status" className="auth-reveal pt-1.5 text-sm text-warning-strong">
          Caps Lock açık
        </p>
      )}
    </div>
  )
}
