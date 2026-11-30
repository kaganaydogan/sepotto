import { maskSecrets, safeErrorLog } from './log-redaction.js';

/** Beklenmeyen hata loglanırken gizli değer sızmaz (karar #73). Değerler uydurmadır. */
describe('log maskeleme', () => {
  it('Prisma hatasının mesajı (sorgu argümanları) yazılmaz; türü, kodu ve yığını yazılır', () => {
    const e = new Error('Invalid `prisma.user.create()` invocation:\n{ data: { email: "kisi@ornek.test", passwordHash: "$argon2id$v=19$gizli" } }');
    e.name = 'PrismaClientValidationError';
    e.stack = `${e.name}: ${e.message}\n    at UsersService.create (users.service.ts:10:5)`;
    const out = safeErrorLog(e);
    expect(out).toContain('PrismaClientValidationError');
    expect(out).toContain('at UsersService.create');
    expect(out).not.toContain('kisi@ornek.test');
    expect(out).not.toContain('argon2id');

    const known = Object.assign(new Error('Unique constraint failed on the fields: (`email`) değer: kisi@ornek.test'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    expect(safeErrorLog(known)).toMatch(/^PrismaClientKnownRequestError \(P2002\)/);
    expect(safeErrorLog(known)).not.toContain('kisi@ornek.test');
  });

  it('diğer hatalarda mesaj kalır ama bağlantı parolası, token, çerez ve Bearer maskelenir', () => {
    const e = new Error(
      'bağlanılamadı postgresql://sepotto:SuperGizli1@localhost:5432/db; password=abc123 token: "t0k3n" sid=deadbeef Authorization: Bearer eyJhbGciOi.x.y',
    );
    const out = safeErrorLog(e);
    expect(out).toContain('bağlanılamadı');
    expect(out).toContain('postgresql://sepotto:***@localhost:5432/db');
    for (const secret of ['SuperGizli1', 'abc123', 't0k3n', 'deadbeef', 'eyJhbGciOi']) expect(out).not.toContain(secret);
  });

  it('uzun onaltılık token maskelenir; UUID ve olağan sayılar kalır', () => {
    const token = 'a'.repeat(16) + '0123456789abcdef'.repeat(3);
    const out = maskSecrets(`oturum ${token} ilan 019a2b3c-4d5e-7f60-8a9b-0c1d2e3f4a5b fiyat 12500`);
    expect(out).not.toContain(token);
    expect(out).toContain('019a2b3c-4d5e-7f60-8a9b-0c1d2e3f4a5b');
    expect(out).toContain('12500');
  });

  it('Error olmayan değer ve sarılmış hata (cause) da maskelenerek yazılır', () => {
    const plain = safeErrorLog({ code: 'ECONNRESET', password: 'gizli1' });
    expect(plain).toContain('ECONNRESET');
    expect(plain).not.toContain('gizli1');
    expect(safeErrorLog('x'.repeat(2000)).length).toBeLessThan(600);
    const prisma = Object.assign(new Error('Invalid invocation { email: "kisi@ornek.test" }'), { name: 'PrismaClientValidationError' });
    const wrapped = safeErrorLog(new Error('Kayıt yapılamadı', { cause: prisma }));
    expect(wrapped).toContain('Sebep: PrismaClientValidationError');
    expect(wrapped).not.toContain('kisi@ornek.test');
  });
});
