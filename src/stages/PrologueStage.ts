import { Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { PackAssetLoader } from '@/core/PackAssetLoader';
import type { TravelerEntity } from '@/entities/TravelerEntity';
import { StageBase } from '@/stages/StageBase';

export interface PrologueStartOptions {
  packId: string;
  introFramesDir?: string;
  videoDurationSec?: number;
  titleMain?: string;
  titleSub?: string;
  caption: string;
  traveler: TravelerEntity;
  onEnterRiverbank?: () => void;
  onComplete: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Four-beat cinematic opening prologue:
 * - Beat 1 (0.0 ~ 10.0s): Full 10s extracted PNG sequence at 1:1 original pacing
 * - Beat 2 (10.0 ~ 12.0s): Freeze on Sanxingdui final frame + English title card
 * - Beat 3 (12.0 ~ 12.9s): Smooth fade-out to black (0.6s) + crash beat pause (0.3s)
 *   + immediate release of all intro frame VRAM
 * - Beat 4 (12.9 ~ 19.2s): Smooth fade-in onto hepan.jpeg with snapped broom,
 *   crying pose, automatic opening dialogue bubble, then stand up to start Act 1.
 */
export class PrologueStage extends StageBase {
  /** Rendered above WeatherEnvironment & TravelerEntity, below ThermometerHUD. */
  public readonly cinematicLayer = new Container();

  private readonly broomLayer = new Graphics();
  private readonly broomSprite = new Sprite(Texture.EMPTY);
  private broomTexLoaded = false;
  private broomTexLoading = false;
  private readonly bgBlackRect = new Graphics();
  private readonly frameSprite = new Sprite(Texture.EMPTY);
  private readonly titleCardContainer = new Container();
  private readonly titleScrim = new Graphics();
  private readonly titleMainText: Text;
  private readonly titleDivider = new Graphics();
  private readonly titleSubText: Text;
  private readonly blackCurtain = new Graphics();
  private readonly bubbleContainer = new Container();
  private readonly bubbleBg = new Graphics();
  private readonly bubbleText: Text;

  private traveler: TravelerEntity | null = null;
  private packId = 'chengdu_base';
  private framePaths: string[] = [];
  private frameTextures: Array<Texture | null> = [];
  private loadingIndices = new Set<number>();
  private loadSessionToken = 0;
  private highestReleasedBeforeIdx = 0;
  private lastDisplayedIdx = -1;
  private releasedFrames = false;

  private videoDurationSec = 10.0;
  private elapsed = 0;
  private active = false;
  private playbackReady = false;
  private riverbankPrepared = false;
  private caption = '';
  private titleMain = 'Chapter I: Chengdu Adventure';
  private titleSub = 'Sanxingdui';
  private onEnterRiverbank: (() => void) | null = null;
  private onComplete: (() => void) | null = null;

  constructor(logicalWidth: number, logicalHeight: number, groundY: number) {
    super(logicalWidth, logicalHeight, groundY);

    this.broomSprite.anchor.set(0.5, 1.0);
    this.broomSprite.visible = false;
    this.container.addChild(this.broomLayer);
    this.container.addChild(this.broomSprite);

    this.frameSprite.anchor.set(0.5, 0.5);
    this.frameSprite.visible = false;

    this.titleMainText = new Text({
      text: this.titleMain,
      style: new TextStyle({
        fontFamily: '"Georgia", "Times New Roman", "Songti SC", serif',
        fontSize: 54,
        fontWeight: '700',
        letterSpacing: 2.5,
        fill: 0xfff7e6,
        stroke: { color: 0x16110e, width: 3 },
        dropShadow: {
          color: 0x000000,
          alpha: 0.72,
          blur: 14,
          distance: 3,
          angle: Math.PI / 2,
        },
        align: 'center',
      }),
    });
    this.titleMainText.anchor.set(0.5, 0.5);

    this.titleSubText = new Text({
      text: this.titleSub,
      style: new TextStyle({
        fontFamily: '"Georgia", "Times New Roman", "Songti SC", serif',
        fontSize: 28,
        fontWeight: '400',
        letterSpacing: 6,
        fill: 0xe8d4a2,
        stroke: { color: 0x16110e, width: 2 },
        dropShadow: {
          color: 0x000000,
          alpha: 0.65,
          blur: 10,
          distance: 2,
          angle: Math.PI / 2,
        },
        align: 'center',
      }),
    });
    this.titleSubText.anchor.set(0.5, 0.5);

    this.titleCardContainer.addChild(this.titleScrim);
    this.titleCardContainer.addChild(this.titleMainText);
    this.titleCardContainer.addChild(this.titleDivider);
    this.titleCardContainer.addChild(this.titleSubText);
    this.titleCardContainer.visible = false;

    this.bubbleText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Text", -apple-system, sans-serif',
        fontSize: 22,
        fontWeight: '500',
        lineHeight: 30,
        fill: 0x241f1c,
        wordWrap: true,
        wordWrapWidth: 420,
        breakWords: true,
      }),
    });
    this.bubbleContainer.addChild(this.bubbleBg);
    this.bubbleContainer.addChild(this.bubbleText);
    this.bubbleContainer.visible = false;

    this.cinematicLayer.addChild(this.bgBlackRect);
    this.cinematicLayer.addChild(this.frameSprite);
    this.cinematicLayer.addChild(this.titleCardContainer);
    this.cinematicLayer.addChild(this.blackCurtain);
    this.cinematicLayer.addChild(this.bubbleContainer);
    this.cinematicLayer.visible = false;

    this.layoutSurfaces();
  }

  public start(options: PrologueStartOptions): void {
    this.cancel();

    const session = ++this.loadSessionToken;
    this.traveler = options.traveler;
    this.packId = options.packId;
    this.videoDurationSec = Math.max(2.0, options.videoDurationSec ?? 10.0);
    this.titleMain = options.titleMain?.trim() || 'Chapter I: Chengdu Adventure';
    this.titleSub = options.titleSub?.trim() || 'Sanxingdui';
    this.caption = options.caption;
    this.onEnterRiverbank = options.onEnterRiverbank ?? null;
    this.onComplete = options.onComplete;

    this.elapsed = 0;
    this.active = true;
    this.playbackReady = false;
    this.riverbankPrepared = false;
    this.releasedFrames = false;
    this.highestReleasedBeforeIdx = 0;
    this.lastDisplayedIdx = -1;

    this.titleMainText.text = this.titleMain;
    this.titleSubText.text = this.titleSub;
    this.updateBubble(this.caption);

    this.layoutSurfaces();
    this.broomLayer.clear();
    this.bubbleContainer.visible = false;
    this.titleCardContainer.visible = false;
    this.frameSprite.visible = false;
    this.frameSprite.texture = Texture.EMPTY;
    this.bgBlackRect.visible = true;
    this.blackCurtain.visible = true;
    this.blackCurtain.alpha = 0;
    this.cinematicLayer.visible = true;

    this.traveler.container.visible = false;
    this.traveler.setIdleActionIndex(null);
    this.traveler.setPose('idle');

    this.onEnter();

    const framesDir = options.introFramesDir?.trim() || 'intro_frames';
    this.framePaths = PackAssetLoader.listPackImagePaths('maps', this.packId, framesDir);

    if (this.framePaths.length === 0) {
      // No intro frames packaged — jump straight to Beat 3 black hold -> Beat 4 riverbank
      this.playbackReady = true;
      this.elapsed = this.videoDurationSec + 2.6;
      return;
    }

    this.frameTextures = new Array<Texture | null>(this.framePaths.length).fill(null);
    const preloadCount = Math.min(12, this.framePaths.length);
    const initialLoads: Array<Promise<void>> = [];
    for (let i = 0; i < preloadCount; i++) {
      initialLoads.push(this.loadFrameAt(i, session));
    }

    void Promise.all(initialLoads).then(() => {
      if (session !== this.loadSessionToken || !this.active) return;
      this.playbackReady = true;
      this.ensureFramesBuffered(0, 18);
    });
  }

  public isActive(): boolean {
    return this.active;
  }

  public isInRiverbankPhase(): boolean {
    return this.active && this.riverbankPrepared;
  }

  public cancel(): void {
    this.loadSessionToken++;
    this.active = false;
    this.playbackReady = false;
    this.riverbankPrepared = false;
    this.broomLayer.clear();
    this.bubbleContainer.visible = false;
    this.titleCardContainer.visible = false;
    this.blackCurtain.visible = false;
    this.blackCurtain.alpha = 0;
    this.bgBlackRect.visible = false;
    this.cinematicLayer.visible = false;
    this.releaseAllIntroTextures();
    if (this.traveler) {
      this.traveler.setIdleActionIndex(null);
    }
    this.onExit();
  }

  public override onExit(): void {
    super.onExit();
    this.cinematicLayer.visible = false;
    this.releaseAllIntroTextures();
  }

  public updateLogicalSize(width: number, height: number, groundY: number): void {
    this.logicalWidth = Math.max(640, width);
    this.logicalHeight = Math.max(360, height);
    this.groundY = groundY;
    this.layoutSurfaces();

    if (this.active && this.riverbankPrepared && this.traveler) {
      const landingX = Math.round(this.logicalWidth * 0.34);
      this.traveler.setPosition(landingX, this.groundY);
      this.drawBrokenBroom(landingX);
      this.positionBubbleAboveTraveler();
    }
  }

  private layoutSurfaces(): void {
    const w = this.logicalWidth;
    const h = this.logicalHeight;

    this.bgBlackRect.clear().rect(0, 0, w, h).fill(0x000000);
    this.blackCurtain.clear().rect(0, 0, w, h).fill(0x000000);
    this.titleScrim.clear().rect(0, 0, w, h).fill({ color: 0x06070c, alpha: 0.36 });

    const fontScale = clamp(h / 1080, 0.65, 1.35);
    this.titleMainText.style.fontSize = Math.round(54 * fontScale);
    this.titleSubText.style.fontSize = Math.round(28 * fontScale);

    const cx = Math.round(w * 0.5);
    const cy = Math.round(h * 0.46);
    this.titleMainText.x = cx;
    this.titleMainText.y = cy - Math.round(18 * fontScale);

    const ruleW = Math.round(260 * fontScale);
    this.titleDivider
      .clear()
      .moveTo(cx - ruleW * 0.5, cy + Math.round(18 * fontScale))
      .lineTo(cx + ruleW * 0.5, cy + Math.round(18 * fontScale))
      .stroke({ color: 0xe6c57a, width: 1.8, alpha: 0.9 });

    this.titleSubText.x = cx;
    this.titleSubText.y = cy + Math.round(48 * fontScale);

    if (this.frameSprite.visible && this.frameSprite.texture !== Texture.EMPTY) {
      this.applyFrameCoverScale(this.frameSprite.scale.x >= 0 ? 1 : 1);
    }
  }

  private applyFrameCoverScale(zoomMult: number): void {
    const tex = this.frameSprite.texture;
    if (!tex || tex === Texture.EMPTY || tex.width <= 1 || tex.height <= 1) return;
    const baseScale = Math.max(
      this.logicalWidth / tex.width,
      this.logicalHeight / tex.height
    );
    this.frameSprite.scale.set(baseScale * zoomMult);
    this.frameSprite.x = Math.round(this.logicalWidth * 0.5);
    this.frameSprite.y = Math.round(this.logicalHeight * 0.5);
  }

  private async loadFrameAt(idx: number, session: number): Promise<void> {
    if (
      idx < 0 ||
      idx >= this.framePaths.length ||
      this.releasedFrames ||
      idx < this.highestReleasedBeforeIdx ||
      this.frameTextures[idx] !== null ||
      this.loadingIndices.has(idx)
    ) {
      return;
    }

    this.loadingIndices.add(idx);
    try {
      const tex = await PackAssetLoader.loadTransientTexture(
        'maps',
        this.packId,
        this.framePaths[idx]
      );
      if (
        session !== this.loadSessionToken ||
        !this.active ||
        this.releasedFrames ||
        idx < this.highestReleasedBeforeIdx
      ) {
        if (tex) tex.destroy(true);
        return;
      }
      if (tex) {
        this.frameTextures[idx] = tex;
      }
    } finally {
      this.loadingIndices.delete(idx);
      if (
        session === this.loadSessionToken &&
        this.active &&
        !this.releasedFrames &&
        this.playbackReady
      ) {
        this.ensureFramesBuffered(this.lastDisplayedIdx < 0 ? 0 : this.lastDisplayedIdx, 18);
      }
    }
  }

  private ensureFramesBuffered(fromIdx: number, windowSize: number): void {
    if (this.releasedFrames || this.framePaths.length === 0) return;
    const maxConcurrent = 4;
    const endIdx = Math.min(this.framePaths.length - 1, fromIdx + windowSize);
    for (let i = Math.max(0, fromIdx); i <= endIdx; i++) {
      if (this.loadingIndices.size >= maxConcurrent) break;
      if (this.frameTextures[i] === null && !this.loadingIndices.has(i)) {
        void this.loadFrameAt(i, this.loadSessionToken);
      }
    }
    // Always prioritize the final freeze frame once we cross the halfway point
    const lastIdx = this.framePaths.length - 1;
    if (
      fromIdx >= Math.floor(lastIdx * 0.5) &&
      this.loadingIndices.size < maxConcurrent + 1 &&
      this.frameTextures[lastIdx] === null &&
      !this.loadingIndices.has(lastIdx)
    ) {
      void this.loadFrameAt(lastIdx, this.loadSessionToken);
    }
  }

  private releaseFramesBefore(targetIdx: number): void {
    const lastIdx = this.frameTextures.length - 1;
    const cap = Math.min(targetIdx, lastIdx);
    for (let i = this.highestReleasedBeforeIdx; i < cap; i++) {
      const tex = this.frameTextures[i];
      if (tex && tex !== this.frameSprite.texture) {
        tex.destroy(true);
        this.frameTextures[i] = null;
      } else if (!tex) {
        this.frameTextures[i] = null;
      }
    }
    this.highestReleasedBeforeIdx = Math.max(this.highestReleasedBeforeIdx, cap);
  }

  private releaseAllIntroTextures(): void {
    if (this.releasedFrames && this.frameTextures.length === 0) {
      this.frameSprite.texture = Texture.EMPTY;
      this.frameSprite.visible = false;
      return;
    }
    this.releasedFrames = true;
    this.frameSprite.texture = Texture.EMPTY;
    this.frameSprite.visible = false;
    for (let i = 0; i < this.frameTextures.length; i++) {
      const tex = this.frameTextures[i];
      if (tex) {
        tex.destroy(true);
      }
    }
    this.frameTextures = [];
    this.framePaths = [];
    this.loadingIndices.clear();
  }

  private displayFrameIndex(targetIdx: number, zoomMult = 1.0): void {
    if (this.releasedFrames || this.frameTextures.length === 0) return;
    const clampedTarget = clamp(targetIdx, 0, this.frameTextures.length - 1);

    let chosenIdx = -1;
    for (let i = clampedTarget; i >= 0; i--) {
      if (this.frameTextures[i]) {
        chosenIdx = i;
        break;
      }
    }
    if (chosenIdx < 0) return;

    const chosenTex = this.frameTextures[chosenIdx];
    if (!chosenTex) return;

    if (this.frameSprite.texture !== chosenTex) {
      this.frameSprite.texture = chosenTex;
      this.lastDisplayedIdx = chosenIdx;
      this.releaseFramesBefore(chosenIdx);
    }
    this.frameSprite.visible = true;
    this.applyFrameCoverScale(zoomMult);
  }

  public update(dtSec: number): void {
    if (!this.active || !this.traveler) return;
    if (!this.playbackReady) return;

    const dt = Math.min(Math.max(0, dtSec), 0.05);
    this.elapsed += dt;

    const tVideoEnd = this.videoDurationSec; // 10.0s
    const tTitleEnd = tVideoEnd + 2.0; // 12.0s
    const tBlackIn = tTitleEnd + 0.6; // 12.6s
    const tBlackHoldEnd = tBlackIn + 0.3; // 12.9s
    const tFadeInEnd = tBlackHoldEnd + 0.9; // 13.8s
    const tCryEnd = tFadeInEnd + 3.8; // 17.6s
    const tTotal = tCryEnd + 1.6; // 19.2s

    const totalFrames = this.framePaths.length;

    // Beat 1 (0 ~ 10.0s): Full 10s intro sequence at native pacing
    if (this.elapsed < tVideoEnd && totalFrames > 0) {
      const targetIdx = Math.min(
        totalFrames - 1,
        Math.floor((this.elapsed / tVideoEnd) * totalFrames)
      );
      this.ensureFramesBuffered(targetIdx, 18);
      this.displayFrameIndex(targetIdx, 1.0);
      this.titleCardContainer.visible = false;
      this.blackCurtain.alpha = 0;
      return;
    }

    // Beat 2 (10.0 ~ 12.0s): Freeze on final Sanxingdui frame + English title card
    if (this.elapsed < tTitleEnd && totalFrames > 0) {
      const lastIdx = totalFrames - 1;
      if (this.frameTextures[lastIdx] === null) {
        void this.loadFrameAt(lastIdx, this.loadSessionToken);
      }
      const p = clamp((this.elapsed - tVideoEnd) / 2.0, 0, 1);
      this.displayFrameIndex(lastIdx, 1.0 + 0.035 * p);
      this.releaseFramesBefore(lastIdx);

      const fade = smoothstep((this.elapsed - tVideoEnd) / 0.65);
      const subFade = smoothstep((this.elapsed - tVideoEnd - 0.15) / 0.65);
      const driftY = (1 - fade) * 10;

      this.titleCardContainer.visible = true;
      this.titleCardContainer.y = Math.round(driftY);
      this.titleScrim.alpha = fade;
      this.titleMainText.alpha = fade;
      this.titleDivider.alpha = fade;
      this.titleSubText.alpha = subFade;
      this.blackCurtain.alpha = 0;
      return;
    }

    // Beat 3a (12.0 ~ 12.6s): Smooth fade-out to solid black
    if (this.elapsed < tBlackIn) {
      const p = clamp((this.elapsed - tTitleEnd) / 0.6, 0, 1);
      if (totalFrames > 0) {
        this.displayFrameIndex(totalFrames - 1, 1.035 + 0.008 * p);
      }
      this.blackCurtain.visible = true;
      this.blackCurtain.alpha = smoothstep(p);
      return;
    }

    // Beat 3b (12.6 ~ 12.9s): Under solid black curtain, release all intro VRAM & prepare riverbank
    if (!this.riverbankPrepared) {
      this.riverbankPrepared = true;
      this.releaseAllIntroTextures();
      this.bgBlackRect.visible = false;
      this.titleCardContainer.visible = false;

      const landingX = Math.round(this.logicalWidth * 0.34);
      this.traveler.container.visible = true;
      this.traveler.setFacing(1);
      this.traveler.setRaining(false);
      this.traveler.setPosition(landingX, this.groundY);
      if (this.traveler.hasIdleActionFrames()) {
        this.traveler.setIdleActionIndex(4);
      } else {
        this.traveler.setPose('rest');
      }
      this.drawBrokenBroom(landingX);
      this.onEnterRiverbank?.();
    }

    if (this.elapsed < tBlackHoldEnd) {
      this.blackCurtain.visible = true;
      this.blackCurtain.alpha = 1.0;
      return;
    }

    // Beat 4 (12.9 ~ 19.2s): Smooth fade-in onto hepan.jpeg -> crying caption -> stand up to walk
    if (this.elapsed < tFadeInEnd) {
      const fadeIn = smoothstep((this.elapsed - tBlackHoldEnd) / 0.9);
      this.blackCurtain.visible = true;
      this.blackCurtain.alpha = 1 - fadeIn;
    } else {
      this.blackCurtain.alpha = 0;
      this.blackCurtain.visible = false;
    }

    const landingX = Math.round(this.logicalWidth * 0.34);
    this.traveler.setPosition(landingX, this.groundY);

    if (this.elapsed < tCryEnd) {
      if (this.traveler.hasIdleActionFrames()) {
        this.traveler.setIdleActionIndex(4);
      } else {
        this.traveler.setPose('rest');
      }
      if (this.elapsed >= tBlackHoldEnd + 0.4) {
        this.bubbleContainer.visible = true;
        this.bubbleContainer.alpha = smoothstep((this.elapsed - (tBlackHoldEnd + 0.4)) / 0.3);
        this.positionBubbleAboveTraveler();
      }
    } else {
      this.traveler.setIdleActionIndex(null);
      this.traveler.setPose('walk');
      const bubbleOut = 1 - clamp((this.elapsed - tCryEnd) / 0.35, 0, 1);
      this.bubbleContainer.alpha = bubbleOut;
      this.bubbleContainer.visible = bubbleOut > 0.02;
      if (this.bubbleContainer.visible) {
        this.positionBubbleAboveTraveler();
      }
    }

    this.drawBrokenBroom(landingX);
    this.traveler.update(dt);

    if (this.elapsed >= tTotal) {
      this.active = false;
      this.broomLayer.clear();
      this.broomSprite.visible = false;
      this.bubbleContainer.visible = false;
      this.cinematicLayer.visible = false;
      this.onExit();
      this.onComplete?.();
    }
  }

  private updateBubble(text: string): void {
    this.bubbleText.text = text;
    this.bubbleText.x = 18;
    this.bubbleText.y = 14;
    const w = Math.max(240, Math.ceil(this.bubbleText.width) + 36);
    const h = Math.ceil(this.bubbleText.height) + 28;
    this.bubbleBg.clear();
    this.bubbleBg.roundRect(0, 0, w, h, 14).fill({ color: 0xfffaf0, alpha: 0.96 });
    this.bubbleBg.roundRect(0, 0, w, h, 14).stroke({ color: 0x3b2d2a, width: 2.2 });
  }

  private positionBubbleAboveTraveler(): void {
    if (!this.traveler) return;
    const bw = Math.max(240, this.bubbleBg.width);
    const bh = Math.max(56, this.bubbleBg.height);
    const scaleFactor = this.logicalHeight / 1080;

    let bx = Math.round(this.traveler.container.x - bw / 2);
    bx = clamp(bx, 24, Math.max(24, this.logicalWidth - bw - 24));

    const offsetAbove = Math.round((this.logicalHeight >= 900 ? 275 : 196) * Math.max(0.85, scaleFactor));
    let by = Math.round(this.traveler.container.y - offsetAbove - bh);
    by = clamp(by, 28, Math.max(28, this.logicalHeight - bh - 24));

    this.bubbleContainer.x = bx;
    this.bubbleContainer.y = by;
  }

  private drawBrokenBroom(landingX: number): void {
    const s = clamp(this.logicalHeight / 800, 1.0, 1.45);
    const x = landingX + Math.round(92 * s);
    const y = this.groundY + Math.round(4 * s);

    if (!this.broomTexLoaded && !this.broomTexLoading) {
      this.broomTexLoading = true;
      void PackAssetLoader.loadPackTexture(
        'maps',
        this.packId,
        'npcs/prologue_broom_gag.png'
      ).then((sheet) => {
        this.broomTexLoading = false;
        if (!sheet) return;
        const cw = Math.floor(sheet.width / 4);
        const frames = PackAssetLoader.sliceSpriteSheet(sheet, cw, sheet.height, 0, 1, 0);
        if (frames[0]) {
          this.broomSprite.texture = frames[0];
          this.broomTexLoaded = true;
        }
      });
    }

    if (this.broomTexLoaded && this.broomSprite.texture !== Texture.EMPTY) {
      this.broomLayer.clear();
      // Frame 0 uses the exact 480px cell height at Juni's 1:1 sprite scale
      const targetH = Math.round(168 * (this.logicalHeight >= 900 ? 1.48 : 1.0));
      const scale = targetH / Math.max(1, this.broomSprite.texture.height);
      this.broomSprite.scale.set(scale);
      this.broomSprite.x = x;
      this.broomSprite.y = y;
      this.broomSprite.visible = true;
      return;
    }

    this.broomSprite.visible = false;
    this.broomLayer.clear();
    // Fallback vector while texture loads
    this.broomLayer
      .moveTo(x - 36 * s, y - 10 * s)
      .lineTo(x - 4 * s, y - 16 * s)
      .stroke({ color: 0x7c5338, width: 5 * s, cap: 'round' });
    this.broomLayer
      .moveTo(x + 6 * s, y - 14 * s)
      .lineTo(x + 36 * s, y - 8 * s)
      .stroke({ color: 0x7c5338, width: 5 * s, cap: 'round' });
    this.broomLayer.ellipse(x + 44 * s, y - 7 * s, 14 * s, 7 * s).fill(0xd9b86c);
  }
}
