import * as React from 'react'
import { Dialog as SheetPrimitive } from 'radix-ui'
import { XIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useReturnFocus } from './use-return-focus'

/**
 * Kenardan kayan panel (shadcn/ui "sheet" ile aynı yapı, radix-ui Dialog üzerine).
 * Telefonda yönetim menüsü için. Açılınca odak panele geçer, Esc ile kapanır, arka plan kilitlenir; kapanınca odak açan öğeye döner.
 */
function Sheet(props: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger(props: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose(props: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

/** Yalnız panel açıkken kurulur: açan öğe (useReturnFocus) her açılışta yeniden alınır */
function SheetSurface({ onCloseAutoFocus, ...props }: React.ComponentProps<typeof SheetPrimitive.Content>) {
  return <SheetPrimitive.Content data-slot="sheet-content" onCloseAutoFocus={useReturnFocus(onCloseAutoFocus)} {...props} />
}

function SheetContent({
  className,
  children,
  side = 'left',
  closeClassName,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & { side?: 'left' | 'right' | 'bottom'; closeClassName?: string }) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        data-slot="sheet-overlay"
        className="fixed inset-0 z-50 bg-black/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0"
      />
      <SheetSurface
        className={cn(
          'fixed z-50 flex flex-col shadow-2xl transition ease-in-out',
          side !== 'bottom' && 'inset-y-0 h-full w-72 max-w-[85vw]',
          'data-[state=closed]:animate-out data-[state=closed]:duration-200 data-[state=open]:animate-in data-[state=open]:duration-300 motion-reduce:animate-none',
          side === 'left' &&
            'left-0 data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left',
          side === 'right' &&
            'right-0 data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right',
          // Telefonda alttan açılan çekmece (İlan Ara süzgeçleri): başparmakla ulaşılır, ekranın en çok %88'i
          side === 'bottom' &&
            'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-2xl data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom',
          className,
        )}
        {...props}
      >
        {children}
        <SheetPrimitive.Close
          className={cn(
            'absolute top-4 right-4 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            closeClassName,
          )}
        >
          <XIcon className="size-5" />
          <span className="sr-only">Kapat</span>
        </SheetPrimitive.Close>
      </SheetSurface>
    </SheetPrimitive.Portal>
  )
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn('font-semibold', className)} {...props} />
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  )
}

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger }
