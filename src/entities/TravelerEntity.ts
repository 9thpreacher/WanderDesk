import { Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { PackAssetLoader } from '@/core/PackAssetLoader';
import { MountComponent } from '@/entities/MountComponent';
import type {
  HitRect,
  MountPack,
  MountSpriteAnimSpec,
  TravelerVisualVariant,
} from '@/types';

export type TravelerPose = 'idle' | 'walk' | 'rest' | 'eat' | 'pray' | 'wave';

function hexToNum(hex: string, fallback: number): number {
  const parsed = Number.parseInt(hex.replace('#', ''), 16);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const DEFAULT_ANIMS: Record<TravelerPose, MountSpriteAnimSpec> = {
  idle: { row: 0, frames: 4, fps: 5 },
  walk: { row: 1, frames: 6, fps: 10 },
  rest: { row: 2, frames: 2, fps: 2 },
  eat: { row: 3, frames: 4, fps: 6 },
  pray: { row: 4, frames: 2, fps: 3 },
  wave: { row: 5, frames: 4, fps: 6 },
};

/**
 * Protagonist entity (1080p Cozy Anime / Cel-shaded 2D).
 * Priority: loads real Sprite Sheet / PNG from `packs/mounts/<mount_id>/` when present,
 * and falls back gracefully to smooth cel-shaded anime character rendering.
 */
export class TravelerEntity {
  public readonly container = new Container();
  public readonly mount: MountComponent;

  private readonly shadowGraphics = new Graphics();
  private readonly bodyGraphics = new Graphics();
  private readonly spriteVisual = new Sprite();
  private readonly goggleSprite = new Sprite(Texture.EMPTY);
  private readonly goggleTossHeadSprite = new Sprite(Texture.EMPTY);
  private readonly goggleTossBodySprite = new Sprite(Texture.EMPTY);
  private readonly fireballGfx = new Graphics();
  private readonly rainGearGraphics = new Graphics();
  private readonly idleTheaterParticles = new Graphics();
  private readonly idleBubbleContainer = new Container();
  private readonly idleBubbleBg = new Graphics();
  private readonly idleBubbleText: Text;

  private pose: TravelerPose = 'idle';
  private facing: 1 | -1 = 1;
  private isRaining = false;
  private animTime = 0;
  private walkAnimPhase = 2;
  private walkSpeedScale = 1.0;
  private smoothedWalkSpeed = 0;
  private blinkTimer = 2.4;
  private isBlinking = false;

  // Real PNG / Sprite Sheet state
  private loadToken = 0;
  private normalFrames: Partial<Record<TravelerPose, Texture[]>> = {};
  private variantFrames: Partial<
    Record<Exclude<TravelerVisualVariant, 'bare'>, Partial<Record<TravelerPose, Texture[]>>>
  > = {};
  private visualVariant: TravelerVisualVariant = 'bare';
  private rainFrames: Partial<Record<TravelerPose, Texture[]>> = {};
  private idleActionFrames: Texture[] = [];
  private spicyFlyFrames: Texture[] = [];
  private broomGagFrames: Texture[] = [];
  private broomGagLoading = false;
  private activeBroomGagFrame: 1 | 2 | 3 | null = null;
  private broomGagElapsed = 0;
  private backViewTexture: Texture | null = null;
  private backViewLoading = false;
  private backViewActive = false;
  private activeIdleActionIndex: number | null = null;
  private storyBubbleTimerSec = 0;
  private spicyFlyTimerSec = 0;
  private spicyFlyActive = false;
  private hasBronzeStarlight = false;
  private isNightAtmosphere = false;
  private windGlideActive = false;
  private hoverMode = false;
  private exhaustedNoodleMode = false;
  private exhaustedTimerSec = 0;
  private goggleFrames: Texture[] = [];
  private goggleLoading = false;
  private goggleUnlocked = false;
  private goggleExpr: 0 | 1 | 2 | 3 | 4 | 5 = 0;
  private goggleExprTimerSec = 0;
  private goggleAnticFrame: 0 | 3 | 4 | 5 = 0;
  private goggleAnticTimerSec = 3.8;
  private goggleLastAntic: 3 | 4 | 5 = 5;
  private twigFizzleTimerSec = 0;
  private headTossPhase: 'idle' | 'lean_in' | 'throw' = 'idle';
  private headTossElapsed = 0;
  private headTossYeetFired = false;
  private headTossYeetCb: (() => void) | null = null;
  private headTossAutoReset = false;
  private goggleTossHeadTex: Texture | null = null;
  private goggleTossBodyTex: Texture | null = null;
  private goggleTossAssetsLoading = false;
  private fireballTimerSec = 0;
  private fireballImpactFired = false;
  private fireballImpactCb: (() => void) | null = null;
  private singleTexture: Texture | null = null;
  private hasNormalSheet = false;
  private hasRainSheet = false;
  private visualScaleMult = 1.0;
  private roadDepthScale = 1.0;
  private viewportWidth = 1920;
  private viewportHeight = 1080;
  private lastBubbleText = '';

  constructor(initialMount: MountPack) {
    this.mount = new MountComponent(initialMount);

    this.spriteVisual.anchor.set(0.5, 1.0);
    this.spriteVisual.visible = false;

    this.goggleSprite.anchor.set(0.5, 0.5);
    this.goggleSprite.visible = false;
    this.goggleTossHeadSprite.anchor.set(0.5, 0.5);
    this.goggleTossHeadSprite.visible = false;
    this.goggleTossBodySprite.anchor.set(0.5, 0.5);
    this.goggleTossBodySprite.visible = false;

    this.idleBubbleText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Text", -apple-system, sans-serif',
        fontSize: 20,
        fontWeight: '500',
        lineHeight: 28,
        fill: 0x241f1c,
        wordWrap: true,
        wordWrapWidth: 320,
        breakWords: true,
      }),
    });
    this.idleBubbleContainer.addChild(this.idleBubbleBg);
    this.idleBubbleContainer.addChild(this.idleBubbleText);
    this.idleBubbleContainer.visible = false;

    this.container.addChild(this.shadowGraphics);
    this.container.addChild(this.mount.container);
    this.container.addChild(this.bodyGraphics);
    this.container.addChild(this.goggleSprite);
    this.container.addChild(this.goggleTossBodySprite);
    this.container.addChild(this.spriteVisual);
    this.container.addChild(this.goggleTossHeadSprite);
    this.container.addChild(this.fireballGfx);
    this.container.addChild(this.rainGearGraphics);
    this.container.addChild(this.idleTheaterParticles);
    this.container.addChild(this.idleBubbleContainer);

    this.drawShadow();
    this.loadMountTextures(initialMount);
    this.redrawCharacter();
  }

  public setMountPack(pack: MountPack): void {
    this.mount.setMountPack(pack);
    this.loadMountTextures(pack);
    this.redrawCharacter();
  }

  private loadMountTextures(pack: MountPack): void {
    const token = ++this.loadToken;
    this.normalFrames = {};
    this.variantFrames = {};
    this.rainFrames = {};
    this.idleActionFrames = [];
    this.activeIdleActionIndex = null;
    this.idleBubbleContainer.visible = false;
    this.singleTexture = null;
    this.hasNormalSheet = false;
    this.hasRainSheet = false;
    this.spriteVisual.visible = false;

    const assets = pack.data.assets;
    if (!assets) return;

    const fw = assets.frameWidth ?? 128;
    const fh = assets.frameHeight ?? 128;
    const rainFw = assets.rainFrameWidth ?? fw;
    const rainFh = assets.rainFrameHeight ?? fh;
    const animMap: Record<TravelerPose, MountSpriteAnimSpec> = {
      ...DEFAULT_ANIMS,
      ...(assets.animations ?? {}),
    };

    const buildPoseFrames = (
      sheet: Texture,
      cellW: number,
      cellH: number
    ): Partial<Record<TravelerPose, Texture[]>> => {
      const map: Partial<Record<TravelerPose, Texture[]>> = {};
      const maxCols = Math.max(1, Math.floor(sheet.width / Math.max(1, cellW)));
      (Object.keys(animMap) as TravelerPose[]).forEach((poseKey) => {
        const spec = animMap[poseKey];
        const startCol = Math.min(spec.startCol ?? 0, maxCols - 1);
        const frameCount = Math.max(1, Math.min(spec.frames, maxCols - startCol));
        map[poseKey] = PackAssetLoader.sliceSpriteSheet(
          sheet,
          cellW,
          cellH,
          spec.row,
          frameCount,
          startCol
        );
      });
      return map;
    };

    if (assets.spriteSheet) {
      void PackAssetLoader.loadPackTexture('mounts', pack.manifest.id, assets.spriteSheet).then(
        (sheet) => {
          if (token !== this.loadToken || !sheet) return;
          this.normalFrames = buildPoseFrames(sheet, fw, fh);
          this.hasNormalSheet = true;
          this.updateSpriteFrame();
        }
      );
    }

    const variantFw = assets.variantFrameWidth ?? fw;
    const loadVariant = (key: Exclude<TravelerVisualVariant, 'bare'>, rel?: string) => {
      if (!rel) return;
      void PackAssetLoader.loadPackTexture('mounts', pack.manifest.id, rel).then((sheet) => {
        if (token !== this.loadToken || !sheet) return;
        this.variantFrames[key] = buildPoseFrames(sheet, variantFw, fh);
        this.updateSpriteFrame();
      });
    };
    loadVariant('twig', assets.twigSpriteSheet);
    loadVariant('exhausted', assets.exhaustedSpriteSheet);
    loadVariant('mask', assets.maskSpriteSheet);

    if (assets.rainSpriteSheet) {
      void PackAssetLoader.loadPackTexture(
        'mounts',
        pack.manifest.id,
        assets.rainSpriteSheet
      ).then((sheet) => {
        if (token !== this.loadToken || !sheet) return;
        this.rainFrames = buildPoseFrames(sheet, rainFw, rainFh);
        this.hasRainSheet = true;
        this.updateSpriteFrame();
      });
    }

    if (assets.idleActionsSheet) {
      void PackAssetLoader.loadPackTexture(
        'mounts',
        pack.manifest.id,
        assets.idleActionsSheet
      ).then((sheet) => {
        if (token !== this.loadToken || !sheet) return;
        const iw = assets.idleActionsFrameWidth ?? 320;
        const ih = assets.idleActionsFrameHeight ?? 520;
        this.idleActionFrames = PackAssetLoader.sliceSpriteSheet(sheet, iw, ih, 0, 5, 0);
        this.updateSpriteFrame();
      });
    }

    if (assets.spicyFlySheet) {
      void PackAssetLoader.loadPackTexture(
        'mounts',
        pack.manifest.id,
        assets.spicyFlySheet
      ).then((sheet) => {
        if (token !== this.loadToken || !sheet) return;
        const sw = assets.spicyFlyFrameWidth ?? 512;
        const sh = assets.spicyFlyFrameHeight ?? 520;
        this.spicyFlyFrames = PackAssetLoader.sliceSpriteSheet(sheet, sw, sh, 0, 2, 0);
        this.updateSpriteFrame();
      });
    }

    if (assets.singleSprite) {
      void PackAssetLoader.loadPackTexture('mounts', pack.manifest.id, assets.singleSprite).then(
        (tex) => {
          if (token !== this.loadToken || !tex) return;
          this.singleTexture = tex;
          this.updateSpriteFrame();
        }
      );
    }
  }

  public hasIdleActionFrames(): boolean {
    return this.idleActionFrames.length > 0;
  }

  public getIdleActionCount(): number {
    return this.idleActionFrames.length;
  }

  public isStoryBeatVisualActive(): boolean {
    return (
      this.storyBubbleTimerSec > 0 ||
      this.spicyFlyActive ||
      this.fireballTimerSec > 0 ||
      this.activeBroomGagFrame !== null ||
      this.backViewActive
    );
  }

  public setBackView(active: boolean): void {
    this.backViewActive = active;
    if (active && !this.backViewTexture && !this.backViewLoading) {
      this.backViewLoading = true;
      void PackAssetLoader.loadPackTexture(
        'maps',
        'chengdu_base',
        'npcs/juni_back_view.png'
      ).then((tex) => {
        this.backViewLoading = false;
        if (!tex) return;
        this.backViewTexture = tex;
        this.updateSpriteFrame();
      });
    }
    this.updateSpriteFrame();
  }

  public setBroomGagFrame(frame: 1 | 2 | 3 | null): void {
    this.activeBroomGagFrame = frame;
    this.broomGagElapsed = 0;
    if (frame !== null && this.broomGagFrames.length === 0 && !this.broomGagLoading) {
      this.broomGagLoading = true;
      void PackAssetLoader.loadPackTexture(
        'maps',
        'chengdu_base',
        'npcs/prologue_broom_gag.png'
      ).then((sheet) => {
        this.broomGagLoading = false;
        if (!sheet) return;
        const cw = Math.floor(sheet.width / 4);
        const ch = sheet.height;
        this.broomGagFrames = PackAssetLoader.sliceSpriteSheet(sheet, cw, ch, 0, 4, 0);
        this.updateSpriteFrame();
      });
    }
    this.updateSpriteFrame();
  }

  public clearIdleActionOnly(): void {
    this.activeIdleActionIndex = null;
    this.idleTheaterParticles.clear();
    if (this.storyBubbleTimerSec <= 0) {
      this.idleBubbleContainer.visible = false;
    }
    this.updateSpriteFrame();
  }

  public setIdleActionIndex(index: number | null, bubbleText?: string): void {
    if (index !== null && index >= 0 && index < this.idleActionFrames.length) {
      this.activeIdleActionIndex = index;
      this.updateIdleBubble(bubbleText ?? '');
    } else {
      this.activeIdleActionIndex = null;
      if (this.storyBubbleTimerSec <= 0) {
        this.idleBubbleContainer.visible = false;
      }
      this.idleTheaterParticles.clear();
    }
    this.updateSpriteFrame();
  }

  public setNightTint(isNight: boolean): void {
    this.isNightAtmosphere = isNight;
    this.spriteVisual.tint = isNight ? 0xb8cae8 : 0xffffff;
    this.goggleSprite.tint = isNight ? 0xd6e1ff : 0xffffff;
  }

  public setSkillVisuals(hasBronzeStarlight: boolean, windGlideActive: boolean): void {
    this.hasBronzeStarlight = hasBronzeStarlight;
    this.windGlideActive = windGlideActive;
  }

  public setGoggleVisible(visible: boolean): void {
    this.goggleUnlocked = visible;
    if (visible && this.goggleFrames.length === 0 && !this.goggleLoading) {
      this.goggleLoading = true;
      void PackAssetLoader.loadPackTexture(
        'maps',
        'chengdu_base',
        'npcs/goggle_spirit.png'
      ).then((sheet) => {
        this.goggleLoading = false;
        if (!sheet) return;
        const frameCount = sheet.width / Math.max(1, sheet.height) >= 4.5 ? 6 : 3;
        const cw = Math.floor(sheet.width / frameCount);
        const ch = sheet.height;
        this.goggleFrames = PackAssetLoader.sliceSpriteSheet(sheet, cw, ch, 0, frameCount, 0);
      });
    }
  }

  public setGoggleExpression(expr: 0 | 1 | 2 | 3 | 4 | 5, holdSec = 2.6): void {
    this.goggleExpr = expr;
    this.goggleExprTimerSec = expr === 0 ? 0 : holdSec;
  }

  public castMiniFireball(onImpact?: () => void, applyExhausted = true): void {
    this.fireballTimerSec = 0.93;
    this.fireballImpactFired = false;
    this.fireballImpactCb = onImpact ?? null;
    if (applyExhausted) {
      this.setExhaustedNoodleMode(true, 18.0);
    }
  }

  public triggerTwigSparkFizzle(): void {
    this.twigFizzleTimerSec = 1.45;
  }

  public setHeadTossPhase(
    phase: 'lean_in' | 'throw' | 'reset',
    onYeet?: () => void,
    autoReset = false
  ): void {
    if (phase === 'reset') {
      this.headTossPhase = 'idle';
      this.headTossElapsed = 0;
      this.headTossYeetFired = false;
      this.headTossYeetCb = null;
      this.headTossAutoReset = false;
      this.goggleTossHeadSprite.visible = false;
      this.goggleTossBodySprite.visible = false;
      this.spriteVisual.rotation = 0;
      return;
    }
    this.headTossPhase = phase;
    this.headTossElapsed = 0;
    this.headTossYeetFired = false;
    this.headTossYeetCb = onYeet ?? null;
    this.headTossAutoReset = autoReset;

    if (!this.goggleTossHeadTex && !this.goggleTossAssetsLoading) {
      this.goggleTossAssetsLoading = true;
      void Promise.all([
        PackAssetLoader.loadPackTexture('maps', 'chengdu_base', 'npcs/goggle_detached_head.png'),
        PackAssetLoader.loadPackTexture('maps', 'chengdu_base', 'npcs/goggle_headless_body.png'),
      ]).then(([headTex, bodyTex]) => {
        this.goggleTossAssetsLoading = false;
        this.goggleTossHeadTex = headTex;
        this.goggleTossBodyTex = bodyTex;
      });
    }
  }

  public setExhaustedNoodleMode(active: boolean, maxSec = 0): void {
    this.exhaustedNoodleMode = active;
    this.exhaustedTimerSec = active ? maxSec : 0;
    if (!active) {
      this.spriteVisual.skew.x = 0;
    }
  }

  public setVisualVariant(variant: TravelerVisualVariant): void {
    if (this.visualVariant !== variant) {
      this.visualVariant = variant;
      this.updateSpriteFrame();
    }
  }

  public setWalkSpeedScale(scale: number): void {
    this.walkSpeedScale = Math.max(0, Math.min(1.8, scale));
  }

  public getVisualVariant(): TravelerVisualVariant {
    return this.visualVariant;
  }

  public isExhaustedNoodleMode(): boolean {
    return this.exhaustedNoodleMode;
  }

  public setHoverMode(active: boolean): void {
    if (this.hoverMode !== active) {
      this.hoverMode = active;
      this.shadowGraphics.scale.set((active ? 0.72 : 1.0) * this.roadDepthScale);
    }
  }

  public setRoadDepthScale(scale: number): void {
    const clamped = Math.max(0.85, Math.min(1.08, scale));
    if (Math.abs(this.roadDepthScale - clamped) > 0.001) {
      this.roadDepthScale = clamped;
      this.updateSpriteFrame();
      this.shadowGraphics.scale.set((this.hoverMode ? 0.72 : 1.0) * this.roadDepthScale);
    }
  }

  public setVisualScaleMultiplier(mult: number): void {
    this.visualScaleMult = Math.max(0.5, mult);
    this.updateSpriteFrame();
    if (this.idleBubbleContainer.visible && this.lastBubbleText) {
      this.updateIdleBubble(this.lastBubbleText);
    }
  }

  public setViewportBounds(width: number, height: number): void {
    this.viewportWidth = Math.max(320, width);
    this.viewportHeight = Math.max(240, height);
    if (this.idleBubbleContainer.visible && this.lastBubbleText) {
      this.updateIdleBubble(this.lastBubbleText);
    }
  }

  public showStoryBubble(text: string, durationSec = 5.5): void {
    this.storyBubbleTimerSec = Math.max(2.0, durationSec);
    this.updateIdleBubble(text);
  }

  public triggerSpicyFlyCutscene(bubbleText: string): void {
    this.spicyFlyActive = true;
    this.spicyFlyTimerSec = 6.6;
    this.activeIdleActionIndex = null;
    this.showStoryBubble(bubbleText, 6.8);
    this.updateSpriteFrame();
  }

  public isSpicyFlyActive(): boolean {
    return this.spicyFlyActive;
  }

  private updateIdleBubble(text: string): void {
    this.lastBubbleText = text;
    if (!text) {
      this.idleBubbleContainer.visible = false;
      return;
    }
    this.idleBubbleContainer.visible = true;
    this.idleBubbleText.text = text;
    this.idleBubbleText.x = 16;
    this.idleBubbleText.y = 12;

    const w = Math.max(180, Math.ceil(this.idleBubbleText.width) + 32);
    const h = Math.ceil(this.idleBubbleText.height) + 24;

    this.idleBubbleBg.clear();
    this.idleBubbleBg.roundRect(0, 0, w, h, 12).fill({ color: 0xfffaf0, alpha: 0.96 });
    this.idleBubbleBg.roundRect(0, 0, w, h, 12).stroke({ color: 0x3b2d2a, width: 2 });

    let worldOffsetX = -Math.round(w / 2);
    const worldX = this.container.x + worldOffsetX;
    if (worldX < 24) {
      worldOffsetX += 24 - worldX;
    } else if (worldX + w > this.viewportWidth - 24) {
      worldOffsetX -= worldX + w - (this.viewportWidth - 24);
    }

    let by = -Math.round(192 * this.visualScaleMult) - h;
    const worldY = this.container.y + by;
    if (worldY < 28) {
      by += 28 - worldY;
    } else if (worldY + h > this.viewportHeight - 24) {
      by -= worldY + h - (this.viewportHeight - 24);
    }

    // Counter-flip bubble when traveler faces left so text never mirrors backwards
    this.idleBubbleContainer.scale.x = this.facing;
    this.idleBubbleContainer.x = Math.round(this.facing * worldOffsetX);
    this.idleBubbleContainer.y = Math.round(by);
  }

  private isUsingRealSprite(): boolean {
    return (
      this.spicyFlyActive ||
      this.activeBroomGagFrame !== null ||
      (this.backViewActive && this.backViewTexture !== null) ||
      this.activeIdleActionIndex !== null ||
      this.hasNormalSheet ||
      this.singleTexture !== null ||
      (this.isRaining && this.hasRainSheet)
    );
  }

  private updateSpriteFrame(): void {
    const assets = this.mount.getPack().data.assets;

    // 0. Spicy Hotpot & Flaming Mop Cutscene
    if (this.spicyFlyActive && this.spicyFlyFrames.length >= 2) {
      const elapsed = 6.6 - this.spicyFlyTimerSec;
      const frameIdx = elapsed < 2.2 ? 0 : 1;
      const frameTex = this.spicyFlyFrames[frameIdx];
      this.spriteVisual.texture = frameTex;
      const desiredHeight = (assets?.spicyFlyDisplayHeight ?? 184) * this.visualScaleMult;
      const scale = desiredHeight / Math.max(1, frameTex.height);
      this.spriteVisual.scale.set(scale);

      if (frameIdx === 1) {
        // Parabolic flight arc across the sky and back to ground
        const flyT = Math.min(1, (elapsed - 2.2) / 4.2);
        const arcY = -Math.sin(flyT * Math.PI) * 210;
        const arcX = Math.sin(flyT * Math.PI * 2) * 140;
        this.spriteVisual.x = arcX;
        this.spriteVisual.y = arcY;
      } else {
        this.spriteVisual.x = 0;
        this.spriteVisual.y = 0;
      }
      this.spriteVisual.visible = true;
      return;
    }

    this.spriteVisual.x = 0;

    // 0b. Prologue / T1.1 Broken-Broom Hop & Shrink-to-Twig Gag
    if (this.activeBroomGagFrame !== null && this.broomGagFrames.length >= 4) {
      // Frame 2 automatically transitions into Frame 3 (bewildered holding twig) after 1.45s
      const effectiveIdx =
        this.activeBroomGagFrame === 2 && this.broomGagElapsed >= 1.45
          ? 3
          : this.activeBroomGagFrame;
      const frameTex = this.broomGagFrames[effectiveIdx];
      this.spriteVisual.texture = frameTex;
      const desiredHeight =
        (assets?.displayHeight ?? 168) * this.visualScaleMult * this.roadDepthScale;
      const scale = desiredHeight / Math.max(1, frameTex.height);
      this.spriteVisual.scale.set(scale);
      this.spriteVisual.skew.x = 0;
      this.spriteVisual.x = Math.round(15 * scale);
      // Cute strained hop motion during Frame 1 (trying to take off on snapped broom)
      const hopY =
        effectiveIdx === 1
          ? -Math.abs(Math.sin(this.broomGagElapsed * 5.8)) * 18 * this.visualScaleMult
          : 0;
      this.spriteVisual.y = Math.round(this.mount.getRiderOffsetY() + hopY);
      this.spriteVisual.visible = true;
      return;
    }

    // 0c. 3/4 Back-View Look-Up Pose (Arena Faceoff with Big Ba)
    if (this.backViewActive && this.backViewTexture) {
      this.spriteVisual.texture = this.backViewTexture;
      const desiredHeight =
        (assets?.displayHeight ?? 168) * this.visualScaleMult * this.roadDepthScale;
      const scale = desiredHeight / Math.max(1, this.backViewTexture.height);
      this.spriteVisual.scale.set(scale);
      this.spriteVisual.skew.x = 0;
      this.spriteVisual.x = Math.round(-16 * scale);
      this.spriteVisual.y = this.mount.getRiderOffsetY();
      this.spriteVisual.visible = true;
      return;
    }

    // 1. Idle Theater Magic Action takes priority when active
    if (
      this.activeIdleActionIndex !== null &&
      this.idleActionFrames[this.activeIdleActionIndex]
    ) {
      const frameTex = this.idleActionFrames[this.activeIdleActionIndex];
      this.spriteVisual.texture = frameTex;
      const desiredHeight =
        (assets?.idleActionsDisplayHeight ?? 176) * this.visualScaleMult * this.roadDepthScale;
      const scale = desiredHeight / Math.max(1, frameTex.height);
      this.spriteVisual.scale.set(scale);
      this.spriteVisual.y = 0;
      this.spriteVisual.visible = true;
      return;
    }

    const activeRainSheet = this.isRaining && this.hasRainSheet;
    const usingReal = this.isUsingRealSprite();

    if (!usingReal) {
      this.spriteVisual.visible = false;
      return;
    }

    const animMap: Record<TravelerPose, MountSpriteAnimSpec> = {
      ...DEFAULT_ANIMS,
      ...(assets?.animations ?? {}),
    };
    const spec = animMap[this.pose] ?? DEFAULT_ANIMS.idle;

    let frameTex: Texture | null = null;
    let desiredHeight = (assets?.displayHeight ?? 116) * this.visualScaleMult * this.roadDepthScale;
    let bodyCenterOffsetPx = 0;

    const pickFrameIdx = (len: number): number => {
      if (len <= 1) return 0;
      if (this.pose === 'walk') {
        return Math.floor(this.walkAnimPhase) % len;
      }
      return Math.floor(this.animTime * spec.fps) % len;
    };

    // Story-critical variants (exhausted noodle-limbs & ceremonial bronze mask) take priority over rain umbrella
    const storyVariantOverridesRain =
      (this.visualVariant === 'exhausted' || this.visualVariant === 'mask') &&
      Boolean(this.variantFrames[this.visualVariant]);

    if (storyVariantOverridesRain) {
      const vMap = this.variantFrames[this.visualVariant as Exclude<TravelerVisualVariant, 'bare'>];
      const frames = vMap?.[this.pose] ?? vMap?.idle;
      if (frames && frames.length > 0) {
        frameTex = frames[pickFrameIdx(frames.length)];
        if (this.visualVariant === 'exhausted') bodyCenterOffsetPx = -62;
      }
    } else if (activeRainSheet) {
      const frames = this.rainFrames[this.pose] ?? this.rainFrames.idle;
      if (frames && frames.length > 0) {
        frameTex = frames[pickFrameIdx(frames.length)];
        desiredHeight =
          (assets?.rainDisplayHeight ?? assets?.displayHeight ?? 116) *
          this.visualScaleMult *
          this.roadDepthScale;
      }
    } else if (this.visualVariant !== 'bare' && this.variantFrames[this.visualVariant]) {
      const vMap = this.variantFrames[this.visualVariant];
      const frames = vMap?.[this.pose] ?? vMap?.idle;
      if (frames && frames.length > 0) {
        frameTex = frames[pickFrameIdx(frames.length)];
        // Keep character body centered over ground shadow regardless of twig/prop width in cell
        if (this.visualVariant === 'twig') bodyCenterOffsetPx = 42;
        else if (this.visualVariant === 'exhausted') bodyCenterOffsetPx = -62;
      }
    } else if (this.hasNormalSheet) {
      const frames = this.normalFrames[this.pose] ?? this.normalFrames.idle;
      if (frames && frames.length > 0) {
        frameTex = frames[pickFrameIdx(frames.length)];
        bodyCenterOffsetPx = -4;
      }
    } else if (this.singleTexture) {
      frameTex = this.singleTexture;
    }

    if (!frameTex) {
      this.spriteVisual.visible = false;
      return;
    }

    this.spriteVisual.texture = frameTex;
    const scale = desiredHeight / Math.max(1, frameTex.height);
    this.spriteVisual.x = Math.round(bodyCenterOffsetPx * scale);
    const hoverLift =
      this.hoverMode && this.activeIdleActionIndex === null
        ? (-22 + Math.sin(this.animTime * 2.8) * 5) * this.visualScaleMult
        : 0;
    const glideLift = this.windGlideActive && this.pose === 'walk' ? -10 : 0;

    if (
      this.exhaustedNoodleMode &&
      this.activeIdleActionIndex === null &&
      !(this.visualVariant === 'exhausted' && this.variantFrames.exhausted)
    ) {
      this.spriteVisual.skew.x = Math.sin(this.animTime * 6.5) * 0.11;
      this.spriteVisual.scale.set(scale * 1.05, scale * 0.9);
      this.spriteVisual.y = this.mount.getRiderOffsetY() + hoverLift + 8 * this.visualScaleMult;
    } else {
      this.spriteVisual.skew.x = 0;
      this.spriteVisual.scale.set(scale);
      this.spriteVisual.y = this.mount.getRiderOffsetY() + glideLift + hoverLift;
    }
    this.spriteVisual.visible = true;
  }

  public setPose(pose: TravelerPose): void {
    if (this.pose !== pose) {
      this.pose = pose;
      this.redrawCharacter();
    }
  }

  public getPose(): TravelerPose {
    return this.pose;
  }

  public setFacing(dir: 1 | -1): void {
    if (this.facing !== dir) {
      this.facing = dir;
      this.container.scale.x = dir;
      if (this.idleBubbleContainer.visible && this.lastBubbleText) {
        this.updateIdleBubble(this.lastBubbleText);
      } else {
        this.idleBubbleContainer.scale.x = dir;
      }
    }
  }

  public setRaining(raining: boolean): void {
    if (this.isRaining !== raining) {
      this.isRaining = raining;
      this.redrawCharacter();
    }
  }

  public setPosition(x: number, y: number): void {
    this.container.x = x;
    this.container.y = y;
  }

  public getLogicalHitbox(): HitRect {
    const baseH = this.isUsingRealSprite()
      ? (this.mount.getPack().data.assets?.displayHeight ?? 116)
      : 116;
    const h = Math.round(baseH * this.visualScaleMult);
    const w = Math.round(h * 0.62);
    return {
      x: this.container.x - w / 2,
      y: this.container.y - h - 6,
      width: w,
      height: h + 10,
    };
  }

  public update(dtSec: number): void {
    this.animTime += dtSec;

    const walkSpec =
      this.mount.getPack().data.assets?.animations?.walk ?? DEFAULT_ANIMS.walk;
    if (this.pose === 'walk') {
      const targetSpeed = this.walkSpeedScale > 0 ? this.walkSpeedScale : 1.0;
      const blend = Math.min(1, dtSec * 10);
      this.smoothedWalkSpeed += (targetSpeed - this.smoothedWalkSpeed) * blend;
      this.walkAnimPhase += dtSec * walkSpec.fps * Math.max(0.35, this.smoothedWalkSpeed);
      if (this.walkAnimPhase >= 6000) {
        this.walkAnimPhase %= 6;
      }
    } else {
      this.smoothedWalkSpeed = 0;
      this.walkAnimPhase = 2;
    }

    this.blinkTimer -= dtSec;
    if (this.blinkTimer <= 0) {
      this.isBlinking = !this.isBlinking;
      this.blinkTimer = this.isBlinking ? 0.14 : 2.2 + Math.random() * 2.5;
    }

    if (this.storyBubbleTimerSec > 0) {
      this.storyBubbleTimerSec -= dtSec;
      if (this.storyBubbleTimerSec <= 0 && this.activeIdleActionIndex === null) {
        this.idleBubbleContainer.visible = false;
      }
    }

    if (this.activeBroomGagFrame !== null) {
      this.broomGagElapsed += dtSec;
    }

    if (this.spicyFlyActive) {
      this.spicyFlyTimerSec -= dtSec;
      if (this.spicyFlyTimerSec <= 0) {
        this.spicyFlyActive = false;
        this.spriteVisual.x = 0;
        this.spriteVisual.y = 0;
      }
    }

    if (this.goggleExprTimerSec > 0) {
      this.goggleExprTimerSec -= dtSec;
      if (this.goggleExprTimerSec <= 0) {
        this.goggleExprTimerSec = 0;
        this.goggleExpr = 0;
      }
    } else if (this.goggleUnlocked && this.goggleFrames.length >= 6) {
      this.goggleAnticTimerSec -= dtSec;
      if (this.goggleAnticTimerSec <= 0) {
        if (this.goggleAnticFrame === 0) {
          const choices: Array<3 | 4 | 5> = [3, 4, 5].filter((c) => c !== this.goggleLastAntic) as Array<
            3 | 4 | 5
          >;
          const picked = choices[Math.floor(Math.random() * choices.length)] ?? 3;
          this.goggleAnticFrame = picked;
          this.goggleLastAntic = picked;
          this.goggleAnticTimerSec = 2.4 + Math.random() * 1.4;
        } else {
          this.goggleAnticFrame = 0;
          this.goggleAnticTimerSec = 3.5 + Math.random() * 2.5;
        }
      }
    }

    if (this.exhaustedNoodleMode && this.exhaustedTimerSec > 0) {
      this.exhaustedTimerSec -= dtSec;
      if (this.exhaustedTimerSec <= 0) {
        this.setExhaustedNoodleMode(false);
      }
    }

    this.fireballGfx.clear();
    if (this.fireballTimerSec > 0) {
      this.fireballTimerSec -= dtSec;
      const elapsed = 0.93 - Math.max(0, this.fireballTimerSec);
      const flightDist = 200 * this.visualScaleMult;
      const startX = 34 * this.visualScaleMult;
      const baseY = -94 * this.visualScaleMult;
      if (elapsed < 0.58) {
        const p = elapsed / 0.58;
        const fx = startX + flightDist * p;
        const fy = baseY - Math.sin(p * Math.PI) * 18 * this.visualScaleMult;
        const r = 12 * this.visualScaleMult;
        this.fireballGfx.circle(fx - 14 * this.visualScaleMult, fy + 2, r * 0.55).fill({
          color: 0xff6e2e,
          alpha: 0.45,
        });
        this.fireballGfx.circle(fx, fy, r * 1.45).fill({ color: 0xff7a29, alpha: 0.38 });
        this.fireballGfx.circle(fx, fy, r).fill(0xff9e2c);
        this.fireballGfx.circle(fx + 2, fy - 1, r * 0.55).fill(0xfff4b0);
      } else {
        if (!this.fireballImpactFired) {
          this.fireballImpactFired = true;
          const cb = this.fireballImpactCb;
          this.fireballImpactCb = null;
          cb?.();
        }
        const bp = Math.min(1, (elapsed - 0.58) / 0.35);
        const ix = startX + flightDist;
        const iy = baseY;
        const burstR = (18 + bp * 54) * this.visualScaleMult;
        this.fireballGfx.circle(ix, iy, burstR).fill({
          color: 0xffa83b,
          alpha: 0.35 * (1 - bp),
        });
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2 + bp * 1.1;
          const sx = ix + Math.cos(ang) * burstR * 0.9;
          const sy = iy + Math.sin(ang) * burstR * 0.9;
          this.fireballGfx.circle(sx, sy, 4 * this.visualScaleMult).fill({
            color: i % 2 === 0 ? 0xffef9e : 0xff6b2b,
            alpha: 1 - bp,
          });
        }
      }
    }

    if (this.twigFizzleTimerSec > 0) {
      this.twigFizzleTimerSec = Math.max(0, this.twigFizzleTimerSec - dtSec);
    }

    if (this.headTossPhase !== 'idle') {
      this.headTossElapsed += dtSec;
    }

    if (this.goggleUnlocked && this.goggleFrames.length > 0 && !this.spicyFlyActive) {
      const isFullBody = this.goggleFrames.length >= 6;
      const rawIdx =
        this.goggleExprTimerSec > 0 ? this.goggleExpr : isFullBody ? this.goggleAnticFrame : 0;
      const tex = this.goggleFrames[rawIdx] ?? this.goggleFrames[0];
      this.goggleSprite.texture = tex;
      const desiredH = (isFullBody ? 78 : 48) * this.visualScaleMult;
      const gScale = desiredH / Math.max(1, tex.height);
      this.goggleSprite.scale.set(gScale);
      const bob = Math.sin(this.animTime * 3.1) * 7 * this.visualScaleMult;

      if (this.headTossPhase === 'throw' && this.goggleTossHeadTex && this.goggleTossBodyTex) {
        // Live comic Head-Toss sequence: 0..0.42s grab & windup -> 0.42..2.5s YEET parabolic throw + headless chase
        this.goggleSprite.visible = false;
        const headDesiredH = 50 * this.visualScaleMult;
        const bodyDesiredH = 44 * this.visualScaleMult;
        this.goggleTossHeadSprite.texture = this.goggleTossHeadTex;
        this.goggleTossBodySprite.texture = this.goggleTossBodyTex;
        this.goggleTossHeadSprite.scale.set(
          headDesiredH / Math.max(1, this.goggleTossHeadTex.height)
        );
        this.goggleTossBodySprite.scale.set(
          bodyDesiredH / Math.max(1, this.goggleTossBodyTex.height)
        );
        const t = this.headTossElapsed;
        if (t < 0.42) {
          const p = t / 0.42;
          // Juni tilts back winding up with Goggle's detached bronze head in hand!
          this.spriteVisual.rotation = -0.12 * p;
          this.goggleTossHeadSprite.visible = true;
          this.goggleTossHeadSprite.x = Math.round((24 - 28 * p) * this.visualScaleMult);
          this.goggleTossHeadSprite.y = Math.round((-128 - 18 * p) * this.visualScaleMult);
          this.goggleTossHeadSprite.rotation = -0.25 * p;
          // Headless tiny body flails startled right beside Juni
          this.goggleTossBodySprite.visible = true;
          this.goggleTossBodySprite.x = Math.round(42 * this.visualScaleMult);
          this.goggleTossBodySprite.y = Math.round(
            (-92 + Math.sin(t * 28) * 6) * this.visualScaleMult
          );
          this.goggleTossBodySprite.rotation = Math.sin(t * 24) * 0.16;
        } else {
          if (!this.headTossYeetFired) {
            this.headTossYeetFired = true;
            const cb = this.headTossYeetCb;
            this.headTossYeetCb = null;
            cb?.();
          }
          const ft = Math.min(1, (t - 0.42) / 1.85);
          // Juni follow-through lunge then settles upright
          const lunge = t < 0.85 ? Math.sin(((t - 0.42) / 0.43) * Math.PI) * 0.16 : 0;
          this.spriteVisual.rotation = lunge;
          // Parabolic spinning bronze head flying off into the distance!
          this.goggleTossHeadSprite.visible = ft < 0.99;
          this.goggleTossHeadSprite.x = Math.round((20 + ft * 1020) * this.visualScaleMult);
          this.goggleTossHeadSprite.y = Math.round(
            (-140 - Math.sin(ft * Math.PI) * 280 + ft * 60) * this.visualScaleMult
          );
          this.goggleTossHeadSprite.rotation = (t - 0.42) * 14.5;
          // Headless tiny body panics and chases right after his flying head!
          const chaseT = Math.max(0, Math.min(1, (t - 0.58) / 1.75));
          this.goggleTossBodySprite.visible = chaseT < 0.99;
          this.goggleTossBodySprite.x = Math.round((42 + chaseT * 920) * this.visualScaleMult);
          this.goggleTossBodySprite.y = Math.round(
            (-88 - Math.abs(Math.sin(t * 16)) * 16) * this.visualScaleMult
          );
          this.goggleTossBodySprite.rotation = 0.14 + Math.sin(t * 22) * 0.12;
          if (this.headTossAutoReset && t >= 2.55) {
            this.setHeadTossPhase('reset');
          }
        }
      } else {
        this.goggleTossHeadSprite.visible = false;
        this.goggleTossBodySprite.visible = false;
        this.spriteVisual.rotation = 0;
        if (this.headTossPhase === 'lean_in') {
          const p = Math.min(1, this.headTossElapsed / 0.65);
          const ease = p * p * (3 - 2 * p);
          this.goggleSprite.x = Math.round((-56 + 96 * ease) * this.visualScaleMult);
          this.goggleSprite.y = Math.round((-136 + 12 * ease + bob * 0.4) * this.visualScaleMult);
          this.goggleSprite.rotation = -0.06 * ease;
        } else if (isFullBody) {
          this.goggleSprite.x = Math.round(-56 * this.visualScaleMult);
          this.goggleSprite.y = Math.round(-136 * this.visualScaleMult + bob);
          this.goggleSprite.rotation =
            rawIdx === 3
              ? Math.sin(this.animTime * 11) * 0.08
              : Math.sin(this.animTime * 2.2) * 0.04;
        } else {
          this.goggleSprite.x = Math.round(-48 * this.visualScaleMult);
          this.goggleSprite.y = Math.round(-148 * this.visualScaleMult + bob);
          this.goggleSprite.rotation = 0;
        }
        this.goggleSprite.visible = true;
      }
    } else {
      this.goggleSprite.visible = false;
      this.goggleTossHeadSprite.visible = false;
      this.goggleTossBodySprite.visible = false;
    }

    this.mount.update(dtSec, this.pose === 'walk');
    this.redrawCharacter();
    this.drawIdleTheaterParticles();
  }

  private drawIdleTheaterParticles(): void {
    this.idleTheaterParticles.clear();

    // Sputtering twig magic sparks foreshadowing Mini Fireball (T1.1b)
    if (this.twigFizzleTimerSec > 0) {
      const p = 1 - this.twigFizzleTimerSec / 1.45;
      const tipX = 56 * this.visualScaleMult;
      const tipY = -82 * this.visualScaleMult;
      // Tiny smoke puff + 6 sputtering orange-gold sparks
      this.idleTheaterParticles
        .circle(tipX + p * 14 * this.visualScaleMult, tipY - p * 26 * this.visualScaleMult, (7 + p * 8) * this.visualScaleMult)
        .fill({ color: 0xf4eee0, alpha: Math.max(0, (1 - p) * 0.42) });
      for (let i = 0; i < 6; i++) {
        const ang = -0.9 + (i - 2.5) * 0.42;
        const dist = (10 + p * 46) * this.visualScaleMult;
        const sx = tipX + Math.cos(ang) * dist;
        const sy = tipY + Math.sin(ang) * dist + p * p * 28 * this.visualScaleMult;
        this.idleTheaterParticles
          .circle(sx, sy, (3.2 - p * 1.8) * this.visualScaleMult)
          .fill({ color: i % 2 === 0 ? 0xff9b35 : 0xffe985, alpha: Math.max(0, 1 - p) });
      }
    }

    // Hover flight shimmering feather motes below boots
    if (this.hoverMode && !this.spicyFlyActive && this.activeIdleActionIndex === null) {
      for (let i = 0; i < 3; i++) {
        const pulse = 0.4 + 0.6 * Math.abs(Math.sin(this.animTime * 3.8 + i * 1.9));
        const mx = (-14 + i * 14 + Math.sin(this.animTime * 2.5 + i) * 5) * this.visualScaleMult;
        const my = (-8 - ((this.animTime * 16 + i * 9) % 14)) * this.visualScaleMult;
        this.idleTheaterParticles
          .circle(mx, my, 2.5 * this.visualScaleMult * pulse)
          .fill({ color: 0xffe484, alpha: 0.72 * pulse });
      }
    }

    // Exhausted noodle-limbs comedic sweat drops & daze glints
    if (this.exhaustedNoodleMode && !this.spicyFlyActive && this.activeIdleActionIndex === null) {
      const drop = (this.animTime * 28) % 20;
      this.idleTheaterParticles
        .circle(-18 * this.visualScaleMult, (-124 + drop) * this.visualScaleMult, 2.5 * this.visualScaleMult)
        .fill({ color: 0x9de1ff, alpha: 0.8 });
    }

    // Skill visual: Ancient Shu Starlight wand glow at night
    if (this.hasBronzeStarlight && this.isNightAtmosphere && !this.spicyFlyActive) {
      const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 3.5);
      this.idleTheaterParticles
        .circle(28, -96, 12 + pulse * 4)
        .fill({ color: 0x8cf2ff, alpha: 0.14 * pulse });
      this.idleTheaterParticles
        .circle(28, -96, 4)
        .fill({ color: 0xfff3b8, alpha: 0.72 * pulse });
    }

    // Skill visual: Wind-Riding Art gentle wind ribbons while gliding
    if (this.windGlideActive && this.pose === 'walk' && !this.spicyFlyActive) {
      for (let i = 0; i < 3; i++) {
        const shift = ((this.animTime * 90 + i * 28) % 64);
        this.idleTheaterParticles
          .moveTo(-22 - shift, -18 - i * 16)
          .lineTo(-44 - shift, -18 - i * 16)
          .stroke({ color: 0xdff7ff, width: 2, alpha: Math.max(0, 0.55 - shift / 85), cap: 'round' });
      }
    }

    // Spicy-fly flame & chili embers
    if (this.spicyFlyActive) {
      const sx = this.spriteVisual.x;
      const sy = this.spriteVisual.y;
      for (let i = 0; i < 5; i++) {
        const off = (this.animTime * 80 + i * 14) % 48;
        this.idleTheaterParticles
          .circle(sx - 24 - off, sy - 42 + Math.sin(this.animTime * 8 + i) * 8, 3.5)
          .fill({ color: i % 2 === 0 ? 0xff6b35 : 0xffd24c, alpha: Math.max(0, 0.85 - off / 55) });
      }
      return;
    }

    const idx = this.activeIdleActionIndex;
    if (idx === null) return;

    const t = this.animTime;
    if (idx === 0) {
      // Delicate BBQ steam wisps
      for (let i = 0; i < 3; i++) {
        const rise = (t * 24 + i * 18) % 44;
        const sway = Math.sin(t * 3 + i) * 4;
        this.idleTheaterParticles
          .ellipse(34 + sway, -58 - rise, 3, 2)
          .fill({ color: 0xf6f6f6, alpha: Math.max(0, 0.35 - rise / 120) });
      }
    } else if (idx === 2 || idx === 3) {
      // Delicate twinkling magic sparkles
      for (let i = 0; i < 4; i++) {
        const pulse = 0.4 + 0.6 * Math.abs(Math.sin(t * 4 + i * 1.4));
        const sx = -24 + i * 15 + Math.sin(t * 2 + i) * 4;
        const sy = -152 - ((i * 19 + t * 12) % 30);
        this.idleTheaterParticles.circle(sx, sy, 2 * pulse).fill({ color: 0xffe47a, alpha: 0.85 * pulse });
      }
    } else if (idx === 1) {
      // Calm golden reading motes
      for (let i = 0; i < 3; i++) {
        const rise = (t * 14 + i * 18) % 38;
        this.idleTheaterParticles
          .circle(-14 + i * 16, -92 - rise, 1.8)
          .fill({ color: 0xffdf94, alpha: Math.max(0, 0.65 - rise / 60) });
      }
    } else if (idx === 4) {
      // Tiny teardrop glints
      const drop = (t * 32) % 18;
      this.idleTheaterParticles.circle(-18, -76 + drop, 2).fill({ color: 0x7fd4ff, alpha: 0.8 });
      this.idleTheaterParticles.circle(16, -76 + ((drop + 9) % 18), 2).fill({ color: 0x7fd4ff, alpha: 0.8 });
    }
  }

  private drawShadow(): void {
    this.shadowGraphics.clear();
    this.shadowGraphics.ellipse(0, 0, 26, 7).fill({ color: 0x1a1c24, alpha: 0.24 });
    this.shadowGraphics.ellipse(0, 0, 17, 4.5).fill({ color: 0x1a1c24, alpha: 0.18 });
  }

  private redrawCharacter(): void {
    this.bodyGraphics.clear();
    this.rainGearGraphics.clear();
    this.updateSpriteFrame();

    const usingRealSprite = this.spriteVisual.visible;
    const activeRainSheet = this.isRaining && this.hasRainSheet;

    const pal = this.mount.getPack().data.palette;
    const hatColor = hexToNum(pal.hat, 0xe0584c);
    const skinColor = hexToNum(pal.skin, 0xffe0bd);
    const coatColor = hexToNum(pal.coat, 0x4494d8);
    const pantsColor = hexToNum(pal.pants, 0x34495e);
    const backpackColor = hexToNum(pal.backpack, 0xc88a4b);
    const umbrellaColor = hexToNum(pal.umbrella, 0xf26b5e);
    const outline = 0x3b2d2a;

    const isMoving = this.pose === 'walk';
    const freq = this.mount.getStrideFrequency();
    const stride = isMoving ? Math.sin(this.animTime * freq) : 0;
    const bob = isMoving
      ? -Math.abs(Math.sin(this.animTime * freq)) * this.mount.getBobAmplitudePx()
      : this.pose === 'rest'
        ? 9
        : Math.sin(this.animTime * 2.2) * 1.8;

    const riderOffsetY = this.mount.getRiderOffsetY();
    const baseY = bob + riderOffsetY;
    const rainStyle = this.isRaining ? this.mount.getRainGearStyle() : 'none';

    if (!usingRealSprite) {
      const effectiveCoat = rainStyle === 'raincoat' ? 0xf6c94c : coatColor;
      const effectiveHat = rainStyle === 'raincoat' ? 0xf6c94c : hatColor;

      // Cozy cel-shaded backpack behind torso
      this.bodyGraphics.roundRect(-24, baseY - 56, 16, 28, 6).fill(backpackColor);
      this.bodyGraphics.roundRect(-24, baseY - 56, 16, 28, 6).stroke({ color: outline, width: 2.2 });
      this.bodyGraphics.roundRect(-21, baseY - 52, 10, 7, 3).fill(0xf6dba6);

      // Legs with smooth walking swing
      if (this.pose === 'rest') {
        this.bodyGraphics.roundRect(-12, baseY - 22, 11, 16, 5).fill(pantsColor);
        this.bodyGraphics.roundRect(-12, baseY - 22, 11, 16, 5).stroke({ color: outline, width: 2 });
        this.bodyGraphics.roundRect(2, baseY - 19, 14, 12, 5).fill(pantsColor);
        this.bodyGraphics.roundRect(2, baseY - 19, 14, 12, 5).stroke({ color: outline, width: 2 });
      } else {
        const leftLegOffset = stride * 7.5;
        const rightLegOffset = -leftLegOffset;
        this.bodyGraphics.roundRect(-11 + leftLegOffset, baseY - 25, 9, 23, 4.5).fill(pantsColor);
        this.bodyGraphics
          .roundRect(-11 + leftLegOffset, baseY - 25, 9, 23, 4.5)
          .stroke({ color: outline, width: 2 });
        this.bodyGraphics.roundRect(2 + rightLegOffset, baseY - 25, 9, 23, 4.5).fill(pantsColor);
        this.bodyGraphics
          .roundRect(2 + rightLegOffset, baseY - 25, 9, 23, 4.5)
          .stroke({ color: outline, width: 2 });

        // Rounded shoes
        this.bodyGraphics.roundRect(-12 + leftLegOffset, baseY - 7, 13, 7, 3.5).fill(0x302b29);
        this.bodyGraphics.roundRect(1 + rightLegOffset, baseY - 7, 13, 7, 3.5).fill(0x302b29);
      }

      // Cel-shaded coat & flowing scarf
      this.bodyGraphics.roundRect(-15, baseY - 58, 30, 35, 10).fill(effectiveCoat);
      this.bodyGraphics
        .roundRect(-15, baseY - 58, 30, 35, 10)
        .stroke({ color: outline, width: 2.3 });
      // Subtle cel highlight on chest
      this.bodyGraphics
        .roundRect(-10, baseY - 52, 10, 22, 5)
        .fill({ color: 0xffffff, alpha: 0.14 });
      // Cozy cream scarf + trailing tail
      const scarfWave = Math.sin(this.animTime * 4.5) * 2.5;
      this.bodyGraphics.roundRect(-13, baseY - 60, 26, 8, 4).fill(0xfaebc3);
      this.bodyGraphics
        .roundRect(-13, baseY - 60, 26, 8, 4)
        .stroke({ color: outline, width: 1.8 });
      this.bodyGraphics
        .roundRect(-22, baseY - 57 + scarfWave, 11, 6, 3)
        .fill(0xfaebc3);

      // Expressive anime arm pose
      if (this.pose === 'eat') {
        const chew = Math.sin(this.animTime * 8) * 2.5;
        this.bodyGraphics.roundRect(10, baseY - 53 + chew, 13, 9, 4.5).fill(effectiveCoat);
        this.bodyGraphics
          .roundRect(10, baseY - 53 + chew, 13, 9, 4.5)
          .stroke({ color: outline, width: 1.8 });
        // Sweet dango/skewers
        this.bodyGraphics.circle(25, baseY - 55 + chew, 4.5).fill(0xf7a86b);
        this.bodyGraphics.circle(25, baseY - 63 + chew, 4.5).fill(0xffd7a8);
      } else if (this.pose === 'pray') {
        this.bodyGraphics.roundRect(9, baseY - 53, 12, 12, 5).fill(skinColor);
        this.bodyGraphics.roundRect(9, baseY - 53, 12, 12, 5).stroke({ color: outline, width: 1.8 });
      } else if (this.pose === 'wave') {
        const waveAngle = Math.sin(this.animTime * 8) * 5;
        this.bodyGraphics.roundRect(11, baseY - 68 + waveAngle, 9, 19, 4.5).fill(effectiveCoat);
        this.bodyGraphics
          .roundRect(11, baseY - 68 + waveAngle, 9, 19, 4.5)
          .stroke({ color: outline, width: 1.8 });
        this.bodyGraphics.circle(15.5, baseY - 70 + waveAngle, 4.5).fill(skinColor);
      } else {
        const armSwing = -stride * 6;
        this.bodyGraphics.roundRect(9 + armSwing, baseY - 51, 9, 20, 4.5).fill(effectiveCoat);
        this.bodyGraphics
          .roundRect(9 + armSwing, baseY - 51, 9, 20, 4.5)
          .stroke({ color: outline, width: 1.8 });
        this.bodyGraphics.circle(13.5 + armSwing, baseY - 30, 4).fill(skinColor);
      }

      // Soft rounded anime head
      this.bodyGraphics.circle(1, baseY - 74, 17).fill(skinColor);
      this.bodyGraphics.circle(1, baseY - 74, 17).stroke({ color: outline, width: 2.3 });

      // Warm hair strands & bangs
      this.bodyGraphics.ellipse(-4, baseY - 82, 14, 9).fill(0x4f3831);
      this.bodyGraphics.circle(-11, baseY - 73, 6).fill(0x4f3831);

      // Rosy anime blush
      this.bodyGraphics.ellipse(8, baseY - 67, 4, 2.2).fill({ color: 0xf4948c, alpha: 0.72 });

      // Expressive anime eyes with white catchlights
      if (!this.isBlinking) {
        this.bodyGraphics.ellipse(9, baseY - 74, 2.6, 3.6).fill(0x281e1c);
        this.bodyGraphics.circle(9.8, baseY - 75.2, 1.1).fill(0xffffff);
      } else {
        this.bodyGraphics
          .moveTo(6.5, baseY - 73.5)
          .lineTo(11.5, baseY - 73.5)
          .stroke({ color: 0x281e1c, width: 2, cap: 'round' });
      }

      // Cozy beret / traveler cap
      this.bodyGraphics.ellipse(0, baseY - 88, 19, 8).fill(effectiveHat);
      this.bodyGraphics.ellipse(0, baseY - 88, 19, 8).stroke({ color: outline, width: 2.2 });
      this.bodyGraphics.roundRect(6, baseY - 84, 17, 4, 2).fill(effectiveHat);
      this.bodyGraphics.roundRect(6, baseY - 84, 17, 4, 2).stroke({ color: outline, width: 1.8 });
    }

    // Domed translucent anime umbrella fallback when raining without dedicated rainSpriteSheet
    if (this.isRaining && !activeRainSheet && this.activeIdleActionIndex === null && rainStyle === 'umbrella') {
      const umbY = baseY - 112;
      // Handle
      this.rainGearGraphics
        .moveTo(15, baseY - 48)
        .lineTo(15, umbY - 4)
        .stroke({ color: 0x5c4438, width: 3, cap: 'round' });
      // Domed canopy
      this.rainGearGraphics
        .ellipse(15, umbY + 6, 38, 15)
        .fill({ color: umbrellaColor, alpha: 0.88 });
      this.rainGearGraphics
        .ellipse(15, umbY + 6, 38, 15)
        .stroke({ color: outline, width: 2.2 });
      // Clear lower cut mask visual band & soft highlights
      this.rainGearGraphics
        .ellipse(6, umbY + 2, 14, 5)
        .fill({ color: 0xffffff, alpha: 0.3 });
      this.rainGearGraphics.circle(15, umbY - 10, 3).fill(0xffdf9a);
    }
  }
}
