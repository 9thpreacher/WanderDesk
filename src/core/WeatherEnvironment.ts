import { Container, FillGradient, Graphics } from 'pixi.js';
import type { TimeOfDayPreview, WeatherCondition, WeatherSnapshot } from '@/types';

interface WeatherParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  spin: number;
  color: number;
}

/**
 * Cozy Anime weather & time-of-day visual controller (1080p HD).
 * - Clear/Windy daytime & dusk: warm sunlit / golden-hour horizon glow + sakura/leaves
 * - Rain/Snow: overcast atmosphere (no sun/moon) + translucent rain / cool winter snow
 * - Night: cool indigo atmosphere + firefly/starlight motes
 */
export class WeatherEnvironment {
  public readonly container = new Container();

  private readonly width: number;
  private readonly height: number;
  private readonly groundY: number;
  private readonly glowLayer = new Graphics();
  private readonly tintOverlay = new Graphics();
  private readonly particleLayer = new Graphics();

  private particles: WeatherParticle[] = [];
  private snapshot: WeatherSnapshot = {
    temperatureC: 21,
    windSpeedKmh: 8,
    weatherCode: 0,
    condition: 'clear',
    cityName: '成都',
    updatedAtMs: Date.now(),
    isFallback: true,
  };
  private timePreview: TimeOfDayPreview = 'auto';
  private elapsed = 0;

  constructor(logicalWidth: number, logicalHeight: number, groundY = logicalHeight - 96) {
    this.width = logicalWidth;
    this.height = logicalHeight;
    this.groundY = groundY;

    this.container.addChild(this.glowLayer);
    this.container.addChild(this.tintOverlay);
    this.container.addChild(this.particleLayer);
    this.rebuildParticles();
    this.redrawTintAndGlow();
  }

  public applyWeather(snapshot: WeatherSnapshot): void {
    const conditionChanged = snapshot.condition !== this.snapshot.condition;
    this.snapshot = snapshot;
    if (conditionChanged) {
      this.rebuildParticles();
    }
    this.redrawTintAndGlow();
  }

  public setTimePreview(mode: TimeOfDayPreview): void {
    if (this.timePreview !== mode) {
      this.timePreview = mode;
      this.redrawTintAndGlow();
    }
  }

  public getTimePreview(): TimeOfDayPreview {
    return this.timePreview;
  }

  public getEffectiveTimeOfDay(): 'day' | 'dusk' | 'night' {
    if (this.timePreview !== 'auto') {
      return this.timePreview;
    }
    const hour = new Date().getHours();
    if (hour >= 19 || hour < 6) return 'night';
    if (hour >= 16 && hour <= 18) return 'dusk';
    return 'day';
  }

  public isNight(): boolean {
    return this.getEffectiveTimeOfDay() === 'night';
  }

  public getSnapshot(): WeatherSnapshot {
    return this.snapshot;
  }

  public getCondition(): WeatherCondition {
    return this.snapshot.condition;
  }

  public shouldUseRainGear(): boolean {
    return this.snapshot.condition === 'rain';
  }

  public getWindFactor(): number {
    const base = Math.min(2.5, Math.max(0.25, this.snapshot.windSpeedKmh / 14));
    return this.snapshot.condition === 'windy' ? Math.max(1.8, base) : base;
  }

