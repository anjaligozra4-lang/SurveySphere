import { openDB, type DBSchema } from 'idb';
import type { SurveyVersion } from '@/types/survey';

export interface OfflineDraftRecord {
  taskId: string;
  idempotencyKey: string;
  surveyVersionId: string;
  startedAt: string;
  answers: Record<string, unknown>;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAccuracyMeters: number | null;
  updatedAt: string;
}

export interface OfflineSyncQueueItem {
  idempotencyKey: string;
  taskId: string;
  surveyVersionId: string;
  startedAt: string;
  submittedAt: string;
  durationSeconds: number;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAccuracyMeters: number | null;
  answers: Array<{
    question_id: string;
    answer_text?: string | null;
    answer_numeric?: number | null;
    answer_json?: unknown;
  }>;
  status: 'pending' | 'conflict' | 'error';
  conflictReason?: string;
}

interface SurveySphereOfflineDB extends DBSchema {
  cachedForms: {
    key: string;
    value: { taskId: string; version: SurveyVersion; cachedAt: string };
  };
  offlineDrafts: {
    key: string;
    value: OfflineDraftRecord;
  };
  syncQueue: {
    key: string;
    value: OfflineSyncQueueItem;
  };
  meta: {
    key: string;
    value: { key: string; value: string };
  };
}

async function getDB() {
  return openDB<SurveySphereOfflineDB>('surveysphere-offline', 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('cachedForms')) {
        db.createObjectStore('cachedForms', { keyPath: 'taskId' });
      }
      if (!db.objectStoreNames.contains('offlineDrafts')) {
        db.createObjectStore('offlineDrafts', { keyPath: 'taskId' });
      }
      if (!db.objectStoreNames.contains('syncQueue')) {
        db.createObjectStore('syncQueue', { keyPath: 'idempotencyKey' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    },
  });
}

export async function cacheTaskForm(taskId: string, version: SurveyVersion): Promise<void> {
  const db = await getDB();
  await db.put('cachedForms', { taskId, version, cachedAt: new Date().toISOString() });
}

export async function getCachedTaskForm(taskId: string): Promise<SurveyVersion | null> {
  const db = await getDB();
  const row = await db.get('cachedForms', taskId);
  return row?.version ?? null;
}

export async function saveLocalDraft(record: OfflineDraftRecord): Promise<void> {
  const db = await getDB();
  await db.put('offlineDrafts', record);
}

export async function listLocalDrafts(): Promise<OfflineDraftRecord[]> {
  const db = await getDB();
  return db.getAll('offlineDrafts');
}

export async function getLocalDraft(taskId: string): Promise<OfflineDraftRecord | undefined> {
  const db = await getDB();
  return db.get('offlineDrafts', taskId);
}

export async function deleteLocalDraft(taskId: string): Promise<void> {
  const db = await getDB();
  await db.delete('offlineDrafts', taskId);
}

export async function enqueueOfflineSubmission(item: OfflineSyncQueueItem): Promise<void> {
  const db = await getDB();
  await db.put('syncQueue', item);
}

export async function listSyncQueue(): Promise<OfflineSyncQueueItem[]> {
  const db = await getDB();
  return db.getAll('syncQueue');
}

export async function removeQueueItem(idempotencyKey: string): Promise<void> {
  const db = await getDB();
  await db.delete('syncQueue', idempotencyKey);
}

export async function updateQueueItem(item: OfflineSyncQueueItem): Promise<void> {
  const db = await getDB();
  await db.put('syncQueue', item);
}

export async function setLastSyncedAt(iso: string): Promise<void> {
  const db = await getDB();
  await db.put('meta', { key: 'lastSyncedAt', value: iso });
}

export async function getLastSyncedAt(): Promise<string | null> {
  const db = await getDB();
  const row = await db.get('meta', 'lastSyncedAt');
  return row?.value ?? null;
}

export async function clearOfflineCache(): Promise<void> {
  const db = await getDB();
  await db.clear('cachedForms');
  await db.clear('offlineDrafts');
  await db.clear('syncQueue');
  await db.clear('meta');
}
