import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { HitRect, WeatherSnapshot } from '@/types';

const PREFS_STORAGE_KEY = 'pj_thermometer_prefs_hd';

interface ThermometerPrefs {
  x?: number;
  y?: number;
  visible?: boolean;
  locked?: boolean;
}

/**
 * Frameless Cozy Anime hand-drawn / retro glass thermometer HUD (1080p Retina HD).
 * Renders smooth anti-aliased glass mercury tube, cel-shaded weather icon, and crisp
 * temperature digits without an outer box; supports dragging, lock, hide/show, and persistence.
 */
export class RetroThermometerHUD {
  public readonly container = new Container();

  private logicalWidth: number;
  private logicalHeight: number;
  private readonly tubeGfx = new Graphics();
  private readonly iconGfx = new Graphics();
  private readonly tempText: Text;

  private readonly tooltipContainer = new Container();
  private readonly tooltipBg = new Graphics();
  private readonly tooltipText: Text;

  private snapshot: WeatherSnapshot = {
    temperatureC: 21,
    windSpeedKmh: 7.5,
    weatherCode: 0,
    condition: 'clear',
    cityName: '成都',
    updatedAtMs: Date.now(),
    isFallback: true,
  };
  private adviceText = '成都 · 晴朗 21°C，暖阳微风正宜出发';
  private hovered = false;
  private visibleState = true;
  private lockedState = false;
  private fireballUnlocked = false;
  private fireballReady = true;
  private headTossUnlocked = false;
  private headTossReady = false;

  private readonly hudWidth = 148;
  private readonly hudHeightCompact = 140;
  private readonly hudHeight = 194;
  private readonly hudHeightWithHeadToss = 242;
  private readonly marginRight = 28;
  private readonly marginTop = 36;

