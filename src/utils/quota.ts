import { auth } from '../firebase/client';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{ providerId?: string | null; email?: string | null }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const user = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) ?? [],
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes('resource-exhausted') || msg.includes('quota') || msg.includes('too many requests');
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();

  constructor(private readonly defaultTtlMs = 60_000, private readonly maxEntries = 300) {}

  get(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (this.store.size >= this.maxEntries) {
      const firstKey = this.store.keys().next().value;
      if (firstKey !== undefined) this.store.delete(firstKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  invalidate(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export class ListenerRegistry {
  private readonly unsubscribers = new Map<string, () => void>();

  has(key: string): boolean {
    return this.unsubscribers.has(key);
  }

  register(key: string, unsub: () => void): void {
    const existing = this.unsubscribers.get(key);
    if (existing) {
      try {
        existing();
      } catch {
        // ignore cleanup error
      }
    }
    this.unsubscribers.set(key, unsub);
  }

  unregister(key: string): void {
    const existing = this.unsubscribers.get(key);
    if (existing) {
      try {
        existing();
      } catch {
        // ignore cleanup error
      }
      this.unsubscribers.delete(key);
    }
  }

  unregisterByPrefix(prefix: string): void {
    for (const [key, unsub] of Array.from(this.unsubscribers.entries())) {
      if (key.startsWith(prefix)) {
        try {
          unsub();
        } catch {
          // ignore cleanup error
        }
        this.unsubscribers.delete(key);
      }
    }
  }

  clearAll(): void {
    for (const unsub of this.unsubscribers.values()) {
      try {
        unsub();
      } catch {
        // ignore cleanup error
      }
    }
    this.unsubscribers.clear();
  }
}
