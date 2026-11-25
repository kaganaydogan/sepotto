import { Logger } from '@nestjs/common';
import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ConsoleMailer, OutboxMailer, createMailer } from './mailer.js';
import { SmtpMailer, isReservedAddress, readSmtpConfig, smtpSend } from './smtp-mailer.js';

const FULL = {
  WEB_URL: 'http://localhost:5173',
  SMTP_HOST: 'smtp.ornek.com',
  SMTP_USER: 'site@ornek.com',
  SMTP_PASS: 'abcd efgh ijkl mnop',
  MAIL_FROM: 'Sepotto <site@ornek.com>',
};
const mail = { to: 'ayse@gercek.com', subject: 'Konu', text: 'GIZLI-BAGLANTI' };

describe('SMTP ayarları (karar #65)', () => {
  it('SMTP_HOST boşsa gönderim kapalı; tam ayarda uygulama şifresinin boşlukları atılır', () => {
    expect(readSmtpConfig({})).toBeNull();
    expect(readSmtpConfig({ ...FULL, SMTP_HOST: '  ' })).toBeNull();
    expect(readSmtpConfig(FULL)).toEqual({
      host: 'smtp.ornek.com',
      port: 465,
      user: 'site@ornek.com',
      pass: 'abcdefghijklmnop',
      from: 'Sepotto <site@ornek.com>',
    });
    expect(readSmtpConfig({ ...FULL, SMTP_PORT: '587' })).toMatchObject({ port: 587 });
  });

  it('eksik veya hatalı ayarda yalnız ayarın adı söylenir, değeri değil', () => {
    expect(readSmtpConfig({ ...FULL, SMTP_PASS: '', MAIL_FROM: undefined })).toEqual({ missing: ['SMTP_PASS', 'MAIL_FROM'] });
    for (const SMTP_PORT of ['abc', '0', '70000', '4.5']) {
      expect(readSmtpConfig({ ...FULL, SMTP_PORT })).toEqual({ missing: ['SMTP_PORT'] });
    }
  });
});

describe('createMailer · SMTP seçimi', () => {
  afterEach(() => vi.restoreAllMocks());

  it('tam ayarda SmtpMailer; eksik ayarda terminale döner ve şifreyi log\'a yazmaz', () => {
    expect(createMailer(FULL)).toBeInstanceOf(SmtpMailer);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(createMailer({ ...FULL, MAIL_FROM: '' })).toBeInstanceOf(ConsoleMailer);
    const logged = warn.mock.calls.flat().join(' ');
    expect(logged).toContain('MAIL_FROM');
    expect(logged).not.toMatch(/abcd|site@ornek/);
  });

  it('arayüz testinin posta kutusu her zaman önceliklidir: test turu gerçek e-posta gönderemez', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'posta-'));
    try {
      expect(createMailer({ ...FULL, MAIL_OUTBOX_DIR: dir })).toBeInstanceOf(OutboxMailer);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('SmtpMailer', () => {
  const build = () => {
    const transmit = vi.fn().mockResolvedValue(undefined);
    const fallback = { send: vi.fn().mockResolvedValue(undefined) };
    return { transmit, fallback, mailer: new SmtpMailer('Sepotto <site@ornek.com>', transmit, fallback) };
  };

  it('gerçek adrese gönderir; alıcı tek adrestir (virgülle ikinci alıcı eklenemez)', async () => {
    const { mailer, transmit, fallback } = build();
    await mailer.send(mail);
    expect(transmit).toHaveBeenCalledExactlyOnceWith({
      from: 'Sepotto <site@ornek.com>',
      to: { name: '', address: 'ayse@gercek.com' },
      subject: 'Konu',
      text: 'GIZLI-BAGLANTI',
    });
    expect(fallback.send).not.toHaveBeenCalled();
  });

  it('deneme adreslerine gerçek e-posta gitmez', async () => {
    const { mailer, transmit, fallback } = build();
    for (const to of ['uye@sepotto.test', 'x@ornek.local', 'a@example.com', 'b@site.invalid']) {
      expect(isReservedAddress(to), to).toBe(true);
      await mailer.send({ ...mail, to });
    }
    expect(transmit).not.toHaveBeenCalled();
    expect(fallback.send).toHaveBeenCalledTimes(4);
    for (const to of ['a@gmail.com', 'a@local.com', 'a@test.com.tr']) expect(isReservedAddress(to), to).toBe(false);
  });

  it('gönderim hatası çağırana iletilir (arka plan işi log\'a yalnız türünü yazar)', async () => {
    const { mailer, transmit } = build();
    transmit.mockRejectedValueOnce(new Error('kötü'));
    await expect(mailer.send(mail)).rejects.toThrow();
  });
});

describe('smtpSend · şifresiz bağlantıda göndermez', () => {
  let server: Server;
  let seen = '';
  beforeEach(async () => {
    seen = '';
    // STARTTLS sunmayan sahte sunucu: şifresiz konuşmaya çalışan istemci kullanıcı adını ve içeriği sızdırırdı
    server = createServer((socket) => {
      socket.on('error', () => undefined);
      socket.write('220 sahte\r\n');
      socket.on('data', (d) => {
        seen += d.toString();
        socket.write(/^(EHLO|HELO)/i.test(d.toString()) ? '250-sahte\r\n250 AUTH PLAIN LOGIN\r\n' : '250 ok\r\n');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('STARTTLS yoksa şifre ve içerik gönderilmeden hata verir', async () => {
    const { port } = server.address() as AddressInfo;
    const send = smtpSend({ host: '127.0.0.1', port, user: 'kullanici', pass: 'cokgizli', from: 'a@ornek.com' });
    await expect(send({ from: 'a@ornek.com', to: { name: '', address: mail.to }, subject: 'Konu', text: mail.text })).rejects.toThrow();
    expect(seen).not.toMatch(/AUTH|MAIL FROM|GIZLI-BAGLANTI/i);
    expect(seen).not.toContain(Buffer.from('cokgizli').toString('base64'));
  });
});
