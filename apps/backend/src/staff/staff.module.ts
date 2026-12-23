import { Module } from '@nestjs/common';
import { StaffPermissionsService } from './staff-permissions.service.js';
import { StaffRolesService } from './staff-roles.service.js';
import { PermissionRequestsController, StaffMembersController, StaffRolesController } from './staff.controller.js';

// Karar #104 · Yönetim › Roller ve yetkiler (yalnız Sistem Yöneticisi; yetki istemek bütün ekibe açık)
@Module({
  controllers: [StaffRolesController, StaffMembersController, PermissionRequestsController],
  providers: [StaffRolesService, StaffPermissionsService],
})
export class StaffModule {}
