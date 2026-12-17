import { Graphics, Text, TextStyle } from 'pixi.js';
import { StageBase } from '@/stages/StageBase';
import type { MapPack } from '@/types';

/**
 * Cross-border DLC flight transition stage (1080p Cozy Anime).
 * Plays boarding → stylized cel-shaded airplane flying across soft clouds → landing into the new city pack.
 */
export class AirportCutsceneStage extends StageBase {
  private readonly skyLayer = new Graphics();
  private readonly cloudLayer = new Graphics();
  private readonly planeLayer = new Graphics();
  private readonly bannerText: Text;
  private readonly subText: Text;

  private elapsed = 0;
  private readonly durationSec = 5.4;
  private active = false;
  private onComplete: (() => void) | null = null;

  constructor(logicalWidth: number, logicalHeight: number, groundY: number) {
    super(logicalWidth, logicalHeight, groundY);

    this.bannerText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Rounded", -apple-system, sans-serif',
        fontSize: 34,
        fontWeight: '700',
        fill: 0xffffff,
        stroke: { color: 0x162b47, width: 5 },
      }),
    });
    this.bannerText.anchor.set(0.5, 0.5);
    this.bannerText.x = Math.round(logicalWidth / 2);
    this.bannerText.y = Math.round(groundY - 290);

    this.subText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Text", -apple-system, sans-serif',
        fontSize: 22,
        fontWeight: '500',
        fill: 0xffe4a0,
        stroke: { color: 0x162b47, width: 4 },
      }),
    });
    this.subText.anchor.set(0.5, 0.5);
    this.subText.x = Math.round(logicalWidth / 2);
    this.subText.y = Math.round(groundY - 238);

    this.container.addChild(this.skyLayer);
    this.container.addChild(this.cloudLayer);
    this.container.addChild(this.planeLayer);
    this.container.addChild(this.bannerText);
    this.container.addChild(this.subText);
  }

  public startFlight(
    fromMap: MapPack,
    toMap: MapPack,
    onComplete: () => void,
    language: 'zh' | 'en' = 'zh'
  ): void {
    this.elapsed = 0;
    this.active = true;
    this.onComplete = onComplete;

    this.bannerText.text = `✈ ${fromMap.manifest.cityCode} ➔ ${toMap.manifest.cityCode}`;
    this.subText.text =
      language === 'en'
        ? `Flying across the clouds to ${toMap.manifest.name} (${toMap.manifest.country})`
        : `正在跨越云海飞往 ${toMap.manifest.name} (${toMap.manifest.country})`;

    this.drawFlightSky();
    this.onEnter();
  }

  public cancel(): void {
    this.active = false;
    this.onComplete = null;
    this.onExit();
  }

  private drawFlightSky(): void {
    this.skyLayer.clear();
    const topY = Math.round(this.groundY - 360);
    const totalH = this.logicalHeight - topY;
    this.skyLayer.rect(0, topY, this.logicalWidth, totalH).fill({ color: 0x3574b5, alpha: 0.94 });
    this.skyLayer
      .rect(0, this.groundY - 64, this.logicalWidth, this.logicalHeight - (this.groundY - 64))
      .fill({ color: 0x67a5de, alpha: 0.96 });
  }

  public update(dtSec: number): void {
    if (!this.active) return;

    this.elapsed += dtSec;
    const t = Math.min(1, this.elapsed / this.durationSec);

    // Soft drifting clouds beneath the aircraft
    this.cloudLayer.clear();
    const scroll = this.elapsed * 340;
    for (let i = 0; i < 8; i++) {
      const span = this.logicalWidth + 320;
      const cx = (((i * 310 - scroll) % span) + span) % span - 160;
      const cy = this.groundY - 100 + (i % 3) * 38;
      this.cloudLayer.ellipse(cx, cy, 74, 22).fill({ color: 0xffffff, alpha: 0.85 });
      this.cloudLayer.circle(cx - 20, cy - 12, 26).fill({ color: 0xffffff, alpha: 0.9 });
      this.cloudLayer.circle(cx + 18, cy - 10, 22).fill({ color: 0xffffff, alpha: 0.88 });
    }

    // Smooth cel-shaded anime jetliner arcing from takeoff to landing
    this.planeLayer.clear();
    const px = -120 + (this.logicalWidth + 240) * t;
    const arcY = Math.sin(t * Math.PI) * 96;
    const py = this.groundY - 90 - arcY + Math.sin(this.elapsed * 6) * 4;
    const outline = 0x22364d;

    // Soft contrail ribbon
    for (let c = 1; c <= 8; c++) {
      this.planeLayer
        .roundRect(px - 44 - c * 26, py + 4, 18, 5, 2.5)
        .fill({ color: 0xffffff, alpha: Math.max(0.08, 0.72 - c * 0.08) });
    }

    // Tail fin
    this.planeLayer
      .moveTo(px - 44, py - 4)
      .lineTo(px - 52, py - 28)
      .lineTo(px - 30, py - 28)
      .lineTo(px - 18, py - 4)
      .closePath()
      .fill(0xe65c4f);
    // Fuselage
    this.planeLayer.roundRect(px - 44, py - 10, 88, 22, 11).fill(0xf7fbff);
    this.planeLayer.roundRect(px - 44, py - 10, 88, 22, 11).stroke({ color: outline, width: 2.2 });
    // Wing
    this.planeLayer
      .moveTo(px - 12, py + 5)
      .lineTo(px + 22, py + 5)
      .lineTo(px + 2, py + 20)
      .lineTo(px - 22, py + 20)
      .closePath()
      .fill(0xc5d8eb);
    // Cockpit & passenger windows
    this.planeLayer.roundRect(px + 22, py - 6, 16, 7, 3.5).fill(0x284d73);
    for (let w = -26; w <= 10; w += 12) {
      this.planeLayer.circle(px + w, py - 2, 3.2).fill(0x4f88bd);
    }

    if (t >= 1) {
      this.active = false;
      this.onExit();
      this.onComplete?.();
    }
  }
}
