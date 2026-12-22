import { availableUserActions, checkUserAction, USER_STATUSES, type Role, type UserStatus } from '@sepotto/shared';

/** Hesap durum makinesi (karar tablosu #20–#21): her durumda hangi işlem yapılabilir? */
describe('checkUserAction', () => {
  const ADMIN_ID = 'yonetici';
  const target = (status: UserStatus, role: Role = 'MEMBER') => ({ id: 'hedef', status, role });

  it('her durumda yalnız izinli işlemler açık', () => {
    const expected: Record<UserStatus, string[]> = {
      PENDING: ['APPROVE', 'REJECT'],
      ACTIVE: ['SUSPEND'],
      SUSPENDED: ['ACTIVATE'],
      REJECTED: [], // ret kesindir (karar #9)
      FROZEN: ['SUSPEND'], // üye kendisi açar; dondurmak askıdan kaçırmaz; silme talebi ayrı uçla (karar #91)
      DELETED: [],
    };
    for (const status of USER_STATUSES) {
      expect(availableUserActions(target(status), ADMIN_ID)).toEqual(expected[status]);
    }
  });

  it('kendi hesabına hiçbir işlem yapılamaz', () => {
    for (const status of USER_STATUSES) {
      expect(availableUserActions({ id: ADMIN_ID, status, role: 'ADMIN' }, ADMIN_ID)).toEqual([]);
    }
    expect(checkUserAction('SUSPEND', { id: ADMIN_ID, status: 'ACTIVE', role: 'ADMIN' }, ADMIN_ID)).toBe('SELF');
  });

  it('ADMIN askıya alınamaz; moderatör alınabilir', () => {
    expect(checkUserAction('SUSPEND', target('ACTIVE', 'ADMIN'), ADMIN_ID)).toBe('PROTECTED');
    expect(checkUserAction('SUSPEND', target('ACTIVE', 'MODERATOR'), ADMIN_ID)).toBeNull();
  });

  it('yanlış durumdaki işlem INVALID_STATE döner', () => {
    expect(checkUserAction('APPROVE', target('ACTIVE'), ADMIN_ID)).toBe('INVALID_STATE');
    expect(checkUserAction('ACTIVATE', target('REJECTED'), ADMIN_ID)).toBe('INVALID_STATE');
  });
});
