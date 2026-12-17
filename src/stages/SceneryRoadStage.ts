import { Container, FillGradient, Graphics, Sprite, Text, TextStyle, Texture, TilingSprite } from 'pixi.js';
import { PackAssetLoader } from '@/core/PackAssetLoader';
import { AmbientNpcEntity } from '@/entities/AmbientNpcEntity';
import type { TravelerEntity } from '@/entities/TravelerEntity';
import { StageBase } from '@/stages/StageBase';
import type {
  ChapterNpcSpec,
  ChapterSegmentSpec,
  LandmarkDefinition,
  MapPack,
  WeatherCondition,
} from '@/types';

interface ChapterPanelRuntime {
  sprite: Sprite;
  worldLeftX: number;
  width: number;
}

interface ChapterNpcRuntime {
  spec: ChapterNpcSpec;
  sprite: Sprite;
  frames: Texture[];
  phase: number;
  currentTU: number;
  patrolOffsetTU: number;
  patrolDir: 1 | -1;
}

interface HeadDropEggRuntime {
  active: boolean;
  elapsed: number;
  duration: number;
  language: 'zh' | 'en';
  traveler: TravelerEntity;
  onBubble: (text: string, durationSec: number) => void;
  onComplete: () => void;
  onPopup?: (text: string, x: number, y: number, shakePx?: number) => void;
  phaseIndex: number;
  frames: Texture[];
  bodySprite: Sprite;
  headSprite: Sprite;
  earringSprite: Sprite;
  glowGfx: Graphics;
}

function hexToNum(hex: string, fallback: number): number {
  const parsed = Number.parseInt(hex.replace('#', ''), 16);
  return Number.isNaN(parsed) ? fallback : parsed;
}

interface LandmarkGateVisual {
  landmark: LandmarkDefinition;
  container: Container;
}

/**
 * Continuous outdoor Cozy Anime road stage (1080p HD).
 * Priority: loads optional PNG parallax layers & gate sprites from `packs/maps/<city_id>/`
 * and gracefully falls back per-layer to smooth cel-shaded vector scenery.
 */
export class SceneryRoadStage extends StageBase {
  private readonly skyLayer = new Graphics();
  private skyTiling: TilingSprite | null = null;
  private skyOvercastTiling: TilingSprite | null = null;
  private skyNightTiling: TilingSprite | null = null;
  private readonly moonLayer = new Graphics();
  private readonly cloudLayer = new Graphics();

  private readonly farHillLayer = new Graphics();
  private farHillTiling: TilingSprite | null = null;

  private readonly midSceneryLayer = new Graphics();
  private midSceneryTiling: TilingSprite | null = null;
  private readonly nightLanternLayer = new Graphics();

  private readonly roadLayer = new Graphics();
  private roadTiling: TilingSprite | null = null;

  private readonly gateLayer = new Container();
  private readonly npcLayer = new Container();
  private readonly airportGate = new Container();
  private readonly chapterPanoramaLayer = new Container();
  private readonly chapterTopBlend = new Graphics();
  private readonly chapterNpcLayer = new Container();
  /** Foreground depth lane rendered in front of TravelerEntity for passersby with depthOffsetY > 0. */
  public readonly frontNpcLayer = new Container();
  private readonly headDropContainer = new Container();
  private headDropRuntime: HeadDropEggRuntime | null = null;
  private headDropSheetFrames: Texture[] = [];
  private headDropLoading = false;

  private fullscreenMode = true;
  private chapterScrollPxPerTU = 4.2;
  private chapterOverlapPx = 96;
  private chapterTotalWorldWidth = 0;
  private chapterPanels: ChapterPanelRuntime[] = [];
  private chapterNpcs: ChapterNpcRuntime[] = [];
  private chapterSegmentsActive = false;
  private lastChapterSegments: ChapterSegmentSpec[] | null = null;
  private lastChapterNpcs: ChapterNpcSpec[] | null = null;
  private forcedStarryNight = false;
  private bigBaKnockedOut = false;
  private bigBaScorched = false;
  private bigBaScorchedTex: Texture | null = null;
  private bigBaScorchedLoading = false;
  private chapterLoadToken = 0;
  private chapterElapsed = 0;

  private mapPack: MapPack;
  private readonly pixelsPerTU: number;
  private travelerScreenX: number;

  private gateVisuals: LandmarkGateVisual[] = [];
  private npcs: AmbientNpcEntity[] = [];
  private cloudOffset = 0;
  private windFactor = 1.0;
  private currentTU = 0;
  private visualParallaxOffsetTU = 0;
  private airportTriggerTU: number | null = null;
  private airportTargetName: string | null = null;

  private loadToken = 0;
  private hasSkyPng = false;
  private hasSkyOvercastPng = false;
  private hasSkyNightPng = false;
  private hasFarHillPng = false;
  private hasMidSceneryPng = false;
  private hasRoadPng = false;
  private weatherCondition: WeatherCondition = 'clear';
  private isNightTime = false;
  private language: 'zh' | 'en' = 'zh';

  constructor(
    logicalWidth: number,
    logicalHeight: number,
    groundY: number,
    pixelsPerTU: number,
    initialMap: MapPack
  ) {
    super(logicalWidth, logicalHeight, groundY);
    this.pixelsPerTU = pixelsPerTU;
    this.travelerScreenX = Math.round(logicalWidth * 0.34);
    this.mapPack = initialMap;

    this.container.addChild(this.skyLayer);
    this.container.addChild(this.moonLayer);
    this.container.addChild(this.cloudLayer);
    this.container.addChild(this.farHillLayer);
    this.container.addChild(this.midSceneryLayer);
    this.container.addChild(this.nightLanternLayer);
    this.container.addChild(this.roadLayer);
    this.container.addChild(this.chapterPanoramaLayer);
    this.container.addChild(this.chapterTopBlend);
    this.container.addChild(this.gateLayer);
    this.container.addChild(this.airportGate);
    this.container.addChild(this.npcLayer);
    this.container.addChild(this.chapterNpcLayer);

    this.syncLayoutMetrics();
    this.drawMoonSprite();
    this.loadMap(initialMap);
  }

  private syncLayoutMetrics(): void {
    const stripHeight = this.fullscreenMode
      ? this.logicalHeight
      : Math.min(620, this.logicalHeight);
    const stripY = this.logicalHeight - stripHeight;
    const scaleRatio = stripHeight / 620;
    this.groundY = Math.round(stripY + stripHeight * 0.858);
    this.chapterOverlapPx = Math.round(96 * scaleRatio);
    this.chapterScrollPxPerTU = 4.2 * scaleRatio;
    this.travelerScreenX = Math.round(this.logicalWidth * 0.34);
  }

  public setFullscreenMode(enabled: boolean): number {
    this.fullscreenMode = enabled;
    this.syncLayoutMetrics();
    for (const t of [this.skyTiling, this.skyOvercastTiling, this.skyNightTiling]) {
      if (t) {
        t.width = this.logicalWidth;
        t.y = this.groundY - t.height;
      }
    }
    this.drawMoonSprite();
    if (this.lastChapterSegments && this.lastChapterSegments.length > 0) {
      this.setChapterConfig(
        this.lastChapterSegments,
        this.lastChapterNpcs,
        this.forcedStarryNight,
        true
      );
    } else {
      this.syncAtmosphereVisibility();
    }
    return this.groundY;
  }

  public updateLogicalSize(width: number, height: number): number {
    this.logicalWidth = width;
    this.logicalHeight = height;
    this.syncLayoutMetrics();
    for (const t of [this.skyTiling, this.skyOvercastTiling, this.skyNightTiling]) {
      if (t) {
        t.width = this.logicalWidth;
        t.y = this.groundY - t.height;
      }
    }
    this.drawMoonSprite();
    if (this.lastChapterSegments && this.lastChapterSegments.length > 0) {
      this.setChapterConfig(
        this.lastChapterSegments,
        this.lastChapterNpcs,
        this.forcedStarryNight,
        true
      );
    }
    return this.groundY;
  }

  public getGroundY(): number {
    return this.groundY;
  }

  public getChapterMaxCameraTU(): number {
    if (!this.chapterSegmentsActive) {
      return 1560;
    }
    if ((this.lastChapterSegments?.length ?? 0) >= 11 || this.chapterPanels.length >= 11) {
      return 15000;
    }
    if (this.chapterTotalWorldWidth <= 0) {
      return 1560;
    }
    const maxCamX = Math.max(0, this.chapterTotalWorldWidth - this.logicalWidth);
    return Math.max(1560, Math.round(maxCamX / Math.max(0.1, this.chapterScrollPxPerTU)));
  }