  public getWeatherAdvice(lang: 'zh' | 'en' = 'zh'): string {
    const temp = Math.round(this.snapshot.temperatureC);
    const tod = this.getEffectiveTimeOfDay();
    const city =
      lang === 'en' && this.snapshot.cityName === '成都'
        ? 'Chengdu'
        : this.snapshot.cityName;

    if (lang === 'en') {
      const todPrefix = tod === 'night' ? 'Night · ' : tod === 'dusk' ? 'Dusk · ' : '';
      switch (this.snapshot.condition) {
        case 'rain':
          return `${city} · ${todPrefix}Light Rain ${temp}°C, umbrella opened`;
        case 'snow':
          return `${city} · ${todPrefix}Snow ${temp}°C, bundle up & stroll`;
        case 'fog':
          return `${city} · ${todPrefix}Misty ${temp}°C, mountains veiled in fog`;
        case 'windy':
          return `${city} · ${todPrefix}Breezy ${temp}°C, petals in the wind`;
        case 'cloudy':
          return `${city} · ${todPrefix}Cloudy ${temp}°C, cozy walking weather`;
        case 'clear':
        default:
          return tod === 'night'
            ? `${city} · Clear Night ${temp}°C, starlight & warm lamps`
            : `${city} · Sunny ${temp}°C, warm breeze for a walk`;
      }
    }

    const nightPrefix = tod === 'night' ? '夜晚 · ' : tod === 'dusk' ? '黄昏 · ' : '';
    switch (this.snapshot.condition) {
      case 'rain':
        return `${city} · ${nightPrefix}细雨 ${temp}°C，旅人已撑起小红伞`;
      case 'snow':
        return `${city} · ${nightPrefix}飘雪 ${temp}°C，注意添衣慢行`;
      case 'fog':
        return `${city} · ${nightPrefix}轻雾 ${temp}°C，远山如绘卷般朦胧`;
      case 'windy':
        return `${city} · ${nightPrefix}微风拂面 ${temp}°C，花瓣随风飞舞`;
      case 'cloudy':
        return `${city} · ${nightPrefix}柔云 ${temp}°C，适合悠闲漫步`;
      case 'clear':
      default:
        return tod === 'night'
          ? `${city} · 晴朗夜空 ${temp}°C，月色与暖灯伴行`
          : `${city} · 晴朗 ${temp}°C，暖阳微风正宜出发`;
    }
  }

  public setOutdoorVisible(visible: boolean): void {
    this.container.visible = visible;
  }

