import { cn } from '@/lib/utils'

/** 2. adımdaki yüzen etiketli alanların ortak görünümü (input, textarea, select). Etiket için `peer` şart. */
export const FLOAT_INPUT =
  'peer w-full rounded-md border border-input bg-card px-3.5 pt-5 text-base transition-[border-color,box-shadow] outline-none placeholder:text-transparent hover:border-foreground/50 focus:border-primary focus:ring-4 focus:ring-primary/15 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/15'

export const FLOAT_SELECT = cn(FLOAT_INPUT, 'h-14 cursor-pointer appearance-none bg-[position:right_1rem_center] bg-no-repeat pr-10')

/** Seçim kutusunun oku (tarayıcının kendi oku gizlenir: bütün tarayıcılarda aynı görünsün) */
export const SELECT_CHEVRON: React.CSSProperties = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%2314211F' stroke-width='1.6'/%3E%3C/svg%3E\")",
}
