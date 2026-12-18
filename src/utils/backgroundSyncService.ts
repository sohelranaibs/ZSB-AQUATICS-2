import {
  BG_SYNC_CHANNEL_NAME,
  BG_SYNC_DB_NAME,
  BG_SYNC_STORE_NAME,
  BG_SYNC_TAG,
  OfflineSyncAction,
  deduplicateQueuedActions,
} from './backgroundSyncQueue.ts';

export interface BackgroundSyncStatus {
  supported: boolean;
  swActive: boolean;
  syncApiSupported: boolean;
  registrationScope: string | null;
}

export type BackgroundSyncEvent =
  | {
      type: 'BG_SYNC_QUEUE_UPDATED';
      items: OfflineSyncAction[];
      source?: string;
    }
  | {
      type: 'BG_SYNC_FLUSH_BATCH';
      items: OfflineSyncAction[];
      source?: string;
      triggeredAt?: string;
    };

// --- Pure in-memory queue (zero browser IndexedDB / localStorage usage) ---
const inMemorySyncQueue = new Map<string, OfflineSyncAction>();

async function fallbackGetAll(): Promise<OfflineSyncAction[]> {
  return deduplicateQueuedActions(Array.from(inMemorySyncQueue.values()));
}

async function fallbackPut(action: OfflineSyncAction): Promise<OfflineSyncAction[]> {
  inMemorySyncQueue.set(action.id, action);
  return fallbackGetAll();
}

async function fallbackDeleteIds(ids: string[]): Promise<OfflineSyncAction[]> {
  ids.forEach((id) => inMemorySyncQueue.delete(id));
  return fallbackGetAll();
}

async function fallbackClear(): Promise<OfflineSyncAction[]> {
  inMemorySyncQueue.clear();
  return [];
}

export async function registerBackgroundSyncServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  return null;
}

export async function getBackgroundSyncStatus(): Promise<BackgroundSyncStatus> {
  return {
    supported: false,
    swActive: false,
    syncApiSupported: false,
    registrationScope: null,
  };
}

export async function enqueueOfflineAction(
  action: OfflineSyncAction
): Promise<OfflineSyncAction[]> {
  return fallbackPut(action);
}

export async function getPendingSyncActions(): Promise<OfflineSyncAction[]> {
  return fallbackGetAll();
}

export async function requestBackgroundSyncFlush(
  _source: string = 'client-online-trigger'
): Promise<OfflineSyncAction[]> {
  return fallbackGetAll();
}

export async function acknowledgeSyncedActions(
  ids: string[]
): Promise<OfflineSyncAction[]> {
  if (ids.length === 0) return getPendingSyncActions();
  return fallbackDeleteIds(ids);
}

export async function removeQueuedSyncAction(id: string): Promise<OfflineSyncAction[]> {
  return fallbackDeleteIds([id]);
}

export async function clearQueuedSyncActions(): Promise<OfflineSyncAction[]> {
  return fallbackClear();
}

export function subscribeToBackgroundSyncEvents(
  listener: (event: BackgroundSyncEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handlePayload = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as BackgroundSyncEvent;
    if (msg.type === 'BG_SYNC_QUEUE_UPDATED' || msg.type === 'BG_SYNC_FLUSH_BATCH') {
      listener({
        ...msg,
        items: deduplicateQueuedActions(Array.isArray(msg.items) ? msg.items : []),
      });
    }
  };

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(BG_SYNC_CHANNEL_NAME);
      channel.onmessage = (event) => handlePayload(event.data);
    } catch {
      channel = null;
    }
  }

  const handleSwMessage = (event: MessageEvent) => {
    handlePayload(event.data);
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
  }

  return () => {
    if (channel) {
      channel.close();
    }
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    }
  };
}
