import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import { PackAssetLoader } from '@/core/PackAssetLoader';
import { StageBase } from '@/stages/StageBase';

interface CloudParticle {
  x: number;
  y: number;
  vx: number;
  r: number;
  alpha: number;
}

/**
 * Full-screen / lower-screen Cozy Anime CG Stage for:
 * - Act 6 Finale: Mt. Siguniang Golden Sunrise + Chengdu 100k-Word Stamp
 * - 20:08 + 800~816 words Romantic Flying Easter Egg (15s)
 */
export class SiguniangCGStage extends StageBase {
  private readonly cgContainer = new Container();
  private readonly cgSprite = new Sprite();
  private readonly cgMask = new Graphics();
  private readonly particleLayer = new Graphics();
  private readonly stampContainer = new Container();
  private readonly stampGraphics = new Graphics();
  private readonly stampText: Text;
  private readonly captionText: Text;

  private particles: CloudParticle[] = [];
  private elapsed = 0;
  private durationSec = 12.0;
  private isEasterEgg = false;
  private active = false;
  private onComplete: (() => void) | null = null;
  private loaded = false;
  private baseScale = 1.0;

  constructor(logicalWidth: number, logicalHeight: number, groundY: number) {
    super(logicalWidth, logicalHeight, groundY);

    this.cgSprite.anchor.set(0.5, 0.5);
    this.cgSprite.x = logicalWidth / 2;
    this.cgSprite.y = logicalHeight / 2;
    this.cgContainer.addChild(this.cgSprite);
    this.cgContainer.mask = this.cgMask;

    this.captionText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Rounded", -apple-system, sans-serif',
        fontSize: 28,
        fontWeight: '700',
        fill: 0xfff7dc,
        stroke: { color: 0x261a14, width: 5 },
        wordWrap: true,
        wordWrapWidth: Math.max(600, logicalWidth - 160),
        breakWords: true,
        align: 'center',
      }),
    });
    this.captionText.anchor.set(0.5, 1);
    this.captionText.x = logicalWidth / 2;
    this.captionText.y = logicalHeight - 44;

    this.stampText = new Text({
      text: '成都通关\n100,000字',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Rounded", -apple-system, sans-serif',
        fontSize: 22,
        fontWeight: '700',
        fill: 0xd94534,
        align: 'center',
      }),
    });
    this.stampText.anchor.set(0.5, 0.5);

    this.stampContainer.addChild(this.stampGraphics);
    this.stampContainer.addChild(this.stampText);
    this.stampContainer.x = logicalWidth - 200;
    this.stampContainer.y = logicalHeight - 170;
    this.stampContainer.rotation = -0.14;
    this.stampContainer.visible = false;

    this.container.addChild(this.cgContainer);
    this.container.addChild(this.cgMask);
    this.container.addChild(this.particleLayer);
    this.container.addChild(this.stampContainer);
    this.container.addChild(this.captionText);
  }

  public startCG(
    mapId: string,
    cgAssetPath: string,
    caption: string,
    durationSec: number,
    isEasterEgg: boolean,
    onComplete: () => void,
    language: 'zh' | 'en' = 'zh'
  ): void {
    this.elapsed = 0;
    this.durationSec = Math.max(5, durationSec);
    this.isEasterEgg = isEasterEgg;
    this.active = true;
    this.onComplete = onComplete;
    this.captionText.text = caption;
    this.stampText.text = language === 'en' ? 'CHENGDU CLEAR\n100,000 WORDS' : '成都通关\n100,000字';
    this.stampContainer.visible = false;

    this.cgMask.clear();
    this.cgMask.rect(0, 0, this.logicalWidth, this.logicalHeight).fill(0xffffff);

    this.particles = [];
    for (let i = 0; i < 42; i++) {
      this.particles.push({
        x: Math.random() * this.logicalWidth,
        y: Math.random() * this.logicalHeight,
        vx: 24 + Math.random() * 48,
        r: 2 + Math.random() * 3.5,
        alpha: 0.35 + Math.random() * 0.55,
      });
    }

    if (!this.loaded) {
      void PackAssetLoader.loadPackTexture('maps', mapId, cgAssetPath).then((tex) => {
        if (!tex) return;
        this.cgSprite.texture = tex;
        this.baseScale = Math.max(
          this.logicalWidth / tex.width,
          this.logicalHeight / tex.height
        );
        this.cgSprite.scale.set(this.baseScale);
        this.loaded = true;
      });
    }

    this.onEnter();
  }

  public cancel(): void {
    this.active = false;
    this.onComplete = null;
    this.stampContainer.visible = false;
    this.onExit();
  }

  public update(dtSec: number): void {
    if (!this.active) return;

    this.elapsed += dtSec;
    const t = Math.min(1, this.elapsed / this.durationSec);

    // Smooth Ken Burns slow zoom-in
    if (this.loaded) {
      const zoom = 1 + t * 0.08;
      this.cgSprite.scale.set(this.baseScale * zoom);
    }

    // Golden sea-of-clouds motes + optional flying witch silhouette in Easter egg mode
    this.particleLayer.clear();
    for (const p of this.particles) {
      p.x += p.vx * dtSec;
      if (p.x > this.logicalWidth + 20) p.x = -20;
      this.particleLayer
        .circle(p.x, p.y, p.r)
        .fill({ color: 0xffe49c, alpha: p.alpha * (0.6 + 0.4 * Math.sin(this.elapsed * 3 + p.x)) });
    }

    if (this.isEasterEgg) {
      // Silky flying witch silhouette gliding across the golden peaks
      const wx = -80 + (this.logicalWidth + 160) * t;
      const wy = this.logicalHeight * 0.42 - Math.sin(t * Math.PI) * 90;
      this.particleLayer
        .moveTo(wx - 34, wy + 4)
        .lineTo(wx + 32, wy - 4)
        .stroke({ color: 0x2c2030, width: 4, cap: 'round' });
      this.particleLayer.circle(wx + 2, wy - 12, 10).fill(0x2c2030);
      this.particleLayer
        .moveTo(wx - 10, wy - 18)
        .lineTo(wx + 14, wy - 18)
        .lineTo(wx + 2, wy - 36)
        .closePath()
        .fill(0x2c2030);
      for (let s = 1; s <= 6; s++) {
        this.particleLayer
          .circle(wx - 34 - s * 18, wy + 5 + Math.sin(this.elapsed * 6 + s) * 4, 3)
          .fill({ color: 0xffe49c, alpha: Math.max(0.1, 0.85 - s * 0.12) });
      }
    } else if (t > 0.55) {
      // Stamp the Chengdu Clear Seal in the Act 6 Finale
      this.stampContainer.visible = true;
      const sProgress = Math.min(1, (t - 0.55) / 0.14);
      const scale = 1.6 - 0.6 * sProgress;
      this.stampContainer.scale.set(scale);
      this.stampGraphics.clear();
      this.stampGraphics.circle(0, 0, 74).fill({ color: 0xfff8eb, alpha: 0.92 });
      this.stampGraphics.circle(0, 0, 74).stroke({ color: 0xd94534, width: 5 });
      this.stampGraphics.circle(0, 0, 64).stroke({ color: 0xd94534, width: 2 });
    }

    if (t >= 1) {
      this.active = false;
      this.onExit();
      this.onComplete?.();
    }
  }
}
