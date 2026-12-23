import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  createPermissionRequestSchema,
  createStaffRoleSchema,
  deleteStaffRoleSchema,
  extraPermissionsQuerySchema,
  grantPermissionsSchema,
  permissionRequestIdSchema,
  permissionRequestsQuerySchema,
  rejectPermissionRequestSchema,
  staffRoleIdSchema,
  staffRolePermissionsSchema,
  updateStaffRoleSchema,
  updateUserPermissionsSchema,
  userIdSchema,
  type CreatePermissionRequestInput,
  type CreateStaffRoleInput,
  type DeleteStaffRoleInput,
  type ExtraPermissionsQuery,
  type GrantPermissionsInput,
  type PermissionRequestsQuery,
  type RejectPermissionRequestInput,
  type StaffRolePermissionsInput,
  type UpdateStaffRoleInput,
  type UpdateUserPermissionsInput,
} from '@sepotto/shared';
import { CurrentUser, RecentAuth, Roles, Staff, type AuthUser } from '../auth/decorators.js';
import { StaffPermissionsService } from './staff-permissions.service.js';
import { StaffRolesService } from './staff-roles.service.js';

/**
 * Karar #104 · Yönetim › Roller ve yetkiler. Yetki dağıtan her uç YALNIZ Sistem Yöneticisine açıktır (devredilemez) ve son 15 dakikada
 * doğrulanmış şifre ister; servis, işlemi yapanın yöneticiliğini kilit altında yeniden doğrular.
 */
@Roles('ADMIN')
@Controller('admin/roles')
export class StaffRolesController {
  constructor(private readonly roles: StaffRolesService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list() {
    return this.roles.list();
  }

  @Get(':id/history')
  @Header('Cache-Control', 'private, no-store')
  history(@Param('id', { schema: staffRoleIdSchema }) id: string) {
    return this.roles.history(id);
  }

  @Post()
  @RecentAuth()
  create(@CurrentUser() actor: AuthUser, @Body({ schema: createStaffRoleSchema }) body: CreateStaffRoleInput) {
    return this.roles.create(actor, body);
  }

  @Patch(':id')
  @RecentAuth()
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: staffRoleIdSchema }) id: string,
    @Body({ schema: updateStaffRoleSchema }) body: UpdateStaffRoleInput,
  ) {
    return this.roles.update(actor, id, body);
  }

  @Put(':id/permissions')
  @RecentAuth()
  setPermissions(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: staffRoleIdSchema }) id: string,
    @Body({ schema: staffRolePermissionsSchema }) body: StaffRolePermissionsInput,
  ) {
    return this.roles.setPermissions(actor, id, body);
  }

  /** Gövde taşıdığı için DELETE değil POST (gerekçe ve kişilerin taşınacağı rol) */
  @Post(':id/delete')
  @RecentAuth()
  @HttpCode(204)
  async remove(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: staffRoleIdSchema }) id: string,
    @Body({ schema: deleteStaffRoleSchema }) body: DeleteStaffRoleInput,
  ): Promise<void> {
    await this.roles.remove(actor, id, body);
  }
}

@Roles('ADMIN')
@Controller('admin/staff')
export class StaffMembersController {
  constructor(private readonly permissions: StaffPermissionsService) {}

  /** GET /admin/staff — ekip ve etkin yetkileri */
  @Get()
  @Header('Cache-Control', 'private, no-store')
  members() {
    return this.permissions.members();
  }

  /** GET /admin/staff/permissions?durum=gecerli|biten */
  @Get('permissions')
  @Header('Cache-Control', 'private, no-store')
  extras(@Query({ schema: extraPermissionsQuerySchema }) query: ExtraPermissionsQuery) {
    return this.permissions.extras(query.durum === 'biten');
  }

  @Post('permissions')
  @RecentAuth()
  @HttpCode(204)
  async grant(@CurrentUser() actor: AuthUser, @Body({ schema: grantPermissionsSchema }) body: GrantPermissionsInput): Promise<void> {
    await this.permissions.grant(actor, body);
  }

  @Get(':id/permissions')
  @Header('Cache-Control', 'private, no-store')
  ofUser(@Param('id', { schema: userIdSchema }) id: string) {
    return this.permissions.ofUser(id);
  }

  @Post(':id/permissions')
  @RecentAuth()
  @HttpCode(200)
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: updateUserPermissionsSchema }) body: UpdateUserPermissionsInput,
  ) {
    return this.permissions.update(actor, id, body);
  }
}

@Roles('ADMIN')
@Controller('admin/permission-requests')
export class PermissionRequestsController {
  constructor(private readonly permissions: StaffPermissionsService) {}

  /** GET /admin/permission-requests?durum=acik|sonuclanan */
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Query({ schema: permissionRequestsQuerySchema }) query: PermissionRequestsQuery) {
    return this.permissions.requests(query.durum === 'acik');
  }

  /** Oturumdaki ekip üyesinin yetkileri ve istekleri */
  @Staff()
  @Get('mine')
  @Header('Cache-Control', 'private, no-store')
  mine(@CurrentUser() viewer: AuthUser) {
    return this.permissions.mine(viewer);
  }

  @Staff()
  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  request(@CurrentUser() viewer: AuthUser, @Body({ schema: createPermissionRequestSchema }) body: CreatePermissionRequestInput) {
    return this.permissions.request(viewer, body);
  }

  @Staff()
  @Post('mine/withdraw')
  @HttpCode(204)
  async withdraw(@CurrentUser() viewer: AuthUser): Promise<void> {
    await this.permissions.withdraw(viewer);
  }

  /** Reddet. Onay, yetkinin verilmesidir: POST /admin/staff/permissions { requestId } */
  @Post(':id/reject')
  @HttpCode(204)
  async reject(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: permissionRequestIdSchema }) id: string,
    @Body({ schema: rejectPermissionRequestSchema }) body: RejectPermissionRequestInput,
  ): Promise<void> {
    await this.permissions.reject(actor, id, body.reason);
  }
}
