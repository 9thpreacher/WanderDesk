import type { AssetPackRegistry } from '@/core/AssetPackRegistry';
import type { PropulsionScaler } from '@/core/PropulsionScaler';
import type { ReplayPlan, ReplayRecorder } from '@/core/ReplayRecorder';
import type { BalanceConfig, LandmarkDefinition, MapPack, StageMode } from '@/types';

export interface JourneyDirectorCallbacks {
  onEnterLandmark: (landmark: LandmarkDefinition, replaySpeed: number) => void;
  onExitLandmark: (landmark: LandmarkDefinition) => void;
  onEnterAirport: (fromMap: MapPack, toMap: MapPack) => void;
  onArriveNewCity: (newMap: MapPack) => void;
  onCityLooped: (map: MapPack, loopCount: number) => void;
}

/**
 * Coordinates spatial progression along the active city route, exact-stop landmark
 * entrance triggers, single-city loop wrapping, DLC cross-border airport approach,
 * and accelerated daily replay (including seamless offline step-sync continuation).
 */
export class JourneyDirector {
  private readonly config: BalanceConfig;
  private readonly registry: AssetPackRegistry;
  private readonly propulsion: PropulsionScaler;
  private readonly recorder: ReplayRecorder;
  private readonly callbacks: JourneyDirectorCallbacks;

  private activeMap: MapPack;
  private stageMode: StageMode = 'road';
  private currentTU = 0;
  private loopCount = 0;
  private visitedLandmarkIdsInLoop = new Set<string>();
  private activeLandmark: LandmarkDefinition | null = null;

  // DLC airport approach state
  private pendingAirportTargetMap: MapPack | null = null;
  private airportTriggerTU: number | null = null;

  // Replay state
  private isReplaying = false;
  private replayPlan: ReplayPlan | null = null;
  private replayRemainingTU = 0;
  private savedLiveState: {
    mapId: string;
    currentTU: number;
    visitedIds: string[];
  } | null = null;

  constructor(
    config: BalanceConfig,
    registry: AssetPackRegistry,
    propulsion: PropulsionScaler,
    recorder: ReplayRecorder,
    callbacks: JourneyDirectorCallbacks
  ) {
    this.config = config;
    this.registry = registry;
    this.propulsion = propulsion;
    this.recorder = recorder;
    this.callbacks = callbacks;
    this.activeMap = this.registry.getDefaultMap();
  }

  public getActiveMap(): MapPack {
    return this.activeMap;
  }

  public getStageMode(): StageMode {
    return this.stageMode;
  }

  public setStageMode(mode: StageMode): void {
    this.stageMode = mode;
  }

  public getCurrentTU(): number {
    return this.currentTU;
  }

  public setCurrentTU(tu: number): void {
    this.currentTU = Math.max(0, Math.min(this.activeMap.route.totalTU, tu));
    this.visitedLandmarkIdsInLoop.clear();
    for (const lm of this.activeMap.route.landmarks) {
      if (lm.triggerTU < this.currentTU - 1) {
        this.visitedLandmarkIdsInLoop.add(lm.id);
      }
    }
  }

  public getLoopCount(): number {
    return this.loopCount;
  }

  public getActiveLandmark(): LandmarkDefinition | null {
    return this.activeLandmark;
  }

  public getPendingAirportTarget(): MapPack | null {
    return this.pendingAirportTargetMap;
  }

  public getAirportTriggerTU(): number | null {
    return this.airportTriggerTU;
  }

  public getIsReplaying(): boolean {
    return this.isReplaying;
  }

  public getNextUpcomingLandmark(): LandmarkDefinition | null {
    const sorted = [...this.activeMap.route.landmarks].sort(
      (a, b) => a.triggerTU - b.triggerTU
    );
    for (const lm of sorted) {
      if (!this.visitedLandmarkIdsInLoop.has(lm.id) && lm.triggerTU >= this.currentTU - 0.5) {
        return lm;
      }
    }
    return null;
  }

