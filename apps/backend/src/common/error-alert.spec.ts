import { Mailer, type Mail } from '../mail/mailer-base.js';
import { ErrorAlert, createErrorAlert } from './error-alert.js';

const MINUTE = 60_000;

class Box extends Mailer {
  sent: Mail[] = [];
  fail = false;
  send(mail: Mail) {
    if (this.fail) return Promise.reject(new Error('gönderilemedi'));
    this.sent.push(mail);
    return Promise.resolve();
  }
}

describe('Hata uyarısı (karar #115)', () => {
  function setup() {
    const box = new Box();
    const clock = { at: 0 };
    const alert = new ErrorAlert(box, 'haber@ornek.com', () => clock.at);
    const fail = (n: number, e: unknown = new TypeError('gizli: biri@ornek.com')) => {
      for (let i = 0; i < n; i++) alert.record(e, `kayit-${i}`);
    };
    return { box, clock, fail };
  }

  it('10 dakikada 5 hatada tek e-posta; hata mesajı (kişisel veri) yazılmaz', () => {
    const { box, fail } = setup();
    fail(4);
    expect(box.sent).toEqual([]);
    fail(1);
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0]).toMatchObject({ to: 'haber@ornek.com' });
    expect(box.sent[0].text).toContain('5 × TypeError');
    expect(box.sent[0].text).not.toContain('biri@');
  });

  it('seyrek hatalar haber vermez; sürerken bir saat susar, sonra yeniden haber verir', () => {
    const { box, clock, fail } = setup();
    for (let i = 0; i < 10; i++) {
      clock.at = i * 5 * MINUTE;
      fail(1);
    }
    expect(box.sent).toHaveLength(0);
    fail(5);
    clock.at += 30 * MINUTE;
    fail(50);
    expect(box.sent).toHaveLength(1);
    clock.at += 31 * MINUTE;
    fail(5);
    expect(box.sent).toHaveLength(2);
  });

  it('gönderilemezse susmaz: sıradaki hatada yeniden dener', async () => {
    const { box, fail } = setup();
    box.fail = true;
    fail(5);
    await new Promise((r) => setImmediate(r));
    box.fail = false;
    fail(1);
    expect(box.sent).toHaveLength(1);
  });

  it('adres yoksa kapalıdır (yerel geliştirme)', () => {
    expect(createErrorAlert(new Box(), {})).toBeUndefined();
    expect(createErrorAlert(new Box(), { ALERT_EMAIL: 'haber@ornek.com' })).toBeInstanceOf(ErrorAlert);
  });
});
