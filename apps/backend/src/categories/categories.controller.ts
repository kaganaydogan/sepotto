import { Controller, Get, Header } from '@nestjs/common';
import type { CategoryOption } from '@sepotto/shared';
import { Public } from '../auth/decorators.js';
import { CategoriesService } from './categories.service.js';

/**
 * Herkes (karar #63): vitrinde gezerken, ilan verirken ve ararken seçilebilen AKTİF kategoriler.
 * Pasif kategori ve pasif alan bu listede hiç yer almaz (karar #32, #33).
 */
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Public()
  @Header('Cache-Control', 'private, no-cache')
  @Get()
  list(): Promise<CategoryOption[]> {
    return this.categories.activeOptions();
  }
}