  /**
   * Requests switching to an unlocked DLC city pack.
   * Appends an "En route to Airport" segment ahead of the current coordinate.
   * Walking to `airportTriggerTU` launches `AirportCutsceneStage`.
   */
  public requestSwitchCity(targetMapId: string): boolean {
    if (targetMapId === this.activeMap.manifest.id) {
      this.pendingAirportTargetMap = null;
      this.airportTriggerTU = null;
      return true;
    }
    if (!this.registry.isUnlocked(targetMapId)) {
      return false;
    }
    const targetMap = this.registry.getMap(targetMapId);
    if (!targetMap) return false;

    this.pendingAirportTargetMap = targetMap;
    const approachDist = this.config.journey.airportApproachDistanceTU;
    this.airportTriggerTU = Math.min(
      this.activeMap.route.totalTU - 10,
      this.currentTU + approachDist
    );
    return true;
  }

  /**
   * Starts today's accelerated journey replay.
   * If offline hidden steps were synced, seamlessly continues beyond the previous
   * endpoint and triggers any newly reached landmarks along the way.
   */
  public startDailyReplay(): void {
    if (this.isReplaying || this.stageMode !== 'road') return;

    const plan = this.recorder.buildReplayPlan(this.activeMap.manifest.id, this.currentTU);
    this.savedLiveState = {
      mapId: this.activeMap.manifest.id,
      currentTU: this.currentTU,
      visitedIds: Array.from(this.visitedLandmarkIdsInLoop),
    };

    const startMap = this.registry.getMap(plan.startMapId) ?? this.activeMap;
    this.activeMap = startMap;
    this.currentTU = plan.startTU;
    this.visitedLandmarkIdsInLoop.clear();
    // Mark landmarks strictly behind the replay start as already passed.
    for (const lm of this.activeMap.route.landmarks) {
      if (lm.triggerTU < this.currentTU - 1) {
        this.visitedLandmarkIdsInLoop.add(lm.id);
      }
    }

    const baseDistance = Math.max(30, plan.targetEndTU - plan.startTU);
    this.replayRemainingTU = baseDistance + plan.pendingStepContinuationTU;
    this.replayPlan = plan;
    this.isReplaying = true;
  }

  public stopDailyReplay(): void {
    if (!this.isReplaying) return;
    this.isReplaying = false;
    this.replayPlan = null;

    if (this.savedLiveState) {
      const targetMap = this.registry.getMap(this.savedLiveState.mapId);
      if (targetMap) {
        this.activeMap = targetMap;
      }
      // Keep any forward progress gained from offline step continuation.
      this.currentTU = Math.max(this.savedLiveState.currentTU, this.currentTU);
      this.savedLiveState = null;
    }
  }

