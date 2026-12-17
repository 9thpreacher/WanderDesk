import { Application, Container, Graphics, Text, TextStyle, TextureStyle } from 'pixi.js';
import balanceJson from '@config/balance.json';
import { TauriBridge } from '@/bridge/TauriBridge';
import { ACT1_COMPLETED_KEY, ONBOARDING_SEEN_KEY, RELEASE_CONFIG } from '@/config/release';
import { AssetPackRegistry } from '@/core/AssetPackRegistry';
import { JourneyDirector } from '@/core/JourneyDirector';
import { PackAssetLoader } from '@/core/PackAssetLoader';
import { PropulsionScaler } from '@/core/PropulsionScaler';
import { ReplayRecorder } from '@/core/ReplayRecorder';
import { StoryDirector } from '@/core/StoryDirector';
import { WeatherEnvironment } from '@/core/WeatherEnvironment';
import { TravelerEntity } from '@/entities/TravelerEntity';
import { AirportCutsceneStage } from '@/stages/AirportCutsceneStage';
import { LandmarkInteriorStage } from '@/stages/LandmarkInteriorStage';
import { OverworldMapStage } from '@/stages/OverworldMapStage';
import { PrologueStage } from '@/stages/PrologueStage';
import { SceneryRoadStage } from '@/stages/SceneryRoadStage';
import { SiguniangCGStage } from '@/stages/SiguniangCGStage';
import { StoryActionLayer } from '@/stages/StoryActionLayer';
import { RetroThermometerHUD } from '@/ui/RetroThermometerHUD';
import type {
  BalanceConfig,
  HitRect,
  MonitorInfo,
  JourneyTelemetrySnapshot,
  PopoverCommand,
  StoryAct,
  StoryBeatEvent,
  StoryHistoryEntry,
  StoryVisualAction,
  TravelerBubbleState,
  TravelerVisualVariant,
  WeatherCondition,
  WeatherSnapshot,
} from '@/types';

const ROADSIDE_NPC_DIALOGUE_IDS = new Set([
  'sxd_t2_2_mask_stall',
  'sxd_t4_2_buy_mask',
  'sxd_t4_3_standing_statue',
  'sxd_t4_4_half_gold_mask',
  'sxd_t4_5_jade_cong',
]);

/**
 * Only key interactive / choreographed story beats pause walking.
 * Casual remarks (e.g. T1.1 riverbank, T1.2 bamboo, T1.5 market entry, T2.1, T2.3, T2.4, T4.1, T5.1)
 * play smoothly as walk-and-talk bubbles while the user keeps typing.
 */
const STOP_FOR_DIALOGUE_IDS = new Set([
  'sxd_t1_1_crash',
  'sxd_t1_2c_vanishing_passerby',
  'sxd_t1_3_clunk',
  'sxd_t1_4_goggle',
  'sxd_t2_2_mask_stall',
  'sxd_t2_4_arena_hook',
  'sxd_t3_2_meet_big_ba',
  'sxd_t3_5_collapse_prize',
  'sxd_t4_2_buy_mask',
  'sxd_t4_3_standing_statue',
  'sxd_t4_4_half_gold_mask',
  'sxd_t4_5_jade_cong',
  'sxd_t5_2_mask_on',
  'sxd_t5_3_legend_vision',
  'sxd_t5_4_bloodline',
  'sxd_t5_5_awakening',
  'sxd_t5_6_head_toss_stinger',
]);

const IDLE_THEATER_CAPTIONS: Array<{ zh: string; en: string }> = [
  {
    zh: '滋滋冒油的魔法烤串，香气飘满小路～',
    en: 'Sizzling magic skewers—the aroma fills the trail~',
  },
  {
    zh: '趁着休息翻两页《成都漫步魔法手账》',
    en: 'Flipping through the Chengdu Magic Travelogue during a break.',
  },
  {
    zh: '叮铃～悄悄练习一下星星变身咒语！',
    en: 'Bling~ Quietly practicing a starlight transformation spell!',
  },
  {
    zh: '用最后一点小魔法变张小凳子歇会儿～',
    en: 'Using a tiny spark of magic for a roadside stool~',
  },
  {
    zh: '呜呜呜，飞行扫帚断了，怎么办？',
    en: 'Waaah, my flying broom snapped! What should I do?',
  },
];

const balanceConfig = balanceJson as BalanceConfig;

/**
 * Dynamic FPS guard:
 * - Active (walking, landmark cutscene, airport cutscene, replay): 60 FPS
 * - Idle (stopped typing & viewing scenery): drops to 18 FPS to save battery/CPU
 */
class PerformanceGuard {
  private readonly activeFps: number;
  private readonly idleFps: number;
  private readonly idleThresholdMs: number;
  private lastActiveAtMs = Date.now();
  private currentTargetFps: number;
  private isIdle = false;

  constructor(cfg: BalanceConfig['performance']) {
    this.activeFps = cfg.activeFps;
    this.idleFps = cfg.idleFps;
    this.idleThresholdMs = cfg.idleThresholdMs;
    this.currentTargetFps = this.activeFps;
  }

  public evaluate(app: Application, isBusy: boolean): { fpsTarget: number; isIdle: boolean } {
    const now = Date.now();
    if (isBusy) {
      this.lastActiveAtMs = now;
    }

    const nextIdle = !isBusy && now - this.lastActiveAtMs >= this.idleThresholdMs;
    const nextFps = nextIdle ? this.idleFps : this.activeFps;

    if (nextFps !== this.currentTargetFps) {
      this.currentTargetFps = nextFps;
      this.isIdle = nextIdle;
      app.ticker.maxFPS = nextFps;
    }
    return { fpsTarget: this.currentTargetFps, isIdle: this.isIdle };
  }

  public getStatus(): { fpsTarget: number; isIdle: boolean } {
    return { fpsTarget: this.currentTargetFps, isIdle: this.isIdle };
  }
}

export interface EngineAppCallbacks {
  onBubbleChange: (bubble: TravelerBubbleState) => void;
  onTelemetryChange: (snapshot: JourneyTelemetrySnapshot) => void;
  onCutsceneVideoChange?: (
    state: { active: boolean; src: string | null; fallbackText: string } | null
  ) => void;
  onRoadmapPostcardChange?: (open: boolean, act1Completed: boolean) => void;
}

/**
 * Root PixiJS v8 engine orchestrator for Pixel Journey Desktop.
 */
export class EngineApp {
  private readonly hostEl: HTMLElement;
  private readonly callbacks: EngineAppCallbacks;

  private readonly app = new Application();
  private readonly registry = new AssetPackRegistry();
  private readonly propulsion = new PropulsionScaler(balanceConfig);
  private readonly recorder = new ReplayRecorder();
  private readonly perfGuard = new PerformanceGuard(balanceConfig.performance);

  private logicalWidth = balanceConfig.canvas.logicalWidth;
  private logicalHeight = balanceConfig.canvas.logicalHeight;
  private groundY = balanceConfig.canvas.groundY;

  private director!: JourneyDirector;
  private storyDirector!: StoryDirector;
  private traveler!: TravelerEntity;
  private roadStage!: SceneryRoadStage;
  private interiorStage!: LandmarkInteriorStage;
  private airportStage!: AirportCutsceneStage;
  private prologueStage!: PrologueStage;
  private overworldStage!: OverworldMapStage;
  private siguniangCGStage!: SiguniangCGStage;
  private storyActionLayer!: StoryActionLayer;
  private weatherEnv!: WeatherEnvironment;
  private thermometerHud!: RetroThermometerHUD;

  private unlisteners: Array<() => void> = [];
  private initialized = false;
  private destroyed = false;
  private canvasEl: HTMLCanvasElement | null = null;
  private stepSyncEnabled = false;
  private travelerRestingByUser = false;
  private bubbleVisible = false;
  private monitors: MonitorInfo[] = [];
  private activeMonitorIndex = 0;
  private immersiveFullscreen = true;
  private autoWalkAct1 = false;
  private autoWalkSpeed: 1 | 3 = 1;
  private storyHistory: StoryHistoryEntry[] = [];
  private dialogueQueue: Array<{
    eventId: string;
    blocking: boolean;
    text: string;
    durationSec: number;
    popup?: { text: string; shakePx?: number; color?: string };
    goggleExpr?: 0 | 1 | 2 | 3 | 4 | 5;
    actions?: StoryVisualAction[];
    triggerFireballKo?: boolean;
  }> = [];
  private dialogueHoldTimerSec = 0;
  private activeDialogueEventId: string | null = null;
  private activeDialogueBlocksMovement = false;
  private travelerRoadOffsetY = 0;
  private pendingZone1OutroCutscene = false;
  private pendingArenaVideoEvent: StoryBeatEvent | null = null;
  private pendingAct2AfterStinger = false;
  private pendingChainedStoryIds: string[] = [];
  private isSingleBeatReplay = false;
  private act1Completed = false;
  private readonly comicPopupLayer = new Container();
  private comicPopups: Array<{
    container: Container;
    elapsed: number;
    duration: number;
    baseY: number;
  }> = [];
  private shakeTimeSec = 0;
  private shakeDurationSec = 0.01;
  private shakeIntensityPx = 0;
  private lastHitSyncMs = 0;
  private lastTelemetrySyncMs = 0;
  private visualCruiseOffsetTU = 0;
  private idleQuietSec = 0;
  private idleActionTimerSec = 0;
  private nextIdleActionAtSec = 20.0;
  private activeIdleActionIdx: number | null = null;
  private lastIdleActionIdx = -1;
  private isDraggingThermometer = false;
  private dragOffsetX = 0;
  private dragOffsetY = 0;

  // Integer Nearest-Neighbor display metrics
  private displayScale = 1;
  private displayOffsetX = 0;
  private displayOffsetY = 0;

  constructor(hostEl: HTMLElement, callbacks: EngineAppCallbacks) {
    this.hostEl = hostEl;
    this.callbacks = callbacks;
  }