  private drawSoftVerticalTint(color: number, maxAlpha: number): void {
    const startY = Math.max(0, this.groundY - 520);
    const fadeH = 240;
    const totalH = Math.max(1, this.height - startY);
    const fadeStop = Math.min(1, fadeH / totalH);

    const r = (color >> 16) & 0xff;
    const g = (color >> 8) & 0xff;
    const b = color & 0xff;
    const zeroColor = `rgba(${r}, ${g}, ${b}, 0)`;
    const fullColor = `rgba(${r}, ${g}, ${b}, ${maxAlpha})`;

    const grad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: zeroColor },
        { offset: fadeStop, color: fullColor },
        { offset: 1, color: fullColor },
      ],
      textureSpace: 'local',
    });

    this.tintOverlay.rect(0, startY, this.width, totalH).fill(grad);
  }

  private redrawTintAndGlow(): void {
    this.glowLayer.clear();
    this.tintOverlay.clear();

    const cond = this.snapshot.condition;
    const tod = this.getEffectiveTimeOfDay();

    // Rain / Snow / Fog: overcast atmosphere, no sun or moon glow
    if (cond === 'rain') {
      this.drawSoftVerticalTint(0x263f5c, 0.22);
      return;
    }
    if (cond === 'snow') {
      this.drawSoftVerticalTint(0xcfe4fa, 0.16);
      return;
    }
    if (cond === 'fog') {
      this.drawSoftVerticalTint(0xe4eef5, 0.22);
      return;
    }

    // Night atmosphere: cool indigo tint smoothly feathered from top
    if (tod === 'night') {
      this.drawSoftVerticalTint(0x101933, 0.24);
      return;
    }

    // Daytime / Dusk clear or windy: gentle golden-hour horizon warmth (no concentric circles)
    if (cond === 'clear' || cond === 'windy') {
      if (tod === 'dusk') {
        this.drawSoftVerticalTint(0xffa86b, 0.06);
      }
      return;
    }

    // Cloudy
    this.drawSoftVerticalTint(0x4b5c6e, 0.1);
  }

  private rebuildParticles(): void {
    this.particles = [];
    const cond = this.snapshot.condition;

    if (cond === 'rain') {
      for (let i = 0; i < 90; i++) {
        this.particles.push({
          x: Math.random() * this.width,
          y: Math.random() * this.height,
          vx: -145 - Math.random() * 65,
          vy: 690 + Math.random() * 220,
          size: 16 + Math.random() * 14,
          phase: Math.random() * Math.PI * 2,
          spin: 0,
          color: 0xd0e9ff,
        });
      }
    } else if (cond === 'snow') {
      for (let i = 0; i < 85; i++) {
        this.particles.push({
          x: Math.random() * this.width,
          y: Math.random() * this.height,
          vx: -38 + Math.random() * 28,
          vy: 72 + Math.random() * 65,
          size: 3 + Math.random() * 3.5,
          phase: Math.random() * Math.PI * 2,
          spin: 0,
          color: 0xffffff,
        });
      }
    } else if (cond === 'windy' || cond === 'clear') {
      const count = cond === 'windy' ? 36 : 16;
      const sakuraAndLeafColors = [0xffd1dc, 0xffb7c5, 0xffe4ec, 0xf2b56b, 0x8fd18b];
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x: Math.random() * this.width,
          y: 120 + Math.random() * (this.height - 220),
          vx: -(cond === 'windy' ? 190 : 58) - Math.random() * 65,
          vy: 28 + Math.random() * 36,
          size: 4.5 + Math.random() * 2.5,
          phase: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 3.5,
          color: sakuraAndLeafColors[i % sakuraAndLeafColors.length],
        });
      }
    }
  }

  public update(dtSec: number): void {
    if (!this.container.visible) return;

    this.elapsed += dtSec;
    this.particleLayer.clear();

    const cond = this.snapshot.condition;
    const windMul = this.getWindFactor();

    for (const p of this.particles) {
      p.x += p.vx * windMul * dtSec;
      p.y += p.vy * dtSec;

      if (cond === 'snow' || cond === 'windy' || cond === 'clear') {
        p.y += Math.sin(this.elapsed * 2.2 + p.phase) * 24 * dtSec;
        p.phase += p.spin * dtSec;
      }

      if (p.y > this.height + 20) {
        p.y = -18;
        p.x = Math.random() * (this.width + 160);
      }
      if (p.x < -30) {
        p.x = this.width + 24;
        p.y = Math.random() * (this.height * 0.85);
      }

      if (cond === 'rain') {
        const dx = -p.size * 0.22;
        const dy = p.size;
        this.particleLayer
          .moveTo(p.x, p.y)
          .lineTo(p.x + dx, p.y + dy)
          .stroke({ color: 0xaad6ff, width: 3.2, alpha: 0.22 });
        this.particleLayer
          .moveTo(p.x, p.y)
          .lineTo(p.x + dx, p.y + dy)
          .stroke({ color: 0xeef7ff, width: 1.3, alpha: 0.68 });
      } else if (cond === 'snow') {
        this.particleLayer.circle(p.x, p.y, p.size * 1.65).fill({ color: 0xffffff, alpha: 0.24 });
        this.particleLayer.circle(p.x, p.y, p.size * 0.85).fill({ color: 0xffffff, alpha: 0.88 });
      } else {
        const wobbleX = Math.cos(p.phase) * p.size * 0.85;
        const wobbleY = Math.sin(p.phase) * p.size * 0.45;
        this.particleLayer
          .ellipse(p.x, p.y, p.size, Math.max(2, p.size * 0.52))
          .fill({ color: p.color, alpha: 0.82 });
        this.particleLayer
          .circle(p.x + wobbleX * 0.3, p.y + wobbleY * 0.3, p.size * 0.3)
          .fill({ color: 0xffffff, alpha: 0.35 });
      }
    }
  }
}