  /**
   * Advances road progression by one tick. Returns the TU delta moved this frame.
   * Note: During `landmark_interior` or `airport_cutscene`, typing keeps accumulating
   * safely in `propulsion.pendingTU` and is NOT consumed here.
   */
  public updateRoad(dtSec: number, mountSpeedBonus: number, cameraSpeedComp = 1.0): number {
    if (this.stageMode !== 'road') {
      return 0;
    }

    // Determine nearest spatial stop trigger ahead (airport or landmark).
    const nextLandmark = this.getNextUpcomingLandmark();
    const stopCandidates: Array<{ kind: 'landmark' | 'airport'; tu: number; landmark?: LandmarkDefinition }> = [];

    if (nextLandmark) {
      stopCandidates.push({
        kind: 'landmark',
        tu: nextLandmark.triggerTU,
        landmark: nextLandmark,
      });
    }
    if (this.pendingAirportTargetMap && this.airportTriggerTU !== null && !this.isReplaying) {
      stopCandidates.push({
        kind: 'airport',
        tu: this.airportTriggerTU,
      });
    }

    stopCandidates.sort((a, b) => a.tu - b.tu);
    const nearestStop = stopCandidates[0];
    const maxAllowedAdvanceTU = nearestStop
      ? Math.max(0, nearestStop.tu - this.currentTU)
      : undefined;

    let deltaTU = 0;

    if (this.isReplaying) {
      const replaySpeed =
        this.config.propulsion.maxWalkSpeedTU * this.config.journey.replaySpeedMultiplier;
      let want = Math.min(this.replayRemainingTU, replaySpeed * dtSec);
      if (typeof maxAllowedAdvanceTU === 'number') {
        want = Math.min(want, maxAllowedAdvanceTU);
      }
      deltaTU = want;
      this.replayRemainingTU = Math.max(0, this.replayRemainingTU - deltaTU);
    } else {
      const safeComp = Math.max(0.1, cameraSpeedComp);
      const rawMaxAllowed =
        typeof maxAllowedAdvanceTU === 'number' ? maxAllowedAdvanceTU / safeComp : undefined;
      const consumedTU = this.propulsion.consumeBuffer(dtSec, mountSpeedBonus, rawMaxAllowed);
      deltaTU = consumedTU * safeComp;
    }

    if (deltaTU > 0) {
      this.currentTU += deltaTU;
      if (!this.isReplaying) {
        this.recorder.recordDistanceNode(this.activeMap.manifest.id, this.currentTU, 'typing');
      }
    }

    // Check exact spatial arrival at nearest trigger.
    if (nearestStop && this.currentTU >= nearestStop.tu - 0.05) {
      this.currentTU = nearestStop.tu;
      if (nearestStop.kind === 'airport' && this.pendingAirportTargetMap) {
        this.triggerAirportCutscene(this.pendingAirportTargetMap);
        return deltaTU;
      }
      if (nearestStop.kind === 'landmark' && nearestStop.landmark) {
        this.triggerLandmarkInterior(nearestStop.landmark);
        return deltaTU;
      }
    }

    // Single-city free loop: wrap smoothly back to 0 TU upon completing totalTU.
    if (this.currentTU >= this.activeMap.route.totalTU) {
      this.currentTU = this.currentTU % this.activeMap.route.totalTU;
      this.loopCount += 1;
      this.visitedLandmarkIdsInLoop.clear();
      if (!this.isReplaying) {
        this.recorder.recordCityLoop(this.activeMap.manifest.id);
      }
      this.callbacks.onCityLooped(this.activeMap, this.loopCount);
    }

    // Finish replay once remaining distance is exhausted.
    if (this.isReplaying && this.replayRemainingTU <= 0.05) {
      const hadStepContinuation = (this.replayPlan?.pendingStepContinuationTU ?? 0) > 0;
      if (hadStepContinuation && this.savedLiveState) {
        this.savedLiveState.currentTU = this.currentTU;
      }
      this.stopDailyReplay();
    }

    return deltaTU;
  }

  private triggerLandmarkInterior(landmark: LandmarkDefinition): void {
    this.visitedLandmarkIdsInLoop.add(landmark.id);
    this.activeLandmark = landmark;
    this.stageMode = 'landmark_interior';
    if (!this.isReplaying) {
      this.recorder.recordLandmarkVisit(
        this.activeMap.manifest.id,
        this.currentTU,
        landmark.id,
        landmark.name
      );
    }
    const playbackSpeed = this.isReplaying ? 2.4 : 1.0;
    this.callbacks.onEnterLandmark(landmark, playbackSpeed);
  }

  public completeLandmarkInterior(): void {
    const finished = this.activeLandmark;
    this.activeLandmark = null;
    this.stageMode = 'road';
    // Step slightly past trigger coordinate so we never re-trigger the same gate.
    this.currentTU += 0.5;
    if (finished) {
      this.callbacks.onExitLandmark(finished);
    }
  }

  private triggerAirportCutscene(targetMap: MapPack): void {
    this.stageMode = 'airport_cutscene';
    this.recorder.recordAirportTransfer(
      this.activeMap.manifest.id,
      targetMap.manifest.id,
      this.currentTU
    );
    this.callbacks.onEnterAirport(this.activeMap, targetMap);
  }

  public completeAirportCutscene(): void {
    if (!this.pendingAirportTargetMap) {
      this.stageMode = 'road';
      return;
    }
    this.activeMap = this.pendingAirportTargetMap;
    this.pendingAirportTargetMap = null;
    this.airportTriggerTU = null;
    this.currentTU = 0;
    this.visitedLandmarkIdsInLoop.clear();
    this.stageMode = 'road';
    this.callbacks.onArriveNewCity(this.activeMap);
  }
}