  public async init(): Promise<void> {
    if (import.meta.env.DEV) {
      PackAssetLoader.clearCache();
    }
    // Use smooth linear texture filtering for Cozy Anime / Cel-shaded 2D Retina rendering
    TextureStyle.defaultOptions.scaleMode = 'linear';

    // Anchor logical canvas height to 1080p while fitting desktop aspect ratio edge-to-edge
    const vw = Math.max(640, window.innerWidth);
    const vh = Math.max(360, window.innerHeight);
    this.logicalHeight = balanceConfig.canvas.logicalHeight;
    this.displayScale = vh / this.logicalHeight;
    this.logicalWidth = Math.round(vw / this.displayScale);
    this.groundY = balanceConfig.canvas.groundY;

    await this.app.init({
      width: this.logicalWidth,
      height: this.logicalHeight,
      preference: 'webgl',
      backgroundAlpha: 0,
      antialias: true,
      roundPixels: false,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      powerPreference: 'low-power',
    });

    this.initialized = true;
    if (this.destroyed) {
      this.app.destroy(true, { children: true });
      this.initialized = false;
      return;
    }

    const canvas = this.app.canvas;
    this.canvasEl = canvas;
    canvas.style.display = 'block';
    canvas.style.position = 'absolute';
    this.hostEl.appendChild(canvas);

    await this.registry.syncExternalPacksAndEntitlements();
    if (this.destroyed) {
      this.cleanupAfterInit();
      return;
    }

    const defaultMap = this.registry.getDefaultMap();
    const defaultMount = this.registry.getDefaultMount();

    this.traveler = new TravelerEntity(defaultMount);
    this.weatherEnv = new WeatherEnvironment(this.logicalWidth, this.logicalHeight, this.groundY);
    this.thermometerHud = new RetroThermometerHUD(this.logicalWidth, this.logicalHeight);

    this.roadStage = new SceneryRoadStage(
      this.logicalWidth,
      this.logicalHeight,
      this.groundY,
      balanceConfig.journey.pixelsPerTU,
      defaultMap
    );
    this.interiorStage = new LandmarkInteriorStage(
      this.logicalWidth,
      this.logicalHeight,
      this.groundY
    );
    this.airportStage = new AirportCutsceneStage(
      this.logicalWidth,
      this.logicalHeight,
      this.groundY
    );
    this.prologueStage = new PrologueStage(
      this.logicalWidth,
      this.logicalHeight,
      this.groundY
    );
    this.overworldStage = new OverworldMapStage(
      this.logicalWidth,
      this.logicalHeight,
      this.groundY
    );
    this.siguniangCGStage = new SiguniangCGStage(
      this.logicalWidth,
      this.logicalHeight,
      this.groundY
    );
    this.storyActionLayer = new StoryActionLayer(this.logicalWidth, this.logicalHeight);

    this.storyDirector = new StoryDirector(defaultMap.manifest.id, {
      onStartPrologue: (payload) => {
        this.propulsion.clearCruiseHold();
        this.dismissTravelerBubble();
        this.director.setStageMode('prologue');
        const firstAct = this.storyDirector.getCurrentAct();
        this.applyChapterActConfig(firstAct);
        this.syncAct1VisualStateForTU(1, 0);
        this.roadStage.onEnter();
        this.weatherEnv.setOutdoorVisible(false);
        void TauriBridge.appendStoryHistory({
          id: 'act1_prologue_intro',
          act: 1,
          triggerTU: 0,
          timestampMs: Date.now(),
        }).then((updated) => {
          this.storyHistory = updated;
          this.emitTelemetry(true);
        });
        this.prologueStage.start({
          packId: this.director.getActiveMap().manifest.id,
          introFramesDir: payload.introFramesDir,
          videoDurationSec: payload.videoDurationSec,
          titleMain: payload.titleMain,
          titleSub: payload.titleSub,
          caption: payload.caption,
          traveler: this.traveler,
          onEnterRiverbank: () => {
            this.weatherEnv.setOutdoorVisible(true);
          },
          onComplete: () => {
            this.weatherEnv.setOutdoorVisible(true);
            this.traveler.container.visible = true;
            this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
            this.traveler.setFacing(1);
            this.director.setStageMode('road');
            this.emitTelemetry(true);
          },
        });
      },
      onActChanged: (fromAct, toAct, showOverworld) => {
        this.applyChapterActConfig(toAct);
        const liveTu = this.director?.getCurrentTU() ?? toAct.startTU;
        const syncTu =
          fromAct?.act === toAct.act
            ? Math.max(toAct.startTU, Math.min(toAct.endTU, liveTu))
            : toAct.startTU;
        this.syncAct1VisualStateForTU(toAct.act, syncTu);
        const story = this.storyDirector.getStory();
        if (showOverworld && fromAct && story?.overworldMap) {
          this.propulsion.clearCruiseHold();
          this.dismissTravelerBubble();
          this.director.setStageMode('overworld_transition');
          this.weatherEnv.setOutdoorVisible(false);
          this.traveler.container.visible = false;
          this.overworldStage.startTransition(
            this.director.getActiveMap().manifest.id,
            story.overworldMap,
            fromAct.overworldPoint,
            toAct.overworldPoint,
            toAct.title[this.storyDirector.getLanguage()],
            () => {
              this.traveler.container.visible = true;
              this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
              this.weatherEnv.setOutdoorVisible(true);
              this.roadStage.onEnter();
              this.director.setStageMode('road');
              this.emitTelemetry(true);
            },
            this.storyDirector.getLanguage()
          );
        }
      },
      onStoryBeatTriggered: (event, localizedBubble) => {
        this.recordStoryBeatHistory(event);
        this.resetAndSuppressIdleTheater();
        this.executeVisualActions(event.actions);
        const hasRealArenaVideo =
          event.effect === 'mini_fireball_ko' &&
          Boolean(event.videoFrames) &&
          PackAssetLoader.listWorkspaceFrameUrls(event.videoFrames!.dir).length >= 2;
        const isDeferredVideoBeat =
          hasRealArenaVideo ||
          event.effect === 'zone1_outro_cutscene' ||
          event.effect === 'head_toss_stinger';
        if (event.videoFrames && !isDeferredVideoBeat) {
          const lang = this.storyDirector.getLanguage();
          this.storyActionLayer.tryStartFrameSequence({
            dir: event.videoFrames.dir,
            fps: event.videoFrames.fps ?? 12,
            onlyIfRealFrames: event.videoFrames.onlyIfRealFrames ?? true,
            introTitle: event.videoFrames.introTitle?.[lang],
            introSub: event.videoFrames.introSub?.[lang],
            outroTitle: event.videoFrames.outroTitle?.[lang],
            outroSub: event.videoFrames.outroSub?.[lang],
          });
        }
        if (event.effect !== 'noodle_collapse' && event.id !== 'sxd_t4_1_walk_back') {
          this.traveler.setExhaustedNoodleMode(false);
        }
        if (event.effect === 'spicy_fly_cutscene') {
          this.traveler.triggerSpicyFlyCutscene(localizedBubble);
        } else if (event.effect === 'head_drop_egg') {
          this.clearDialogueQueue();
          this.propulsion.clearCruiseHold();
          this.roadStage.startHeadDropEgg(
            this.traveler,
            (text, durationSec) => {
              this.traveler.showStoryBubble(text, durationSec);
            },
            () => {
              if (event.lines && event.lines.length > 0) {
                this.enqueueDialogueLines(event);
              }
              this.emitTelemetry(true);
            },
            this.storyDirector.getLanguage(),
            (popupText, px, py, shakePx) => {
              this.showComicPopup(popupText, px, py, 0xffe47a);
              if (shakePx) this.triggerScreenShake(shakePx, 0.35);
            }
          );
        } else if (event.effect === 'goggle_awaken') {
          this.storyDirector.unlockGoggle();
          this.traveler.setGoggleVisible(true);
          this.traveler.setGoggleExpression(1, 3.0);
          // BOING! popup & shake are driven by story.json Line 0 popup so it never doubles up.
          this.enqueueDialogueLines(event);
        } else if (event.effect === 'mini_fireball_ko') {
          if (!this.isSingleBeatReplay && event.id === 'sxd_t3_2_meet_big_ba') {
            // Chain T3.5 aftermath & cowrie reward immediately in place after the duel video + L3
            // so Juni doesn't walk 280 TU away from Big Ba before receiving the prize.
            this.pendingChainedStoryIds = ['sxd_t3_5_collapse_prize'];
          }
          if (hasRealArenaVideo) {
            this.pendingArenaVideoEvent = event;
            const preLines = event.id === 'sxd_t3_2_meet_big_ba' ? 3 : 2;
            // Play pre-battle challenge lines first, then 入战场 -> 20s battle video -> 出战场 -> aftermath lines
            this.enqueueDialogueLines(event, 0, preLines, false);
          } else {
            this.enqueueDialogueLines(event);
          }
        } else if (event.effect === 'noodle_collapse') {
          this.roadStage.setBigBaKnockedOut(false);
          this.roadStage.setBigBaScorched(true);
          this.traveler.setExhaustedNoodleMode(true);
          this.enqueueDialogueLines(event);
        } else if (event.effect === 'zone1_outro_cutscene') {
          this.pendingZone1OutroCutscene = true;
          this.enqueueDialogueLines(event);
        } else if (event.id === 'sxd_t5_2_mask_on') {
          if (!this.isSingleBeatReplay) {
            // Seamlessly chain Sacred Tree visions (T5.3 -> T5.4) and Awakening (T5.5 -> Outro)
            // right on the spot so Juni doesn't walk wildly in front of the Sacred Tree.
            this.pendingChainedStoryIds = [
              'sxd_t5_3_legend_vision',
              'sxd_t5_4_bloodline',
              'sxd_t5_5_awakening',
            ];
          }
          this.enqueueDialogueLines(event);
        } else if (event.effect === 'head_toss_stinger') {
          const lang = this.storyDirector.getLanguage();
          this.storyActionLayer.setTreeLit(
            true,
            this.director.getActiveMap().manifest.id,
            'chapters/act1/shenshu.jpeg',
            0.25
          );
          this.traveler.setVisualVariant('twig');
          this.traveler.setBackView(false);
          this.traveler.setGoggleVisible(true);
          this.storyActionLayer.showStingerBanner(
            lang === 'en' ? '✦ ACT I · POST-CREDITS STINGER' : '✦ 第一章 · 幕后小剧场',
            22
          );
          this.enqueueDialogueLines(event);
        } else if (event.lines && event.lines.length > 0) {
          this.enqueueDialogueLines(event);
        } else {
          this.traveler.showStoryBubble(localizedBubble, event.durationSec);
        }
      },
      onSkillUnlocked: () => {
        if (
          this.thermometerHud.setHeadTossState(
            this.storyDirector.hasSkill('head_toss'),
            this.storyDirector.isHeadTossReady()
          )
        ) {
          this.syncHitRegions(true);
        }
        this.emitTelemetry(true);
      },
      onTriggerFinaleCG: (caption, durationSec) => {
        const story = this.storyDirector.getStory();
        if (!story?.finaleCG) return;
        this.cancelAllOverlayStages();
        this.propulsion.clearCruiseHold();
        this.roadStage.onExit();
        this.weatherEnv.setOutdoorVisible(false);
        this.traveler.container.visible = false;
        this.director.setStageMode('siguniang_cg');
        this.siguniangCGStage.startCG(
          this.director.getActiveMap().manifest.id,
          story.finaleCG,
          caption,
          durationSec,
          false,
          () => {
            this.traveler.container.visible = true;
            this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
            this.weatherEnv.setOutdoorVisible(true);
            this.roadStage.onEnter();
            this.director.setStageMode('road');
          },
          this.storyDirector.getLanguage()
        );
      },
      onTriggerEasterEgg: (_title, caption, durationSec) => {
        const story = this.storyDirector.getStory();
        if (!story?.easterEgg.cg) return;
        this.cancelAllOverlayStages();
        this.propulsion.clearCruiseHold();
        this.roadStage.onExit();
        this.weatherEnv.setOutdoorVisible(false);
        this.traveler.container.visible = false;
        this.director.setStageMode('siguniang_cg');
        this.siguniangCGStage.startCG(
          this.director.getActiveMap().manifest.id,
          story.easterEgg.cg,
          caption,
          durationSec,
          true,
          () => {
            this.traveler.container.visible = true;
            this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
            this.weatherEnv.setOutdoorVisible(true);
            this.roadStage.onEnter();
            this.director.setStageMode('road');
          },
          this.storyDirector.getLanguage()
        );
      },
    });

    this.director = new JourneyDirector(
      balanceConfig,
      this.registry,
      this.propulsion,
      this.recorder,
      {
        onEnterLandmark: (landmark, replaySpeed) => {
          this.propulsion.clearCruiseHold();
          this.dismissTravelerBubble();
          this.roadStage.onExit();
          this.weatherEnv.setOutdoorVisible(false);
          this.interiorStage.startPerformance(
            landmark,
            this.traveler,
            replaySpeed,
            () => {
              this.director.completeLandmarkInterior();
            },
            this.director.getActiveMap().manifest.id
          );
        },
        onExitLandmark: () => {
          this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
          this.traveler.setFacing(1);
          this.weatherEnv.setOutdoorVisible(true);
          this.roadStage.onEnter();
        },
        onEnterAirport: (fromMap, toMap) => {
          this.propulsion.clearCruiseHold();
          this.dismissTravelerBubble();
          this.roadStage.onExit();
          this.weatherEnv.setOutdoorVisible(false);
          this.traveler.container.visible = false;
          this.airportStage.startFlight(
            fromMap,
            toMap,
            () => {
              this.director.completeAirportCutscene();
            },
            this.storyDirector.getLanguage()
          );
        },
        onArriveNewCity: (newMap) => {
          this.roadStage.loadMap(newMap);
          this.traveler.container.visible = true;
          this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
          this.traveler.setFacing(1);
          this.weatherEnv.setOutdoorVisible(true);
          this.roadStage.onEnter();
          void TauriBridge.setWeatherLocation(
            newMap.manifest.location.latitude,
            newMap.manifest.location.longitude,
            newMap.manifest.name.split('·')[0].trim()
          );
        },
        onCityLooped: () => {
          // Seamless wrap to 0 TU
        },
      }
    );

    // Layer order: Stages -> ActionBackdrop -> Traveler -> Weather Particles -> Overlays -> Thermometer HUD
    this.app.stage.addChild(this.roadStage.container);
    this.app.stage.addChild(this.storyActionLayer.backdropContainer);
    this.app.stage.addChild(this.interiorStage.container);
    this.app.stage.addChild(this.airportStage.container);
    this.app.stage.addChild(this.prologueStage.container);
    this.app.stage.addChild(this.traveler.container);
    this.app.stage.addChild(this.roadStage.frontNpcLayer);
    this.app.stage.addChild(this.weatherEnv.container);
    this.app.stage.addChild(this.storyActionLayer.overlayContainer);
    this.app.stage.addChild(this.comicPopupLayer);
    this.app.stage.addChild(this.overworldStage.container);
    this.app.stage.addChild(this.siguniangCGStage.container);
    this.app.stage.addChild(this.prologueStage.cinematicLayer);
    this.app.stage.addChild(this.thermometerHud.container);

    this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
    this.roadStage.onEnter();

    const initialAct = this.storyDirector.getCurrentAct();
    this.applyChapterActConfig(initialAct);

    try {
      this.act1Completed = localStorage.getItem(ACT1_COMPLETED_KEY) === '1';
    } catch {
      this.act1Completed = false;
    }
    const initActNum = this.storyDirector.getCurrentAct()?.act ?? 1;
    const initTU = this.director.getCurrentTU();
    this.thermometerHud.setMiniFireballState(
      initActNum >= 2 || initTU >= 600 || this.storyDirector.hasSkill('mini_fireball'),
      this.storyDirector.isMiniFireballReadyToday()
    );
    this.thermometerHud.setHeadTossState(
      this.storyDirector.hasSkill('head_toss'),
      this.storyDirector.isHeadTossReady()
    );

    this.handleResize();
    this.applyFullscreenMode(true);
    let onboardingDone = true;
    try {
      onboardingDone = localStorage.getItem(ONBOARDING_SEEN_KEY) === '1';
    } catch {
      onboardingDone = true;
    }
    if (onboardingDone) {
      this.storyDirector.maybeTriggerInitialPrologue();
    }
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pointermove', this.handleWindowPointerMove);
    window.addEventListener('pointerup', this.handleWindowPointerUp);
    window.addEventListener('pointercancel', this.handleWindowPointerUp);
    window.addEventListener('blur', this.handleWindowPointerUp);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerdown', this.handlePointerDown);

    await this.bindBridgeEvents();
    if (this.destroyed) {
      this.cleanupAfterInit();
      return;
    }

    // Start PixiJS ticker loop
    this.app.ticker.maxFPS = balanceConfig.performance.activeFps;
    this.app.ticker.add(this.tick);

    // Sync initial weather & telemetry
    const stepStatus = await TauriBridge.getStepStatus();
    if (this.destroyed) {
      this.cleanupAfterInit();
      return;
    }
    this.stepSyncEnabled = stepStatus.enabled;
    const weather = await TauriBridge.fetchWeatherNow();
    if (this.destroyed) {
      this.cleanupAfterInit();
      return;
    }
    if (weather) {
      this.applyWeather(weather);
    }
    this.monitors = await TauriBridge.getMonitors();
    const primary = this.monitors.find((m) => m.isPrimary);
    if (primary) {
      this.activeMonitorIndex = primary.index;
    }
    this.storyHistory = await TauriBridge.loadStoryHistory();
    this.emitTelemetry(true);
  }