  public setBigBaKnockedOut(ko: boolean): void {
    this.bigBaKnockedOut = ko;
  }

  public setBigBaScorched(scorched: boolean): void {
    this.bigBaScorched = scorched;
    if (scorched && !this.bigBaScorchedTex && !this.bigBaScorchedLoading) {
      this.bigBaScorchedLoading = true;
      void PackAssetLoader.loadPackTexture(
        'maps',
        this.mapPack.manifest.id,
        'npcs/arena_big_ba_scorched.png'
      ).then((tex) => {
        this.bigBaScorchedLoading = false;
        this.bigBaScorchedTex = tex;
      });
    }
  }

  private getChapterStops(maxCamX: number): Array<[number, number]> {
    const p = this.chapterPanels;
    const clampCam = (x: number) => Math.max(0, Math.min(maxCamX, x));
    return [
      [0, clampCam(p[0].worldLeftX)],
      [800, clampCam(p[1].worldLeftX)],
      [1450, clampCam(p[2].worldLeftX)],
      [2000, clampCam(p[3].worldLeftX)],
      [2500, clampCam(p[4].worldLeftX)],
      [3350, clampCam(p[5].worldLeftX)],
      [4200, clampCam(p[6].worldLeftX)],
      [6100, clampCam(p[6].worldLeftX + p[6].width * 0.65)],
      [6450, clampCam(p[7].worldLeftX)],
      [7150, clampCam(p[8].worldLeftX)],
      [9050, clampCam(p[8].worldLeftX + p[8].width * 0.42)],
      [9850, clampCam(p[6].worldLeftX + p[6].width * 0.1)],
      [11750, clampCam(p[6].worldLeftX + p[6].width * 0.65)],
      [12550, clampCam(p[9].worldLeftX)],
      [13350, clampCam(p[10].worldLeftX)],
      [15000, maxCamX],
    ];
  }

  public getCameraSpeedCompensation(tu: number): number {
    if (!this.chapterSegmentsActive || this.chapterPanels.length < 11) {
      return 1.0;
    }
    const maxCamX = Math.max(0, this.chapterTotalWorldWidth - this.logicalWidth);
    const stops = this.getChapterStops(maxCamX);
    const basePxPerTU =
      Math.abs(stops[1][1] - stops[0][1]) / Math.max(1, stops[1][0] - stops[0][0]);
    if (basePxPerTU <= 0.01) return 1.0;

    for (let i = 0; i < stops.length - 1; i++) {
      const [t0, x0] = stops[i];
      const [t1, x1] = stops[i + 1];
      if (tu >= t0 && tu <= t1) {
        const localPxPerTU = Math.abs(x1 - x0) / Math.max(1, t1 - t0);
        if (localPxPerTU <= 0.05) return 1.0;
        return Math.max(0.25, Math.min(6.0, basePxPerTU / localPxPerTU));
      }
    }
    return 1.0;
  }

  public resolveChapterCamera(tu: number): { cameraLeftX: number; facing: 1 | -1 } {
    if (!this.chapterSegmentsActive || this.chapterPanels.length === 0) {
      return { cameraLeftX: 0, facing: 1 };
    }
    const maxCamX = Math.max(0, this.chapterTotalWorldWidth - this.logicalWidth);
    if (this.chapterPanels.length < 11) {
      return {
        cameraLeftX: Math.max(0, Math.min(maxCamX, tu * this.chapterScrollPxPerTU)),
        facing: 1,
      };
    }
    const stops = this.getChapterStops(maxCamX);
    if (tu <= stops[0][0]) return { cameraLeftX: stops[0][1], facing: 1 };
    const last = stops[stops.length - 1];
    if (tu >= last[0]) return { cameraLeftX: last[1], facing: 1 };
    for (let i = 0; i < stops.length - 1; i++) {
      const [t0, x0] = stops[i];
      const [t1, x1] = stops[i + 1];
      if (tu >= t0 && tu <= t1) {
        const frac = (tu - t0) / Math.max(1, t1 - t0);
        return {
          cameraLeftX: x0 + (x1 - x0) * frac,
          facing: x1 < x0 ? -1 : 1,
        };
      }
    }
    return { cameraLeftX: last[1], facing: 1 };
  }

  public getTravelerRecommendedFacing(tu: number): 1 | -1 {
    return this.resolveChapterCamera(tu).facing;
  }

  public getTravelerScreenX(): number {
    return this.travelerScreenX;
  }

  public loadMap(mapPack: MapPack): void {
    this.mapPack = mapPack;
    this.resetPngLayers();
    this.drawSkyBand();
    this.rebuildLandmarkGates();
    this.rebuildNpcs();
    this.redrawParallax(this.currentTU);
    void this.loadMapPngAssets(mapPack);
  }

  private resetPngLayers(): void {
    this.hasSkyPng = false;
    this.hasSkyOvercastPng = false;
    this.hasSkyNightPng = false;
    this.hasFarHillPng = false;
    this.hasMidSceneryPng = false;
    this.hasRoadPng = false;
    this.skyLayer.visible = true;
    this.cloudLayer.visible = true;
    this.farHillLayer.visible = true;
    this.midSceneryLayer.visible = true;
    this.roadLayer.visible = true;

    for (const t of [this.skyTiling, this.skyOvercastTiling, this.skyNightTiling]) {
      if (t) t.destroy();
    }
    this.skyTiling = null;
    this.skyOvercastTiling = null;
    this.skyNightTiling = null;

    if (this.farHillTiling) {
      this.farHillTiling.destroy();
      this.farHillTiling = null;
    }
    if (this.midSceneryTiling) {
      this.midSceneryTiling.destroy();
      this.midSceneryTiling = null;
    }
    if (this.roadTiling) {
      this.roadTiling.destroy();
      this.roadTiling = null;
    }
  }

  private drawMoonSprite(): void {
    this.moonLayer.clear();
    const mx = this.logicalWidth - 260;
    const my = this.groundY - 410;
    // Soft, natural warm-white full moon with gentle outward glow (zero cut/triangle artifacts)
    for (let i = 10; i >= 1; i--) {
      const r = 22 + i * 7;
      const a = 0.014 * (11 - i) * 0.35;
      this.moonLayer.circle(mx, my, r).fill({ color: 0xfff3c4, alpha: a });
    }
    this.moonLayer.circle(mx, my, 21).fill({ color: 0xfff8e2, alpha: 0.94 });
    this.moonLayer.visible = false;
  }