  constructor(logicalWidth: number, logicalHeight: number) {
    this.logicalWidth = logicalWidth;
    this.logicalHeight = logicalHeight;

    this.tempText = new Text({
      text: '21°',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Rounded", -apple-system, sans-serif',
        fontSize: 30,
        fontWeight: '700',
        fill: 0xfff8ea,
        stroke: { color: 0x2c221e, width: 4 },
      }),
    });
    this.tempText.x = 64;
    this.tempText.y = 84;

    this.tooltipText = new Text({
      text: this.adviceText,
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Text", -apple-system, sans-serif',
        fontSize: 22,
        fontWeight: '500',
        fill: 0xfff8eb,
      }),
    });

    this.tooltipContainer.addChild(this.tooltipBg);
    this.tooltipContainer.addChild(this.tooltipText);
    this.tooltipContainer.visible = false;

    this.container.addChild(this.tubeGfx);
    this.container.addChild(this.iconGfx);
    this.container.addChild(this.tempText);
    this.container.addChild(this.tooltipContainer);

    this.restorePrefs();
    this.redraw();
  }

  private getDefaultPosition(): { x: number; y: number } {
    return {
      x: this.logicalWidth - this.hudWidth - this.marginRight,
      y: this.marginTop,
    };
  }

  private getEffectiveHudHeight(): number {
    if (this.fireballUnlocked && this.headTossUnlocked) {
      return this.hudHeightWithHeadToss;
    }
    if (this.fireballUnlocked || this.headTossUnlocked) {
      return this.hudHeight;
    }
    return this.hudHeightCompact;
  }

  private clampPosition(x: number, y: number): { x: number; y: number } {
    const minX = 12;
    const minY = 12;
    const maxX = Math.max(minX, this.logicalWidth - this.hudWidth - 12);
    const maxY = Math.max(minY, this.logicalHeight - this.getEffectiveHudHeight() - 12);
    return {
      x: Math.round(Math.max(minX, Math.min(maxX, x))),
      y: Math.round(Math.max(minY, Math.min(maxY, y))),
    };
  }

  private restorePrefs(): void {
    const def = this.getDefaultPosition();
    let prefs: ThermometerPrefs = {};
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        prefs = JSON.parse(raw) as ThermometerPrefs;
      }
    } catch {
      prefs = {};
    }

    const rawX = typeof prefs.x === 'number' && Number.isFinite(prefs.x) ? prefs.x : def.x;
    const rawY = typeof prefs.y === 'number' && Number.isFinite(prefs.y) ? prefs.y : def.y;
    const clamped = this.clampPosition(rawX, rawY);
    this.container.x = clamped.x;
    this.container.y = clamped.y;

    this.visibleState = typeof prefs.visible === 'boolean' ? prefs.visible : true;
    this.lockedState = typeof prefs.locked === 'boolean' ? prefs.locked : false;
    this.container.visible = this.visibleState;
  }

  private savePrefs(): void {
    const prefs: ThermometerPrefs = {
      x: this.container.x,
      y: this.container.y,
      visible: this.visibleState,
      locked: this.lockedState,
    };
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }

  public updateLogicalSize(width: number, height: number): void {
    this.logicalWidth = width;
    this.logicalHeight = height;
    const clamped = this.clampPosition(this.container.x, this.container.y);
    this.container.x = clamped.x;
    this.container.y = clamped.y;
  }

  public isVisible(): boolean {
    return this.visibleState;
  }

  public setVisible(visible: boolean): void {
    this.visibleState = visible;
    this.container.visible = visible;
    if (!visible) {
      this.setHovered(false);
    }
    this.savePrefs();
  }

  public isLocked(): boolean {
    return this.lockedState;
  }

  public setLocked(locked: boolean): void {
    this.lockedState = locked;
    this.savePrefs();
  }

  public setPosition(x: number, y: number, persist = true): void {
    const clamped = this.clampPosition(x, y);
    this.container.x = clamped.x;
    this.container.y = clamped.y;
    if (this.hovered) {
      this.redrawTooltip();
    }
    if (persist) {
      this.savePrefs();
    }
  }

  public resetPosition(): void {
    const def = this.getDefaultPosition();
    this.setPosition(def.x, def.y, true);
  }

  public getPosition(): { x: number; y: number } {
    return { x: this.container.x, y: this.container.y };
  }

  public updateWeather(snapshot: WeatherSnapshot, advice: string): void {
    this.snapshot = snapshot;
    this.adviceText = advice;
    this.redraw();
  }

  public setHovered(hovered: boolean): void {
    const next = this.visibleState ? hovered : false;
    if (this.hovered !== next) {
      this.hovered = next;
      this.tooltipContainer.visible = next;
      if (next) {
        this.redrawTooltip();
      }
    }
  }

  public isHovered(): boolean {
    return this.hovered;
  }

  public setMiniFireballReady(ready: boolean): void {
    this.setMiniFireballState(this.fireballUnlocked, ready);
  }

  public setMiniFireballState(unlocked: boolean, ready: boolean): boolean {
    const unlockChanged = this.fireballUnlocked !== unlocked;
    if (unlockChanged || this.fireballReady !== ready) {
      this.fireballUnlocked = unlocked;
      this.fireballReady = ready;
      const clamped = this.clampPosition(this.container.x, this.container.y);
      this.container.x = clamped.x;
      this.container.y = clamped.y;
      this.redraw();
    }
    return unlockChanged;
  }

  public setHeadTossState(unlocked: boolean, ready: boolean): boolean {
    const unlockChanged = this.headTossUnlocked !== unlocked;
    if (unlockChanged || this.headTossReady !== ready) {
      this.headTossUnlocked = unlocked;
      this.headTossReady = ready;
      const clamped = this.clampPosition(this.container.x, this.container.y);
      this.container.x = clamped.x;
      this.container.y = clamped.y;
      this.redraw();
    }
    return unlockChanged;
  }

  public hitTestFireball(lx: number, ly: number): boolean {
    if (!this.visibleState || !this.fireballUnlocked) return false;
    const cx = this.container.x + 88;
    const cy = this.container.y + 160;
    const dx = lx - cx;
    const dy = ly - cy;
    return dx * dx + dy * dy <= 24 * 24;
  }

  public hitTestHeadToss(lx: number, ly: number): boolean {
    if (!this.visibleState || !this.headTossUnlocked) return false;
    const cx = this.container.x + 88;
    const cy = this.container.y + (this.fireballUnlocked ? 208 : 160);
    const dx = lx - cx;
    const dy = ly - cy;
    return dx * dx + dy * dy <= 24 * 24;
  }

  public getLogicalHitbox(): HitRect | null {
    if (!this.visibleState) return null;
    return {
      x: this.container.x,
      y: this.container.y,
      width: this.hudWidth,
      height: this.getEffectiveHudHeight(),
    };
  }

  private redraw(): void {
    this.tubeGfx.clear();
    this.iconGfx.clear();

    const cx = 30;
    const tubeTop = 14;
    const tubeH = 100;
    const bulbY = tubeTop + tubeH + 10;

    // Soft drop shadow behind hand-drawn glass thermometer
    this.tubeGfx.roundRect(cx - 12, tubeTop + 2, 26, tubeH + 18, 13).fill({ color: 0x1a1514, alpha: 0.28 });
    this.tubeGfx.circle(cx + 2, bulbY + 2, 20).fill({ color: 0x1a1514, alpha: 0.28 });

    // Warm hand-drawn ink outline
    this.tubeGfx.roundRect(cx - 13, tubeTop - 2, 26, tubeH + 20, 13).fill(0x3a2c27);
    this.tubeGfx.circle(cx, bulbY, 20).fill(0x3a2c27);

    // Cream frosted glass body
    this.tubeGfx.roundRect(cx - 10, tubeTop + 1, 20, tubeH + 14, 10).fill(0xeef6fc);
    this.tubeGfx.circle(cx, bulbY, 17).fill(0xeef6fc);

    // Inner recessed glass channel
    this.tubeGfx.roundRect(cx - 6, tubeTop + 6, 12, tubeH + 8, 6).fill(0x2d3b4d);
    this.tubeGfx.circle(cx, bulbY, 13).fill(0x2d3b4d);

    // Dynamic mercury color based on temperature
    const temp = this.snapshot.temperatureC;
    let mercuryColor = 0xf26b5b; // Warm coral-red
    if (temp <= 6) {
      mercuryColor = 0x6ecbff; // Winter sky blue
    } else if (temp <= 18) {
      mercuryColor = 0x6ad4a5; // Fresh spring mint
    } else if (temp <= 27) {
      mercuryColor = 0xffad60; // Cozy amber
    }

    const ratio = Math.max(0.1, Math.min(1, (temp + 10) / 52));
    const fillH = Math.round(ratio * (tubeH - 8));
    const fillTop = tubeTop + tubeH - fillH + 4;

    // Glowing mercury column + bulb
    this.tubeGfx.roundRect(cx - 4, fillTop, 8, fillH + 10, 4).fill(mercuryColor);
    this.tubeGfx.circle(cx, bulbY, 11).fill(mercuryColor);

    // Soft glass specular highlights
    this.tubeGfx.roundRect(cx - 5, tubeTop + 10, 2.5, tubeH - 18, 1.2).fill({ color: 0xffffff, alpha: 0.55 });
    this.tubeGfx.circle(cx - 4, bulbY - 4, 3.5).fill({ color: 0xffffff, alpha: 0.72 });

    // Graduated brass/cream scale ticks
    for (let i = 0; i < 5; i++) {
      const tickY = tubeTop + 14 + i * 20;
      const tickW = i % 2 === 0 ? 9 : 6;
      this.tubeGfx.roundRect(cx + 12, tickY, tickW, 2.5, 1).fill(0x3a2c27);
      this.tubeGfx.roundRect(cx + 12, tickY, tickW - 1, 2, 1).fill(0xfff1d6);
    }

    // Mini Cozy Anime weather icon
    this.drawMiniAnimeWeatherIcon(88, 34);

    // Crisp anti-aliased temperature readout
    this.tempText.text = `${Math.round(temp)}°`;

    // Clickable Mini Fireball Flame HUD badge (shown once unlocked at T1.1b / 600 TU)
    if (this.fireballUnlocked) {
      const fx = 88;
      const fy = 160;
      this.iconGfx.circle(fx, fy, 20).fill({
        color: this.fireballReady ? 0xff7b2e : 0x262e3d,
        alpha: this.fireballReady ? 0.25 : 0.72,
      });
      this.iconGfx.circle(fx, fy, 16).fill(0x3a2c27);
      this.iconGfx.circle(fx, fy, 13.5).fill(this.fireballReady ? 0xf26b3a : 0x454f5e);
      // Stylized flame inner silhouette
      this.iconGfx
        .moveTo(fx, fy - 9)
        .quadraticCurveTo(fx + 7, fy - 2, fx + 5, fy + 5)
        .quadraticCurveTo(fx, fy + 9, fx - 5, fy + 5)
        .quadraticCurveTo(fx - 7, fy - 2, fx, fy - 9)
        .closePath()
        .fill(this.fireballReady ? 0xffe482 : 0x7b8699);
      // Ready charge dot ("1" ready / "0" used)
      this.iconGfx.circle(fx + 11, fy - 11, 5.5).fill(0x281e1c);
      this.iconGfx
        .circle(fx + 11, fy - 11, 3.8)
        .fill(this.fireballReady ? 0x7ef29d : 0x6c7587);
    }

    // Clickable Head-Toss Art (丢头术) bronze mask HUD skill badge below Mini Fireball
    if (this.headTossUnlocked) {
      const hx = 88;
      const hy = this.fireballUnlocked ? 208 : 160;
      this.iconGfx.circle(hx, hy, 20).fill({
        color: this.headTossReady ? 0x6de3c6 : 0x262e3d,
        alpha: this.headTossReady ? 0.25 : 0.72,
      });
      this.iconGfx.circle(hx, hy, 16).fill(0x3a2c27);
      this.iconGfx.circle(hx, hy, 13.5).fill(this.headTossReady ? 0x3f8c7d : 0x454f5e);
      // Stylized chibi Sanxingdui bronze mask silhouette (big ears + protruding golden eyes + toss arc)
      const maskFill = this.headTossReady ? 0x8ef0d8 : 0x7b8699;
      const eyeFill = this.headTossReady ? 0xffe482 : 0x9aa4b2;
      // Wing ears
      this.iconGfx.roundRect(hx - 11, hy - 3, 4, 6, 1.5).fill(maskFill);
      this.iconGfx.roundRect(hx + 7, hy - 3, 4, 6, 1.5).fill(maskFill);
      // Bronze face block
      this.iconGfx.roundRect(hx - 7.5, hy - 7, 15, 13.5, 3).fill(maskFill);
      // Protruding eye-stalks
      this.iconGfx.circle(hx - 3.5, hy - 1.5, 2.3).fill(0x263834);
      this.iconGfx.circle(hx + 3.5, hy - 1.5, 2.3).fill(0x263834);
      this.iconGfx.circle(hx - 3.5, hy - 1.5, 1.3).fill(eyeFill);
      this.iconGfx.circle(hx + 3.5, hy - 1.5, 1.3).fill(eyeFill);
      // Cheeky grin line
      this.iconGfx
        .moveTo(hx - 3.5, hy + 3.5)
        .lineTo(hx + 3.5, hy + 3.5)
        .stroke({ color: 0x263834, width: 1.4, cap: 'round' });
      // Ready charge dot
      this.iconGfx.circle(hx + 11, hy - 11, 5.5).fill(0x281e1c);
      this.iconGfx
        .circle(hx + 11, hy - 11, 3.8)
        .fill(this.headTossReady ? 0x7ef29d : 0x6c7587);
    }

    if (this.hovered) {
      this.redrawTooltip();
    }
  }

  private drawMiniAnimeWeatherIcon(cx: number, cy: number): void {
    const cond = this.snapshot.condition;
    if (cond === 'clear') {
      this.iconGfx.circle(cx, cy, 20).fill({ color: 0xffd56b, alpha: 0.26 });
      this.iconGfx.circle(cx, cy, 13).fill(0x3a2c27);
      this.iconGfx.circle(cx, cy, 11).fill(0xffcf56);
      this.iconGfx.circle(cx - 3, cy - 3, 4).fill({ color: 0xfff7d6, alpha: 0.75 });
    } else if (cond === 'rain') {
      this.drawCloudShape(cx, cy - 4, 0xd8e5f2);
      for (let i = -1; i <= 1; i++) {
        this.iconGfx
          .moveTo(cx + i * 9, cy + 12)
          .lineTo(cx + i * 9 - 4, cy + 22)
          .stroke({ color: 0x6ecbff, width: 2.8, cap: 'round' });
      }
    } else if (cond === 'snow') {
      this.drawCloudShape(cx, cy - 4, 0xe8f2fc);
      this.iconGfx.circle(cx - 9, cy + 16, 2.6).fill(0xffffff);
      this.iconGfx.circle(cx, cy + 20, 2.6).fill(0xffffff);
      this.iconGfx.circle(cx + 9, cy + 16, 2.6).fill(0xffffff);
    } else if (cond === 'fog') {
      for (let i = 0; i < 3; i++) {
        this.iconGfx.roundRect(cx - 16 + (i % 2) * 4, cy - 8 + i * 9, 28, 4, 2).fill({ color: 0xe6eff7, alpha: 0.92 });
      }
    } else if (cond === 'windy') {
      this.iconGfx
        .moveTo(cx - 16, cy - 6)
        .lineTo(cx + 12, cy - 6)
        .stroke({ color: 0x9be8de, width: 3, cap: 'round' });
      this.iconGfx
        .moveTo(cx - 10, cy + 3)
        .lineTo(cx + 16, cy + 3)
        .stroke({ color: 0xc8f5ef, width: 3, cap: 'round' });
      this.iconGfx
        .moveTo(cx - 14, cy + 12)
        .lineTo(cx + 8, cy + 12)
        .stroke({ color: 0x9be8de, width: 3, cap: 'round' });
    } else {
      // Cloudy
      this.drawCloudShape(cx, cy, 0xf2f7fc);
    }
  }

  private drawCloudShape(cx: number, cy: number, fill: number): void {
    this.iconGfx.roundRect(cx - 19, cy - 3, 38, 16, 8).fill(0x3a2c27);
    this.iconGfx.circle(cx - 6, cy - 5, 11).fill(0x3a2c27);
    this.iconGfx.circle(cx + 7, cy - 2, 9).fill(0x3a2c27);

    this.iconGfx.roundRect(cx - 17, cy - 1, 34, 12, 6).fill(fill);
    this.iconGfx.circle(cx - 6, cy - 4, 9).fill(fill);
    this.iconGfx.circle(cx + 7, cy - 2, 7).fill(fill);
  }

  private redrawTooltip(): void {
    this.tooltipText.text = this.adviceText;
    this.tooltipText.x = 18;
    this.tooltipText.y = 12;

    const w = Math.ceil(this.tooltipText.width) + 36;
    const h = Math.ceil(this.tooltipText.height) + 24;

    this.tooltipBg.clear();
    this.tooltipBg.roundRect(0, 0, w, h, 12).fill({ color: 0x1b2430, alpha: 0.94 });
    this.tooltipBg.roundRect(0, 0, w, h, 12).stroke({ color: 0xf8d57e, width: 2 });

    // Flip tooltip to the right if near the left edge of the screen
    if (this.container.x - w - 16 < 12) {
      this.tooltipContainer.x = this.hudWidth + 16;
    } else {
      this.tooltipContainer.x = -w - 16;
    }
    this.tooltipContainer.y = 32;
  }
}
