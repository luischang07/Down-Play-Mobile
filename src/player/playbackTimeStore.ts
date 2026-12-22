import { useSyncExternalStore } from 'react';

export interface PlaybackTimeSnapshot {
  currentTime: number;
  duration: number;
}

let snapshot: PlaybackTimeSnapshot = { currentTime: 0, duration: 0 };
const listeners = new Set<() => void>();

function normalizeSeconds(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

export function getPlaybackTime(): PlaybackTimeSnapshot {
  return snapshot;
}

export function setPlaybackTime(currentTime: number, duration?: number): void {
  const nextTime = normalizeSeconds(currentTime);
  const nextDuration =
    duration === undefined ? snapshot.duration : normalizeSeconds(duration);

  if (nextTime === snapshot.currentTime && nextDuration === snapshot.duration) {
    return;
  }

  snapshot = { currentTime: nextTime, duration: nextDuration };
  for (const listener of listeners) {
    listener();
  }
}

export function resetPlaybackTime(): void {
  setPlaybackTime(0, 0);
}

export function subscribePlaybackTime(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlaybackTime(): PlaybackTimeSnapshot {
  return useSyncExternalStore(subscribePlaybackTime, getPlaybackTime, getPlaybackTime);
}
