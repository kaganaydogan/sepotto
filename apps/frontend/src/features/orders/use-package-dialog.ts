import { useState } from 'react'
import type { PackageCoreView, ReturnView } from '@sepotto/shared'

export type PackageDialogKind =
  | 'deliver'
  | 'buyer-cancel'
  | 'missing'
  | 'return'
  | 'withdraw-return'
  | 'ship-return'
  | 'dispute'
  | 'ship'
  | 'seller-cancel'
  | 'resend'
  | 'refund'
  | 'contest'
  | 'approve-return'
  | 'reject-return'
  | 'receive-return'
  | 'return-problem'

export interface DialogTarget {
  kind: PackageDialogKind
  pkg: PackageCoreView
  /** İade işlemlerinde: hangi iade */
  ret?: ReturnView
  /** Her açılışta yeni: form temiz başlar */
  key: number
}

export type PackageActionHandler<P extends PackageCoreView> = (kind: PackageDialogKind, pkg: P, ret?: ReturnView) => void

/** Paket işlemlerinin penceresi: kapanırken içerik durur (kapanma geçişinde boşalmaz) */
export function usePackageDialog() {
  const [state, setState] = useState<{ target: DialogTarget | null; open: boolean }>({ target: null, open: false })
  return {
    ...state,
    show: (kind: PackageDialogKind, pkg: PackageCoreView, ret?: ReturnView) =>
      setState({ target: { kind, pkg, ret, key: Date.now() }, open: true }),
    close: () => setState((s) => ({ ...s, open: false })),
  }
}