  private async bindBridgeEvents(): Promise<void> {
    this.unlisteners.push(
      await TauriBridge.onTypingDelta((payload) => {
        // Dismiss interactive bubble automatically when user resumes typing
        if (this.bubbleVisible) {
          this.dismissTravelerBubble();
        }
        this.travelerRestingByUser = false;
        this.propulsion.ingestTypingChars(payload.deltaChars);
      })
    );

    this.unlisteners.push(
      await TauriBridge.onStepDelta((payload) => {
        const res = this.propulsion.ingestSteps(payload.deltaSteps);
        if (res.addedTU > 0) {
          this.recorder.recordStepSync(
            this.director.getActiveMap().manifest.id,
            this.director.getCurrentTU(),
            res.addedTU
          );
        }
      })
    );

    this.unlisteners.push(
      await TauriBridge.onWeatherUpdate((snapshot) => {
        this.applyWeather(snapshot);
      })
    );

    this.unlisteners.push(
      await TauriBridge.onEntitlementsUpdated((unlockedPacks) => {
        this.registry.setUnlockedPacks(unlockedPacks);
        this.emitTelemetry(true);
      })
    );

    this.unlisteners.push(
      await TauriBridge.onPopoverCommand((cmd) => {
        this.handlePopoverCommand(cmd);
      })
    );

    this.unlisteners.push(
      await TauriBridge.onMonitorChanged((monitor) => {
        this.activeMonitorIndex = monitor.index;
        void TauriBridge.getMonitors().then((list) => {
          this.monitors = list;
          this.handleResize();
          this.emitTelemetry(true);
        });
      })
    );
  }

  public handlePopoverCommand(cmd: PopoverCommand): void {
    switch (cmd.type) {
      case 'start_replay':
        this.dismissTravelerBubble();
        this.director.startDailyReplay();
        break;
      case 'stop_replay':
        this.director.stopDailyReplay();
        break;
      case 'switch_map':
        this.director.requestSwitchCity(cmd.mapId);
        break;
      case 'switch_mount': {
        if (this.registry.isUnlocked(cmd.mountId)) {
          const mount = this.registry.getMount(cmd.mountId);
          if (mount) {
            this.traveler.setMountPack(mount);
          }
        }
        break;
      }
      case 'set_pace':
        this.propulsion.setPacePreset(cmd.pace);
        break;
      case 'inject_steps':
        void TauriBridge.injectDebugSteps(cmd.deltaSteps);
        break;
      case 'simulate_typing':
        void TauriBridge.emitSimulatedTyping(cmd.deltaChars);
        break;
      case 'toggle_step_sync':
        this.stepSyncEnabled = cmd.enabled;
        void TauriBridge.setStepSyncEnabled(cmd.enabled);
        break;
      case 'sync_steps_now':
        void TauriBridge.syncStepsNow();
        break;
      case 'refresh_weather':
        void TauriBridge.fetchWeatherNow();
        break;
      case 'set_weather_debug':
        this.applyDebugWeather(cmd.condition);
        break;
      case 'set_time_preview':
        this.weatherEnv.setTimePreview(cmd.time);
        this.thermometerHud.updateWeather(
          this.weatherEnv.getSnapshot(),
          this.weatherEnv.getWeatherAdvice(this.storyDirector.getLanguage())
        );
        break;
      case 'story_reset_prologue':
        this.autoWalkAct1 = false;
        this.startOpeningPrologue();
        break;
      case 'story_set_auto_walk_speed':
        this.autoWalkSpeed = cmd.speed === 3 ? 3 : 1;
        break;
      case 'story_toggle_auto_walk': {
        if (!cmd.enabled) {
          this.autoWalkAct1 = false;
          this.propulsion.clearPendingBuffer();
          break;
        }
        if (cmd.fromStart) {
          this.startOpeningPrologue();
          this.autoWalkAct1 = true;
          break;
        }
        const curAct = this.storyDirector.getCurrentAct()?.act ?? 1;
        const curMode = this.director.getStageMode();
        const curTU = this.director.getCurrentTU();
        if (
          curAct !== 1 ||
          curTU >= 14950 ||
          (curMode !== 'road' && curMode !== 'prologue')
        ) {
          this.cancelAllOverlayStages();
          this.propulsion.clearPendingBuffer();
          this.director.setStageMode('road');
          this.weatherEnv.setOutdoorVisible(true);
          this.roadStage.onEnter();
          this.traveler.container.visible = true;
          this.travelerRoadOffsetY = 0;
          this.traveler.setRoadDepthScale(1.0);
          this.traveler.setHoverMode(false);
          this.traveler.setExhaustedNoodleMode(false);
          this.traveler.setGoggleVisible(false);
          this.traveler.setFacing(1);
          this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
          this.visualCruiseOffsetTU = 0;
          this.director.setCurrentTU(0);
          this.storyDirector.jumpToTU(0);
          this.syncAct1VisualStateForTU(1, 0);
        }
        this.travelerRestingByUser = false;
        this.autoWalkAct1 = true;
        break;
      }
      case 'story_jump_act': {
        if (cmd.actNumber !== 1) {
          this.autoWalkAct1 = false;
        }
        this.cancelAllOverlayStages();
        this.director.setStageMode('road');
        this.weatherEnv.setOutdoorVisible(true);
        this.roadStage.onEnter();
        this.traveler.container.visible = true;
        this.travelerRoadOffsetY = 0;
        this.traveler.setRoadDepthScale(1.0);
        this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
        this.visualCruiseOffsetTU = 0;
        const prevActNumber = this.storyDirector.getCurrentAct()?.act ?? 1;
        const jumped = this.storyDirector.jumpToAct(
          cmd.actNumber,
          prevActNumber !== cmd.actNumber
        );
        if (jumped) {
          this.director.setCurrentTU(jumped.startTU);
          this.syncAct1VisualStateForTU(jumped.act, jumped.startTU);
          if (jumped.act === 1) {
            this.traveler.setHoverMode(false);
            this.traveler.setGoggleVisible(false);
          }
          if (this.director.getStageMode() === 'road') {
            this.roadStage.onEnter();
          }
        }
        break;
      }
      case 'story_jump_tu': {
        if (cmd.tu === 0) {
          this.startOpeningPrologue();
          break;
        }
        this.cancelAllOverlayStages();
        this.director.setStageMode('road');
        this.weatherEnv.setOutdoorVisible(true);
        this.roadStage.onEnter();
        this.traveler.container.visible = true;
        this.travelerRoadOffsetY = 0;
        this.traveler.setRoadDepthScale(1.0);
        this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
        this.visualCruiseOffsetTU = 0;
        this.director.setCurrentTU(cmd.tu);
        const jumpedAct = this.storyDirector.jumpToTU(cmd.tu);
        this.syncAct1VisualStateForTU(jumpedAct?.act ?? 1, cmd.tu);
        break;
      }
      case 'story_replay_beat': {
        if (cmd.eventId === 'act1_prologue_intro') {
          this.startOpeningPrologue();
          break;
        }
        this.cancelAllOverlayStages();
        this.director.setStageMode('road');
        this.weatherEnv.setOutdoorVisible(true);
        this.roadStage.onEnter();
        this.traveler.container.visible = true;
        this.travelerRoadOffsetY = 0;
        this.traveler.setRoadDepthScale(1.0);
        this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
        this.visualCruiseOffsetTU = 0;
        const previewEv = this.storyDirector.getEventById(cmd.eventId);
        if (previewEv) {
          const targetTu = Math.max(0, previewEv.triggerTU - 20);
          this.director.setCurrentTU(targetTu);
          this.syncAct1VisualStateForTU(previewEv.act, targetTu);
        }
        this.isSingleBeatReplay = true;
        try {
          this.storyDirector.replayEventById(cmd.eventId);
        } finally {
          this.isSingleBeatReplay = false;
        }
        break;
      }
      case 'story_trigger_head_drop_egg': {
        this.cancelAllOverlayStages();
        this.director.setStageMode('road');
        this.weatherEnv.setOutdoorVisible(true);
        this.roadStage.onEnter();
        this.traveler.container.visible = true;
        this.travelerRoadOffsetY = 0;
        this.traveler.setRoadDepthScale(1.0);
        this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
        this.visualCruiseOffsetTU = 0;
        this.director.setCurrentTU(2550);
        this.storyDirector.jumpToTU(2550);
        this.syncAct1VisualStateForTU(1, 2550);
        this.storyDirector.replayEventById('sxd_t1_3_clunk');
        break;
      }
      case 'cast_mini_fireball': {
        const lang = this.storyDirector.getLanguage();
        if (this.director.getStageMode() !== 'road') break;
        if (!this.storyDirector.consumeMiniFireballToday()) {
          this.traveler.showStoryBubble(
            lang === 'en'
              ? 'Mini Fireball recharging (ready in 2s)~'
              : '迷你火球术冷却中（2秒后可再次发射）～',
            1.8
          );
          break;
        }
        this.thermometerHud.setMiniFireballReady(false);
        const scaleMult = this.immersiveFullscreen ? 1.48 : 1.0;
        this.traveler.castMiniFireball(
          () => {
            this.showComicPopup(
              'THOOM!',
              this.traveler.container.x + 225 * scaleMult,
              this.groundY - 120 * scaleMult,
              0xff9e4a
            );
            this.triggerScreenShake(7, 0.4);
            if (this.storyDirector.isGoggleUnlocked()) {
              this.traveler.setGoggleExpression(1, 2.2);
            }
          },
          false
        );
        break;
      }
      case 'cast_head_toss': {
        const lang = this.storyDirector.getLanguage();
        if (this.director.getStageMode() !== 'road') break;
        if (!this.storyDirector.hasSkill('head_toss')) break;
        if (!this.storyDirector.consumeHeadToss()) {
          this.traveler.showStoryBubble(
            lang === 'en'
              ? 'Goggle is still chasing his head (ready in 3s)~'
              : '瞪眼还在捡脑袋中（3秒后可再次释放）～',
            1.8
          );
          break;
        }
        this.thermometerHud.setHeadTossState(true, false);
        // Ensure Goggle is visible so the toss animation plays smoothly
        this.storyDirector.unlockGoggle();
        this.traveler.setGoggleVisible(true);
        const scaleMult = this.immersiveFullscreen ? 1.48 : 1.0;
        this.showComicPopup(
          'POP!',
          this.traveler.container.x + 12 * scaleMult,
          this.groundY - 165 * scaleMult,
          0xffd86b
        );
        this.traveler.setHeadTossPhase(
          'throw',
          () => {
            this.showComicPopup(
              lang === 'en' ? 'YEET!' : '咻——！',
              this.traveler.container.x + 190 * scaleMult,
              this.groundY - 210 * scaleMult,
              0x92f0d5
            );
            this.triggerScreenShake(6, 0.35);
          },
          true
        );
        break;
      }
      case 'open_roadmap_postcard':
        void TauriBridge.hideTrayPopover();
        this.callbacks.onRoadmapPostcardChange?.(true, this.act1Completed);
        break;
      case 'start_initial_prologue':
        this.storyDirector.maybeTriggerInitialPrologue();
        break;
      case 'story_trigger_spicy_fly':
        this.storyDirector.triggerSpicyFlyManual();
        break;
      case 'story_preview_easter_egg':
        this.storyDirector.triggerEasterEggManual();
        break;
      case 'story_set_language':
        this.storyDirector.setLanguage(cmd.lang);
        this.roadStage.setLanguage(cmd.lang);
        this.thermometerHud.updateWeather(
          this.weatherEnv.getSnapshot(),
          this.weatherEnv.getWeatherAdvice(cmd.lang)
        );
        if (this.activeIdleActionIdx !== null) {
          this.traveler.setIdleActionIndex(
            this.activeIdleActionIdx,
            IDLE_THEATER_CAPTIONS[this.activeIdleActionIdx]?.[cmd.lang]
          );
        }
        this.emitBubbleState();
        break;
      case 'refresh_entitlements':
        this.registry.setUnlockedPacks(cmd.unlockedPacks);
        break;
      case 'toggle_thermometer_visible':
        this.thermometerHud.setVisible(cmd.visible);
        this.syncHitRegions(true);
        break;
      case 'toggle_thermometer_locked':
        this.thermometerHud.setLocked(cmd.locked);
        break;
      case 'reset_thermometer_position':
        this.thermometerHud.resetPosition();
        this.syncHitRegions(true);
        break;
      case 'move_to_monitor':
        void TauriBridge.moveToMonitor(cmd.index).then((moved) => {
          if (moved) {
            this.activeMonitorIndex = moved.index;
            this.handleResize();
            this.emitTelemetry(true);
          }
        });
        break;
      case 'cycle_monitor': {
        void TauriBridge.getMonitors().then((list) => {
          this.monitors = list;
          if (list.length > 1) {
            const nextIndex = (this.activeMonitorIndex + 1) % list.length;
            void TauriBridge.moveToMonitor(nextIndex).then((moved) => {
              if (moved) {
                this.activeMonitorIndex = moved.index;
                this.handleResize();
                this.emitTelemetry(true);
              }
            });
          }
        });
        break;
      }
      case 'toggle_immersive_fullscreen':
        this.applyFullscreenMode(cmd.enabled);
        break;
    }
    this.emitTelemetry(true);
  }

