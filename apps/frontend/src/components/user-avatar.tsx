import { cn } from '@/lib/utils'

/** Baş harflerden oluşan kullanıcı simgesi: "Ayşe Yılmaz" → "AY" */
export function UserAvatar({
  firstName,
  lastName,
  size = 'md',
  className,
}: {
  firstName: string
  lastName: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  const initials = `${firstName.charAt(0)}${lastName.charAt(0)}`.toLocaleUpperCase('tr')
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary ring-1 ring-primary/15 select-none',
        size === 'sm' && 'size-8 text-xs',
        size === 'md' && 'size-10 text-sm',
        size === 'lg' && 'size-14 text-lg',
        className,
      )}
    >
      {initials}
    </span>
  )
}
