import { createElement } from 'react'
import type { LucideProps } from 'lucide-react'
import { categoryIcon } from './category-icon'

/** Ana kategorinin simgesi (adına göre seçilir; bkz. category-icon.ts). */
export function CategoryIcon({ name, ...props }: { name: string } & LucideProps) {
  return createElement(categoryIcon(name), { 'aria-hidden': true, ...props })
}