  public toggleRestInteraction(): void {
    if (
      this.dialogueHoldTimerSec > 0 ||
      this.dialogueQueue.length > 0 ||
      this.roadStage.isHeadDropEggActive()
    ) {
      return;
    }
    this.travelerRestingByUser = !this.travelerRestingByUser;
    this.traveler.setPose(this.travelerRestingByUser ? 'rest' : 'idle');
    this.emitBubbleState();
  }

  private resetAndSuppressIdleTheater(): void {
    this.travelerRestingByUser = false;
    this.idleQuietSec = 0;
    this.idleActionTimerSec = 0;
    this.nextIdleActionAtSec = 20.0;
    this.activeIdleActionIdx = null;
    this.traveler.clearIdleActionOnly();
  }

  public dismissTravelerBubble(): void {
    if (!this.bubbleVisible) return;
    this.bubbleVisible = false;
    this.emitBubbleState();
    this.syncHitRegions(true);
  }

  private cancelAllOverlayStages(): void {
    this.callbacks.onCutsceneVideoChange?.(null);
    this.prologueStage.cancel();
    this.overworldStage.cancel();
    this.siguniangCGStage.cancel();
    this.interiorStage.cancel();
    this.airportStage.cancel();
    this.storyActionLayer.reset();
    this.roadStage.cancelHeadDropEgg();
    this.clearDialogueQueue();
    this.dismissTravelerBubble();
    this.resetAndSuppressIdleTheater();
  }

  private startOpeningPrologue(): void {
    this.cancelAllOverlayStages();
    if (this.director.getIsReplaying()) {
      this.director.stopDailyReplay();
    }
    this.propulsion.clearPendingBuffer();
    this.travelerRoadOffsetY = 0;
    this.traveler.setRoadDepthScale(1.0);
    this.traveler.setHoverMode(false);
    this.traveler.setExhaustedNoodleMode(false);
    this.traveler.setGoggleVisible(false);
    this.traveler.setFacing(1);
    this.traveler.setSkillVisuals(false, false);
    this.traveler.setBroomGagFrame(null);
    this.traveler.setBackView(false);
    this.traveler.setHeadTossPhase('reset');
    this.visualCruiseOffsetTU = 0;
    this.director.setCurrentTU(0);
    this.storyDirector.loadStoryForMap(this.director.getActiveMap().manifest.id);
    this.storyDirector.resetPrologue();
    this.thermometerHud.setMiniFireballReady(this.storyDirector.isMiniFireballReadyToday());
  }

  private applyFullscreenMode(enabled: boolean): void {
    this.immersiveFullscreen = enabled;
    void TauriBridge.setImmersiveFullscreen(enabled);
    this.groundY = this.roadStage.setFullscreenMode(enabled);
    this.traveler.setVisualScaleMultiplier(enabled ? 1.48 : 1.0);
    this.traveler.setViewportBounds(this.logicalWidth, this.logicalHeight);
    this.prologueStage.updateLogicalSize(this.logicalWidth, this.logicalHeight, this.groundY);
    if (
      this.director.getStageMode() !== 'prologue' ||
      this.prologueStage.isInRiverbankPhase()
    ) {
      this.traveler.setPosition(
        this.getEffectiveTravelerScreenX(),
        Math.round(this.groundY + this.travelerRoadOffsetY)
      );
    }
    this.syncHitRegions(true);
    this.emitBubbleState();
    this.emitTelemetry(true);
  }

  private applyWeather(snapshot: WeatherSnapshot): void {
    this.weatherEnv.applyWeather(snapshot);
    this.thermometerHud.updateWeather(
      snapshot,
      this.weatherEnv.getWeatherAdvice(this.storyDirector.getLanguage())
    );
  }

  private applyDebugWeather(condition: WeatherCondition): void {
    const tempByCondition: Record<WeatherCondition, number> = {
      clear: 23,
      cloudy: 19,
      rain: 16,
      snow: -2,
      fog: 13,
      windy: 17,
    };
    const windByCondition: Record<WeatherCondition, number> = {
      clear: 6,
      cloudy: 10,
      rain: 18,
      snow: 12,
      fog: 4,
      windy: 34,
    };
    this.applyWeather({
      temperatureC: tempByCondition[condition],
      windSpeedKmh: windByCondition[condition],
      weatherCode: 0,
      condition,
      cityName: this.director.getActiveMap().manifest.name.split('·')[0].trim(),
      updatedAtMs: Date.now(),
      isFallback: false,
    });
  }

  private readonly handleResize = (): void => {
    if (!this.canvasEl) return;
    const vw = Math.max(640, window.innerWidth);
    const vh = Math.max(360, window.innerHeight);

    this.displayScale = vh / this.logicalHeight;
    const nextLogicalWidth = Math.max(960, Math.round(vw / this.displayScale));
    if (nextLogicalWidth !== this.logicalWidth) {
      this.logicalWidth = nextLogicalWidth;
      this.app.renderer.resize(this.logicalWidth, this.logicalHeight);
      this.thermometerHud.updateLogicalSize(this.logicalWidth, this.logicalHeight);
    }

    this.groundY = this.roadStage.updateLogicalSize(this.logicalWidth, this.logicalHeight);
    this.storyActionLayer.updateLogicalSize(
      this.logicalWidth,
      this.logicalHeight,
      this.immersiveFullscreen
    );
    this.traveler.setViewportBounds(this.logicalWidth, this.logicalHeight);
    this.prologueStage.updateLogicalSize(this.logicalWidth, this.logicalHeight, this.groundY);
    if (
      this.director.getStageMode() !== 'prologue' ||
      this.prologueStage.isInRiverbankPhase()
    ) {
      this.traveler.setPosition(
        this.getEffectiveTravelerScreenX(),
        Math.round(this.groundY + this.travelerRoadOffsetY)
      );
    }

    this.displayOffsetX = 0;
    this.displayOffsetY = 0;

    this.canvasEl.style.width = `${vw}px`;
    this.canvasEl.style.height = `${vh}px`;
    this.canvasEl.style.left = '0px';
    this.canvasEl.style.top = '0px';

    this.syncHitRegions(true);
  };

  private screenToLogical(clientX: number, clientY: number): { x: number; y: number } {
    return {
      x: (clientX - this.displayOffsetX) / this.displayScale,
      y: (clientY - this.displayOffsetY) / this.displayScale,
    };
  }

  private logicalRectToScreen(rect: HitRect): HitRect {
    return {
      x: this.displayOffsetX + rect.x * this.displayScale,
      y: this.displayOffsetY + rect.y * this.displayScale,
      width: rect.width * this.displayScale,
      height: rect.height * this.displayScale,
    };
  }

  private pointInRect(x: number, y: number, r: HitRect): boolean {
    return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
  }