  private async loadMapPngAssets(mapPack: MapPack): Promise<void> {
    const token = ++this.loadToken;
    const packId = mapPack.manifest.id;
    const assets = mapPack.route.assets;
    if (!assets) return;

    const configureHorizontalTilingTexture = (tex: Texture): void => {
      tex.source.style.addressModeU = 'repeat';
      tex.source.style.addressModeV = 'clamp-to-edge';
    };

    const createSkyTiling = (tex: Texture): TilingSprite => {
      configureHorizontalTilingTexture(tex);
      const targetH = 664;
      const scale = targetH / Math.max(1, tex.height);
      const tiling = new TilingSprite({
        texture: tex,
        width: this.logicalWidth,
        height: targetH,
      });
      tiling.tileScale.set(scale);
      tiling.y = this.groundY - targetH;
      tiling.visible = false;
      tiling.alpha = 0;
      const idx = this.container.getChildIndex(this.skyLayer);
      this.container.addChildAt(tiling, idx + 1);
      return tiling;
    };

    if (assets.sky) {
      const tex = await PackAssetLoader.loadPackTexture('maps', packId, assets.sky);
      if (token === this.loadToken && tex) {
        this.skyTiling = createSkyTiling(tex);
        this.hasSkyPng = true;
        this.syncAtmosphereVisibility();
      }
    }

    if (assets.skyOvercast) {
      const tex = await PackAssetLoader.loadPackTexture('maps', packId, assets.skyOvercast);
      if (token === this.loadToken && tex) {
        this.skyOvercastTiling = createSkyTiling(tex);
        this.hasSkyOvercastPng = true;
        this.syncAtmosphereVisibility();
      }
    }

    if (assets.skyNight) {
      const tex = await PackAssetLoader.loadPackTexture('maps', packId, assets.skyNight);
      if (token === this.loadToken && tex) {
        this.skyNightTiling = createSkyTiling(tex);
        this.hasSkyNightPng = true;
        this.syncAtmosphereVisibility();
      }
    }

    if (assets.farHill) {
      const tex = await PackAssetLoader.loadPackTexture('maps', packId, assets.farHill);
      if (token === this.loadToken && tex && !this.chapterSegmentsActive) {
        if (this.farHillTiling) {
          this.farHillTiling.destroy();
          this.farHillTiling = null;
        }
        configureHorizontalTilingTexture(tex);
        const targetH = 240;
        const scale = targetH / Math.max(1, tex.height);
        const tiling = new TilingSprite({
          texture: tex,
          width: this.logicalWidth,
          height: targetH,
        });
        tiling.tileScale.set(scale);
        tiling.y = this.groundY - targetH - 24;
        const idx = this.container.getChildIndex(this.farHillLayer);
        this.container.addChildAt(tiling, idx + 1);
        this.farHillTiling = tiling;
        this.farHillLayer.visible = false;
        this.hasFarHillPng = true;
      }
    }

    if (assets.midScenery) {
      const tex = await PackAssetLoader.loadPackTexture('maps', packId, assets.midScenery);
      if (token === this.loadToken && tex && !this.chapterSegmentsActive) {
        if (this.midSceneryTiling) {
          this.midSceneryTiling.destroy();
          this.midSceneryTiling = null;
        }
        configureHorizontalTilingTexture(tex);
        const targetH = 440;
        const scale = targetH / Math.max(1, tex.height);
        const tiling = new TilingSprite({
          texture: tex,
          width: this.logicalWidth,
          height: targetH,
        });
        tiling.tileScale.set(scale);
        tiling.y = this.groundY - targetH + 24;
        const idx = this.container.getChildIndex(this.midSceneryLayer);
        this.container.addChildAt(tiling, idx + 1);
        this.midSceneryTiling = tiling;
        this.midSceneryLayer.visible = false;
        this.cloudLayer.visible = false;
        this.farHillLayer.visible = false;
        this.hasMidSceneryPng = true;
        this.syncAtmosphereVisibility();
      }
    }

    if (assets.road) {
      const tex = await PackAssetLoader.loadPackTexture('maps', packId, assets.road);
      if (token === this.loadToken && tex && !this.chapterSegmentsActive) {
        if (this.roadTiling) {
          this.roadTiling.destroy();
          this.roadTiling = null;
        }
        configureHorizontalTilingTexture(tex);
        const roadY = this.groundY - 26;
        const roadH = this.logicalHeight - roadY;
        const scale = roadH / Math.max(1, tex.height);
        const tiling = new TilingSprite({
          texture: tex,
          width: this.logicalWidth,
          height: roadH,
        });
        tiling.tileScale.set(scale);
        tiling.y = roadY;
        const idx = this.container.getChildIndex(this.roadLayer);
        this.container.addChildAt(tiling, idx + 1);
        this.roadTiling = tiling;
        this.roadLayer.visible = false;
        this.hasRoadPng = true;
      }
    }
  }

  private activeMidAssetPath: string | null = null;

  public setMidLayerAsset(relativePath: string): void {
    if (this.chapterSegmentsActive) {
      if (this.midSceneryTiling) {
        this.midSceneryTiling.destroy();
        this.midSceneryTiling = null;
      }
      return;
    }
    if (this.activeMidAssetPath === relativePath) return;
    this.activeMidAssetPath = relativePath;

    const token = this.loadToken;
    const packId = this.mapPack.manifest.id;
    void PackAssetLoader.loadPackTexture('maps', packId, relativePath).then((tex) => {
      if (token !== this.loadToken || !tex || this.chapterSegmentsActive) return;
      tex.source.style.addressModeU = 'repeat';
      tex.source.style.addressModeV = 'clamp-to-edge';
      if (this.midSceneryTiling) {
        this.midSceneryTiling.destroy();
        this.midSceneryTiling = null;
      }
      const targetH = 440;
      const scale = targetH / Math.max(1, tex.height);
      const tiling = new TilingSprite({
        texture: tex,
        width: this.logicalWidth,
        height: targetH,
      });
      tiling.tileScale.set(scale);
      tiling.y = this.groundY - targetH + 24;
      const idx = this.container.getChildIndex(this.midSceneryLayer);
      this.container.addChildAt(tiling, idx + 1);
      this.midSceneryTiling = tiling;
      this.midSceneryLayer.visible = false;
      this.cloudLayer.visible = false;
      this.farHillLayer.visible = false;
      this.hasMidSceneryPng = true;
      this.syncAtmosphereVisibility();
    });
  }

  public setJourneyState(
    currentTU: number,
    windFactor: number,
    airportTriggerTU: number | null,
    airportTargetName: string | null,
    visualParallaxOffsetTU = 0,
    weatherCondition: WeatherCondition = 'clear',
    isNight = false
  ): void {
    this.currentTU = currentTU;
    this.visualParallaxOffsetTU = visualParallaxOffsetTU;
    this.windFactor = windFactor;

    if (this.weatherCondition !== weatherCondition || this.isNightTime !== isNight) {
      this.weatherCondition = weatherCondition;
      this.isNightTime = isNight;
      this.syncAtmosphereVisibility();
    }

    if (
      this.airportTriggerTU !== airportTriggerTU ||
      this.airportTargetName !== airportTargetName
    ) {
      this.airportTriggerTU = airportTriggerTU;
      this.airportTargetName = airportTargetName;
      this.rebuildAirportGate();
    }
  }

  private syncAtmosphereVisibility(): void {
    const isOvercast =
      !this.forcedStarryNight &&
      (this.weatherCondition === 'rain' ||
        this.weatherCondition === 'snow' ||
        this.weatherCondition === 'fog');
    const effectiveNight = this.forcedStarryNight || this.isNightTime;
    const showNightSky = !isOvercast && effectiveNight && this.hasSkyNightPng;
    const showOvercastSky = !this.forcedStarryNight && isOvercast && this.hasSkyOvercastPng;
    const showNormalSky =
      !this.forcedStarryNight && !showNightSky && !showOvercastSky && this.hasSkyPng;

    if (this.skyTiling) {
      this.skyTiling.visible = showNormalSky;
      this.skyTiling.alpha = showNormalSky ? 1 : 0;
    }
    if (this.skyOvercastTiling) {
      this.skyOvercastTiling.visible = showOvercastSky;
      this.skyOvercastTiling.alpha = showOvercastSky ? 1 : 0;
    }
    if (this.skyNightTiling) {
      this.skyNightTiling.visible = showNightSky;
      this.skyNightTiling.alpha = showNightSky ? 1 : 0;
    }

    const anySkyPng = showNormalSky || showOvercastSky || showNightSky;
    this.skyLayer.visible = !anySkyPng;
    this.skyLayer.alpha = !anySkyPng ? 1 : 0;
    if (anySkyPng) {
      this.cloudLayer.visible = false;
      this.cloudLayer.alpha = 0;
      this.farHillLayer.visible = false;
      this.farHillLayer.alpha = 0;
    }

    // Independent single soft-glow moon ONLY at clear/cloudy night (no sun/moon on rain/snow)
    const showMoon = !isOvercast && effectiveNight;
    this.moonLayer.visible = showMoon;
    this.moonLayer.alpha = showMoon ? 1 : 0;

    // When chapter panorama strips are active, hide legacy road/mid layers cleanly
    this.chapterPanoramaLayer.visible = this.chapterSegmentsActive;
    this.chapterTopBlend.visible = this.chapterSegmentsActive;
    this.chapterNpcLayer.visible = this.chapterSegmentsActive;
    this.npcLayer.visible = !this.chapterSegmentsActive;
    if (this.chapterSegmentsActive) {
      this.midSceneryLayer.visible = false;
      this.midSceneryLayer.alpha = 0;
      if (this.midSceneryTiling) {
        this.midSceneryTiling.visible = false;
        this.midSceneryTiling.alpha = 0;
      }
      this.roadLayer.visible = false;
      this.roadLayer.alpha = 0;
      if (this.roadTiling) {
        this.roadTiling.visible = false;
        this.roadTiling.alpha = 0;
      }
      this.nightLanternLayer.visible = false;
    } else {
      if (this.midSceneryTiling) {
        this.midSceneryTiling.visible = true;
        this.midSceneryTiling.alpha = 1;
      } else {
        this.midSceneryLayer.visible = true;
        this.midSceneryLayer.alpha = 1;
      }
      if (this.roadTiling) {
        this.roadTiling.visible = true;
        this.roadTiling.alpha = 1;
      } else {
        this.roadLayer.visible = true;
        this.roadLayer.alpha = 1;
      }
    }

    // Night & winter atmospheric tint on mid-scenery, road, gates, and NPCs
    const sceneTint = effectiveNight
      ? this.chapterSegmentsActive
        ? 0xd6e1ff
        : 0x7f95c7
      : this.weatherCondition === 'snow'
        ? 0xdce8f7
        : this.weatherCondition === 'rain'
          ? 0xb5c6db
          : 0xffffff;

    if (this.midSceneryTiling) this.midSceneryTiling.tint = sceneTint;
    this.midSceneryLayer.tint = sceneTint;
    if (this.roadTiling) this.roadTiling.tint = sceneTint;
    this.roadLayer.tint = sceneTint;
    this.gateLayer.tint = sceneTint;
    this.npcLayer.tint = sceneTint;
    this.chapterPanoramaLayer.tint = sceneTint;
    this.chapterNpcLayer.tint = sceneTint;
    this.frontNpcLayer.tint = sceneTint;
    this.nightLanternLayer.visible = !this.chapterSegmentsActive && effectiveNight;
  }

