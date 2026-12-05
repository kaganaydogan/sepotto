import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { sellerHandleSchema, sellerPageQuerySchema, type SellerPage, type SellerPageQuery } from '@sepotto/shared';
import { CurrentUser, Public, type AuthUser } from '../auth/decorators.js';
import { SellerPageService } from './seller-page.service.js';

/**
 * Karar #81 · GET /sellers/:handle?page=2 — herkese açık satıcı sayfası. Giriş gerekmez. Kartlardaki "Sizin ilanınız"
 * görüntüleyene göre değişir: ara sunucular saklamasın diye `private, no-cache` (ilan sayfasıyla aynı).
 */
@Controller('sellers')
export class SellersController {
  constructor(private readonly sellers: SellerPageService) {}

  @Public()
  @Header('Cache-Control', 'private, no-cache')
  @Get(':handle')
  get(
    @CurrentUser() viewer: AuthUser | undefined,
    @Param('handle', { schema: sellerHandleSchema }) handle: string,
    @Query({ schema: sellerPageQuerySchema }) query: SellerPageQuery,
  ): Promise<SellerPage> {
    return this.sellers.get(viewer, handle, query.page);
  }
}
