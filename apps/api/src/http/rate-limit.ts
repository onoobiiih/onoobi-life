/**
 * Limitador de taxa em memória (janela deslizante simplificada por contadores com expiração).
 * Suficiente para uma instância. Para múltiplas instâncias, trocar por implementação em Redis
 * mantendo a mesma interface (pendência documentada em DEVELOPMENT_STATUS.md).
 */
export interface RateLimiter {
  /** Registra uma tentativa; retorna false se o limite foi excedido. */
  hit(key: string, limit: number, windowMs: number): boolean;
  reset(key: string): void;
}

export class MemoryRateLimiter implements RateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  private enabled: boolean;
  private now: () => number;

  constructor(enabled = true, now: () => number = Date.now) {
    this.enabled = enabled;
    this.now = now;
  }

  hit(key: string, limit: number, windowMs: number): boolean {
    if (!this.enabled) return true;
    const t = this.now();
    const b = this.buckets.get(key);
    if (!b || b.resetAt <= t) {
      this.buckets.set(key, { count: 1, resetAt: t + windowMs });
      this.sweep(t);
      return true;
    }
    b.count += 1;
    return b.count <= limit;
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  private sweep(t: number) {
    if (this.buckets.size < 10_000) return;
    for (const [k, b] of this.buckets) if (b.resetAt <= t) this.buckets.delete(k);
  }
}
