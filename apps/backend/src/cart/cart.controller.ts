import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  cartQuantitySchema,
  guestCartSchema,
  listingNumberSchema,
  type CartChangeResponse,
  type CartCountResponse,
  type CartQuantityInput,
  type CartResponse,
  type GuestCartInput,
} from '@sepotto/shared';
import { CurrentUser, Public, type AuthUser } from '../auth/decorators.js';
import { CartService } from './cart.service.js';

/**
 * Sepet (karar #83). Oturum ister (varsayılan). Adreste kullanıcı kimliği yoktur: herkes yalnız kendi sepetini okur ve
 * değiştirir. İlan, adreste numarasıyla anılır. Yanıtlar kişiye özel: `private, no-cache`.
 */
@Controller('my/cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  /** GET /my/cart — satırlar, satın alınamayanlar ve sunucunun hesapladığı toplam */
  @Get()
  @Header('Cache-Control', 'private, no-cache')
  get(@CurrentUser() user: AuthUser): Promise<CartResponse> {
    return this.cart.get(user);
  }

  /** GET /my/cart/count — üst menüdeki rozet */
  @Get('count')
  @Header('Cache-Control', 'private, no-cache')
  count(@CurrentUser() user: AuthUser): Promise<CartCountResponse> {
    return this.cart.count(user);
  }

  /** POST /my/cart/items/1234 { quantity } — sepettekine ekler */
  @Post('items/:no')
  @HttpCode(200)
  add(
    @CurrentUser() user: AuthUser,
    @Param('no', { schema: listingNumberSchema }) no: number,
    @Body({ schema: cartQuantitySchema }) body: CartQuantityInput,
  ): Promise<CartChangeResponse> {
    return this.cart.add(user, no, body.quantity);
  }

  /** PATCH /my/cart/items/1234 { quantity } — adedi bu sayı yapar */
  @Patch('items/:no')
  setQuantity(
    @CurrentUser() user: AuthUser,
    @Param('no', { schema: listingNumberSchema }) no: number,
    @Body({ schema: cartQuantitySchema }) body: CartQuantityInput,
  ): Promise<CartChangeResponse> {
    return this.cart.setQuantity(user, no, body.quantity);
  }

  /** POST /my/cart/items/1234/save-for-later — favorilere taşır */
  @Post('items/:no/save-for-later')
  @HttpCode(204)
  async saveForLater(@CurrentUser() user: AuthUser, @Param('no', { schema: listingNumberSchema }) no: number): Promise<void> {
    await this.cart.saveForLater(user, no);
  }

  /** DELETE /my/cart/items/1234 — sepetten çıkarır; sepette değilse de 204 */
  @Delete('items/:no')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('no', { schema: listingNumberSchema }) no: number): Promise<void> {
    await this.cart.remove(user, no);
  }

  /** POST /my/cart/merge { items } — girişte misafir sepetini hesaba aktarır (aynı ürün: büyük adet, stokla sınırlı) */
  @Post('merge')
  @HttpCode(200)
  merge(@CurrentUser() user: AuthUser, @Body({ schema: guestCartSchema }) body: GuestCartInput): Promise<CartCountResponse> {
    return this.cart.merge(user, body.items);
  }

  /** DELETE /my/cart/unavailable — satın alınamayanların hepsini çıkarır */
  @Delete('unavailable')
  @HttpCode(204)
  async removeUnavailable(@CurrentUser() user: AuthUser): Promise<void> {
    await this.cart.removeUnavailable(user);
  }
}

/**
 * Misafir sepeti (karar #83 değişikliği): oturumsuz. Tarayıcıda tutulan numara + adet listesinin tutarını sunucu hesaplar; hiçbir
 * şey yazmaz. Herkese açık olmayan ilan için ilandan bilgi dönmez (CartService.preview). Varsayılan istek sınırı geçerli.
 */
@Controller('cart')
export class GuestCartController {
  constructor(private readonly cart: CartService) {}

  /** POST /cart/preview { items } */
  @Public()
  @Post('preview')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  preview(@Body({ schema: guestCartSchema }) body: GuestCartInput): Promise<CartResponse> {
    return this.cart.preview(body.items);
  }
}
