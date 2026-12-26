import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertOwnerFileHidden, listenHost } from './env.js';

describe('listenHost (karar #57)', () => {
  it('ayar yoksa veya boşsa yalnız bu bilgisayarı dinler', () => {
    expect(listenHost({})).toBe('127.0.0.1');
    expect(listenHost({ API_HOST: '' })).toBe('127.0.0.1');
    expect(listenHost({ API_HOST: '   ' })).toBe('127.0.0.1');
  });

  it('API_HOST bilerek verilirse onu kullanır', () => {
    expect(listenHost({ API_HOST: ' 10.0.0.5 ' })).toBe('10.0.0.5');
  });
});

describe('Sahibin dosyası (karar #120)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sepotto-env-'));
  const file = path.join(dir, '.env.owner');
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('dosya yoksa sunucu açılır', () => {
    expect(() => assertOwnerFileHidden(file)).not.toThrow();
  });

  it('site okuyabiliyorsa sunucu açılmaz; mesajda dosyanın içeriği yoktur', () => {
    writeFileSync(file, 'DATABASE_OWNER_URL=gizli-deger');
    expect(() => assertOwnerFileHidden(file)).toThrow(/env\.owner/);
    expect(() => assertOwnerFileHidden(file)).not.toThrow(/gizli-deger/);
  });
});
