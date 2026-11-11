import { Controller, Get } from '@nestjs/common';
import type { CategoryOption } from '@sepotto/shared';
import { CategoriesService } from './categories.service.js';

/**
 * Oturum açmış her kullanıcı (üye dahil): ilan verirken ve ararken seçilebilen AKTİF kategoriler.
 * Pasif kategori ve pasif alan bu listede hiç yer almaz (karar #32, #33).
 */
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list(): Promise<CategoryOption[]> {
    return this.categories.activeOptions();
  }
}