  private createFeatheredPanelTexture(
    tex: Texture,
    featherLeftRatio: number,
    featherTopRatio: number
  ): Texture {
    const resource = tex.source.resource as CanvasImageSource | undefined;
    if (!resource || typeof document === 'undefined') {
      return tex;
    }
    const w = Math.max(1, tex.width);
    const h = Math.max(1, tex.height);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return tex;

    ctx.drawImage(resource, 0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-in';

    // Top vertical feather so the panorama blends cleanly into dynamic sky without a hard edge
    if (featherTopRatio > 0) {
      const topH = Math.max(1, Math.round(h * featherTopRatio));
      const vGrad = ctx.createLinearGradient(0, 0, 0, topH);
      vGrad.addColorStop(0, 'rgba(0,0,0,0)');
      vGrad.addColorStop(0.3, 'rgba(0,0,0,0.25)');
      vGrad.addColorStop(0.65, 'rgba(0,0,0,0.78)');
      vGrad.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = vGrad;
      ctx.fillRect(0, 0, w, h);
    }

    // Left organic wavy cubic-smoothstep cross-fade across the 96px overlap zone
    if (featherLeftRatio > 0) {
      const leftW = Math.min(w, Math.max(4, Math.round(w * featherLeftRatio)));
      const imgData = ctx.getImageData(0, 0, leftW, h);
      const data = imgData.data;
      for (let y = 0; y < h; y++) {
        const wave =
          (Math.sin((y / h) * Math.PI * 5) * 0.14 +
            Math.sin((y / h) * Math.PI * 11 + 1.3) * 0.08) *
          leftW;
        const denom = Math.max(1, leftW - Math.abs(wave) * 1.1);
        const rowOffset = y * leftW * 4;
        for (let x = 0; x < leftW; x++) {
          const t = Math.max(0, Math.min(1, (x - wave) / denom));
          const smooth = t * t * (3 - 2 * t);
          const idx = rowOffset + x * 4 + 3;
          data[idx] = Math.round(data[idx] * smooth);
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    const feathered = Texture.from(canvas);
    feathered.source.style.scaleMode = 'linear';
    feathered.source.style.addressModeU = 'clamp-to-edge';
    feathered.source.style.addressModeV = 'clamp-to-edge';
    return feathered;
  }

  public setChapterConfig(
    segments: ChapterSegmentSpec[] | null,
    npcs: ChapterNpcSpec[] | null,
    forcedStarryNight: boolean,
    forceRebuild = false
  ): void {
    if (
      !forceRebuild &&
      segments &&
      segments.length > 0 &&
      this.chapterSegmentsActive &&
      this.lastChapterSegments === segments &&
      this.lastChapterNpcs === npcs
    ) {
      this.forcedStarryNight = forcedStarryNight;
      this.syncAtmosphereVisibility();
      return;
    }

    this.lastChapterSegments = segments;
    this.lastChapterNpcs = npcs;
    this.forcedStarryNight = forcedStarryNight;
    this.bigBaKnockedOut = false;
    this.syncLayoutMetrics();
    const token = ++this.chapterLoadToken;

    this.chapterPanoramaLayer.removeChildren();
    this.chapterPanels = [];
    this.chapterTotalWorldWidth = 0;
    this.chapterNpcLayer.removeChildren();
    this.frontNpcLayer.removeChildren();
    this.headDropContainer.visible = false;
    this.frontNpcLayer.addChild(this.headDropContainer);
    this.chapterNpcs = [];
    this.chapterTopBlend.clear();

    if (!segments || segments.length === 0) {
      this.chapterSegmentsActive = false;
      this.syncAtmosphereVisibility();
      return;
    }

    this.chapterSegmentsActive = true;
    // Destroy legacy midground / farHill / road tilings so nothing orphaned bleeds behind/over
    if (this.midSceneryTiling) {
      this.midSceneryTiling.destroy();
      this.midSceneryTiling = null;
    }
    if (this.farHillTiling) {
      this.farHillTiling.destroy();
      this.farHillTiling = null;
    }
    if (this.roadTiling) {
      this.roadTiling.destroy();
      this.roadTiling = null;
    }
    this.hasMidSceneryPng = false;
    this.hasFarHillPng = false;
    this.hasRoadPng = false;
    this.midSceneryLayer.visible = false;
    this.farHillLayer.visible = false;
    this.roadLayer.visible = false;
    this.gateLayer.visible = false;
    this.npcLayer.visible = false;
    this.nightLanternLayer.visible = false;

    const packId = this.mapPack.manifest.id;
    const stripHeight = this.fullscreenMode
      ? this.logicalHeight
      : Math.min(620, this.logicalHeight);
    const stripY = this.logicalHeight - stripHeight;
    const featherTopRatio = this.fullscreenMode ? 0 : 0.085;

    const uniqueAssets = Array.from(new Set(segments.map((s) => s.asset)));
    const assetTextures = new Map<string, Texture>();

    void Promise.all(
      uniqueAssets.map(async (assetPath) => {
        const tex = await PackAssetLoader.loadPackTexture('maps', packId, assetPath);
        if (tex) assetTextures.set(assetPath, tex);
      })
    ).then(() => {
      if (token !== this.chapterLoadToken) return;

      let cursorX = 0;
      const overlap = this.chapterOverlapPx;
      const featheredCache = new Map<string, Texture>();

      for (const seg of segments) {
        const tex = assetTextures.get(seg.asset);
        if (!tex) continue;
        // Strict aspect-ratio-preserving scaling at unified stripHeight (zero stretching)
        const naturalPanelW = Math.round((tex.width / Math.max(1, tex.height)) * stripHeight);
        const isFirstGlobal = this.chapterPanels.length === 0;
        const worldLeftX = isFirstGlobal ? 0 : cursorX - overlap;
        const featherLeftRatio = isFirstGlobal
          ? 0
          : Math.min(0.45, overlap / Math.max(1, naturalPanelW));
        const cacheKey = `${seg.asset}::${this.fullscreenMode ? 'fs' : 'desk'}::${isFirstGlobal ? 'first' : 'overlap'}`;
        let panelTex = featheredCache.get(cacheKey);
        if (!panelTex) {
          panelTex = this.createFeatheredPanelTexture(tex, featherLeftRatio, featherTopRatio);
          featheredCache.set(cacheKey, panelTex);
        }

        const sp = new Sprite(panelTex);
        sp.width = naturalPanelW;
        sp.height = stripHeight;
        sp.y = stripY;
        sp.visible = false;
        this.chapterPanoramaLayer.addChild(sp);
        this.chapterPanels.push({
          sprite: sp,
          worldLeftX,
          width: naturalPanelW,
        });

        cursorX = worldLeftX + naturalPanelW;
      }
      this.chapterTotalWorldWidth = cursorX;
      this.redrawParallax(this.currentTU + this.visualParallaxOffsetTU);
    });

    if (npcs && npcs.length > 0) {
      const uniqueSheets = Array.from(new Set(npcs.map((n) => n.sheet)));
      const sheetTextures = new Map<string, Texture>();
      void Promise.all(
        uniqueSheets.map(async (sheetPath) => {
          const tex = await PackAssetLoader.loadPackTexture('maps', packId, sheetPath);
          if (tex) sheetTextures.set(sheetPath, tex);
        })
      ).then(() => {
        if (token !== this.chapterLoadToken) return;
        for (let i = 0; i < npcs.length; i++) {
          const spec = npcs[i];
          const sheetTex = sheetTextures.get(spec.sheet);
          if (!sheetTex) continue;
          const cols = Math.max(1, spec.gridCols ?? 5);
          const rows = Math.max(1, spec.gridRows ?? 2);
          const cellW = Math.floor(sheetTex.width / cols);
          const cellH = Math.floor(sheetTex.height / rows);
          const frames =
            spec.kind === 'anim_row'
              ? PackAssetLoader.sliceSpriteSheet(
                  sheetTex,
                  cellW,
                  cellH,
                  spec.row,
                  spec.frames ?? cols,
                  spec.col
                )
              : PackAssetLoader.sliceSpriteSheet(sheetTex, cellW, cellH, spec.row, 1, spec.col);
          if (frames.length === 0) continue;

          const sp = new Sprite(frames[0]);
          sp.anchor.set(0.5, 0.99);
          sp.visible = false;
          const targetLayer = (spec.depthOffsetY ?? 0) > 0 ? this.frontNpcLayer : this.chapterNpcLayer;
          targetLayer.addChild(sp);
          this.chapterNpcs.push({
            spec,
            sprite: sp,
            frames,
            phase: i * 1.37,
            currentTU: spec.triggerTU,
            patrolOffsetTU: 0,
            patrolDir: spec.facing ?? 1,
          });
        }
      });
    }

    this.syncAtmosphereVisibility();
  }

  public isHeadDropEggActive(): boolean {
    return Boolean(this.headDropRuntime?.active);
  }

  public cancelHeadDropEgg(): void {
    if (this.headDropRuntime?.active) {
      this.headDropRuntime.traveler.setIdleActionIndex(null);
      this.headDropRuntime.active = false;
    }
    this.headDropRuntime = null;
    this.headDropContainer.visible = false;
  }

  public startHeadDropEgg(
    traveler: TravelerEntity,
    onBubble: (text: string, durationSec: number) => void,
    onComplete: () => void,
    language: 'zh' | 'en' = this.language,
    onPopup?: (text: string, x: number, y: number, shakePx?: number) => void
  ): void {
    this.cancelHeadDropEgg();
    const packId = this.mapPack.manifest.id;

    const launch = (frames: Texture[]) => {
      if (frames.length < 7) {
        onComplete();
        return;
      }
      this.headDropContainer.removeChildren();
      this.headDropContainer.alpha = 1;
      this.headDropContainer.visible = true;

      const glowGfx = new Graphics();
      const bodySprite = new Sprite(frames[0]);
      bodySprite.anchor.set(0.5, 0.99);
      const headSprite = new Sprite(frames[2]);
      headSprite.anchor.set(0.5, 0.5);
      headSprite.visible = false;
      const earringSprite = new Sprite(frames[6]);
      earringSprite.anchor.set(0.5, 0.5);
      earringSprite.visible = false;

      this.headDropContainer.addChild(glowGfx);
      this.headDropContainer.addChild(bodySprite);
      this.headDropContainer.addChild(headSprite);
      this.headDropContainer.addChild(earringSprite);

      if (!this.frontNpcLayer.children.includes(this.headDropContainer)) {
        this.frontNpcLayer.addChild(this.headDropContainer);
      }

      this.headDropRuntime = {
        active: true,
        elapsed: 0,
        duration: 13.8,
        language,
        traveler,
        onBubble,
        onComplete,
        onPopup,
        phaseIndex: -1,
        frames,
        bodySprite,
        headSprite,
        earringSprite,
        glowGfx,
      };
      this.updateHeadDropEgg(0);
    };

    if (this.headDropSheetFrames.length >= 7) {
      launch(this.headDropSheetFrames);
      return;
    }
    if (!this.headDropLoading) {
      this.headDropLoading = true;
      void PackAssetLoader.loadPackTexture('maps', packId, 'npcs/head_drop_egg.png').then((tex) => {
        this.headDropLoading = false;
        if (!tex) {
          onComplete();
          return;
        }
        const cw = Math.floor(tex.width / 7);
        const ch = tex.height;
        this.headDropSheetFrames = PackAssetLoader.sliceSpriteSheet(tex, cw, ch, 0, 7, 0);
        launch(this.headDropSheetFrames);
      });
    }
  }

  private updateHeadDropEgg(dtSec: number): void {
    const rt = this.headDropRuntime;
    if (!rt || !rt.active) return;

    rt.elapsed += dtSec;
    const t = rt.elapsed;
    const travX = rt.traveler.container.x;
    const groundY = this.groundY;
    const scaleMult = this.fullscreenMode ? 1.48 : 1.0;
    const charDisplayH = Math.round(166 * scaleMult);
    const cellScale = charDisplayH / Math.max(1, rt.frames[0].height);

    // Phase triggers for exact T1.3 dialogue & witch crying expression
    const isEn = rt.language === 'en';
    if (t < 1.8 && rt.phaseIndex < 0) {
      rt.phaseIndex = 0;
      rt.onBubble(isEn ? 'Villager: 𓂀✶◎⌇!' : '青铜路人：𓂀✶◎⌇！', 2.0);
    } else if (t >= 1.8 && t < 3.6 && rt.phaseIndex < 1) {
      rt.phaseIndex = 1;
      rt.onPopup?.('CLUNK!', Math.round(travX + 115 * scaleMult), Math.round(groundY - 125 * scaleMult), 5);
    } else if (t >= 3.6 && t < 6.2 && rt.phaseIndex < 2) {
      rt.phaseIndex = 2;
      rt.traveler.setIdleActionIndex(4);
      rt.onBubble(
        isEn ? 'Juni: Oh no! Do you not have a face?!' : '朱妮：天哪！你没有脸的吗？！',
        2.6
      );
    } else if (t >= 7.0 && t < 7.8 && rt.phaseIndex < 3) {
      rt.phaseIndex = 3;
      rt.onBubble(
        isEn
          ? 'Head: ⌇◎✶—! (My face is right here in my hands!)'
          : '脑袋：⌇◎✶——！（脸在我手里呢！）',
        2.4
      );
    } else if (t >= 7.8 && t < 9.6 && rt.phaseIndex < 4) {
      rt.phaseIndex = 4;
    } else if (t >= 9.6 && t < 13.0 && rt.phaseIndex < 5) {
      rt.phaseIndex = 5;
      rt.traveler.setIdleActionIndex(null);
      rt.onBubble(
        isEn
          ? 'Villager: ✶⌇◎! (A gift! Please, take it!)'
          : '青铜路人：✶⌇◎！（赔礼！请收下！）',
        3.4
      );
    }

    rt.glowGfx.clear();

    if (t < 1.8) {
      // Phase 0: Intact NPC approaches on the exact same baseline (depthOffsetY = 0)
      const p = Math.min(1, t / 1.8);
      const bob = Math.abs(Math.sin(t * 9)) * 4 * scaleMult;
      rt.bodySprite.texture = rt.frames[0];
      rt.bodySprite.x = Math.round(travX + (340 - 185 * p) * scaleMult);
      rt.bodySprite.y = Math.round(groundY - bob);
      rt.bodySprite.scale.set(-cellScale, cellScale);
      rt.headSprite.visible = false;
      rt.earringSprite.visible = false;
    } else if (t < 3.6) {
      // Phase 1: Startled headless body + detached head parabolic bounce onto groundY
      const p = Math.min(1, (t - 1.8) / 1.2);
      const hop = Math.sin(Math.min(1, (t - 1.8) / 0.5) * Math.PI) * 14 * scaleMult;
      rt.bodySprite.texture = rt.frames[1];
      rt.bodySprite.x = Math.round(travX + 155 * scaleMult);
      rt.bodySprite.y = Math.round(groundY - hop);
      rt.bodySprite.scale.set(-cellScale, cellScale);

      const startX = travX + 155 * scaleMult;
      const startY = groundY - 118 * scaleMult;
      const endX = travX + 82 * scaleMult;
      const endY = groundY - 24 * scaleMult;
      const arc =
        (Math.sin(p * Math.PI) * 76 +
          (p > 0.72 ? Math.sin(((p - 0.72) / 0.28) * Math.PI) * 14 : 0)) *
        scaleMult;
      rt.headSprite.visible = true;
      rt.headSprite.texture = rt.frames[2];
      rt.headSprite.x = Math.round(startX + (endX - startX) * p);
      rt.headSprite.y = Math.round(startY + (endY - startY) * p - arc);
      rt.headSprite.scale.set(cellScale);
      rt.headSprite.rotation = -p * 0.45;
      rt.earringSprite.visible = false;
    } else if (t < 6.2) {
      // Phase 2: Headless body startled while little witch sits & cries
      rt.bodySprite.texture = rt.frames[1];
      rt.bodySprite.x = Math.round(travX + 155 * scaleMult);
      rt.bodySprite.y = groundY;
      rt.bodySprite.scale.set(-cellScale, cellScale);
      rt.headSprite.visible = true;
      rt.headSprite.x = Math.round(travX + 82 * scaleMult);
      rt.headSprite.y = Math.round(groundY - 24 * scaleMult);
      rt.headSprite.rotation = -0.45;
      rt.earringSprite.visible = false;
    } else if (t < 7.8) {
      // Phase 3: Bending to pick up head
      const p = Math.min(1, (t - 6.2) / 0.6);
      rt.bodySprite.texture = rt.frames[3];
      rt.bodySprite.x = Math.round(travX + (155 - 28 * p) * scaleMult);
      rt.bodySprite.y = groundY;
      rt.bodySprite.scale.set(-cellScale, cellScale);
      rt.headSprite.visible = t < 6.9;
      rt.earringSprite.visible = false;
    } else if (t < 9.6) {
      // Phase 4: Lifting head back onto neck
      rt.bodySprite.texture = rt.frames[4];
      rt.bodySprite.x = Math.round(travX + 127 * scaleMult);
      rt.bodySprite.y = groundY;
      rt.bodySprite.scale.set(-cellScale, cellScale);
      rt.headSprite.visible = false;
      rt.earringSprite.visible = false;
    } else if (t < 13.0) {
      // Phase 5: Bowing reassembled character + glowing Ancient Bronze Earrings presented to witch
      const p = Math.min(1, (t - 9.6) / 1.4);
      const ease = 1 - Math.pow(1 - p, 3);
      rt.bodySprite.texture = rt.frames[5];
      rt.bodySprite.x = Math.round(travX + 127 * scaleMult);
      rt.bodySprite.y = groundY;
      rt.bodySprite.scale.set(-cellScale, cellScale);
      rt.headSprite.visible = false;

      const ex = travX + (86 - 44 * ease) * scaleMult;
      const ey = groundY - (68 + 32 * ease) * scaleMult + Math.sin(t * 4) * 4 * scaleMult;
      const pulse = 0.65 + 0.35 * Math.sin(t * 5);
      rt.glowGfx.circle(ex, ey, 28 * scaleMult).fill({ color: 0xffe082, alpha: 0.24 * pulse });
      rt.glowGfx.circle(ex, ey, 16 * scaleMult).fill({ color: 0xfff3b8, alpha: 0.38 * pulse });

      rt.earringSprite.visible = true;
      rt.earringSprite.texture = rt.frames[6];
      rt.earringSprite.x = Math.round(ex);
      rt.earringSprite.y = Math.round(ey);
      rt.earringSprite.scale.set(cellScale * 1.1);
    } else if (t < rt.duration) {
      const fade = Math.max(0, 1 - (t - 13.0) / 0.8);
      this.headDropContainer.alpha = fade;
    } else {
      const done = rt.onComplete;
      this.cancelHeadDropEgg();
      done();
    }
  }

  private drawSkyBand(): void {
    this.skyLayer.clear();
    if (this.hasSkyPng) return;

    const pal = this.mapPack.route.palette;
    const skyTop = hexToNum(pal.skyTop, 0x5c8cb8);
    const skyBottom = hexToNum(pal.skyBottom, 0xc9dce8);

    // Soft anime watercolor horizon band rendered as a single continuous gradient
    const bandTop = Math.round(this.groundY - 240);
    const bandHeight = Math.max(1, this.groundY - bandTop);
    const rB = (skyBottom >> 16) & 0xff;
    const gB = (skyBottom >> 8) & 0xff;
    const bB = skyBottom & 0xff;
    const rT = (skyTop >> 16) & 0xff;
    const gT = (skyTop >> 8) & 0xff;
    const bT = skyTop & 0xff;

    const grad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: `rgba(${rT}, ${gT}, ${bT}, 0)` },
        { offset: 0.45, color: `rgba(${rT}, ${gT}, ${bT}, 0.22)` },
        { offset: 1, color: `rgba(${rB}, ${gB}, ${bB}, 0.48)` },
      ],
      textureSpace: 'local',
    });
    this.skyLayer.rect(0, bandTop, this.logicalWidth, bandHeight).fill(grad);
  }

