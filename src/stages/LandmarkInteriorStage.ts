import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import { PackAssetLoader } from '@/core/PackAssetLoader';
import type { TravelerEntity, TravelerPose } from '@/entities/TravelerEntity';
import { StageBase } from '@/stages/StageBase';
import type { LandmarkBehaviorStep, LandmarkDefinition } from '@/types';

function hexToNum(hex: string, fallback: number): number {
  const parsed = Number.parseInt(hex.replace('#', ''), 16);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Interior performance stage (1080p Cozy Anime).
 * Completely decoupled from typing word counts: plays through the landmark's full
 * `behaviorSequence` on a real-time timeline, optionally loading `assets.interiorBackground` PNG.
 */
export class LandmarkInteriorStage extends StageBase {
  private readonly bgLayer = new Graphics();
  private readonly bgSprite = new Sprite();
  private readonly bgSpriteMask = new Graphics();
  private readonly propsLayer = new Graphics();
  private readonly animatedPropLayer = new Graphics();
  private readonly bubbleContainer = new Container();
  private readonly bubbleBg = new Graphics();
  private readonly bubbleText: Text;
  private readonly titleBanner: Text;

  private landmark: LandmarkDefinition | null = null;
  private mapId = 'chengdu_base';
  private traveler: TravelerEntity | null = null;
  private onComplete: (() => void) | null = null;

  private stepIndex = 0;
  private stepElapsed = 0;
  private stepStartX = 258;
  private stepTargetX = 258;
  private playbackSpeed = 1.0;
  private sceneElapsed = 0;
  private active = false;
  private loadToken = 0;

  constructor(logicalWidth: number, logicalHeight: number, groundY: number) {
    super(logicalWidth, logicalHeight, groundY);

    this.bgSprite.visible = false;
    this.bgSprite.mask = this.bgSpriteMask;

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

    this.titleBanner = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Rounded", -apple-system, sans-serif',
        fontSize: 28,
        fontWeight: '700',
        fill: 0xffe8ad,
        stroke: { color: 0x241814, width: 5 },
      }),
    });
    this.titleBanner.x = 46;
    this.titleBanner.y = Math.round(this.groundY - 344);

    this.bubbleContainer.addChild(this.bubbleBg);
    this.bubbleContainer.addChild(this.bubbleText);

    this.container.addChild(this.bgLayer);
    this.container.addChild(this.bgSprite);
    this.container.addChild(this.bgSpriteMask);
    this.container.addChild(this.propsLayer);
    this.container.addChild(this.animatedPropLayer);
    this.container.addChild(this.titleBanner);
    this.container.addChild(this.bubbleContainer);
  }

  public startPerformance(
    landmark: LandmarkDefinition,
    traveler: TravelerEntity,
    playbackSpeed: number,
    onComplete: () => void,
    mapId = 'chengdu_base'
  ): void {
    this.landmark = landmark;
    this.mapId = mapId;
    this.traveler = traveler;
    this.playbackSpeed = Math.max(0.5, playbackSpeed);
    this.onComplete = onComplete;
    this.stepIndex = 0;
    this.stepElapsed = 0;
    this.sceneElapsed = 0;
    this.active = true;

    this.titleBanner.text = `✦ ${landmark.name}`;
    this.titleBanner.y = Math.round(this.groundY - 524);
    this.bgSprite.visible = false;
    this.bgLayer.visible = true;
    this.propsLayer.visible = true;
    this.animatedPropLayer.visible = true;
    this.drawInteriorBackdrop(landmark);

    const token = ++this.loadToken;
    if (landmark.assets?.interiorBackground) {
      void PackAssetLoader.loadPackTexture(
        'maps',
        this.mapId,
        landmark.assets.interiorBackground
      ).then((tex) => {
        if (token !== this.loadToken || !tex) return;
        const topY = Math.round(this.groundY - 560);
        const bandH = this.logicalHeight - topY;
        const scale = Math.max(this.logicalWidth / tex.width, bandH / tex.height);

        this.bgSprite.texture = tex;
        this.bgSprite.anchor.set(0.5, 1.0);
        this.bgSprite.scale.set(scale);
        this.bgSprite.x = this.logicalWidth / 2;
        this.bgSprite.y = this.logicalHeight;

        this.bgSpriteMask.clear();
        this.bgSpriteMask.rect(0, topY, this.logicalWidth, bandH).fill(0xffffff);

        this.bgSprite.visible = true;
        this.bgLayer.visible = false;
        this.propsLayer.visible = false;
        this.animatedPropLayer.visible = false;
      });
    }

    // Place traveler at entrance
    traveler.setPosition(this.spotScreenX(86), this.groundY);
    traveler.setFacing(1);
    traveler.setRaining(false);

    this.beginStep(0);
    this.onEnter();
  }

  public cancel(): void {
    this.loadToken++;
    this.active = false;
    this.onComplete = null;
    this.landmark = null;
    this.traveler = null;
    this.bubbleContainer.visible = false;
    this.onExit();
  }

  private spotScreenX(rawX: number): number {
    return rawX * 3 + Math.max(0, Math.floor((this.logicalWidth - 1920) / 2));
  }

  private drawInteriorBackdrop(lm: LandmarkDefinition): void {
    this.bgLayer.clear();
    this.propsLayer.clear();

    const wallColor = hexToNum(lm.interiorPalette.wall, 0x3c2824);
    const floorColor = hexToNum(lm.interiorPalette.floor, 0x66554b);
    const accentColor = hexToNum(lm.interiorPalette.accent, 0xe8543e);
    const lanternColor = hexToNum(lm.interiorPalette.lantern, 0xffd066);
    const outline = 0x241a18;

    const topY = Math.round(this.groundY - 370);
    const wallH = this.groundY - topY - 22;

    // Cozy framed cel-shaded interior band in lower desktop zone
    this.bgLayer
      .rect(0, topY, this.logicalWidth, wallH)
      .fill({ color: wallColor, alpha: 0.94 });
    this.bgLayer.rect(0, topY, this.logicalWidth, 10).fill(accentColor);
    this.bgLayer
      .rect(0, this.groundY - 22, this.logicalWidth, this.logicalHeight - (this.groundY - 22))
      .fill(floorColor);

    // Warm hanging paper lanterns across top eaves
    for (let x = 180; x < this.logicalWidth - 120; x += 260) {
      this.propsLayer
        .moveTo(x, topY + 10)
        .lineTo(x, topY + 38)
        .stroke({ color: 0x1f1917, width: 2.5 });
      this.propsLayer.circle(x, topY + 54, 34).fill({ color: lanternColor, alpha: 0.22 });
      this.propsLayer.ellipse(x, topY + 54, 14, 18).fill(lanternColor);
      this.propsLayer.ellipse(x, topY + 54, 14, 18).stroke({ color: outline, width: 2 });
      this.propsLayer.roundRect(x - 10, topY + 34, 20, 5, 2).fill(accentColor);
      this.propsLayer.roundRect(x - 10, topY + 70, 20, 5, 2).fill(accentColor);
    }

    // Draw themed landmark spots
    for (const spot of lm.spots) {
      const sx = this.spotScreenX(spot.x);
      if (spot.id === 'exit') {
        this.propsLayer.roundRect(sx - 44, this.groundY - 134, 88, 112, 10).fill(0x231d1b);
        this.propsLayer
          .roundRect(sx - 34, this.groundY - 122, 68, 100, 8)
          .fill({ color: 0x8cc0eb, alpha: 0.48 });
        continue;
      }

      if (lm.interiorTheme === 'bamboo_panda_garden' && spot.id === 'panda_enclosure') {
        this.propsLayer.roundRect(sx - 110, this.groundY - 106, 220, 12, 5).fill(0x7b5c3d);
        this.propsLayer.roundRect(sx - 90, this.groundY - 94, 14, 72, 4).fill(0x7b5c3d);
        this.propsLayer.roundRect(sx + 76, this.groundY - 94, 14, 72, 4).fill(0x7b5c3d);
        for (let bx = sx - 130; bx <= sx + 130; bx += 46) {
          this.propsLayer.roundRect(bx, topY + 56, 12, wallH - 56, 5).fill(0x559655);
        }
      } else if (spot.id.includes('incense') || spot.id.includes('shrine')) {
        this.propsLayer.roundRect(sx - 52, this.groundY - 76, 104, 54, 8).fill(0x635b54);
        this.propsLayer.roundRect(sx - 36, this.groundY - 106, 72, 30, 8).fill(0x948270);
        this.propsLayer.roundRect(sx - 24, this.groundY - 115, 48, 10, 4).fill(accentColor);
      } else {
        // Local food stall / ticket booth / teahouse counter
        this.propsLayer.roundRect(sx - 82, this.groundY - 142, 164, 24, 10).fill(accentColor);
        this.propsLayer
          .roundRect(sx - 82, this.groundY - 142, 164, 24, 10)
          .stroke({ color: outline, width: 2.2 });
        this.propsLayer.roundRect(sx - 68, this.groundY - 118, 12, 96, 4).fill(0x593a28);
        this.propsLayer.roundRect(sx + 56, this.groundY - 118, 12, 96, 4).fill(0x593a28);
        this.propsLayer.roundRect(sx - 68, this.groundY - 64, 136, 42, 6).fill(0x7a5138);
        this.propsLayer.circle(sx - 40, this.groundY - 70, 12).fill(0xffe099);
        this.propsLayer.circle(sx + 32, this.groundY - 70, 12).fill(0xf29f6d);
      }
    }
  }

  private beginStep(index: number): void {
    if (!this.landmark || !this.traveler) return;
    if (index >= this.landmark.behaviorSequence.length) {
      this.active = false;
      this.onExit();
      this.onComplete?.();
      return;
    }

    this.stepIndex = index;
    this.stepElapsed = 0;

    const step = this.landmark.behaviorSequence[index];
    const spot = this.landmark.spots.find((s) => s.id === step.targetSpotId);
    this.stepStartX = this.traveler.container.x;
    this.stepTargetX = spot ? this.spotScreenX(spot.x) : this.stepStartX;

    this.traveler.setPose(this.mapActionToPose(step));
    if (Math.abs(this.stepTargetX - this.stepStartX) > 6) {
      this.traveler.setFacing(this.stepTargetX >= this.stepStartX ? 1 : -1);
    }

    this.updateBubble(step.bubbleText);
  }

  private mapActionToPose(step: LandmarkBehaviorStep): TravelerPose {
    switch (step.action) {
      case 'walk_to':
        return 'walk';
      case 'eat_local_food':
        return 'eat';
      case 'rest_and_sip':
        return 'rest';
      case 'pray_blessing':
        return 'pray';
      case 'watch_panda':
      case 'buy_ticket':
      default:
        return 'wave';
    }
  }

  private updateBubble(text: string): void {
    if (!text) {
      this.bubbleContainer.visible = false;
      return;
    }
    this.bubbleContainer.visible = true;
    this.bubbleText.text = text;
    this.bubbleText.x = 18;
    this.bubbleText.y = 14;

    const w = Math.max(220, Math.ceil(this.bubbleText.width) + 36);
    const h = Math.ceil(this.bubbleText.height) + 28;

    this.bubbleBg.clear();
    this.bubbleBg.roundRect(0, 0, w, h, 14).fill(0xfffaf0);
    this.bubbleBg.roundRect(0, 0, w, h, 14).stroke({ color: 0x3b2d2a, width: 2.5 });
    // Pointer tail
    this.bubbleBg
      .moveTo(w / 2 - 10, h)
      .lineTo(w / 2, h + 11)
      .lineTo(w / 2 + 10, h)
      .closePath()
      .fill(0xfffaf0);
  }

  public update(dtSec: number): void {
    if (!this.active || !this.landmark || !this.traveler) return;

    const scaledDt = dtSec * this.playbackSpeed;
    this.sceneElapsed += dtSec;
    this.stepElapsed += scaledDt;

    const step = this.landmark.behaviorSequence[this.stepIndex];
    if (!step) return;

    const progress = Math.min(1, this.stepElapsed / Math.max(0.2, step.durationSec));
    if (step.action === 'walk_to') {
      const nextX = this.stepStartX + (this.stepTargetX - this.stepStartX) * progress;
      this.traveler.setPosition(nextX, this.groundY);
    }

    // Keep speech bubble anchored cleanly above traveler's head
    const bubbleW = this.bubbleBg.width || 280;
    const bubbleH = this.bubbleBg.height || 64;
    const clampedX = Math.max(
      28,
      Math.min(this.logicalWidth - bubbleW - 28, this.traveler.container.x - bubbleW / 2)
    );
    this.bubbleContainer.x = Math.round(clampedX);
    this.bubbleContainer.y = Math.round(this.traveler.container.y - 186 - bubbleH);

    if (this.animatedPropLayer.visible) {
      this.drawAnimatedInteriorProps();
    }

    if (progress >= 1) {
      this.beginStep(this.stepIndex + 1);
    }
  }

  private drawAnimatedInteriorProps(): void {
    this.animatedPropLayer.clear();
    if (!this.landmark) return;

    // Cute cel-shaded panda munching bamboo in Panda Base
    if (this.landmark.interiorTheme === 'bamboo_panda_garden') {
      const enclosure = this.landmark.spots.find((s) => s.id === 'panda_enclosure');
      if (enclosure) {
        const px = this.spotScreenX(enclosure.x) + 24;
        const py = this.groundY - 108;
        const munch = Math.sin(this.sceneElapsed * 6) * 2.5;
        const outline = 0x262220;

        this.animatedPropLayer.ellipse(px, py - 16, 26, 20).fill(0xf7f7f7);
        this.animatedPropLayer.ellipse(px, py - 16, 26, 20).stroke({ color: outline, width: 2.2 });
        this.animatedPropLayer.ellipse(px - 2, py - 14, 22, 7).fill(0x282828);
        this.animatedPropLayer.circle(px, py - 46 + munch, 18).fill(0xffffff);
        this.animatedPropLayer
          .circle(px, py - 46 + munch, 18)
          .stroke({ color: outline, width: 2.2 });
        this.animatedPropLayer.circle(px - 14, py - 60 + munch, 6.5).fill(0x282828);
        this.animatedPropLayer.circle(px + 14, py - 60 + munch, 6.5).fill(0x282828);
        this.animatedPropLayer.ellipse(px - 6, py - 46 + munch, 4.5, 3.5).fill(0x282828);
        this.animatedPropLayer.ellipse(px + 6, py - 46 + munch, 4.5, 3.5).fill(0x282828);
        this.animatedPropLayer.roundRect(px + 12, py - 52, 6, 28, 3).fill(0x63b856);
      }
    }

    // Soft rising incense wisps for shrine / courtyard
    if (
      this.landmark.interiorTheme === 'courtyard_shrine' ||
      this.landmark.interiorTheme === 'shrine_torii'
    ) {
      const altar = this.landmark.spots.find(
        (s) => s.id.includes('incense') || s.id.includes('shrine')
      );
      if (altar) {
        const altarX = this.spotScreenX(altar.x);
        for (let i = 0; i < 4; i++) {
          const drift = (this.sceneElapsed * 42 + i * 24) % 72;
          const sway = Math.sin(this.sceneElapsed * 3 + i) * 7;
          this.animatedPropLayer
            .circle(altarX + sway - 4 + i * 3, this.groundY - 120 - drift, 4.5)
            .fill({ color: 0xf0f0f0, alpha: Math.max(0, 0.52 - drift / 140) });
        }
      }
    }
  }
}
