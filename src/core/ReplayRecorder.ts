import type { ReplayEventRecord } from '@/types';

const STORAGE_PREFIX = 'pj_replay_log_';

export interface ReplayPlan {
  startMapId: string;
  startTU: number;
  targetEndTU: number;
  /** Additional TU gained from offline hidden step sync to be played seamlessly at the tail. */
  pendingStepContinuationTU: number;
  events: ReplayEventRecord[];
}

/**
 * Lightweight daily trajectory & event logger (zero screen-recording overhead).
 * Supports high-speed daily replay and seamless continuation when hidden offline steps sync.
 */
export class ReplayRecorder {
  private dateKey: string;
  private events: ReplayEventRecord[] = [];
  private unplayedOfflineStepTU = 0;
  private lastRecordedNodeTU = -999;

  constructor() {
    this.dateKey = this.computeDateKey();
    this.loadFromStorage();
  }

  private computeDateKey(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
  }

  private ensureToday(): void {
    const current = this.computeDateKey();
    if (current !== this.dateKey) {
      this.dateKey = current;
      this.events = [];
      this.unplayedOfflineStepTU = 0;
      this.lastRecordedNodeTU = -999;
      this.persist();
    }
  }

  private loadFromStorage(): void {
    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${this.dateKey}`);
      if (raw) {
        const parsed = JSON.parse(raw) as ReplayEventRecord[];
        if (Array.isArray(parsed)) {
          this.events = parsed;
        }
      }
    } catch {
      this.events = [];
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${this.dateKey}`, JSON.stringify(this.events));
    } catch {
      // Ignore storage quota issues
    }
  }

  public recordDistanceNode(
    mapId: string,
    tu: number,
    source: 'typing' | 'steps' = 'typing'
  ): void {
    this.ensureToday();
    // Sample every 12 TU to keep daily log ultra-lightweight.
    if (Math.abs(tu - this.lastRecordedNodeTU) < 12) return;
    this.lastRecordedNodeTU = tu;
    this.events.push({
      timestampMs: Date.now(),
      type: 'distance_node',
      mapId,
      tu,
      source,
    });
    this.persist();
  }

  public recordLandmarkVisit(
    mapId: string,
    tu: number,
    landmarkId: string,
    landmarkName: string
  ): void {
    this.ensureToday();
    this.events.push({
      timestampMs: Date.now(),
      type: 'landmark_visit',
      mapId,
      tu,
      landmarkId,
      landmarkName,
    });
    this.persist();
  }

  public recordCityLoop(mapId: string): void {
    this.ensureToday();
    this.events.push({
      timestampMs: Date.now(),
      type: 'city_loop',
      mapId,
      tu: 0,
    });
    this.persist();
  }

  public recordAirportTransfer(fromMapId: string, targetMapId: string, tu: number): void {
    this.ensureToday();
    this.events.push({
      timestampMs: Date.now(),
      type: 'airport_transfer',
      mapId: fromMapId,
      targetMapId,
      tu,
    });
    this.persist();
  }

  public recordStepSync(mapId: string, currentTU: number, addedTU: number): void {
    this.ensureToday();
    if (addedTU <= 0) return;
    this.unplayedOfflineStepTU += addedTU;
    this.events.push({
      timestampMs: Date.now(),
      type: 'step_sync',
      mapId,
      tu: currentTU,
      deltaTU: addedTU,
      source: 'steps',
    });
    this.persist();
  }

  public getEventCount(): number {
    this.ensureToday();
    return this.events.length;
  }

  public buildReplayPlan(currentMapId: string, currentTU: number): ReplayPlan {
    this.ensureToday();
    const first = this.events[0];
    const startMapId = first?.mapId ?? currentMapId;
    const startTU = first ? Math.max(0, first.tu - 10) : 0;
    const pendingStepContinuationTU = this.unplayedOfflineStepTU;
    this.unplayedOfflineStepTU = 0;

    return {
      startMapId,
      startTU,
      targetEndTU: Math.max(currentTU, startTU + 40),
      pendingStepContinuationTU,
      events: [...this.events],
    };
  }
}
