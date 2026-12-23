import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  ChangeRoleInput,
  CreatePermissionRequestInput,
  CreateStaffRoleInput,
  DeleteStaffRoleInput,
  ExtraPermissionRow,
  GrantPermissionsInput,
  MyStaffAccess,
  PermissionRequestView,
  StaffMember,
  StaffRoleHistoryEntry,
  StaffRolePermissionsInput,
  StaffRoleView,
  StaffRolesResponse,
  UpdateStaffRoleInput,
  UpdateUserPermissionsInput,
  UserPermissionsView,
} from '@sepotto/shared'
import { withReauth } from '@/features/admin/reauth'
import { INBOX_KEY } from '@/features/admin/inbox'
import { api } from '@/lib/api'

/** Karar #104 · Roller ve yetkiler. Bütün anahtarlar ['admin-staff', ...] altında: her değişiklikten sonra hepsi birlikte yenilenir. */
const KEY = ['admin-staff'] as const
const path = (id: string) => encodeURIComponent(id)

export const useStaffRoles = () =>
  useQuery({ queryKey: [...KEY, 'roles'], queryFn: () => api<StaffRolesResponse>('/admin/roles') })

export const useStaffMembers = () =>
  useQuery({ queryKey: [...KEY, 'members'], queryFn: () => api<StaffMember[]>('/admin/staff', { expect: 'array' }) })

export const useRoleHistory = (id: string) =>
  useQuery({
    queryKey: [...KEY, 'history', id],
    queryFn: () => api<StaffRoleHistoryEntry[]>(`/admin/roles/${path(id)}/history`, { expect: 'array' }),
  })

export const useExtraPermissions = (ended: boolean) =>
  useQuery({
    queryKey: [...KEY, 'extras', ended],
    queryFn: () => api<ExtraPermissionRow[]>(`/admin/staff/permissions?durum=${ended ? 'biten' : 'gecerli'}`, { expect: 'array' }),
  })

export const usePermissionRequests = (open: boolean, enabled = true) =>
  useQuery({
    enabled,
    queryKey: [...KEY, 'requests', open],
    queryFn: () => api<PermissionRequestView[]>(`/admin/permission-requests?durum=${open ? 'acik' : 'sonuclanan'}`, { expect: 'array' }),
  })

export const useUserPermissions = (id: string) =>
  useQuery({ queryKey: [...KEY, 'user', id], queryFn: () => api<UserPermissionsView>(`/admin/staff/${path(id)}/permissions`) })

export const useMyAccess = () =>
  useQuery({ queryKey: [...KEY, 'mine'], queryFn: () => api<MyStaffAccess>('/admin/permission-requests/mine') })

function useStaffRefresh() {
  const queryClient = useQueryClient()
  return () => {
    for (const queryKey of [KEY, ['admin-users'], ['admin-audit'], ['admin-activity'], INBOX_KEY]) {
      void queryClient.invalidateQueries({ queryKey })
    }
  }
}

/** Yetki dağıtan işlem: şifre doğrulaması istenebilir; hata olsa da ekran tazelenir (başkası değiştirmiş olabilir) */
function useStaffMutation<V, R>(run: (v: V) => Promise<R>) {
  const refresh = useStaffRefresh()
  return useMutation({ mutationFn: (v: V) => withReauth(() => run(v)), onSettled: refresh })
}

export const useCreateRole = () =>
  useStaffMutation((body: CreateStaffRoleInput) => api<StaffRoleView>('/admin/roles', { method: 'POST', body }))
export const useUpdateRole = () =>
  useStaffMutation(({ id, body }: { id: string; body: UpdateStaffRoleInput }) =>
    api<StaffRoleView>(`/admin/roles/${path(id)}`, { method: 'PATCH', body }),
  )
export const useRolePermissions = () =>
  useStaffMutation(({ id, body }: { id: string; body: StaffRolePermissionsInput }) =>
    api<StaffRoleView>(`/admin/roles/${path(id)}/permissions`, { method: 'PUT', body }),
  )
export const useDeleteRole = () =>
  useStaffMutation(({ id, body }: { id: string; body: DeleteStaffRoleInput }) =>
    api<void>(`/admin/roles/${path(id)}/delete`, { method: 'POST', body }),
  )
export const useGrantPermissions = () =>
  useStaffMutation((body: GrantPermissionsInput) => api<void>('/admin/staff/permissions', { method: 'POST', body }))
export const useUpdatePermissions = () =>
  useStaffMutation(({ id, body }: { id: string; body: UpdateUserPermissionsInput }) =>
    api<UserPermissionsView>(`/admin/staff/${path(id)}/permissions`, { method: 'POST', body }),
  )
export const useAssignRole = () =>
  useStaffMutation(({ id, body }: { id: string; body: ChangeRoleInput }) => api(`/admin/users/${path(id)}/role`, { method: 'POST', body }))
export const useRejectRequest = () =>
  useStaffMutation(({ id, reason }: { id: string; reason: string }) =>
    api<void>(`/admin/permission-requests/${path(id)}/reject`, { method: 'POST', body: { reason } }),
  )

export const useSendRequest = () =>
  useStaffMutation((body: CreatePermissionRequestInput) => api<PermissionRequestView>('/admin/permission-requests', { method: 'POST', body }))
export const useWithdrawRequest = () =>
  useStaffMutation(() => api<void>('/admin/permission-requests/mine/withdraw', { method: 'POST' }))
