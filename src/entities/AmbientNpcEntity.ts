import { Container, Graphics } from 'pixi.js';
import type { AmbientNpcSpec } from '@/types';

/**
 * Ambient Cozy Anime passersby strolling along the outdoor road (1080p HD).
 */
export class AmbientNpcEntity {
  public readonly container = new Container();
  private readonly gfx = new Graphics();
  private readonly spec: AmbientNpcSpec;

  private worldTU: number;
  private direction: 1 | -1 = 1;
  private animTime = Math.random() * 10;

  constructor(spec: AmbientNpcSpec) {
    this.spec = spec;
    this.worldTU = spec.minTU + Math.random() * Math.max(10, spec.maxTU - spec.minTU);
    this.container.addChild(this.gfx);
    this.redraw();
  }

  public update(
    dtSec: number,
    cameraTU: number,
    pixelsPerTU: number,
    screenCenterX: number,
    groundY: number,
    logicalWidth: number
  ): void {
    this.animTime += dtSec;

    // Gentle patrol between minTU and maxTU
    const tuSpeed = (this.spec.speed / (pixelsPerTU / 3)) * 0.4;
    this.worldTU += tuSpeed * this.direction * dtSec;
    if (this.worldTU > this.spec.maxTU) {
      this.worldTU = this.spec.maxTU;
      this.direction = -1;
    } else if (this.worldTU < this.spec.minTU) {
      this.worldTU = this.spec.minTU;
      this.direction = 1;
    }

    const screenX = screenCenterX + (this.worldTU - cameraTU) * pixelsPerTU;
    this.container.x = screenX;
    this.container.y = groundY - 2;
    this.container.scale.x = this.direction;
    this.container.visible = screenX > -120 && screenX < logicalWidth + 120;

    if (this.container.visible) {
      this.redraw();
    }
  }

  private redraw(): void {
    this.gfx.clear();
    const bob = -Math.abs(Math.sin(this.animTime * 5.2)) * 3.5;
    const step = Math.sin(this.animTime * 5.2) * 5;
    const outline = 0x3b2d2a;

    // Soft ground shadow
    this.gfx.ellipse(0, 0, 18, 5).fill({ color: 0x1a1c24, alpha: 0.22 });

    let coat = 0x7b98b8;
    let hat = 0x5c5048;
    if (this.spec.style === 'elder_tea') {
      coat = 0x9b8260;
      hat = 0xd6c096;
    } else if (this.spec.style === 'kid_balloon') {
      coat = 0xf09365;
      hat = 0x3e5273;
    } else if (this.spec.style === 'kimono') {
      coat = 0xe3768f;
      hat = 0x38282f;
    }

    // Smooth legs
    this.gfx.roundRect(-8 + step, bob - 20, 6.5, 19, 3).fill(0x343d4d);
    this.gfx.roundRect(2 - step, bob - 20, 6.5, 19, 3).fill(0x343d4d);

    // Coat / Kimono silhouette
    this.gfx.roundRect(-12, bob - 48, 24, 30, 9).fill(coat);
    this.gfx.roundRect(-12, bob - 48, 24, 30, 9).stroke({ color: outline, width: 2 });

    // Head
    this.gfx.circle(0, bob - 61, 13).fill(0xffdfc2);
    this.gfx.circle(0, bob - 61, 13).stroke({ color: outline, width: 2 });
    this.gfx.circle(6, bob - 61, 1.8).fill(0x281e1c);
    this.gfx.ellipse(5, bob - 56, 3, 1.6).fill({ color: 0xf4948c, alpha: 0.65 });

    // Hair / Hat
    this.gfx.ellipse(0, bob - 71, 14, 6.5).fill(hat);
    this.gfx.ellipse(0, bob - 71, 14, 6.5).stroke({ color: outline, width: 1.8 });

    // Cute floating panda balloon for kid_balloon
    if (this.spec.style === 'kid_balloon') {
      const floatY = Math.sin(this.animTime * 2.8) * 5;
      const bx = 18;
      const by = bob - 102 + floatY;
      this.gfx
        .moveTo(10, bob - 42)
        .quadraticCurveTo(16, bob - 72, bx, by + 11)
        .stroke({ color: 0xe6eef7, width: 1.8 });
      this.gfx.circle(bx, by, 12).fill(0xffffff);
      this.gfx.circle(bx, by, 12).stroke({ color: outline, width: 1.8 });
      this.gfx.circle(bx - 8, by - 9, 4).fill(0x282828);
      this.gfx.circle(bx + 8, by - 9, 4).fill(0x282828);
      this.gfx.ellipse(bx - 4, by - 1, 3, 2.2).fill(0x282828);
      this.gfx.ellipse(bx + 4, by - 1, 3, 2.2).fill(0x282828);
    }
  }
}
