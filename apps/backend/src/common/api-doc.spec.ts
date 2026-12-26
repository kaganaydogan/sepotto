import { readFileSync } from 'node:fs';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { AppModule } from '../app.module.js';
import { CAN, IS_PUBLIC, RECENT_AUTH, ROLES } from '../auth/decorators.js';

/**
 * `docs/API.md` koddan sapmasın: her uç belgede bir kez ve doğru yetkiyle yazar, belgede olmayan bir uç kalmaz.
 * Kırılırsa belgedeki satır güncellenir (uç eklendi, silindi, yolu ya da kim kullanabileceği değişti).
 */
type Ctor = { name: string; prototype: Record<string, unknown> };
type ModuleRef = object | { module: object };

function controllersOf(root: ModuleRef, seen = new Set<object>()): Ctor[] {
  const target = 'module' in root ? root.module : root;
  if (seen.has(target)) return [];
  seen.add(target);
  const meta = (key: string) => (Reflect.getMetadata(key, target) ?? []) as unknown[];
  return [
    ...(meta(MODULE_METADATA.CONTROLLERS) as Ctor[]),
    ...meta(MODULE_METADATA.IMPORTS).flatMap((m) => controllersOf(m as ModuleRef, seen)),
  ];
}

function rowsFromCode(): string[] {
  return controllersOf(AppModule).flatMap((controller) =>
    Object.getOwnPropertyNames(controller.prototype).flatMap((name) => {
      const handler = controller.prototype[name];
      if (typeof handler !== 'function' || !Reflect.hasMetadata(METHOD_METADATA, handler)) return [];
      // Uçtaki işaret sınıftakinin yerine geçer (RolesGuard ile aynı okuma)
      const meta = <T>(key: string) => (Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, controller)) as T | undefined;
      const path = [Reflect.getMetadata(PATH_METADATA, controller), Reflect.getMetadata(PATH_METADATA, handler)]
        .map((p) => String(p).replace(/^\/|\/$/g, ''))
        .filter(Boolean)
        .join('/');
      const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
      return [`${method} /${path} | ${whoCanUse(meta)}`];
    }),
  );
}

function whoCanUse(meta: <T>(key: string) => T | undefined): string {
  const can = meta<string>(CAN);
  const roles = meta<string[]>(ROLES)?.join();
  const who = meta(IS_PUBLIC)
    ? 'Herkes'
    : can
      ? `\`${can}\``
      : roles === 'MODERATOR,ADMIN'
        ? 'Ekip'
        : roles === 'ADMIN'
          ? 'Sistem Yöneticisi'
          : 'Üye';
  return meta(RECENT_AUTH) ? `${who} + şifre` : who;
}

function rowsFromDoc(): string[] {
  const doc = readFileSync(new URL('../../../../docs/API.md', import.meta.url), 'utf8');
  return [...doc.matchAll(/^\| `([A-Z]+ \/[^`]*)` \| ([^|]+) \|/gm)].map((m) => `${m[1]} | ${m[2]!.trim()}`);
}

describe('API belgesi (docs/API.md)', () => {
  it('her uç belgede bir kez, doğru yetkiyle yazar', () => {
    const code = rowsFromCode();
    expect(code.length).toBeGreaterThan(200);
    expect(rowsFromDoc().sort()).toEqual(code.sort());
  });
});
