import {
  ChartColumnIcon,
  ClipboardCheckIcon,
  FlagIcon,
  FolderTreeIcon,
  HistoryIcon,
  MessageSquareIcon,
  PackageIcon,
  SettingsIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react'
import type { PermissionAreaKey } from '@sepotto/shared'

/** Yan menüdeki simgelerle aynı */
export const AREA_ICONS: Record<PermissionAreaKey, LucideIcon> = {
  listing: ClipboardCheckIcon,
  report: FlagIcon,
  content: MessageSquareIcon,
  order: PackageIcon,
  user: UsersIcon,
  category: FolderTreeIcon,
  statistics: ChartColumnIcon,
  audit: HistoryIcon,
  setting: SettingsIcon,
}