  private rebuildLandmarkGates(): void {
    this.gateLayer.removeChildren();
    this.gateVisuals = [];

    const packId = this.mapPack.manifest.id;
    const token = this.loadToken;

    for (const lm of this.mapPack.route.landmarks) {
      const gate = new Container();
      const g = new Graphics();
      const outline = 0x3a2c27;

      if (lm.gateStyle === 'vermilion_torii') {
        // Cel-shaded Kyoto Vermilion Torii
        g.roundRect(-64, -150, 128, 16, 6).fill(0xd94534);
        g.roundRect(-64, -150, 128, 16, 6).stroke({ color: outline, width: 2.5 });
        g.roundRect(-72, -160, 144, 12, 5).fill(0x2d282c);
        g.roundRect(-52, -118, 104, 12, 4).fill(0xd94534);
        g.roundRect(-52, -118, 104, 12, 4).stroke({ color: outline, width: 2 });
        g.roundRect(-44, -142, 16, 142, 4).fill(0xd94534);
        g.roundRect(-44, -142, 16, 142, 4).stroke({ color: outline, width: 2.2 });
        g.roundRect(28, -142, 16, 142, 4).fill(0xd94534);
        g.roundRect(28, -142, 16, 142, 4).stroke({ color: outline, width: 2.2 });
        g.roundRect(-48, -18, 24, 18, 4).fill(0x333038);
        g.roundRect(24, -18, 24, 18, 4).fill(0x333038);
      } else if (lm.gateStyle === 'bamboo_pavilion') {
        // Cozy bamboo pavilion entrance
        g.roundRect(-78, -142, 156, 18, 8).fill(0x3c734b);
        g.roundRect(-78, -142, 156, 18, 8).stroke({ color: outline, width: 2.2 });
        g.roundRect(-60, -158, 120, 18, 8).fill(0x54965d);
        g.roundRect(-60, -158, 120, 18, 8).stroke({ color: outline, width: 2.2 });
        g.roundRect(-52, -126, 13, 126, 5).fill(0x73ad60);
        g.roundRect(-52, -126, 13, 126, 5).stroke({ color: outline, width: 2 });
        g.roundRect(39, -126, 13, 126, 5).fill(0x73ad60);
        g.roundRect(39, -126, 13, 126, 5).stroke({ color: outline, width: 2 });
        g.roundRect(-40, -122, 80, 24, 6).fill(0x2f523a);
      } else {
        // Chinese ancient street archway (Jinli / Kuanzhai)
        const accent = lm.gateStyle === 'red_lantern_arch' ? 0xd94c3e : 0x5f6673;
        g.roundRect(-78, -142, 156, 18, 7).fill(0x323842);
        g.roundRect(-78, -142, 156, 18, 7).stroke({ color: outline, width: 2.2 });
        g.roundRect(-64, -158, 128, 18, 7).fill(0x454d59);
        g.roundRect(-54, -126, 13, 126, 4).fill(accent);
        g.roundRect(-54, -126, 13, 126, 4).stroke({ color: outline, width: 2 });
        g.roundRect(41, -126, 13, 126, 4).fill(accent);
        g.roundRect(41, -126, 13, 126, 4).stroke({ color: outline, width: 2 });
        g.roundRect(-42, -122, 84, 24, 6).fill(0x4a2a24);
        // Warm glowing paper lanterns
        for (const lx of [-30, 30]) {
          g.circle(lx, -86, 15).fill({ color: 0xffd266, alpha: 0.28 });
          g.ellipse(lx, -86, 9, 11).fill(0xffcf5c);
          g.ellipse(lx, -86, 9, 11).stroke({ color: outline, width: 1.8 });
        }
      }

      const sign = new Text({
        text: lm.name,
        style: new TextStyle({
          fontFamily: '"PingFang SC", "SF Pro Rounded", -apple-system, sans-serif',
          fontSize: 22,
          fontWeight: '700',
          fill: 0xfff6dc,
          stroke: { color: 0x261c18, width: 4 },
        }),
      });
      sign.anchor.set(0.5, 1);
      sign.x = 0;
      sign.y = -168;

      gate.addChild(g);
      gate.addChild(sign);
      this.gateLayer.addChild(gate);
      this.gateVisuals.push({ landmark: lm, container: gate });

      if (lm.assets?.gate) {
        void PackAssetLoader.loadPackTexture('maps', packId, lm.assets.gate).then((tex) => {
          if (token !== this.loadToken || !tex) return;
          const sp = new Sprite(tex);
          sp.anchor.set(0.5, 1.0);
          const scale = 172 / Math.max(1, tex.height);
          sp.scale.set(scale);
          g.visible = false;
          gate.addChildAt(sp, 0);
        });
      }
    }
  }

