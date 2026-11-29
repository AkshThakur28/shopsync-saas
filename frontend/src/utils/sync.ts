import type { SyncJobStatus } from '../types';

/** Maps a backend sync status to the status shown in the UI. */
export function mapSyncStatus(status: string): SyncJobStatus {
  switch (status) {
    case 'SUCCESS':
      return 'SUCCEEDED';
    case 'FAILED':
      return 'FAILED';
    case 'PARTIAL':
      return 'PARTIAL';
    default:
      return 'RUNNING';
  }
}

export function isRetryable(status: SyncJobStatus): boolean {
  return status === 'FAILED' || status === 'PARTIAL';
}
