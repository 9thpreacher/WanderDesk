import { Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { PackAssetLoader } from '@/core/PackAssetLoader';
import { StageBase } from '@/stages/StageBase';

/**
 * 2.5D Overworld Map transition stage (`chengdu_overworld.png`, 6 seconds).
 * Draws a glowing golden dashed trajectory between two act coordinates and walks
 * the little witch sprite along the path before entering the next horizontal stage.
 */
export class OverworldMapStage extends StageBase {
  private readonly dimLayer = new Graphics();
  private readonly mapContainer = new Container();
  private readonly mapSprite = new Sprite();
  private readonly routeLayer = new Graphics();
  private readonly avatarLayer = new Graphics();
  private readonly witchSprite = new Sprite();
  private readonly titleText: Text;

  private walkFrames: Texture[] = [];
  private witchLoaded = false;

  private mapW = 1120;
  private mapH = 630;
  private fromPt = { x: 0.84, y: 0.25 };
  private toPt = { x: 0.42, y: 0.27 };
  private elapsed = 0;
  private readonly durationSec = 6.0;
  private active = false;
  private onComplete: (() => void) | null = null;
  private loaded = false;

  constructor(logicalWidth: number, logicalHeight: number, groundY: number) {
    super(logicalWidth, logicalHeight, groundY);

    this.mapW = Math.min(1200, Math.round(logicalWidth * 0.64));
    this.mapH = Math.round((this.mapW * 9) / 16);
    this.mapContainer.x = Math.round((logicalWidth - this.mapW) / 2);
    this.mapContainer.y = Math.round((logicalHeight - this.mapH) / 2);

    this.titleText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Rounded", -apple-system, sans-serif',
        fontSize: 28,
        fontWeight: '700',
        fill: 0xffe8a8,
        stroke: { color: 0x241914, width: 5 },
      }),
    });
    this.titleText.anchor.set(0.5, 1);
    this.titleText.x = this.mapW / 2;
    this.titleText.y = -16;

    this.witchSprite.anchor.set(0.5, 0.92);
    this.witchSprite.visible = false;

    this.mapContainer.addChild(this.mapSprite);
    this.mapContainer.addChild(this.routeLayer);
    this.mapContainer.addChild(this.avatarLayer);
    this.mapContainer.addChild(this.witchSprite);
    this.mapContainer.addChild(this.titleText);

    this.container.addChild(this.dimLayer);
    this.container.addChild(this.mapContainer);
  }

  public startTransition(
    mapId: string,
    overworldAssetPath: string,
    fromPt: { x: number; y: number },
    toPt: { x: number; y: number },
    nextActTitle: string,
    onComplete: () => void,
    language: 'zh' | 'en' = 'zh'
  ): void {
    this.fromPt = fromPt;
    this.toPt = toPt;
    this.elapsed = 0;
    this.active = true;
    this.onComplete = onComplete;
    this.titleText.text =
      language === 'en' ? `✦ Heading to ${nextActTitle}` : `✦ 前往 ${nextActTitle}`;

    this.dimLayer.clear();
    this.dimLayer
      .rect(0, 0, this.logicalWidth, this.logicalHeight)
      .fill({ color: 0x0d1422, alpha: 0.56 });

    if (!this.loaded) {
      void PackAssetLoader.loadPackTexture('maps', mapId, overworldAssetPath).then((tex) => {
        if (!tex) return;
        this.mapSprite.texture = tex;
        this.mapSprite.width = this.mapW;
        this.mapSprite.height = this.mapH;
        this.loaded = true;
      });
    }

    if (!this.witchLoaded) {
      this.witchLoaded = true;
      void PackAssetLoader.loadPackTexture('mounts', 'walk_default', 'traveler_walk.png').then(
        (sheet) => {
          if (!sheet) return;
          this.walkFrames = PackAssetLoader.sliceSpriteSheet(sheet, 256, 480, 0, 4, 0);
          if (this.walkFrames.length > 0) {
            this.witchSprite.texture = this.walkFrames[0];
            this.witchSprite.visible = true;
          }
        }
      );
    } else if (this.walkFrames.length > 0) {
      this.witchSprite.visible = true;
    }

    this.onEnter();
  }

  public cancel(): void {
    this.active = false;
    this.onComplete = null;
    this.witchSprite.visible = false;
    this.onExit();
  }

  public update(dtSec: number): void {
    if (!this.active) return;

    this.elapsed += dtSec;
    const t = Math.min(1, this.elapsed / this.durationSec);
    const moveT = Math.min(1, Math.max(0, (t - 0.1) / 0.8));
    const smoothT = moveT * moveT * (3 - 2 * moveT);

    const x0 = this.fromPt.x * this.mapW;
    const y0 = this.fromPt.y * this.mapH;
    const x1 = this.toPt.x * this.mapW;
    const y1 = this.toPt.y * this.mapH;
    const cx = (x0 + x1) / 2;
    const cy = Math.min(y0, y1) - 65;

    // Draw glowing golden dashed curve up to smoothT
    this.routeLayer.clear();
    const steps = 28;
    const maxStep = Math.floor(steps * smoothT);
    for (let i = 0; i < maxStep; i += 2) {
      const a = i / steps;
      const b = Math.min(1, (i + 1.2) / steps);
      const ax = (1 - a) * (1 - a) * x0 + 2 * (1 - a) * a * cx + a * a * x1;
      const ay = (1 - a) * (1 - a) * y0 + 2 * (1 - a) * a * cy + a * a * y1;
      const bx = (1 - b) * (1 - b) * x0 + 2 * (1 - b) * b * cx + b * b * x1;
      const by = (1 - b) * (1 - b) * y0 + 2 * (1 - b) * b * cy + b * b * y1;

      this.routeLayer
        .moveTo(ax, ay)
        .lineTo(bx, by)
        .stroke({ color: 0xffd266, width: 8, alpha: 0.25, cap: 'round' });
      this.routeLayer
        .moveTo(ax, ay)
        .lineTo(bx, by)
        .stroke({ color: 0xfff3b8, width: 4, alpha: 0.95, cap: 'round' });
    }

    // Endpoint markers
    this.routeLayer.circle(x0, y0, 8).fill(0xffe082);
    this.routeLayer.circle(x1, y1, 10).stroke({ color: 0xffe082, width: 3 });

    // Walking witch along the golden trajectory
    const curX = (1 - smoothT) * (1 - smoothT) * x0 + 2 * (1 - smoothT) * smoothT * cx + smoothT * smoothT * x1;
    const curY = (1 - smoothT) * (1 - smoothT) * y0 + 2 * (1 - smoothT) * smoothT * cy + smoothT * smoothT * y1;
    const tangentDx = 2 * (1 - smoothT) * (cx - x0) + 2 * smoothT * (x1 - cx);

    this.avatarLayer.clear();
    this.avatarLayer.ellipse(curX, curY + 2, 18, 7).fill({ color: 0x1b1410, alpha: 0.36 });
    this.avatarLayer.ellipse(curX, curY + 1, 22, 9).fill({ color: 0xffe082, alpha: 0.28 });

    if (this.walkFrames.length > 0) {
      const frameIdx = Math.floor(this.elapsed * 7) % this.walkFrames.length;
      this.witchSprite.texture = this.walkFrames[frameIdx];
      const baseScale = 76 / 480;
      const facing = tangentDx < -0.5 ? -1 : 1;
      this.witchSprite.scale.set(facing * baseScale, baseScale);
      const stepBob = moveT > 0 && moveT < 1 ? Math.abs(Math.sin(this.elapsed * 9)) * 3 : 0;
      this.witchSprite.x = curX;
      this.witchSprite.y = curY - stepBob;
      this.witchSprite.visible = true;
    }

    if (t >= 1) {
      this.active = false;
      this.witchSprite.visible = false;
      this.onExit();
      this.onComplete?.();
    }
  }
}
