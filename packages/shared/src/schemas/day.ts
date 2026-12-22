import { z } from 'zod';
import { isIsoDay } from '../report-range.js';

/** Liste süzgeçlerindeki gün (Türkiye günü, YYYY-AA-GG); boş bırakılabilir */
export const isoDayField = z.string().refine(isIsoDay, 'Geçersiz tarih').optional();

/** Gün aralığı alanları (iki uç dahil); şemaya `dayOrder` ile birlikte eklenir */
export const dayRangeFields = { from: isoDayField, to: isoDayField };
export const dayOrder = (v: { from?: string; to?: string }) => !v.from || !v.to || v.from <= v.to;
export const DAY_ORDER_ERROR = { path: ['to'], message: 'Bitiş tarihi başlangıçtan önce olamaz' };
