import type { BalanceConfig, PacePresetKey } from '@/types';

export interface PropulsionIntakeResult {
  addedTU: number;
  source: 'typing' | 'steps';
}

/**
 * Dual-source propulsion converter with daily soft caps and smooth `pendingTU` buffer pool.
 *
 * Formulas (all parameters loaded from `config/balance.json`):
 * - Typing: ΔTU_type = ΔWords * k_type * (todayWords <= 2000 ? 1.0 : 0.45)
 * - Steps:  ΔTU_step = ΔSteps * k_step * (todaySteps <= 8000 ? 1.0 : 0.25)
 */
export class PropulsionScaler {
  private readonly cfg: BalanceConfig['propulsion'];

  private pendingTU = 0;
  private todayTU = 0;
  private todayWords = 0;
  private todaySteps = 0;
  private charRemainder = 0;
  private pacePreset: PacePresetKey = 'standard';
  private activeDateKey: string;

  /**
   * 1.8s kinetic cruise hold timer: keeps the character in a steady walking state
   * across inter-keystroke pauses so typing never causes frame-by-frame twitching.
   */
  private readonly cruiseHoldDurationSec = 1.8;
  private cruiseHoldRemainingSec = 0;
  private velocityFactor = 0;

  constructor(config: BalanceConfig) {
    this.cfg = config.propulsion;
    this.activeDateKey = this.getLocalDateKey();
  }

