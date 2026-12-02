import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put } from '@nestjs/common';
import {
  listingNumberSchema,
  removeFavoritesSchema,
  type FavoriteListResponse,
  type FavoriteNumbersResponse,
  type RemoveFavoritesInput,
} from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { FavoritesService } from './favorites.service.js';

/**
 * Favorilerim (karar #79). Oturum ister (varsayılan); her rol kendi listesini kullanır. Adreste kullanıcı
 * kimliği yoktur: herkes yalnız kendi favorilerini okur ve değiştirir. İlan, adreste numarasıyla anılır (İlan Detay gibi).
 */
@Controller('my/favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  /** GET /my/favorites — bütün liste, son eklenen önce */
  @Get()
  @Header('Cache-Control', 'private, no-cache')
  list(@CurrentUser() user: AuthUser): Promise<FavoriteListResponse> {
    return this.favorites.list(user);
  }

  /** GET /my/favorites/numbers — kalplerin durumu için yalnız ilan numaraları; `:no`dan önce durmalı */
  @Get('numbers')
  @Header('Cache-Control', 'private, no-cache')
  numbers(@CurrentUser() user: AuthUser): Promise<FavoriteNumbersResponse> {
    return this.favorites.numbers(user);
  }

  /** PUT /my/favorites/1234 — favoriye ekler; zaten ekliyse değişiklik yok */
  @Put(':no')
  @HttpCode(204)
  async add(@CurrentUser() user: AuthUser, @Param('no', { schema: listingNumberSchema }) no: number): Promise<void> {
    await this.favorites.add(user, no);
  }

  /** POST /my/favorites/remove — Favorilerim'in geri alınabilir çıkarması: birden çok ilan tek istekte, başlatan hesaba bağlı */
  @Post('remove')
  @HttpCode(204)
  async removeMany(@CurrentUser() user: AuthUser, @Body({ schema: removeFavoritesSchema }) body: RemoveFavoritesInput): Promise<void> {
    await this.favorites.removeMany(user, body);
  }

  /** DELETE /my/favorites/1234 — favoriden çıkarır; favoride değilse de 204 */
  @Delete(':no')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('no', { schema: listingNumberSchema }) no: number): Promise<void> {
    await this.favorites.remove(user, no);
  }
}