  private readonly handlePointerMove = (evt: PointerEvent): void => {
    if (this.isDraggingThermometer) return;
    const pt = this.screenToLogical(evt.clientX, evt.clientY);
    const thermoBox = this.thermometerHud.getLogicalHitbox();
    const overThermo = thermoBox !== null && this.pointInRect(pt.x, pt.y, thermoBox);
    this.thermometerHud.setHovered(overThermo);

    if (this.canvasEl) {
      if (
        this.thermometerHud.hitTestFireball(pt.x, pt.y) ||
        this.thermometerHud.hitTestHeadToss(pt.x, pt.y)
      ) {
        this.canvasEl.style.cursor = 'pointer';
      } else if (overThermo && !this.thermometerHud.isLocked()) {
        this.canvasEl.style.cursor = 'grab';
      } else if (
        this.director.getStageMode() === 'road' &&
        this.pointInRect(pt.x, pt.y, this.traveler.getLogicalHitbox())
      ) {
        this.canvasEl.style.cursor = 'pointer';
      } else {
        this.canvasEl.style.cursor = 'default';
      }
    }
  };

  private readonly handlePointerDown = (evt: PointerEvent): void => {
    const pt = this.screenToLogical(evt.clientX, evt.clientY);
    if (this.thermometerHud.hitTestFireball(pt.x, pt.y)) {
      this.handlePopoverCommand({ type: 'cast_mini_fireball' });
      return;
    }
    if (this.thermometerHud.hitTestHeadToss(pt.x, pt.y)) {
      this.handlePopoverCommand({ type: 'cast_head_toss' });
      return;
    }
    const thermoBox = this.thermometerHud.getLogicalHitbox();

    if (
      thermoBox !== null &&
      !this.thermometerHud.isLocked() &&
      this.pointInRect(pt.x, pt.y, thermoBox)
    ) {
      const pos = this.thermometerHud.getPosition();
      this.isDraggingThermometer = true;
      this.dragOffsetX = pt.x - pos.x;
      this.dragOffsetY = pt.y - pos.y;
      this.thermometerHud.setHovered(false);
      if (this.canvasEl) {
        this.canvasEl.style.cursor = 'grabbing';
      }
      void TauriBridge.setPointerDragActive(true);
      return;
    }

    if (
      this.director.getStageMode() === 'road' &&
      this.pointInRect(pt.x, pt.y, this.traveler.getLogicalHitbox())
    ) {
      this.bubbleVisible = !this.bubbleVisible;
      this.emitBubbleState();
      this.syncHitRegions(true);
    }
  };

  private readonly handleWindowPointerMove = (evt: PointerEvent): void => {
    if (!this.isDraggingThermometer) return;
    const pt = this.screenToLogical(evt.clientX, evt.clientY);
    this.thermometerHud.setPosition(pt.x - this.dragOffsetX, pt.y - this.dragOffsetY, false);
    this.syncHitRegions(false);
  };

  private readonly handleWindowPointerUp = (): void => {
    if (!this.isDraggingThermometer) return;
    this.isDraggingThermometer = false;
    const pos = this.thermometerHud.getPosition();
    this.thermometerHud.setPosition(pos.x, pos.y, true);
    if (this.canvasEl) {
      this.canvasEl.style.cursor = 'default';
    }
    this.syncHitRegions(true);
    void TauriBridge.setPointerDragActive(false);
  };

  private emitBubbleState(): void {
    const box = this.traveler.getLogicalHitbox();
    const screenBox = this.logicalRectToScreen(box);
    const nextLm = this.director.getNextUpcomingLandmark();
    const map = this.director.getActiveMap();
    const lang = this.storyDirector.getLanguage();
    const isEn = lang === 'en';

    const nextLmName = nextLm ? this.localizeLandmarkName(nextLm.name, lang) : '';
    const mapName = this.localizeMapName(map.manifest.id, map.manifest.name, lang);
    const subtitle = nextLm
      ? isEn
        ? `${Math.max(0, Math.round(nextLm.triggerTU - this.director.getCurrentTU()))} TU to ${nextLmName}`
        : `距「${nextLm.name}」还差 ${Math.max(0, Math.round(nextLm.triggerTU - this.director.getCurrentTU()))} TU`
      : isEn
        ? `Strolling casually in ${mapName}`
        : `当前在 ${map.manifest.name} · 轻松漫步中`;

    this.callbacks.onBubbleChange({
      visible: this.bubbleVisible,
      screenX: screenBox.x + screenBox.width / 2,
      screenY: screenBox.y - 8,
      title: this.travelerRestingByUser
        ? isEn
          ? 'Taking a roadside break~'
          : '正在路边小憩～'
        : mapName,
      subtitle,
      actionLabel: this.travelerRestingByUser
        ? isEn
          ? 'Stand up & set off'
          : '起身准备出发'
        : isEn
          ? 'Take a short break'
          : '路边歇一会儿',
      isResting: this.travelerRestingByUser,
      language: lang,
    });
  }

  private syncHitRegions(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastHitSyncMs < 120) return;
    this.lastHitSyncMs = now;

    const travelerRect =
      this.director.getStageMode() === 'road'
        ? this.logicalRectToScreen(this.traveler.getLogicalHitbox())
        : null;
    const thermoLogical = this.thermometerHud.getLogicalHitbox();
    const thermoRect = thermoLogical ? this.logicalRectToScreen(thermoLogical) : null;

    let bubbleRect: HitRect | null = null;
    if (this.bubbleVisible && travelerRect) {
      bubbleRect = {
        x: travelerRect.x - 90,
        y: travelerRect.y - 96,
        width: 220,
        height: 92,
      };
    }

