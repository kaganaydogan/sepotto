import { CircleQuestionMarkIcon, ImageIcon, MessageCircleIcon, StarIcon } from 'lucide-react'
import { type ReportReason, type ReportTarget } from '@sepotto/shared'
import { cn } from '@/lib/utils'

/** Vakanın küçük görseli: ilan fotoğrafı; değerlendirmede yıldız, soruda soru işareti, mesajda balon işareti köşede */
export function CaseThumb({ type, url, className }: { type: ReportTarget; url: string | null; className?: string }) {
  return (
    <span className={cn('relative grid size-9.5 shrink-0 place-items-center rounded-[5px] bg-muted', className)}>
      <span className="absolute inset-0 overflow-hidden rounded-[5px]">
        {url ? <img src={url} alt="" loading="lazy" className="size-full object-cover" /> : null}
      </span>
      {!url && <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
      {type !== 'LISTING' && (
        <span
          aria-hidden
          className={cn(
            'absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full ring-2 ring-card',
            type === 'REVIEW' ? 'bg-rating text-white' : 'bg-info text-white',
          )}
        >
          {type === 'REVIEW' ? (
            <StarIcon className="size-2.5 fill-current" />
          ) : type === 'QUESTION' ? (
            <CircleQuestionMarkIcon className="size-3" />
          ) : (
            <MessageCircleIcon className="size-2.5" />
          )}
        </span>
      )}
    </span>
  )
}

/** Listede ve dosyada kırmızı yazılan ağır nedenler */
export const URGENT_REASONS: ReportReason[] = ['FRAUD', 'OFF_PLATFORM', 'PROHIBITED_ITEM', 'COUNTERFEIT']
