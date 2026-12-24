/** Aynı anahtar için `windowMs` içinde en çok bir kez izin verir. Bellekte durur (tek sunucu); en çok `maxTracked` anahtar tutulur. */
export class Cooldown {
  private readonly until = new Map<string, number>();

  constructor(
    private readonly windowMs: number,
    private readonly maxTracked = 10_000,
  ) {}

  take(key: string, now = Date.now()): boolean {
    if ((this.until.get(key) ?? 0) > now) return false;
    if (this.until.size >= this.maxTracked) {
      for (const [k, t] of this.until) if (t <= now) this.until.delete(k);
      if (this.until.size >= this.maxTracked) this.until.delete(this.until.keys().next().value!);
    }
    this.until.set(key, now + this.windowMs);
    return true;
  }
}