  public setLanguage(lang: 'zh' | 'en'): void {
    this.language = lang;
    if (this.airportGate.visible) {
      this.rebuildAirportGate();
    }
  }

  private rebuildAirportGate(): void {
    this.airportGate.removeChildren();
    if (this.airportTriggerTU === null || !this.airportTargetName) {
      this.airportGate.visible = false;
      return;
    }

    const outline = 0x283a4f;
    const g = new Graphics();
    // Cel-shaded modern airport terminal gate
    g.roundRect(-96, -128, 192, 128, 12).fill(0xe4edf7);
    g.roundRect(-96, -128, 192, 128, 12).stroke({ color: outline, width: 2.5 });
    g.roundRect(-104, -142, 208, 20, 10).fill(0x3b6ea6);
    g.roundRect(-104, -142, 208, 20, 10).stroke({ color: outline, width: 2.5 });
    g.roundRect(-74, -104, 148, 48, 8).fill(0x8bc2eb);
    g.roundRect(-30, -54, 60, 54, 6).fill(0x2d445e);

    const label = new Text({
      text:
        this.language === 'en'
          ? `✈ To ${this.airportTargetName}`
          : `✈ 前往 ${this.airportTargetName}`,
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Rounded", -apple-system, sans-serif',
        fontSize: 22,
        fontWeight: '700',
        fill: 0xffffff,
        stroke: { color: 0x1a304d, width: 4 },
      }),
    });
    label.anchor.set(0.5, 1);
    label.y = -152;

    this.airportGate.addChild(g);
    this.airportGate.addChild(label);
    this.airportGate.visible = true;

    const gatePng = this.mapPack.route.assets?.airportGate;
    if (gatePng) {
      const token = this.loadToken;
      void PackAssetLoader.loadPackTexture('maps', this.mapPack.manifest.id, gatePng).then((tex) => {
        if (token !== this.loadToken || !tex) return;
        const sp = new Sprite(tex);
        sp.anchor.set(0.5, 1.0);
        const scale = 160 / Math.max(1, tex.height);
        sp.scale.set(scale);
        g.visible = false;
        this.airportGate.addChildAt(sp, 0);
      });
    }
  }

  private rebuildNpcs(): void {
    this.npcLayer.removeChildren();
    this.npcs = [];
    for (const spec of this.mapPack.route.ambientNpcs) {
      const npc = new AmbientNpcEntity(spec);
      this.npcs.push(npc);
      this.npcLayer.addChild(npc.container);
    }
  }

  public update(dtSec: number): void {
    this.chapterElapsed += dtSec;
    this.cloudOffset += dtSec * 22 * this.windFactor;
    const effectiveTU = this.currentTU + this.visualParallaxOffsetTU;
    this.redrawParallax(effectiveTU);

    // Update viewport-culled chapter NPCs with depth staggering (max 5 visible on screen)
    if (this.chapterSegmentsActive) {
      const { cameraLeftX } = this.resolveChapterCamera(effectiveTU);
      let visibleCount = 0;

      for (const npc of this.chapterNpcs) {
        const behavior = npc.spec.behavior ?? 'static';
        if (behavior === 'oncoming_walk') {
          const speed = npc.spec.walkSpeedTU ?? 14;
          const minTU = npc.spec.minTU ?? npc.spec.triggerTU - 300;
          const maxTU = npc.spec.maxTU ?? npc.spec.triggerTU + 300;
          npc.currentTU -= speed * dtSec;
          if (npc.currentTU < minTU) {
            npc.currentTU = maxTU;
          }
        } else {
          const patrolRange = npc.spec.patrolRangeTU ?? 0;
          if (patrolRange > 0 && npc.spec.kind === 'anim_row') {
            npc.patrolOffsetTU += npc.patrolDir * dtSec * 14;
            if (npc.patrolOffsetTU > patrolRange * 0.5) {
              npc.patrolOffsetTU = patrolRange * 0.5;
              npc.patrolDir = -1;
            } else if (npc.patrolOffsetTU < -patrolRange * 0.5) {
              npc.patrolOffsetTU = -patrolRange * 0.5;
              npc.patrolDir = 1;
            }
          }
          npc.currentTU = npc.spec.triggerTU + npc.patrolOffsetTU;
        }

        let screenX: number;
        if (
          npc.spec.panelIndex !== undefined &&
          this.chapterPanels[npc.spec.panelIndex]
        ) {
          const panel = this.chapterPanels[npc.spec.panelIndex];
          const worldX = panel.worldLeftX + panel.width * (npc.spec.panelFrac ?? 0.5);
          screenX = worldX - cameraLeftX;
        } else if (this.chapterPanels.length >= 11) {
          const worldX =
            this.resolveChapterCamera(npc.currentTU).cameraLeftX + this.logicalWidth * 0.45;
          screenX = worldX - cameraLeftX;
        } else {
          screenX = npc.currentTU * this.chapterScrollPxPerTU - cameraLeftX;
        }
        const inViewport = screenX >= -160 && screenX <= this.logicalWidth + 160;
        if (!inViewport || visibleCount >= 5) {
          npc.sprite.visible = false;
          continue;
        }
        const depthMult = this.fullscreenMode ? 1.45 : 1.0;
        const npcScaleMult = this.fullscreenMode ? 1.48 : 1.0;
        visibleCount++;
        npc.sprite.visible = true;
        npc.sprite.x = Math.round(screenX);
        npc.sprite.y = Math.round(this.groundY + (npc.spec.depthOffsetY ?? 0) * depthMult);

        const targetH = (npc.spec.displayHeight ?? 150) * npcScaleMult;
        const baseScale =
          (targetH / Math.max(1, npc.frames[0].height)) * (npc.spec.depthScale ?? 1.0);
        const dir =
          behavior === 'oncoming_walk'
            ? npc.spec.facing ?? -1
            : (npc.spec.patrolRangeTU ?? 0) > 0
              ? npc.patrolDir
              : (npc.spec.facing ?? 1);

        if (npc.spec.id === 'arena_big_ba' && this.bigBaKnockedOut) {
          npc.sprite.rotation = Math.PI * 0.44;
          npc.sprite.y = Math.round(this.groundY - 12 * npcScaleMult);
        } else {
          npc.sprite.rotation = 0;
        }

        if (npc.spec.kind === 'anim_row' && npc.frames.length > 1) {
          const fps = npc.spec.fps ?? 6;
          const idx = Math.floor((this.chapterElapsed + npc.phase) * fps) % npc.frames.length;
          npc.sprite.texture = npc.frames[idx];
          npc.sprite.scale.set(dir * baseScale, baseScale);
        } else {
          const activeTex =
            npc.spec.id === 'arena_big_ba' && this.bigBaScorched && this.bigBaScorchedTex
              ? this.bigBaScorchedTex
              : npc.frames[0];
          if (npc.sprite.texture !== activeTex) {
            npc.sprite.texture = activeTex;
          }
          const texScale =
            (targetH / Math.max(1, activeTex.height)) * (npc.spec.depthScale ?? 1.0);
          const breath =
            npc.spec.id === 'arena_big_ba' && this.bigBaKnockedOut
              ? 1
              : 1 + Math.sin(this.chapterElapsed * 2.4 + npc.phase) * 0.015;
          npc.sprite.scale.set(dir * texScale, texScale * breath);
        }
      }

      if (this.headDropRuntime?.active) {
        this.updateHeadDropEgg(dtSec);
      }
    }

    // Update spatial landmark gate positions (hidden when chapter panoramas are active)
    for (const item of this.gateVisuals) {
      if (this.chapterSegmentsActive) {
        item.container.visible = false;
        continue;
      }
      const screenX =
        this.travelerScreenX + (item.landmark.triggerTU - this.currentTU) * this.pixelsPerTU;
      item.container.x = screenX;
      item.container.y = this.groundY - 12;
      item.container.visible = screenX > -240 && screenX < this.logicalWidth + 240;
    }

    // Update airport terminal gate if en route to DLC city
    if (this.airportTriggerTU !== null && this.airportGate.visible) {
      const screenX =
        this.travelerScreenX + (this.airportTriggerTU - this.currentTU) * this.pixelsPerTU;
      this.airportGate.x = screenX;
      this.airportGate.y = this.groundY - 12;
      this.airportGate.visible = screenX > -260 && screenX < this.logicalWidth + 260;
    }

    // Update ambient passersby
    for (const npc of this.npcs) {
      npc.update(
        dtSec,
        this.currentTU,
        this.pixelsPerTU,
        this.travelerScreenX,
        this.groundY,
        this.logicalWidth
      );
    }
  }

  private redrawParallax(tu: number): void {
    const pal = this.mapPack.route.palette;
    const farHill = hexToNum(pal.farHill, 0x62808e);
    const midHill = hexToNum(pal.midHill, 0x496d5e);
    const foliage = hexToNum(pal.foliage, 0x3c7a4d);
    const roadTop = hexToNum(pal.roadTop, 0x8a7e72);
    const roadBody = hexToNum(pal.roadBody, 0x6b6158);
    const accent = hexToNum(pal.accent, 0xd94e3f);

    const worldPx = tu * this.pixelsPerTU;

    // 1. Sky & clouds (0.08x parallax across normal / overcast / night sky layers)
    const skyShift = -(worldPx * 0.08 + this.cloudOffset);
    if (this.hasSkyPng && this.skyTiling) {
      this.skyTiling.tilePosition.x = skyShift;
    }
    if (this.hasSkyOvercastPng && this.skyOvercastTiling) {
      this.skyOvercastTiling.tilePosition.x = skyShift;
    }
    if (this.hasSkyNightPng && this.skyNightTiling) {
      this.skyNightTiling.tilePosition.x = skyShift;
    }
    if (!this.hasSkyPng && !this.hasSkyOvercastPng && !this.hasSkyNightPng && !this.hasMidSceneryPng) {
      this.cloudLayer.clear();
      const cloudSpan = 480;
      const cloudShift = ((worldPx * 0.08 + this.cloudOffset) % cloudSpan + cloudSpan) % cloudSpan;
      for (let x = -cloudSpan; x < this.logicalWidth + cloudSpan; x += cloudSpan) {
        const cx = x - cloudShift;
        const cy = this.groundY - 270 + ((Math.abs(x) / cloudSpan) % 2) * 38;
        this.cloudLayer.ellipse(cx + 42, cy + 8, 52, 16).fill({ color: 0xffffff, alpha: 0.42 });
        this.cloudLayer.circle(cx + 24, cy, 18).fill({ color: 0xffffff, alpha: 0.48 });
        this.cloudLayer.circle(cx + 50, cy - 5, 22).fill({ color: 0xffffff, alpha: 0.52 });
        this.cloudLayer.circle(cx + 76, cy + 2, 15).fill({ color: 0xffffff, alpha: 0.45 });
      }
    }

    // 2. Far layered anime hills (0.2x parallax)
    if (this.hasFarHillPng && this.farHillTiling) {
      this.farHillTiling.tilePosition.x = -(worldPx * 0.2);
    } else if (!this.hasSkyPng && !this.hasMidSceneryPng) {
      this.farHillLayer.clear();
      const farSpan = 420;
      const farShift = ((worldPx * 0.2) % farSpan + farSpan) % farSpan;
      const base = this.groundY - 36;
      for (let x = -farSpan; x < this.logicalWidth + farSpan; x += farSpan) {
        const bx = x - farShift;
        this.farHillLayer
          .moveTo(bx, base)
          .quadraticCurveTo(bx + 110, base - 165, bx + 220, base - 92)
          .quadraticCurveTo(bx + 320, base - 185, bx + farSpan, base)
          .closePath()
          .fill({ color: farHill, alpha: 0.88 });
      }
    }

    // 0. Viewport-culled seamless chapter panoramas (11-panel Act 1 sequence)
    if (this.chapterSegmentsActive) {
      const { cameraLeftX } = this.resolveChapterCamera(tu);
      for (const panel of this.chapterPanels) {
        const screenX = panel.worldLeftX - cameraLeftX;
        if (screenX + panel.width > -140 && screenX < this.logicalWidth + 140) {
          panel.sprite.visible = true;
          panel.sprite.x = Math.round(screenX);
        } else {
          panel.sprite.visible = false;
        }
      }
    }

    // 3. Midground hills & painterly bamboo / maple trees (0.55x parallax)
    if (this.chapterSegmentsActive) {
      // Handled by chapterPanoramaLayer
    } else if (this.hasMidSceneryPng && this.midSceneryTiling) {
      this.midSceneryTiling.tilePosition.x = -(worldPx * 0.55);
      this.nightLanternLayer.clear();
      if (this.isNightTime) {
        const span = 520;
        const shift = ((worldPx * 0.55) % span + span) % span;
        for (let x = -span; x < this.logicalWidth + span; x += span) {
          const lx = x - shift + 220;
          const ly = this.groundY - 115;
          // Subtle warm micro-light pinpoints on distant windows (no large circular blobs)
          this.nightLanternLayer.circle(lx, ly, 3.2).fill({ color: 0xffd57a, alpha: 0.45 });
          this.nightLanternLayer.circle(lx + 240, ly + 12, 2.8).fill({ color: 0xffcf6e, alpha: 0.38 });
        }
      }
    } else {
      this.midSceneryLayer.clear();
      const midSpan = 300;
      const midShift = ((worldPx * 0.55) % midSpan + midSpan) % midSpan;
      const base = this.groundY - 24;
      const outline = 0x2c3638;

      for (let x = -midSpan; x < this.logicalWidth + midSpan; x += midSpan) {
        const bx = x - midShift;

        // Smooth rolling green/autumn mound
        this.midSceneryLayer
          .moveTo(bx, base)
          .quadraticCurveTo(bx + 150, base - 82, bx + midSpan, base)
          .closePath()
          .fill(midHill);

        if (this.mapPack.route.sceneryTheme === 'chengdu_bamboo_pagoda') {
          // Graceful cel-shaded bamboo stalks & soft leaf tufts
          this.midSceneryLayer.roundRect(bx + 58, base - 134, 8, 120, 4).fill(0x5fa658);
          this.midSceneryLayer.roundRect(bx + 78, base - 154, 9, 140, 4).fill(0x4b8f4c);
          this.midSceneryLayer.ellipse(bx + 54, base - 120, 26, 12).fill(foliage);
          this.midSceneryLayer.ellipse(bx + 86, base - 144, 30, 14).fill(0x4c8f5c);

          // Distant cozy tiled eaves house
          this.midSceneryLayer.roundRect(bx + 190, base - 86, 68, 56, 6).fill(0x4d5666);
          this.midSceneryLayer.roundRect(bx + 178, base - 98, 92, 16, 8).fill(0x2f3640);
          this.midSceneryLayer.circle(bx + 224, base - 64, 7).fill(accent);
        } else {
          // Painterly Kyoto autumn maple & warm street lantern
          this.midSceneryLayer.roundRect(bx + 72, base - 84, 12, 64, 5).fill(0x5e4135);
          this.midSceneryLayer.circle(bx + 78, base - 104, 34).fill(foliage);
          this.midSceneryLayer.circle(bx + 62, base - 94, 24).fill(accent);
          this.midSceneryLayer.circle(bx + 94, base - 98, 22).fill(0xe87354);

          this.midSceneryLayer.roundRect(bx + 210, base - 76, 8, 56, 4).fill(0x3a2d28);
          this.midSceneryLayer.circle(bx + 214, base - 84, 18).fill({ color: 0xffd275, alpha: 0.25 });
          this.midSceneryLayer.roundRect(bx + 204, base - 92, 20, 16, 5).fill(0xffda85);
          this.midSceneryLayer.roundRect(bx + 204, base - 92, 20, 16, 5).stroke({ color: outline, width: 1.5 });
        }
      }
    }

    // 4. Foreground sleek cel-shaded walking path (1.0x world speed) with soft top transition
    if (this.chapterSegmentsActive) {
      // Stone slab road is baked into the bottom of each 21:9 chapter panorama
    } else if (this.hasRoadPng && this.roadTiling) {
      this.roadTiling.tilePosition.x = -worldPx;
    } else {
      this.roadLayer.clear();
      const roadY = this.groundY - 24;
      const roadH = this.logicalHeight - roadY;
      // Soft multi-step feathered blend at top edge so mid.png grass/stone meets dirt road seamlessly
      this.roadLayer.rect(0, roadY - 6, this.logicalWidth, 8).fill({ color: roadTop, alpha: 0.25 });
      this.roadLayer.rect(0, roadY + 2, this.logicalWidth, 8).fill({ color: roadTop, alpha: 0.65 });
      this.roadLayer.rect(0, roadY + 10, this.logicalWidth, 14).fill(roadTop);
      this.roadLayer.rect(0, roadY + 24, this.logicalWidth, roadH - 24).fill(roadBody);

      const tileW = 76;
      const tileShift = ((worldPx) % tileW + tileW) % tileW;
      for (let x = -tileW; x < this.logicalWidth + tileW; x += tileW) {
        const tx = x - tileShift;
        this.roadLayer
          .roundRect(tx + 4, roadY + 38, 32, 5, 2.5)
          .fill({ color: 0xffffff, alpha: 0.11 });
        this.roadLayer
          .roundRect(tx + 40, roadY + 56, 28, 5, 2.5)
          .fill({ color: 0x000000, alpha: 0.10 });
      }
    }
  }
}
