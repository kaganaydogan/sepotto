import { useState } from 'react'
import { toast } from 'sonner'
import { CheckIcon, CopyIcon } from 'lucide-react'

/** Kopyalandığını düğmenin kendisi söyler */
export function useCopy(text: string) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Kopyalanamadı')
    }
  }
  return { copied, copy, Icon: copied ? CheckIcon : CopyIcon }
}