    void TauriBridge.updateHitRegions({
      traveler: travelerRect,
      thermometer: thermoRect,
      bubble: bubbleRect,
    });
  }

  private readonly tick = (): void => {
    if (this.destroyed) return;
    const dtSec = Math.min(0.1, this.app.ticker.deltaMS / 1000);
    const mode = this.director.getStageMode();

    let movedThisFrame = false;

    const qaSpeedMult = this.autoWalkAct1 && this.autoWalkSpeed === 3 ? 3.0 : 1.0;
    const qaCutsceneDt =
      this.autoWalkAct1 && this.autoWalkSpeed === 3 ? dtSec * 2.5 : dtSec;

    if (mode === 'road') {
      // Advance zero-click sequential auto-dialogue queue (accelerated when 3x QA mode is active)
      const dialogueDt =
        this.autoWalkAct1 && this.autoWalkSpeed === 3 ? dtSec * 2.6 : dtSec;
      if (this.dialogueHoldTimerSec > 0) {
        this.dialogueHoldTimerSec -= dialogueDt;
        if (this.dialogueHoldTimerSec <= 0) {
          this.playNextDialogueLine();
        }
      } else if (this.dialogueQueue.length > 0) {
        this.playNextDialogueLine();
      }
      const isHeadDropActive = this.roadStage.isHeadDropEggActive();
      const isActionSeqActive = this.storyActionLayer.isFrameSequenceActive();
      const isAnyDialogueActive = this.dialogueHoldTimerSec > 0 || this.dialogueQueue.length > 0;
      const isDialogueBlockingMovement =
        isHeadDropActive ||
        isActionSeqActive ||
        (this.dialogueHoldTimerSec > 0 && this.activeDialogueBlocksMovement) ||
        this.dialogueQueue.some((item) => item.blocking);
      const isStoryBeatBusy =
        isHeadDropActive ||
        isActionSeqActive ||
        isAnyDialogueActive ||
        this.traveler.isStoryBeatVisualActive();

      const speedMultiplier =
        this.traveler.mount.getSpeedBonus() *
        (this.traveler.isExhaustedNoodleMode() ? 0.5 : 1.0) *
        qaSpeedMult;
      const speedComp = this.roadStage.getCameraSpeedCompensation(this.director.getCurrentTU());

      // Auto-Walk Act 1 QA mode: smoothly top up buffer while in Act 1 and not paused for an interactive beat
      if (this.autoWalkAct1) {
        const activeActNum = this.storyDirector.getCurrentAct()?.act ?? 1;
        if (activeActNum !== 1 || this.director.getCurrentTU() >= 15000) {
          this.autoWalkAct1 = false;
          this.emitTelemetry(true);
        } else if (
          !isDialogueBlockingMovement &&
          !this.director.getIsReplaying() &&
          this.propulsion.getPendingTU() < 14 * qaSpeedMult
        ) {
          this.propulsion.injectAutoWalkTU(18 * qaSpeedMult);
        }
      }

      const deltaTU = isDialogueBlockingMovement
        ? 0
        : this.director.updateRoad(dtSec, speedMultiplier, speedComp);
      // In public Chapter I release, keep free-roam cleanly inside Sanxingdui (<= 14990 TU)
      if (
        RELEASE_CONFIG.act1PublicRelease &&
        (this.storyDirector.getCurrentAct()?.act ?? 1) === 1 &&
        this.director.getCurrentTU() > 14990
      ) {
        this.director.setCurrentTU(14990);
      }
      if (this.visualCruiseOffsetTU > 0) {
        this.visualCruiseOffsetTU = Math.max(0, this.visualCruiseOffsetTU - Math.max(deltaTU, 8 * dtSec));
      }

      const scaleMult = this.immersiveFullscreen ? 1.48 : 1.0;
      const maxStepUpY = Math.round(24 * scaleMult);
      const shouldStepUpToRoadsideNpc =
        isDialogueBlockingMovement &&
        this.activeDialogueEventId !== null &&
        ROADSIDE_NPC_DIALOGUE_IDS.has(this.activeDialogueEventId);
      const targetOffsetY = shouldStepUpToRoadsideNpc ? -maxStepUpY : 0;
      const offsetDiff = targetOffsetY - this.travelerRoadOffsetY;
      const maxOffsetStep = 34 * scaleMult * dtSec;
      const isSteppingY = Math.abs(offsetDiff) > 0.8;
      if (Math.abs(offsetDiff) <= maxOffsetStep) {
        this.travelerRoadOffsetY = targetOffsetY;
      } else {
        this.travelerRoadOffsetY += Math.sign(offsetDiff) * maxOffsetStep;
      }
      const depthFrac = Math.min(
        1,
        Math.max(0, -this.travelerRoadOffsetY / Math.max(1, maxStepUpY))
      );
      this.traveler.setRoadDepthScale(1.0 - depthFrac * 0.07);
      const actForGround = this.storyDirector.getCurrentAct()?.act ?? 1;
      const shenshuDropY = this.getGroundDropOffsetForTU(actForGround, this.director.getCurrentTU());
      this.traveler.setPosition(
        this.getEffectiveTravelerScreenX(),
        Math.round(this.groundY + shenshuDropY + this.travelerRoadOffsetY)
      );

      const cruising =
        !isDialogueBlockingMovement &&
        (deltaTU > 0.0002 || this.director.getIsReplaying());
      movedThisFrame = deltaTU > 0.0005 || cruising || isStoryBeatBusy || isSteppingY;

      const baseRefTU = Math.max(1, balanceConfig.propulsion.maxWalkSpeedTU) * Math.max(0.25, speedComp);
      const walkSpeedScale =
        cruising && dtSec > 0.0001
          ? Math.min(1.5, Math.max(0.45, deltaTU / (baseRefTU * dtSec)))
          : isSteppingY
            ? 0.62
            : 0;
      this.traveler.setWalkSpeedScale(walkSpeedScale);

      if (cruising) {
        this.travelerRestingByUser = false;
        this.idleQuietSec = 0;
        this.idleActionTimerSec = 0;
        this.nextIdleActionAtSec = 20.0;
        if (this.activeIdleActionIdx !== null) {
          this.activeIdleActionIdx = null;
          this.traveler.clearIdleActionOnly();
        }
        this.traveler.setPose('walk');
      } else {
        this.traveler.setPose(isSteppingY ? 'walk' : this.travelerRestingByUser ? 'rest' : 'idle');

        // Strict mutual exclusion: freeze/suppress idle theater while story beat or diagonal stroll is active
        if (isStoryBeatBusy || isSteppingY) {
          this.idleQuietSec = 0;
          this.idleActionTimerSec = 0;
          if (this.activeIdleActionIdx !== null && !isHeadDropActive) {
            this.activeIdleActionIdx = null;
            this.traveler.clearIdleActionOnly();
          }
        } else if (!this.travelerRestingByUser && this.traveler.hasIdleActionFrames()) {
          const pickNextIdleAction = () => {
            const count = this.traveler.getIdleActionCount();
            const allowedIndices = [1, 3].filter((idx) => idx < count);
            if (allowedIndices.length === 0) return;
            let nextIdx = allowedIndices[Math.floor(Math.random() * allowedIndices.length)];
            if (allowedIndices.length > 1 && nextIdx === this.lastIdleActionIdx) {
              nextIdx = allowedIndices.find((idx) => idx !== this.lastIdleActionIdx) ?? nextIdx;
            }
            this.lastIdleActionIdx = nextIdx;
            this.activeIdleActionIdx = nextIdx;
            // Broom-to-bench + sit resting holds longer (9.5s); reading holds 6~8.5s
            this.idleActionTimerSec = nextIdx === 3 ? 9.5 : 6.0 + Math.random() * 2.5;
            const lang = this.storyDirector.getLanguage();
            this.traveler.setIdleActionIndex(nextIdx, IDLE_THEATER_CAPTIONS[nextIdx]?.[lang]);
          };

          if (this.activeIdleActionIdx !== null) {
            this.idleActionTimerSec -= dtSec;
            if (this.idleActionTimerSec <= 0) {
              pickNextIdleAction();
            }
          } else {
            this.idleQuietSec += dtSec;
            if (this.idleQuietSec >= this.nextIdleActionAtSec) {
              pickNextIdleAction();
            }
          }
        }
      }

      this.storyDirector.evaluateProgress(
        this.director.getCurrentTU(),
        this.propulsion.getTodayWords()
      );

      const currentAct = this.storyDirector.getCurrentAct();
      const actNight = currentAct?.nightMode ?? false;
      const forcedStarry = Boolean(currentAct?.forcedStarryNight);
      const timePreview = this.weatherEnv.getTimePreview();
      const effectiveNight = forcedStarry
        ? true
        : timePreview !== 'auto'
          ? timePreview === 'night'
          : actNight || this.weatherEnv.isNight();

      this.traveler.setRaining(this.weatherEnv.shouldUseRainGear());
      this.traveler.setNightTint(effectiveNight);
      const actNum = currentAct?.act ?? 1;
      const curRoadTU = this.director.getCurrentTU();
      // Never show Goggle before T1.4 (3500 TU) even if localStorage remembered a prior run
      this.traveler.setGoggleVisible(
        this.storyDirector.isGoggleUnlocked() && (actNum >= 2 || curRoadTU >= 3500)
      );
      // Big Ba wakes up clean once Juni returns to the market (TU >= 9800)
      if (actNum === 1 && curRoadTU >= 9800) {
        this.roadStage.setBigBaKnockedOut(false);
        this.roadStage.setBigBaScorched(false);
      }
      this.traveler.setHoverMode(
        this.storyDirector.isHoverUnlocked() && (actNum >= 2 || this.act1Completed)
      );
      if ((currentAct?.act ?? 1) === 1 && !isHeadDropActive) {
        this.traveler.setFacing(
          this.roadStage.getTravelerRecommendedFacing(this.director.getCurrentTU())
        );
      } else if ((currentAct?.act ?? 1) >= 2) {
        this.traveler.setFacing(1);
      }
      this.traveler.setSkillVisuals(
        this.storyDirector.hasSkill('bronze_starlight'),
        this.storyDirector.hasSkill('wind_glide') && this.propulsion.getPendingTU() > 10
      );
      const fireballUnlocked =
        actNum >= 2 || curRoadTU >= 600 || this.storyDirector.hasSkill('mini_fireball');
      const fireballUnlockChanged = this.thermometerHud.setMiniFireballState(
        fireballUnlocked,
        this.storyDirector.isMiniFireballReadyToday()
      );
      const headTossUnlockChanged = this.thermometerHud.setHeadTossState(
        this.storyDirector.hasSkill('head_toss'),
        this.storyDirector.isHeadTossReady()
      );
      if (fireballUnlockChanged || headTossUnlockChanged) {
        this.syncHitRegions(true);
      }
      this.traveler.update(dtSec);

      const pendingTarget = this.director.getPendingAirportTarget();
      this.roadStage.setJourneyState(
        this.director.getCurrentTU(),
        this.weatherEnv.getWindFactor(),
        this.director.getAirportTriggerTU(),
        pendingTarget ? pendingTarget.manifest.name : null,
        this.visualCruiseOffsetTU,
        this.weatherEnv.getCondition(),
        effectiveNight
      );
      this.roadStage.update(dtSec);
      this.storyActionLayer.update(
        qaCutsceneDt,
        this.director.getCurrentTU() + this.visualCruiseOffsetTU,
        this.immersiveFullscreen
      );
      this.weatherEnv.update(dtSec);
    } else if (mode === 'prologue') {
      const currentAct = this.storyDirector.getCurrentAct();
      const actNight = currentAct?.nightMode ?? false;
      const forcedStarry = Boolean(currentAct?.forcedStarryNight);
      const timePreview = this.weatherEnv.getTimePreview();
      const effectiveNight = forcedStarry
        ? true
        : timePreview !== 'auto'
          ? timePreview === 'night'
          : actNight || this.weatherEnv.isNight();

      this.roadStage.setJourneyState(
        this.director.getCurrentTU(),
        this.weatherEnv.getWindFactor(),
        null,
        null,
        0,
        this.weatherEnv.getCondition(),
        effectiveNight
      );
      this.roadStage.update(dtSec);
      this.prologueStage.update(qaCutsceneDt);
      if (this.prologueStage.isInRiverbankPhase()) {
        this.weatherEnv.update(dtSec);
      }
    } else if (mode === 'overworld_transition') {
      this.overworldStage.update(dtSec);
    } else if (mode === 'siguniang_cg') {
      this.siguniangCGStage.update(dtSec);
    } else if (mode === 'landmark_interior') {
      this.interiorStage.update(dtSec);
      this.traveler.update(dtSec);
    } else if (mode === 'airport_cutscene') {
      this.airportStage.update(dtSec);
    } else if (mode === 'video_cutscene') {
      this.storyActionLayer.update(
        qaCutsceneDt,
        this.director.getCurrentTU(),
        this.immersiveFullscreen
      );
    }

    // Dynamic FPS Guard: 60 FPS when active, 18 FPS when idle
    const isBusy =
      movedThisFrame ||
      mode !== 'road' ||
      this.director.getIsReplaying() ||
      this.propulsion.hasPendingMovement() ||
      this.thermometerHud.isHovered();

    this.perfGuard.evaluate(this.app, isBusy);
    this.updateComicPopupsAndShake(dtSec);
    this.syncHitRegions(false);
    this.emitTelemetry(false);
  };

  private emitTelemetry(force: boolean): void {
    const now = Date.now();
    if (!force && now - this.lastTelemetrySyncMs < 350) return;
    this.lastTelemetrySyncMs = now;

    const map = this.director.getActiveMap();
    const mount = this.traveler.mount.getPack();
    const nextLm = this.director.getNextUpcomingLandmark();
    const activeLm = this.director.getActiveLandmark();
    const airportTarget = this.director.getPendingAirportTarget();
    const perf = this.perfGuard.getStatus();

    const lang = this.storyDirector.getLanguage();
    const actNum = this.storyDirector.getCurrentAct()?.act ?? 1;
    const isAct1ReleaseScope = RELEASE_CONFIG.act1PublicRelease && actNum === 1;
    const visibleNextLm =
      nextLm && (!isAct1ReleaseScope || nextLm.triggerTU <= 15000) ? nextLm : null;
    const snapshot: JourneyTelemetrySnapshot = {
      currentMapId: map.manifest.id,
      currentMapName: this.localizeMapName(map.manifest.id, map.manifest.name, lang),
      currentCountry: map.manifest.country,
      currentMountId: mount.manifest.id,
      currentMountName: this.localizeMountName(mount.manifest.id, mount.manifest.name, lang),
      stageMode: this.director.getStageMode(),
      currentTU: Math.round(this.director.getCurrentTU() * 10) / 10,
      totalTU: isAct1ReleaseScope ? 15000 : map.route.totalTU,
      pendingTU: Math.round(this.propulsion.getPendingTU() * 10) / 10,
      todayTU: Math.round(this.propulsion.getTodayTU() * 10) / 10,
      todayWords: this.propulsion.getTodayWords(),
      todaySteps: this.propulsion.getTodaySteps(),
      loopCount: this.director.getLoopCount(),
      nextLandmarkName: visibleNextLm ? this.localizeLandmarkName(visibleNextLm.name, lang) : null,
      nextLandmarkDistanceTU: visibleNextLm
        ? Math.max(0, Math.round(visibleNextLm.triggerTU - this.director.getCurrentTU()))
        : null,
      activeLandmarkName: activeLm ? this.localizeLandmarkName(activeLm.name, lang) : null,
      pendingAirportTargetName: airportTarget
        ? this.localizeMapName(airportTarget.manifest.id, airportTarget.manifest.name, lang)
        : null,
      pacePreset: this.propulsion.getPacePreset(),
      isReplaying: this.director.getIsReplaying(),
      replayEventCount: this.recorder.getEventCount(),
      currentFpsTarget: perf.fpsTarget,
      isIdle: perf.isIdle,
      weather: this.weatherEnv.getSnapshot(),
      unlockedPacks: this.registry.getUnlockedIds(),
      availableMaps: this.registry.listMaps().map((m) => ({
        id: m.manifest.id,
        name: this.localizeMapName(m.manifest.id, m.manifest.name, lang),
        country: m.manifest.country,
        isFree: m.manifest.isFree,
        unlocked: this.registry.isUnlocked(m.manifest.id),
      })),
      availableMounts: this.registry.listMounts().map((m) => ({
        id: m.manifest.id,
        name: this.localizeMountName(m.manifest.id, m.manifest.name, lang),
        isFree: m.manifest.isFree,
        unlocked: this.registry.isUnlocked(m.manifest.id),
      })),
      stepSyncEnabled: this.stepSyncEnabled,
      thermometerVisible: this.thermometerHud.isVisible(),
      thermometerLocked: this.thermometerHud.isLocked(),
      timePreview: this.weatherEnv.getTimePreview(),
      currentActNumber: this.storyDirector.getCurrentAct()?.act ?? 1,
      currentActTitle: this.storyDirector.getCurrentActTitle(),
      unlockedSkills: this.storyDirector.getUnlockedSkills(),
      miniFireballReadyToday: this.storyDirector.isMiniFireballReadyToday(),
      headTossReady: this.storyDirector.isHeadTossReady(),
      goggleUnlocked: this.storyDirector.isGoggleUnlocked(),
      act1Completed: this.act1Completed,
      autoWalkActive: this.autoWalkAct1,
      autoWalkSpeed: this.autoWalkSpeed,
      storyLanguage: this.storyDirector.getLanguage(),
      monitors: this.monitors,
      activeMonitorIndex: this.activeMonitorIndex,
      immersiveFullscreen: this.immersiveFullscreen,
      storyHistory: this.storyHistory,
      storyJournalItems: this.storyDirector.buildJournalItems(this.storyHistory),
    };

    this.callbacks.onTelemetryChange(snapshot);
    void TauriBridge.publishJourneyState(snapshot);
  }

  private applyChapterActConfig(act: StoryAct | null): void {
    if (!act) {
      this.roadStage.setChapterConfig(null, null, false);
      return;
    }
    const route = this.director.getActiveMap().route;
    const segments =
      act.segments && act.segments.length > 0
        ? act.segments
        : act.act === 1
          ? (route.chapterSegments ?? null)
          : null;
    const hasSegments = Boolean(segments && segments.length > 0);
    if (!hasSegments && act.midLayer) {
      this.roadStage.setMidLayerAsset(act.midLayer);
    }
    this.roadStage.setChapterConfig(
      segments,
      act.npcs ?? null,
      Boolean(act.forcedStarryNight)
    );
  }

  private getEffectiveTravelerScreenX(): number {
    // Anchor Juni cleanly to the left of Market/Arena NPCs (~804..854px in 1080p space)
    // across 16:10, 16:9, AND 21:9 ultrawide screens.
    const rawX = this.roadStage.getTravelerScreenX();
    const maxAnchorX = Math.round(this.logicalHeight * 0.49);
    return Math.min(Math.max(220, rawX - 50), maxAnchorX);
  }

  private clearDialogueQueue(): void {
    this.dialogueQueue = [];
    this.dialogueHoldTimerSec = 0;
    this.activeDialogueEventId = null;
    this.activeDialogueBlocksMovement = false;
    this.pendingZone1OutroCutscene = false;
    this.pendingArenaVideoEvent = null;
    this.pendingAct2AfterStinger = false;
    this.pendingChainedStoryIds = [];
    this.traveler.setBroomGagFrame(null);
    this.traveler.setBackView(false);
    this.traveler.setHeadTossPhase('reset');
    this.storyActionLayer.setCgSubtitle(null);
  }

  private enqueueDialogueLines(
    event: StoryBeatEvent,
    startIndex = 0,
    endIndex?: number,
    allowProceduralFireball = true
  ): void {
    this.resetAndSuppressIdleTheater();
    const blocking = STOP_FOR_DIALOGUE_IDS.has(event.id);
    const lang = this.storyDirector.getLanguage();
    const lines = event.lines ?? [];
    const sliceEnd = endIndex !== undefined ? Math.min(endIndex, lines.length) : lines.length;
    for (let i = startIndex; i < sliceEnd; i++) {
      const line = lines[i];
      const speaker = line.speaker[lang];
      const text = line.text[lang];
      const formatted = lang === 'en' ? `${speaker}: ${text}` : `${speaker}：${text}`;
      const durationSec =
        line.durationSec ?? Math.min(4.8, Math.max(3.4, 2.8 + text.length * 0.045));
      this.dialogueQueue.push({
        eventId: event.id,
        blocking,
        text: formatted,
        durationSec,
        popup: line.popup,
        goggleExpr: line.goggleExpr,
        actions: line.actions,
        triggerFireballKo: allowProceduralFireball && event.effect === 'mini_fireball_ko' && i === 1,
      });
    }
    if (this.dialogueHoldTimerSec <= 0) {
      this.playNextDialogueLine();
    }
  }

  private playNextDialogueLine(): void {
    const next = this.dialogueQueue.shift();
    if (!next) {
      if (this.pendingArenaVideoEvent) {
        const arenaEv = this.pendingArenaVideoEvent;
        this.pendingArenaVideoEvent = null;
        this.dialogueHoldTimerSec = 0;
        this.startArenaBattleSequence(arenaEv);
        return;
      }
      if (this.pendingChainedStoryIds.length > 0) {
        const nextChainId = this.pendingChainedStoryIds.shift()!;
        this.dialogueHoldTimerSec = 0;
        this.storyDirector.triggerChainedEventById(nextChainId);
        return;
      }
      this.dialogueHoldTimerSec = 0;
      this.activeDialogueEventId = null;
      this.activeDialogueBlocksMovement = false;
      this.idleQuietSec = 0;
      this.traveler.setBroomGagFrame(null);
      this.traveler.setBackView(false);
      this.traveler.setHeadTossPhase('reset');
      this.storyActionLayer.setCgSubtitle(null);
      if (this.storyActionLayer.isCgActive()) {
        this.storyActionLayer.hideCG(0.45);
      }
      this.storyActionLayer.hideStingerBanner();
      if (this.pendingZone1OutroCutscene) {
        this.pendingZone1OutroCutscene = false;
        this.startZone1OutroCutscene();
        return;
      }
      if (this.pendingAct2AfterStinger) {
        this.pendingAct2AfterStinger = false;
        this.finishAct1AndEnterAct2();
      }
      return;
    }
    this.activeDialogueEventId = next.eventId;
    this.activeDialogueBlocksMovement = next.blocking;
    this.dialogueHoldTimerSec = next.durationSec;
    this.traveler.showStoryBubble(next.text, next.durationSec);
    this.storyActionLayer.setCgSubtitle(next.text);
    this.executeVisualActions(next.actions);
    if (next.goggleExpr !== undefined && this.storyDirector.isGoggleUnlocked()) {
      this.traveler.setGoggleExpression(next.goggleExpr, Math.max(2.4, next.durationSec));
    }
    if (next.popup) {
      const color = next.popup.color
        ? Number.parseInt(next.popup.color.replace('#', ''), 16) || 0xffe47a
        : 0xffe47a;
      const scaleMult = this.immersiveFullscreen ? 1.48 : 1.0;
      this.showComicPopup(
        next.popup.text,
        this.traveler.container.x + 80 * scaleMult,
        this.groundY - 170 * scaleMult,
        color
      );
      if (next.popup.shakePx) {
        this.triggerScreenShake(next.popup.shakePx, 0.45);
      }
    }
    if (next.triggerFireballKo) {
      this.storyDirector.consumeMiniFireballToday();
      this.thermometerHud.setMiniFireballReady(false);
      const scaleMult = this.immersiveFullscreen ? 1.48 : 1.0;
      this.traveler.castMiniFireball(() => {
        this.showComicPopup(
          'BONNNNNNNNNG!',
          this.traveler.container.x + 230 * scaleMult,
          this.groundY - 180 * scaleMult,
          0xffcc4d
        );
        this.triggerScreenShake(14, 0.65);
        this.roadStage.setBigBaKnockedOut(true);
        if (this.storyDirector.isGoggleUnlocked()) {
          this.traveler.setGoggleExpression(1, 3.0);
        }
        this.emitTelemetry(true);
      });
    }
  }

  private executeVisualActions(actions?: StoryVisualAction[]): void {
    if (!actions || actions.length === 0) return;
    const mapId = this.director.getActiveMap().manifest.id;
    const lang = this.storyDirector.getLanguage();
    for (const act of actions) {
      switch (act.type) {
        case 'set_traveler_variant':
          this.traveler.setVisualVariant(act.variant);
          break;
        case 'show_prop':
          this.storyActionLayer.showProp(
            mapId,
            act.asset,
            act.label?.[lang] ?? '',
            act.durationSec ?? 3.2,
            this.traveler.container.x,
            this.traveler.container.y
          );
          break;
        case 'show_cg':
          this.storyActionLayer.showCG(
            mapId,
            act.asset,
            act.fallbackTitle?.[lang] ?? '',
            act.fadeSec ?? 0.7
          );
          break;
        case 'hide_cg':
          this.storyActionLayer.hideCG(act.fadeSec ?? 0.65);
          break;
        case 'set_tree_lit':
          this.storyActionLayer.setTreeLit(act.lit, mapId, act.litAsset, act.fadeSec ?? 1.4);
          break;
        case 'play_frames':
          this.storyActionLayer.tryStartFrameSequence(
            act.dir,
            act.fps ?? 12,
            act.onlyIfRealFrames ?? true
          );
          break;
        case 'set_broom_gag_frame':
          this.traveler.setBroomGagFrame(act.frame);
          break;
        case 'set_back_view':
          this.traveler.setBackView(act.active);
          break;
        case 'twig_spark_fizzle':
          this.traveler.triggerTwigSparkFizzle();
          break;
        case 'bamboo_guide_firefly':
          this.storyActionLayer.triggerBambooGuideFirefly(
            act.durationSec ?? 9.5,
            this.traveler.container.x,
            this.groundY
          );
          break;
        case 'vanishing_passerby':
          this.storyActionLayer.setVanishingPasserby(
            act.phase,
            mapId,
            this.traveler.container.x,
            this.groundY
          );
          break;
        case 'head_toss_stinger': {
          if (act.phase === 'throw') {
            const stingerEv = this.storyDirector.getEventById('sxd_t5_6_head_toss_stinger');
            const vf = stingerEv?.videoFrames;
            const startedVideo =
              vf &&
              PackAssetLoader.listWorkspaceFrameUrls(vf.dir).length >= 2 &&
              this.storyActionLayer.tryStartFrameSequence({
                dir: vf.dir,
                fps: vf.fps ?? 12,
                onlyIfRealFrames: true,
              });
            if (!startedVideo) {
              const scaleMult = this.immersiveFullscreen ? 1.48 : 1.0;
              this.traveler.setHeadTossPhase('throw', () => {
                this.showComicPopup(
                  lang === 'en' ? 'YEET!' : '咻——！',
                  this.traveler.container.x + 195 * scaleMult,
                  this.groundY - 190 * scaleMult,
                  0xffa94d
                );
                this.triggerScreenShake(9, 0.45);
              });
            }
          } else {
            this.traveler.setHeadTossPhase(act.phase);
          }
          break;
        }
      }
    }
  }

  private getGroundDropOffsetForTU(actNumber: number, tu: number): number {
    if (actNumber !== 1 || tu <= 12400) return 0;
    const t = Math.max(0, Math.min(1, (tu - 12400) / (13350 - 12400)));
    const smooth = t * t * (3 - 2 * t);
    // Align feet onto the lower carved stone plaza walkway in shenshu.jpeg (85.8% -> 92.5% = +72px at 1080p)
    return Math.round(72 * (this.logicalHeight / 1080) * smooth);
  }

  private syncAct1VisualStateForTU(actNumber: number, tu: number): void {
    this.storyActionLayer.reset();
    this.traveler.setBroomGagFrame(null);
    this.traveler.setBackView(false);
    this.traveler.setHeadTossPhase('reset');
    this.roadStage.setBigBaKnockedOut(actNumber === 1 && tu >= 8250 && tu < 8450);
    this.roadStage.setBigBaScorched(actNumber === 1 && tu >= 8450 && tu < 9800);
    if (actNumber >= 2) {
      this.traveler.setVisualVariant('bare');
      return;
    }
    let variant: TravelerVisualVariant = 'bare';
    if (tu >= 13350) {
      variant = 'mask';
    } else if (tu >= 10100) {
      variant = 'twig';
    } else if (tu >= 8450) {
      variant = 'exhausted';
      this.traveler.setExhaustedNoodleMode(true);
    } else if (tu >= 120) {
      variant = 'twig';
    }
    this.traveler.setVisualVariant(variant);
    if (tu >= 14900) {
      const mapId = this.director.getActiveMap().manifest.id;
      this.storyActionLayer.setTreeLit(true, mapId, 'chapters/act1/shenshu.jpeg', 0.25);
    }
  }

  private startArenaBattleSequence(event: StoryBeatEvent): void {
    const postStartIdx = event.id === 'sxd_t3_2_meet_big_ba' ? 3 : 2;
    this.traveler.setBackView(false);
    const vf = event.videoFrames;
    if (!vf) {
      this.enqueueDialogueLines(event, postStartIdx, undefined, false);
      return;
    }
    const lang = this.storyDirector.getLanguage();
    this.propulsion.clearCruiseHold();
    this.dismissTravelerBubble();
    const started = this.storyActionLayer.tryStartFrameSequence({
      dir: vf.dir,
      fps: vf.fps ?? 12,
      onlyIfRealFrames: vf.onlyIfRealFrames ?? true,
      introTitle: vf.introTitle?.[lang] ?? (lang === 'en' ? 'ARENA DUEL' : '演武场决战'),
      introSub:
        vf.introSub?.[lang] ??
        (lang === 'en' ? 'Juni vs. Champion Big Ba' : '朱妮 vs 卫冕冠军·大巴'),
      outroTitle: vf.outroTitle?.[lang] ?? (lang === 'en' ? 'VICTORY' : '胜负已分'),
      outroSub:
        vf.outroSub?.[lang] ??
        (lang === 'en'
          ? 'The Sky-Girl wins! Big Ba is knocked out...'
          : '天女获胜！大巴晕倒在演武场……'),
      slowMoWindows: vf.slowMoWindows,
      onPopupMoment: (popupText) => {
        this.showComicPopup(
          popupText,
          Math.round(this.logicalWidth * 0.56),
          Math.round(this.logicalHeight * 0.28),
          0xffd85a
        );
        this.triggerScreenShake(12, 0.55);
      },
      onOutroMidpoint: () => {
        this.storyDirector.consumeMiniFireballToday();
        this.thermometerHud.setMiniFireballReady(false);
        this.roadStage.setBigBaKnockedOut(true);
        this.traveler.setVisualVariant('exhausted');
        this.traveler.setExhaustedNoodleMode(true);
        if (this.storyDirector.isGoggleUnlocked()) {
          this.traveler.setGoggleExpression(1, 3.0);
        }
        this.emitTelemetry(true);
      },
      onComplete: () => {
        this.enqueueDialogueLines(event, postStartIdx, undefined, false);
        this.emitTelemetry(true);
      },
    });
    if (!started) {
      this.enqueueDialogueLines(event, postStartIdx, undefined, false);
    }
  }

  private startZone1OutroCutscene(): void {
    this.cancelAllOverlayStages();
    this.propulsion.clearCruiseHold();
    this.roadStage.onExit();
    this.weatherEnv.setOutdoorVisible(false);
    this.traveler.container.visible = false;
    this.director.setStageMode('video_cutscene');

    const mapId = this.director.getActiveMap().manifest.id;
    const lang = this.storyDirector.getLanguage();
    const outroEvent = this.storyDirector.getEventById('sxd_t5_5_awakening');
    const framesCfg = outroEvent?.videoFrames ?? {
      dir: 'assets/zone1/video_frames/outro',
      fps: 12,
      onlyIfRealFrames: false,
    };
    const startedFrames = this.storyActionLayer.tryStartFrameSequence({
      dir: framesCfg.dir,
      fps: framesCfg.fps ?? 12,
      onlyIfRealFrames: framesCfg.onlyIfRealFrames ?? false,
      introTitle:
        framesCfg.introTitle?.[lang] ??
        (lang === 'en' ? 'THE SACRED TREE AWAKENS' : '神树觉醒'),
      introSub:
        framesCfg.introSub?.[lang] ??
        (lang === 'en'
          ? 'Nine sun-birds rise in a golden crown'
          : '九只太阳神鸟苏醒，第一根金羽飘落'),
      outroTitle:
        framesCfg.outroTitle?.[lang] ??
        (lang === 'en' ? 'ACT I · SANXINGDUI COMPLETE' : '第一章 · 广汉三星堆 完'),
      outroSub:
        framesCfg.outroSub?.[lang] ??
        (lang === 'en'
          ? 'Next Destination · Panda Base'
          : '乘着金羽微光，前往第二幕 · 熊猫基地'),
      onComplete: () => {
        this.completeVideoCutscene();
      },
    });
    if (startedFrames) {
      this.emitTelemetry(true);
      return;
    }

    const src = PackAssetLoader.resolvePackVideoUrl('maps', mapId, 'cutscenes/zone1_outro.mp4');
    this.callbacks.onCutsceneVideoChange?.({
      active: true,
      src,
      fallbackText:
        lang === 'en'
          ? 'Transitioning to Zone 2: Panda Base...'
          : '正在前往第二幕：熊猫基地…',
    });
    this.emitTelemetry(true);
  }

  public completeVideoCutscene(): void {
    this.callbacks.onCutsceneVideoChange?.(null);
    const stingerEv = this.storyDirector.getEventById('sxd_t5_6_head_toss_stinger');
    if (stingerEv && (this.storyDirector.getCurrentAct()?.act ?? 1) === 1) {
      // Show Act 1 Post-Credits Head-Toss Stinger before entering Act 2 Panda Base
      this.cancelAllOverlayStages();
      this.director.setStageMode('road');
      this.weatherEnv.setOutdoorVisible(true);
      this.roadStage.onEnter();
      this.traveler.container.visible = true;
      this.travelerRoadOffsetY = 0;
      this.traveler.setRoadDepthScale(1.0);
      this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
      this.traveler.setFacing(1);
      this.director.setCurrentTU(14950);
      this.syncAct1VisualStateForTU(1, 14950);
      this.pendingAct2AfterStinger = true;
      this.storyDirector.replayEventById('sxd_t5_6_head_toss_stinger');
      this.emitTelemetry(true);
      return;
    }
    this.finishAct1AndEnterAct2();
  }

  private finishAct1AndEnterAct2(): void {
    this.autoWalkAct1 = false;
    this.callbacks.onCutsceneVideoChange?.(null);
    this.storyDirector.unlockHover();
    this.traveler.setHoverMode(true);
    this.traveler.setExhaustedNoodleMode(false);

    if (RELEASE_CONFIG.act1PublicRelease) {
      this.act1Completed = true;
      try {
        localStorage.setItem(ACT1_COMPLETED_KEY, '1');
      } catch {
        // Ignore storage failures
      }
      this.traveler.container.visible = true;
      this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
      this.traveler.setFacing(1);
      this.weatherEnv.setOutdoorVisible(true);
      this.roadStage.onEnter();
      this.director.setStageMode('road');
      this.director.setCurrentTU(14950);
      this.syncAct1VisualStateForTU(1, 14950);
      this.storyActionLayer.setTreeLit(
        true,
        this.director.getActiveMap().manifest.id,
        'chapters/act1/shenshu.jpeg',
        0.25
      );
      this.callbacks.onRoadmapPostcardChange?.(true, true);
      this.emitTelemetry(true);
      return;
    }

    const jumped = this.storyDirector.jumpToAct(2, true);
    this.director.setCurrentTU(jumped ? jumped.startTU : 15000);
    if (this.director.getStageMode() !== 'overworld_transition') {
      this.traveler.container.visible = true;
      this.traveler.setPosition(this.getEffectiveTravelerScreenX(), this.groundY);
      this.weatherEnv.setOutdoorVisible(true);
      this.roadStage.onEnter();
      this.director.setStageMode('road');
    }
    this.emitTelemetry(true);
  }

  public triggerScreenShake(intensityPx: number, durationSec: number): void {
    this.shakeIntensityPx = Math.max(this.shakeIntensityPx, intensityPx);
    this.shakeDurationSec = Math.max(0.1, durationSec);
    this.shakeTimeSec = Math.max(this.shakeTimeSec, durationSec);
  }

  public showComicPopup(text: string, x: number, y: number, fillHex = 0xffe47a): void {
    const c = new Container();
    const txt = new Text({
      text,
      style: new TextStyle({
        fontFamily: '"Impact", "Arial Black", "PingFang SC", sans-serif',
        fontSize: this.immersiveFullscreen ? 44 : 32,
        fontWeight: '900',
        fill: fillHex,
        stroke: { color: 0x1c1411, width: 6 },
        dropShadow: {
          color: 0x000000,
          alpha: 0.7,
          blur: 4,
          distance: 3,
          angle: Math.PI / 4,
        },
      }),
    });
    txt.anchor.set(0.5, 0.5);

    const w = Math.ceil(txt.width) + 34;
    const h = Math.ceil(txt.height) + 18;
    const burst = new Graphics();
    burst.roundRect(-w / 2, -h / 2, w, h, 12).fill({ color: 0x1f1715, alpha: 0.72 });
    burst.roundRect(-w / 2, -h / 2, w, h, 12).stroke({ color: fillHex, width: 2.5 });

    c.addChild(burst);
    c.addChild(txt);
    const clampedX = Math.max(w / 2 + 24, Math.min(this.logicalWidth - w / 2 - 24, x));
    const clampedY = Math.max(h / 2 + 24, Math.min(this.logicalHeight - h / 2 - 24, y));
    c.x = Math.round(clampedX);
    c.y = Math.round(clampedY);
    c.rotation = (Math.random() - 0.5) * 0.14;
    this.comicPopupLayer.addChild(c);
    this.comicPopups.push({ container: c, elapsed: 0, duration: 1.35, baseY: clampedY });
  }

  private updateComicPopupsAndShake(dtSec: number): void {
    if (this.shakeTimeSec > 0) {
      this.shakeTimeSec = Math.max(0, this.shakeTimeSec - dtSec);
      const decay = this.shakeTimeSec / Math.max(0.01, this.shakeDurationSec);
      const amp = this.shakeIntensityPx * decay;
      const ox = Math.round((Math.random() - 0.5) * 2 * amp);
      const oy = Math.round((Math.random() - 0.5) * 2 * amp);
      this.roadStage.container.x = ox;
      this.roadStage.container.y = oy;
      this.roadStage.frontNpcLayer.x = ox;
      this.roadStage.frontNpcLayer.y = oy;
      if (this.shakeTimeSec <= 0) {
        this.shakeIntensityPx = 0;
        this.roadStage.container.x = 0;
        this.roadStage.container.y = 0;
        this.roadStage.frontNpcLayer.x = 0;
        this.roadStage.frontNpcLayer.y = 0;
      }
    }

    for (let i = this.comicPopups.length - 1; i >= 0; i--) {
      const p = this.comicPopups[i];
      p.elapsed += dtSec;
      const t = p.elapsed / p.duration;
      if (t >= 1) {
        this.comicPopupLayer.removeChild(p.container);
        p.container.destroy({ children: true });
        this.comicPopups.splice(i, 1);
        continue;
      }
      const popScale = t < 0.14 ? 0.65 + (t / 0.14) * 0.55 : t < 0.28 ? 1.2 - ((t - 0.14) / 0.14) * 0.2 : 1.0;
      p.container.scale.set(popScale);
      p.container.y = Math.round(p.baseY - t * 34);
      p.container.alpha = t > 0.7 ? Math.max(0, 1 - (t - 0.7) / 0.3) : 1;
    }
  }

  private recordStoryBeatHistory(event: StoryBeatEvent): void {
    void TauriBridge.appendStoryHistory({
      id: event.id,
      act: event.act,
      triggerTU: event.triggerTU,
      timestampMs: Date.now(),
    }).then((updated) => {
      this.storyHistory = updated;
      this.emitTelemetry(true);
    });
  }

  private localizeMapName(id: string, fallback: string, lang: 'zh' | 'en'): string {
    if (lang !== 'en') return fallback;
    if (id === 'chengdu_base') return 'Chengdu Stroll';
    if (id === 'kyoto_dlc') return 'Kyoto Autumn';
    return fallback;
  }

  private localizeMountName(id: string, fallback: string, lang: 'zh' | 'en'): string {
    if (lang !== 'en') return fallback;
    if (id === 'walk_default') return 'Light Walk';
    if (id === 'retro_bike_dlc') return 'Retro Bicycle';
    return fallback;
  }

  private localizeLandmarkName(name: string, lang: 'zh' | 'en'): string {
    if (lang !== 'en') return name;
    if (name === '人民公园鹤鸣茶社') return 'Heming Teahouse';
    if (name === '宽窄巷子青砖庭院') return 'Kuanzhai Alley';
    if (name === '清水寺风铃走廊') return 'Kiyomizu-dera Corridor';
    return name;
  }

  private cleanupAfterInit(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handleWindowPointerMove);
    window.removeEventListener('pointerup', this.handleWindowPointerUp);
    window.removeEventListener('pointercancel', this.handleWindowPointerUp);
    window.removeEventListener('blur', this.handleWindowPointerUp);
    if (this.isDraggingThermometer) {
      this.isDraggingThermometer = false;
      void TauriBridge.setPointerDragActive(false);
    }
    if (this.canvasEl) {
      this.canvasEl.removeEventListener('pointermove', this.handlePointerMove);
      this.canvasEl.removeEventListener('pointerdown', this.handlePointerDown);
      this.canvasEl.remove();
      this.canvasEl = null;
    }
    for (const unlisten of this.unlisteners) {
      unlisten();
    }
    this.unlisteners = [];
    if (this.initialized) {
      this.initialized = false;
      this.app.destroy(true, { children: true });
    }
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.cleanupAfterInit();
    PackAssetLoader.clearCache();
  }
}
