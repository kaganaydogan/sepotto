import { availableUserActions, checkUserAction, USER_STATUSES, type Role, type UserStatus } from '@sepotto/shared';

/** Hesap durum makinesi (karar tablosu #20–#21): her durumda hangi işlem yapılabilir? */
describe('checkUserAction', () => {
  const ADMIN = { id: 'yonetici', role: 'ADMIN' } as const;
  const STAFF = { id: 'ekip', role: 'MODERATOR' } as const;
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
      expect(availableUserActions(target(status), ADMIN)).toEqual(expected[status]);
    }
  });

  it('kendi hesabına hiçbir işlem yapılamaz', () => {
    for (const status of USER_STATUSES) {
      expect(availableUserActions({ ...ADMIN, status }, ADMIN)).toEqual([]);
    }
    expect(checkUserAction('SUSPEND', { ...ADMIN, status: 'ACTIVE' }, ADMIN)).toBe('SELF');
  });

  it('ADMIN askıya alınamaz; moderatör alınabilir', () => {
    expect(checkUserAction('SUSPEND', target('ACTIVE', 'ADMIN'), ADMIN)).toBe('PROTECTED');
    expect(checkUserAction('SUSPEND', target('ACTIVE', 'MODERATOR'), ADMIN)).toBeNull();
  });

  it('ekip üyesi (yetkisi olsa da) yalnız üye hesabına işlem yapar; ekip ve yönetici hesabına yapamaz (karar #104)', () => {
    expect(checkUserAction('SUSPEND', target('ACTIVE'), STAFF)).toBeNull();
    expect(checkUserAction('SUSPEND', target('ACTIVE', 'MODERATOR'), STAFF)).toBe('STAFF');
    expect(checkUserAction('ACTIVATE', target('SUSPENDED', 'MODERATOR'), STAFF)).toBe('STAFF');
    expect(checkUserAction('SUSPEND', target('ACTIVE', 'ADMIN'), STAFF)).toBe('STAFF');
    expect(checkUserAction('SUSPEND', { ...STAFF, status: 'ACTIVE' }, STAFF)).toBe('SELF');
  });

  it('yanlış durumdaki işlem INVALID_STATE döner', () => {
    expect(checkUserAction('APPROVE', target('ACTIVE'), ADMIN)).toBe('INVALID_STATE');
    expect(checkUserAction('ACTIVATE', target('REJECTED'), ADMIN)).toBe('INVALID_STATE');
  });
});
