import { Container, Graphics, Sprite } from 'pixi.js';
import { PackAssetLoader } from '@/core/PackAssetLoader';
import type { MountPack } from '@/types';

function hexToNumber(hex: string, fallback = 0x52c4a8): number {
  const clean = hex.replace('#', '');
  const parsed = Number.parseInt(clean, 16);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Pluggable mount component attached to `TravelerEntity` (1080p Cozy Anime).
 * Loads optional `assets.mountSprite` PNG from `packs/mounts/<id>/` and falls back
 * gracefully to smooth cel-shaded vector rendering.
 */
export class MountComponent {
  public readonly container = new Container();
  private readonly vehicleGraphics = new Graphics();
  private readonly vehicleSprite = new Sprite();
  private pack: MountPack;
  private wheelPhase = 0;
  private loadToken = 0;
  private hasSpriteTexture = false;

  constructor(pack: MountPack) {
    this.pack = pack;
    this.vehicleSprite.anchor.set(0.5, 1.0);
    this.vehicleSprite.visible = false;

    this.container.addChild(this.vehicleGraphics);
    this.container.addChild(this.vehicleSprite);
    this.loadAssetsForPack(pack);
    this.redrawVehicle(0);
  }

  public setMountPack(pack: MountPack): void {
    this.pack = pack;
    this.loadAssetsForPack(pack);
    this.redrawVehicle(this.wheelPhase);
  }

  private loadAssetsForPack(pack: MountPack): void {
    const token = ++this.loadToken;
    this.hasSpriteTexture = false;
    this.vehicleSprite.visible = false;

    const mountSpritePath = pack.data.assets?.mountSprite;
    if (!mountSpritePath) return;

    void PackAssetLoader.loadPackTexture('mounts', pack.manifest.id, mountSpritePath).then(
      (tex) => {
        if (token !== this.loadToken) return;
        if (tex) {
          this.vehicleSprite.texture = tex;
          const targetHeight = 64;
          const scale = targetHeight / Math.max(1, tex.height);
          this.vehicleSprite.scale.set(scale);
          this.vehicleSprite.visible = true;
          this.hasSpriteTexture = true;
          this.vehicleGraphics.clear();
        }
      }
    );
  }

  public getPack(): MountPack {
    return this.pack;
  }

  public getSpeedBonus(): number {
    return this.pack.data.speedBonus;
  }

  public getBobAmplitudePx(): number {
    return this.pack.data.bobAmplitudePx * 2.8;
  }

  public getStrideFrequency(): number {
    return this.pack.data.strideFrequency;
  }

  public supportsRainGear(): boolean {
    return this.pack.data.supportsRainGear;
  }

  public getRainGearStyle(): 'umbrella' | 'raincoat' | 'none' {
    return this.pack.data.supportsRainGear ? this.pack.data.rainGearStyle : 'none';
  }

  public getRiderOffsetY(): number {
    return this.pack.data.kind === 'bicycle' ? -20 : 0;
  }

  public update(dtSec: number, isMoving: boolean): void {
    if (this.hasSpriteTexture) {
      this.vehicleGraphics.clear();
      return;
    }
    if (this.pack.data.kind !== 'bicycle') {
      this.vehicleGraphics.clear();
      return;
    }
    if (isMoving) {
      this.wheelPhase += dtSec * 8;
    }
    this.redrawVehicle(this.wheelPhase);
  }

  private redrawVehicle(phase: number): void {
    this.vehicleGraphics.clear();
    if (this.hasSpriteTexture || this.pack.data.kind !== 'bicycle') return;

    const frameColor = hexToNumber(this.pack.data.palette.vehicleFrame ?? '#52c4a8', 0x52c4a8);
    const wheelColor = hexToNumber(this.pack.data.palette.vehicleWheel ?? '#28303d', 0x28303d);
    const outline = 0x3a2c27;

    // Smooth cel-shaded circular wheels with rotating spokes
    const drawWheel = (cx: number, cy: number) => {
      this.vehicleGraphics.circle(cx, cy, 16).stroke({ color: outline, width: 2.5 });
      this.vehicleGraphics.circle(cx, cy, 14).stroke({ color: wheelColor, width: 4.5 });
      this.vehicleGraphics.circle(cx, cy, 10.5).stroke({ color: 0xdbe6ef, width: 1.5 });
      for (let i = 0; i < 4; i++) {
        const angle = phase + (i * Math.PI) / 4;
        const dx = Math.cos(angle) * 10;
        const dy = Math.sin(angle) * 10;
        this.vehicleGraphics
          .moveTo(cx - dx, cy - dy)
          .lineTo(cx + dx, cy + dy)
          .stroke({ color: 0xcbd8e4, width: 1.2, alpha: 0.85 });
      }
      this.vehicleGraphics.circle(cx, cy, 3).fill(outline);
    };

    drawWheel(-28, -16);
    drawWheel(28, -16);

    // Cel-shaded vintage bicycle frame
    this.vehicleGraphics
      .moveTo(-28, -16)
      .lineTo(-4, -16)
      .lineTo(18, -34)
      .lineTo(-10, -34)
      .closePath()
      .stroke({ color: outline, width: 6, join: 'round', cap: 'round' });
    this.vehicleGraphics
      .moveTo(-28, -16)
      .lineTo(-4, -16)
      .lineTo(18, -34)
      .lineTo(-10, -34)
      .closePath()
      .stroke({ color: frameColor, width: 3.5, join: 'round', cap: 'round' });

    // Seat tube & front fork
    this.vehicleGraphics
      .moveTo(-4, -16)
      .lineTo(-14, -42)
      .stroke({ color: outline, width: 5.5, cap: 'round' });
    this.vehicleGraphics
      .moveTo(-4, -16)
      .lineTo(-14, -42)
      .stroke({ color: frameColor, width: 3.2, cap: 'round' });

    this.vehicleGraphics
      .moveTo(28, -16)
      .lineTo(18, -44)
      .stroke({ color: outline, width: 5.5, cap: 'round' });
    this.vehicleGraphics
      .moveTo(28, -16)
      .lineTo(18, -44)
      .stroke({ color: frameColor, width: 3.2, cap: 'round' });

    // Curved handlebars & leather saddle
    this.vehicleGraphics
      .moveTo(18, -44)
      .lineTo(26, -47)
      .stroke({ color: outline, width: 4, cap: 'round' });
    this.vehicleGraphics.roundRect(-22, -45, 16, 6, 3).fill(0x784c30);
    this.vehicleGraphics.roundRect(-22, -45, 16, 6, 3).stroke({ color: outline, width: 1.8 });

    // Warm wicker front basket
    this.vehicleGraphics.roundRect(23, -41, 16, 13, 3).fill(0xd9a768);
    this.vehicleGraphics.roundRect(23, -41, 16, 13, 3).stroke({ color: outline, width: 2 });
  }
}
