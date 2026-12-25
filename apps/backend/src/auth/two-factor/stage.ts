import { TWO_FACTOR_HOURS, isHalfSession, isStaff, type Role, type SessionUser, type TwoFactorStage } from '@sepotto/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { liveEnvReason } from '../../live/live.js';
import { staffAccess } from '../permissions.js';

/** Canlıda her ekip hesabı kurmak zorunda. Ayar yerelde de zorunlu kılabilir; zorunluluğu KALDIRAN bir ayar yoktur. */
export const twoFactorRequired = () => process.env.REQUIRE_TWO_FACTOR?.trim() === '1' || liveEnvReason() !== null;

export function stageOf(role: Role, enabledAt: Date | null | undefined, twoFactorAt: Date | null): TwoFactorStage {
  if (!isStaff(role)) return 'none';
  if (enabledAt) return twoFactorAt ? 'on' : 'code';
  return twoFactorRequired() ? 'setup' : 'none';
}

export async function readStage(
  db: Pick<Prisma.TransactionClient, 'twoFactor'>,
  user: { id: string; role: Role },
  twoFactorAt: Date | null,
): Promise<TwoFactorStage> {
  if (!isStaff(user.role)) return 'none';
  const row = await db.twoFactor.findUnique({ where: { userId: user.id }, select: { enabledAt: true } });
  return stageOf(user.role, row?.enabledAt, twoFactorAt);
}

/** Yönetim uçları için kodun süresi doldu mu? (yalnız 'on') */
export const codeExpired = (twoFactorAt: Date | null, now = Date.now()) =>
  twoFactorAt === null || now - twoFactorAt.getTime() > TWO_FACTOR_HOURS * 3_600_000;

/** Kişiye gösterilen yetkiler: ikinci adım eksikse hiçbiri */
export async function sessionAccess(
  db: Pick<Prisma.TransactionClient, 'user'>,
  user: { id: string; role: Role },
  stage: TwoFactorStage,
): Promise<Pick<SessionUser, 'staffRole' | 'permissions' | 'twoFactor'>> {
  if (isHalfSession(stage)) return { staffRole: null, permissions: [], twoFactor: stage };
  return { ...(await staffAccess(db, user)), twoFactor: stage };
}