  private getLocalDateKey(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private ensureSameDay(): void {
    const today = this.getLocalDateKey();
    if (today !== this.activeDateKey) {
      this.activeDateKey = today;
      this.todayTU = 0;
      this.todayWords = 0;
      this.todaySteps = 0;
      this.charRemainder = 0;
    }
  }

  /**
   * Ingests pure typing character count delta (text content is never stored).
   */
  public ingestTypingChars(deltaChars: number): PropulsionIntakeResult {
    this.ensureSameDay();
    if (deltaChars <= 0) {
      return { addedTU: 0, source: 'typing' };
    }

    const totalChars = this.charRemainder + deltaChars;
    const deltaWords = totalChars / this.cfg.charsPerWord;
    this.charRemainder = 0;

    const multiplier =
      this.todayWords <= this.cfg.dailyWordSoftCap
        ? 1.0
        : this.cfg.wordSoftCapMultiplier;

    const deltaTU = deltaWords * this.cfg.kType * multiplier;

    this.todayWords += deltaWords;
    this.todayTU += deltaTU;
    this.pendingTU += deltaTU;
    this.cruiseHoldRemainingSec = this.cruiseHoldDurationSec;

    return { addedTU: deltaTU, source: 'typing' };
  }

  /**
   * Ingests hidden real-world walking step count delta (`source = 'steps'`).
   */
  public ingestSteps(deltaSteps: number): PropulsionIntakeResult {
    this.ensureSameDay();
    if (deltaSteps <= 0) {
      return { addedTU: 0, source: 'steps' };
    }

    const multiplier =
      this.todaySteps <= this.cfg.dailyStepSoftCap
        ? 1.0
        : this.cfg.stepSoftCapMultiplier;

    const deltaTU = deltaSteps * this.cfg.kStep * multiplier;

    this.todaySteps += deltaSteps;
    this.todayTU += deltaTU;
    this.pendingTU += deltaTU;
    this.cruiseHoldRemainingSec = this.cruiseHoldDurationSec;

    return { addedTU: deltaTU, source: 'steps' };
  }

  /**
   * Advances the 1.8s cruise hold timer and smooth velocity envelope, and consumes
   * `pendingTU` at a steady walking pace so the traveler never teleports or twitches.
   * When `maxAllowedAdvanceTU` is specified (e.g., distance to an upcoming landmark gate),
   * clamps consumption so the traveler stops accurately at the gate entrance.
   */
  public consumeBuffer(
    dtSec: number,
    mountSpeedBonus = 1.0,
    maxAllowedAdvanceTU?: number
  ): number {
    if (dtSec <= 0) {
      return 0;
    }

    if (this.cruiseHoldRemainingSec > 0) {
      this.cruiseHoldRemainingSec = Math.max(0, this.cruiseHoldRemainingSec - dtSec);
    }

    const hasBuffer = this.pendingTU > 0.0005;
    if (hasBuffer) {
      // Smooth ramp-up (~0.18s)
      this.velocityFactor = Math.min(1, this.velocityFactor + dtSec * 5.5);
    } else if (this.cruiseHoldRemainingSec > 0) {
      // Gentle ease-out coasting glide when typing pauses so strides never twitch or moonwalk
      this.velocityFactor = Math.max(0, this.velocityFactor - dtSec * 1.45);
    } else {
      // Smooth deceleration (~0.35s) once buffer is empty and hold expires
      this.velocityFactor = Math.max(0, this.velocityFactor - dtSec * 2.8);
    }

    const preset = this.cfg.pacePresets[this.pacePreset] ?? this.cfg.pacePresets.standard;
    // Steady 2x brisk walk speed (24.4 / 27.0 TU/s, paired with kType = 2.0 & walk.fps = 8.2)
    const steadySpeed = Math.min(
      this.cfg.maxWalkSpeedTU,
      this.pendingTU > 120 ? 27.0 : 24.4
    );

    if (this.pendingTU <= 0.0001) {
      if (this.velocityFactor <= 0.05) {
        return 0;
      }
      let coast =
        steadySpeed * preset.speedMultiplier * mountSpeedBonus * this.velocityFactor * 0.42 * dtSec;
      if (typeof maxAllowedAdvanceTU === 'number') {
        coast = Math.min(coast, Math.max(0, maxAllowedAdvanceTU));
      }
      return coast;
    }

    const stepThisFrame =
      steadySpeed * preset.speedMultiplier * mountSpeedBonus * Math.max(0.25, this.velocityFactor) * dtSec;

    let advance = Math.min(this.pendingTU, stepThisFrame);
    if (typeof maxAllowedAdvanceTU === 'number') {
      advance = Math.min(advance, Math.max(0, maxAllowedAdvanceTU));
    }

    this.pendingTU = Math.max(0, this.pendingTU - advance);
    return advance;
  }

  /**
   * Returns true while `pendingTU > 0` or still smoothly coasting/decelerating to a stop.
   * Always stays in lockstep with real world advance so the character never walks in place.
   */
  public isCruising(): boolean {
    return this.pendingTU > 0.0005 || this.velocityFactor > 0.05;
  }

  public getCruiseVelocityFactor(): number {
    return this.velocityFactor;
  }

  public clearCruiseHold(): void {
    this.cruiseHoldRemainingSec = 0;
    this.velocityFactor = 0;
  }

  public clearPendingBuffer(): void {
    this.pendingTU = 0;
    this.clearCruiseHold();
  }

  /**
   * Feeds smooth forward TU for QA auto-walk playback without altering daily word/step counters.
   */
  public injectAutoWalkTU(deltaTU: number): void {
    if (deltaTU <= 0) return;
    this.pendingTU += deltaTU;
    this.cruiseHoldRemainingSec = this.cruiseHoldDurationSec;
  }

  public setPacePreset(preset: PacePresetKey): void {
    if (this.cfg.pacePresets[preset]) {
      this.pacePreset = preset;
    }
  }

  public getPacePreset(): PacePresetKey {
    return this.pacePreset;
  }

  public getPendingTU(): number {
    return this.pendingTU;
  }

  public getTodayTU(): number {
    this.ensureSameDay();
    return this.todayTU;
  }

  public getTodayWords(): number {
    this.ensureSameDay();
    return Math.floor(this.todayWords);
  }

  public getTodaySteps(): number {
    this.ensureSameDay();
    return this.todaySteps;
  }

  public hasPendingMovement(): boolean {
    return this.pendingTU > 0.01;
  }
}
