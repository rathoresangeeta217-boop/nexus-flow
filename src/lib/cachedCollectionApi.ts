import { auth } from './firebase';

export type ServerCachedCollectionName =
  | 'raw_materials'
  | 'inventory_history'
  | 'payments'
  | 'vendors'
  | 'vendor_payments'
  | 'purchases'
  | 'projects'
  | 'quotations';

export interface ServerCachedCollectionResult<T = any> {
  ok: boolean;
  docs: T[];
  quotaExceeded: boolean;
  stale: boolean;
  fallbackToSdk: boolean;
}

async function getBearerHeaders(): Promise<Record<string, string> | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const token = await user.getIdToken();
    if (!token) return null;
    return {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    };
  } catch {
    return null;
  }
}

export async function fetchServerCachedCollection<T = any>(
  collectionName: ServerCachedCollectionName,
  force = false
): Promise<ServerCachedCollectionResult<T>> {
  const headers = await getBearerHeaders();
  if (!headers) {
    return { ok: false, docs: [], quotaExceeded: false, stale: false, fallbackToSdk: true };
  }

  try {
    const qs = force ? '?force=1' : '';
    const resp = await fetch(`/api/cached-collection/${encodeURIComponent(collectionName)}${qs}`, {
      method: 'GET',
      headers,
    });

    if (resp.status === 429) {
      return { ok: false, docs: [], quotaExceeded: true, stale: true, fallbackToSdk: false };
    }

    if (!resp.ok) {
      return { ok: false, docs: [], quotaExceeded: false, stale: false, fallbackToSdk: true };
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, docs: [], quotaExceeded: false, stale: false, fallbackToSdk: true };
    }

    const json = await resp.json();
    if (!Array.isArray(json?.docs)) {
      return { ok: false, docs: [], quotaExceeded: false, stale: false, fallbackToSdk: true };
    }

    return {
      ok: true,
      docs: json.docs as T[],
      quotaExceeded: Boolean(json.quotaExceeded),
      stale: Boolean(json.stale),
      fallbackToSdk: false,
    };
  } catch {
    return { ok: false, docs: [], quotaExceeded: false, stale: false, fallbackToSdk: true };
  }
}

export function invalidateServerCollectionCache(collectionName: ServerCachedCollectionName): void {
  void (async () => {
    const headers = await getBearerHeaders();
    if (!headers) return;
    try {
      await fetch(`/api/cached-collection/${encodeURIComponent(collectionName)}/invalidate`, {
        method: 'POST',
        headers,
      });
    } catch {
      // Best-effort cache invalidation
    }
  })();
}
