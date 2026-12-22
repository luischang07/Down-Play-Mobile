/**
 * Bounded LRU Map backed by JavaScript Map insertion order.
 * Both get() and set() refresh entry recency; oldest entries are evicted once maxSize is exceeded.
 */
export class LruMap<K, V> {
  private readonly maxSize: number;
  private readonly store = new Map<K, V>();

  constructor(maxSize: number) {
    this.maxSize = Math.max(1, Math.floor(maxSize));
  }

  get size(): number {
    return this.store.size;
  }

  has(key: K): boolean {
    return this.store.has(key);
  }

  get(key: K): V | undefined {
    if (!this.store.has(key)) return undefined;
    const value = this.store.get(key) as V;
    this.store.delete(key);
    this.store.set(key, value);
    return value;
  }

  set(key: K, value: V): this {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, value);
    while (this.store.size > this.maxSize) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined && !this.store.has(oldestKey as K)) break;
      this.store.delete(oldestKey as K);
    }
    return this;
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  keys(): IterableIterator<K> {
    return this.store.keys();
  }

  values(): IterableIterator<V> {
    return this.store.values();
  }

  entries(): IterableIterator<[K, V]> {
    return this.store.entries();
  }
}

/**
 * Bounded LRU Set backed by JavaScript Set insertion order.
 * Both has() hits and add() refresh recency; oldest values are evicted once maxSize is exceeded.
 */
export class LruSet<T> {
  private readonly maxSize: number;
  private readonly store = new Set<T>();

  constructor(maxSize: number) {
    this.maxSize = Math.max(1, Math.floor(maxSize));
  }

  get size(): number {
    return this.store.size;
  }

  has(value: T): boolean {
    if (!this.store.has(value)) return false;
    this.store.delete(value);
    this.store.add(value);
    return true;
  }

  add(value: T): this {
    if (this.store.has(value)) {
      this.store.delete(value);
    }
    this.store.add(value);
    while (this.store.size > this.maxSize) {
      const oldest = this.store.values().next().value;
      if (oldest === undefined && !this.store.has(oldest as T)) break;
      this.store.delete(oldest as T);
    }
    return this;
  }

  delete(value: T): boolean {
    return this.store.delete(value);
  }

  clear(): void {
    this.store.clear();
  }

  values(): IterableIterator<T> {
    return this.store.values();
  }
}
