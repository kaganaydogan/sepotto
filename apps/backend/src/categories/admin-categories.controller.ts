import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  categoryIdSchema,
  categoryInstallmentsSchema,
  createCategorySchema,
  createFieldSchema,
  fieldIdSchema,
  moveCategorySchema,
  renameCategorySchema,
  reorderSchema,
  updateFieldSchema,
  type CategoryInstallmentsInput,
  type CreateCategoryInput,
  type CreateFieldData,
  type MoveCategoryInput,
  type RenameCategoryInput,
  type ReorderInput,
  type UpdateFieldData,
} from '@sepotto/shared';
import { CurrentUser, Can, type AuthUser } from '../auth/decorators.js';
import { CategoriesService } from './categories.service.js';

/**
 * Yönetim › Kategoriler. Bütün uçlar YALNIZ Sistem Yöneticisine açık (karar #30);
 * moderatör ve üye 403 alır. Kategori veya alanı SİLEN bir uç bilerek YOK (karar #32, #33).
 */
@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  /** GET /admin/categories — bütün ağaç (pasifler dahil) */
  @Can('category.view')
  @Get()
  tree() {
    return this.categories.tree();
  }

  @Can('category.view')
  @Get(':id')
  detail(@Param('id', { schema: categoryIdSchema }) id: string) {
    return this.categories.detail(id);
  }

  /** Yeni ana kategori ({ name }) veya alt kategori ({ name, parentId }) */
  @Can('category.edit')
  @Post()
  create(@CurrentUser() actor: AuthUser, @Body({ schema: createCategorySchema }) body: CreateCategoryInput) {
    return this.categories.create(actor, body);
  }

  /** Yeniden adlandır */
  @Can('category.edit')
  @Patch(':id')
  rename(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: categoryIdSchema }) id: string,
    @Body({ schema: renameCategorySchema }) body: RenameCategoryInput,
  ) {
    return this.categories.rename(actor, id, body.name);
  }

  /** Karar #94 · Taksit sınırı (0–12; null = sınır yok) */
  @Can('category.installments')
  @Patch(':id/installments')
  setInstallments(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: categoryIdSchema }) id: string,
    @Body({ schema: categoryInstallmentsSchema }) body: CategoryInstallmentsInput,
  ) {
    return this.categories.setInstallments(actor, id, body.maxInstallments);
  }

  /** Alt kategoriyi başka bir ana kategoriye bağla */
  @Can('category.edit')
  @Post(':id/move')
  @HttpCode(200)
  move(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: categoryIdSchema }) id: string,
    @Body({ schema: moveCategorySchema }) body: MoveCategoryInput,
  ) {
    return this.categories.move(actor, id, body.parentId);
  }

  @Can('category.edit')
  @Post(':id/reorder')
  @HttpCode(200)
  reorder(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: categoryIdSchema }) id: string,
    @Body({ schema: reorderSchema }) body: ReorderInput,
  ) {
    return this.categories.reorder(actor, id, body);
  }

  @Can('category.toggle')
  @Post(':id/deactivate')
  @HttpCode(200)
  deactivate(@CurrentUser() actor: AuthUser, @Param('id', { schema: categoryIdSchema }) id: string) {
    return this.categories.setActive(actor, id, false);
  }

  @Can('category.toggle')
  @Post(':id/activate')
  @HttpCode(200)
  activate(@CurrentUser() actor: AuthUser, @Param('id', { schema: categoryIdSchema }) id: string) {
    return this.categories.setActive(actor, id, true);
  }

  // ───────────── Özel alanlar ─────────────

  @Can('category.edit')
  @Post(':id/fields')
  createField(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: categoryIdSchema }) id: string,
    @Body({ schema: createFieldSchema }) body: CreateFieldData,
  ) {
    return this.categories.createField(actor, id, body);
  }

  @Can('category.edit')
  @Patch(':id/fields/:fieldId')
  updateField(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: categoryIdSchema }) id: string,
    @Param('fieldId', { schema: fieldIdSchema }) fieldId: string,
    @Body({ schema: updateFieldSchema }) body: UpdateFieldData,
  ) {
    return this.categories.updateField(actor, id, fieldId, body);
  }

  @Can('category.edit')
  @Post(':id/fields/:fieldId/reorder')
  @HttpCode(200)
  reorderField(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: categoryIdSchema }) id: string,
    @Param('fieldId', { schema: fieldIdSchema }) fieldId: string,
    @Body({ schema: reorderSchema }) body: ReorderInput,
  ) {
    return this.categories.reorderField(actor, id, fieldId, body);
  }

  @Can('category.toggle')
  @Post(':id/fields/:fieldId/deactivate')
  @HttpCode(200)
  deactivateField(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: categoryIdSchema }) id: string,
    @Param('fieldId', { schema: fieldIdSchema }) fieldId: string,
  ) {
    return this.categories.setFieldActive(actor, id, fieldId, false);
  }

  @Can('category.toggle')
  @Post(':id/fields/:fieldId/activate')
  @HttpCode(200)
  activateField(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: categoryIdSchema }) id: string,
    @Param('fieldId', { schema: fieldIdSchema }) fieldId: string,
  ) {
    return this.categories.setFieldActive(actor, id, fieldId, true);
  }
}
