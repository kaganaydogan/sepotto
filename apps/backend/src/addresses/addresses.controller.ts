import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { addressIdSchema, addressInputSchema, type Address, type AddressData } from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { AddressesService } from './addresses.service.js';

/**
 * Adreslerim (karar #84). Oturum ister (varsayılan). Adreste kullanıcı kimliği yoktur: herkes yalnız kendi adreslerini
 * okur ve değiştirir. Yanıtlar kişisel veri içerir: `private, no-store`.
 */
@Controller('my/addresses')
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  /** GET /my/addresses — varsayılan önce */
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthUser): Promise<Address[]> {
    return this.addresses.list(user);
  }

  /** POST /my/addresses */
  @Post()
  @Header('Cache-Control', 'private, no-store')
  create(@CurrentUser() user: AuthUser, @Body({ schema: addressInputSchema }) body: AddressData): Promise<Address> {
    return this.addresses.create(user, body);
  }

  /** PATCH /my/addresses/:id */
  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: addressIdSchema }) id: string,
    @Body({ schema: addressInputSchema }) body: AddressData,
  ): Promise<Address> {
    return this.addresses.update(user, id, body);
  }

  /** DELETE /my/addresses/:id */
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: addressIdSchema }) id: string): Promise<void> {
    await this.addresses.remove(user, id);
  }

  /** POST /my/addresses/:id/default */
  @Post(':id/default')
  @HttpCode(204)
  async setDefault(@CurrentUser() user: AuthUser, @Param('id', { schema: addressIdSchema }) id: string): Promise<void> {
    await this.addresses.setDefault(user, id);
  }
}
