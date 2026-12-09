import { Module } from '@nestjs/common';
import { FavoritesModule } from '../favorites/favorites.module.js';
import { CartController, GuestCartController } from './cart.controller.js';
import { CartService } from './cart.service.js';

// Sepet (karar #83). "Favorilere taşı" Favoriler'in kurallarını aynen kullanır.
@Module({
  imports: [FavoritesModule],
  controllers: [CartController, GuestCartController],
  providers: [CartService],
})
export class CartModule {}
