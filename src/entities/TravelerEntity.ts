import { Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { PackAssetLoader } from '@/core/PackAssetLoader';
import { MountComponent } from '@/entities/MountComponent';
import type { HitRect, MountPack, MountSpriteAnimSpec } from '@/types';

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
  private readonly rainGearGraphics = new Graphics();
  private readonly idleTheaterParticles = new Graphics();
  private readonly idleBubbleContainer = new Container();
  private readonly idleBubbleBg = new Graphics();
  private readonly idleBubbleText: Text;

  private pose: TravelerPose = 'idle';
  private facing: 1 | -1 = 1;
  private isRaining = false;
  private animTime = 0;
  private blinkTimer = 2.4;
  private isBlinking = false;

  // Real PNG / Sprite Sheet state
  private loadToken = 0;
  private normalFrames: Partial<Record<TravelerPose, Texture[]>> = {};
  private rainFrames: Partial<Record<TravelerPose, Texture[]>> = {};
  private idleActionFrames: Texture[] = [];
  private spicyFlyFrames: Texture[] = [];
  private activeIdleActionIndex: number | null = null;
  private storyBubbleTimerSec = 0;
  private spicyFlyTimerSec = 0;
  private spicyFlyActive = false;
  private hasBronzeStarlight = false;
  private isNightAtmosphere = false;
  private windGlideActive = false;
  private singleTexture: Texture | null = null;
  private hasNormalSheet = false;
  private hasRainSheet = false;
  private visualScaleMult = 1.0;
  private viewportWidth = 1920;
  private viewportHeight = 1080;
  private lastBubbleText = '';

  constructor(initialMount: MountPack) {
    this.mount = new MountComponent(initialMount);

    this.spriteVisual.anchor.set(0.5, 1.0);
    this.spriteVisual.visible = false;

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
    this.container.addChild(this.spriteVisual);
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
      (Object.keys(animMap) as TravelerPose[]).forEach((poseKey) => {
        const spec = animMap[poseKey];
        map[poseKey] = PackAssetLoader.sliceSpriteSheet(
          sheet,
          cellW,
          cellH,
          spec.row,
          spec.frames,
          spec.startCol ?? 0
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

  public setIdleActionIndex(index: number | null, bubbleText?: string): void {
    if (index !== null && index >= 0 && index < this.idleActionFrames.length) {
      this.activeIdleActionIndex = index;
      this.updateIdleBubble(bubbleText ?? '');
    } else {
      this.activeIdleActionIndex = null;
      this.idleBubbleContainer.visible = false;
      this.idleTheaterParticles.clear();
    }
    this.updateSpriteFrame();
  }

  public setNightTint(isNight: boolean): void {
    this.isNightAtmosphere = isNight;
    this.spriteVisual.tint = isNight ? 0xb8cae8 : 0xffffff;
  }

  public setSkillVisuals(hasBronzeStarlight: boolean, windGlideActive: boolean): void {
    this.hasBronzeStarlight = hasBronzeStarlight;
    this.windGlideActive = windGlideActive;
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

    let bx = -Math.round(w / 2);
    const worldX = this.container.x + bx;
    if (worldX < 24) {
      bx += 24 - worldX;
    } else if (worldX + w > this.viewportWidth - 24) {
      bx -= worldX + w - (this.viewportWidth - 24);
    }

    let by = -Math.round(192 * this.visualScaleMult) - h;
    const worldY = this.container.y + by;
    if (worldY < 28) {
      by += 28 - worldY;
    } else if (worldY + h > this.viewportHeight - 24) {
      by -= worldY + h - (this.viewportHeight - 24);
    }

    this.idleBubbleContainer.x = Math.round(bx);
    this.idleBubbleContainer.y = Math.round(by);
  }

  private isUsingRealSprite(): boolean {
    return (
      this.spicyFlyActive ||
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

    // 1. Idle Theater Magic Action takes priority when active
    if (
      this.activeIdleActionIndex !== null &&
      this.idleActionFrames[this.activeIdleActionIndex]
    ) {
      const frameTex = this.idleActionFrames[this.activeIdleActionIndex];
      this.spriteVisual.texture = frameTex;
      const desiredHeight = (assets?.idleActionsDisplayHeight ?? 176) * this.visualScaleMult;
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
    let desiredHeight = (assets?.displayHeight ?? 116) * this.visualScaleMult;

    if (activeRainSheet) {
      const frames = this.rainFrames[this.pose] ?? this.rainFrames.idle;
      if (frames && frames.length > 0) {
        const idx = Math.floor(this.animTime * spec.fps) % frames.length;
        frameTex = frames[idx];
        desiredHeight = (assets?.rainDisplayHeight ?? assets?.displayHeight ?? 116) * this.visualScaleMult;
      }
    } else if (this.hasNormalSheet) {
      const frames = this.normalFrames[this.pose] ?? this.normalFrames.idle;
      if (frames && frames.length > 0) {
        const idx = Math.floor(this.animTime * spec.fps) % frames.length;
        frameTex = frames[idx];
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
    this.spriteVisual.scale.set(scale);
    const glideLift = this.windGlideActive && this.pose === 'walk' ? -10 : 0;
    this.spriteVisual.y = this.mount.getRiderOffsetY() + glideLift;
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

    if (this.spicyFlyActive) {
      this.spicyFlyTimerSec -= dtSec;
      if (this.spicyFlyTimerSec <= 0) {
        this.spicyFlyActive = false;
        this.spriteVisual.x = 0;
        this.spriteVisual.y = 0;
      }
    }

    this.mount.update(dtSec, this.pose === 'walk');
    this.redrawCharacter();
    this.drawIdleTheaterParticles();
  }

  private drawIdleTheaterParticles(): void {
    this.idleTheaterParticles.clear();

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
