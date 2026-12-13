/** Stable identity for duplicate detection: same ts + same price/size. */
export function tickHash(tsMs: number, price: number, size = 0): string {
  return `${tsMs}|${price}|${size}`;
}

export class BoundedHashSet {
  private readonly seen = new Set<string>();
  private readonly order: string[] = [];

  constructor(private readonly cap = 4096) {}

  has(hash: string): boolean {
    return this.seen.has(hash);
  }

  add(hash: string): boolean {
    if (this.seen.has(hash)) return false;
    this.seen.add(hash);
    this.order.push(hash);
    if (this.order.length > this.cap) {
      const drop = this.order.shift();
      if (drop !== undefined) this.seen.delete(drop);
    }
    return true;
  }

  clear(): void {
    this.seen.clear();
    this.order.length = 0;
  }
}
