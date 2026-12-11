import { Application, Container, Graphics, Text, TextStyle, TextureStyle } from 'pixi.js';
import balanceJson from '@config/balance.json';
import { TauriBridge } from '@/bridge/TauriBridge';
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
  TravelerBubbleState,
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
    zh: '扫帚变板凳！坐在路边歇歇脚～',
    en: 'Broom-to-bench! Resting my feet by the roadside~',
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
  private storyHistory: StoryHistoryEntry[] = [];
  private dialogueQueue: Array<{
    text: string;
    durationSec: number;
    popup?: { text: string; shakePx?: number; color?: string };
    goggleExpr?: 0 | 1 | 2 | 3 | 4 | 5;
    triggerFireballKo?: boolean;
  }> = [];
  private dialogueHoldTimerSec = 0;
  private activeDialogueEventId: string | null = null;
  private travelerRoadOffsetY = 0;
  private pendingZone1OutroCutscene = false;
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

    this.storyDirector = new StoryDirector(defaultMap.manifest.id, {
      onStartPrologue: (payload) => {
        this.propulsion.clearCruiseHold();
        this.dismissTravelerBubble();
        this.director.setStageMode('prologue');
        const firstAct = this.storyDirector.getCurrentAct();
        this.applyChapterActConfig(firstAct);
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
            this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
            this.traveler.setFacing(1);
            this.director.setStageMode('road');
            this.emitTelemetry(true);
          },
        });
      },
      onActChanged: (fromAct, toAct, showOverworld) => {
        this.applyChapterActConfig(toAct);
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
              this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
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
        if (event.effect !== 'noodle_collapse') {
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
          const scaleMult = this.immersiveFullscreen ? 1.48 : 1.0;
          this.showComicPopup(
            'BOING!',
            this.traveler.container.x - 42 * scaleMult,
            this.groundY - 175 * scaleMult,
            0xffd24c
          );
          this.enqueueDialogueLines(event);
        } else if (event.effect === 'mini_fireball_ko') {
          this.enqueueDialogueLines(event);
        } else if (event.effect === 'noodle_collapse') {
          this.traveler.setExhaustedNoodleMode(true);
          this.enqueueDialogueLines(event);
        } else if (event.effect === 'zone1_outro_cutscene') {
          this.pendingZone1OutroCutscene = true;
          this.enqueueDialogueLines(event);
        } else if (event.lines && event.lines.length > 0) {
          this.enqueueDialogueLines(event);
        } else {
          this.traveler.showStoryBubble(localizedBubble, event.durationSec);
        }
      },
      onSkillUnlocked: () => {
        this.emitTelemetry(true);
      },
      onTriggerFinaleCG: (caption, durationSec) => {
        const story = this.storyDirector.getStory();
        if (!story?.finaleCG) return;
        this.propulsion.clearCruiseHold();
        this.dismissTravelerBubble();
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
            this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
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
        this.propulsion.clearCruiseHold();
        this.dismissTravelerBubble();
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
            this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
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
          this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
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
          this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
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

    // Layer order: Stages -> Traveler -> Weather Particles -> Overlays -> Thermometer HUD
    this.app.stage.addChild(this.roadStage.container);
    this.app.stage.addChild(this.interiorStage.container);
    this.app.stage.addChild(this.airportStage.container);
    this.app.stage.addChild(this.prologueStage.container);
    this.app.stage.addChild(this.traveler.container);
    this.app.stage.addChild(this.roadStage.frontNpcLayer);
    this.app.stage.addChild(this.weatherEnv.container);
    this.app.stage.addChild(this.comicPopupLayer);
    this.app.stage.addChild(this.overworldStage.container);
    this.app.stage.addChild(this.siguniangCGStage.container);
    this.app.stage.addChild(this.prologueStage.cinematicLayer);
    this.app.stage.addChild(this.thermometerHud.container);

    this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
    this.roadStage.onEnter();

    const initialAct = this.storyDirector.getCurrentAct();
    this.applyChapterActConfig(initialAct);

    this.handleResize();
    this.applyFullscreenMode(true);
    this.storyDirector.maybeTriggerInitialPrologue();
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
        this.callbacks.onCutsceneVideoChange?.(null);
        this.travelerRoadOffsetY = 0;
        this.traveler.setRoadDepthScale(1.0);
        this.startOpeningPrologue();
        break;
      case 'story_jump_act': {
        this.callbacks.onCutsceneVideoChange?.(null);
        this.prologueStage.cancel();
        this.director.setStageMode('road');
        this.weatherEnv.setOutdoorVisible(true);
        this.traveler.container.visible = true;
        this.travelerRoadOffsetY = 0;
        this.traveler.setRoadDepthScale(1.0);
        this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
        this.roadStage.cancelHeadDropEgg();
        this.clearDialogueQueue();
        this.visualCruiseOffsetTU = 0;
        const jumped = this.storyDirector.jumpToAct(cmd.actNumber, true);
        if (jumped) {
          this.director.setCurrentTU(jumped.startTU);
        }
        break;
      }
      case 'story_jump_tu': {
        this.callbacks.onCutsceneVideoChange?.(null);
        if (cmd.tu === 0) {
          this.travelerRoadOffsetY = 0;
          this.traveler.setRoadDepthScale(1.0);
          this.startOpeningPrologue();
          break;
        }
        this.prologueStage.cancel();
        this.director.setStageMode('road');
        this.weatherEnv.setOutdoorVisible(true);
        this.traveler.container.visible = true;
        this.travelerRoadOffsetY = 0;
        this.traveler.setRoadDepthScale(1.0);
        this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
        this.roadStage.cancelHeadDropEgg();
        this.clearDialogueQueue();
        this.visualCruiseOffsetTU = 0;
        this.director.setCurrentTU(cmd.tu);
        this.storyDirector.jumpToTU(cmd.tu);
        break;
      }
      case 'story_replay_beat': {
        this.callbacks.onCutsceneVideoChange?.(null);
        if (cmd.eventId === 'act1_prologue_intro') {
          this.travelerRoadOffsetY = 0;
          this.traveler.setRoadDepthScale(1.0);
          this.startOpeningPrologue();
          break;
        }
        this.prologueStage.cancel();
        this.director.setStageMode('road');
        this.weatherEnv.setOutdoorVisible(true);
        this.traveler.container.visible = true;
        this.travelerRoadOffsetY = 0;
        this.traveler.setRoadDepthScale(1.0);
        this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
        this.roadStage.cancelHeadDropEgg();
        this.clearDialogueQueue();
        this.visualCruiseOffsetTU = 0;
        const ev = this.storyDirector.replayEventById(cmd.eventId);
        if (ev) {
          this.director.setCurrentTU(Math.max(0, ev.triggerTU - 20));
        }
        break;
      }
      case 'story_trigger_head_drop_egg': {
        this.callbacks.onCutsceneVideoChange?.(null);
        this.prologueStage.cancel();
        this.director.setStageMode('road');
        this.weatherEnv.setOutdoorVisible(true);
        this.traveler.container.visible = true;
        this.travelerRoadOffsetY = 0;
        this.traveler.setRoadDepthScale(1.0);
        this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
        this.roadStage.cancelHeadDropEgg();
        this.clearDialogueQueue();
        this.visualCruiseOffsetTU = 0;
        this.director.setCurrentTU(2550);
        this.storyDirector.jumpToTU(2550);
        this.storyDirector.replayEventById('sxd_t1_3_clunk');
        break;
      }
      case 'cast_mini_fireball': {
        const lang = this.storyDirector.getLanguage();
        if (this.director.getStageMode() !== 'road') break;
        if (!this.storyDirector.consumeMiniFireballToday()) {
          this.traveler.showStoryBubble(
            lang === 'en'
              ? "Today's Mini Fireball is recharging—try again tomorrow!"
              : '今日迷你火球术已释放，明天才能再次使用！',
            3.0
          );
          break;
        }
        this.thermometerHud.setMiniFireballReady(false);
        const scaleMult = this.immersiveFullscreen ? 1.48 : 1.0;
        this.traveler.castMiniFireball(() => {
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
        });
        break;
      }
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

  private startOpeningPrologue(): void {
    this.roadStage.cancelHeadDropEgg();
    this.clearDialogueQueue();
    this.visualCruiseOffsetTU = 0;
    this.director.setCurrentTU(0);
    this.storyDirector.loadStoryForMap(this.director.getActiveMap().manifest.id);
    this.storyDirector.resetPrologue();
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
        this.roadStage.getTravelerScreenX(),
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
    this.traveler.setViewportBounds(this.logicalWidth, this.logicalHeight);
    this.prologueStage.updateLogicalSize(this.logicalWidth, this.logicalHeight, this.groundY);
    if (
      this.director.getStageMode() !== 'prologue' ||
      this.prologueStage.isInRiverbankPhase()
    ) {
      this.traveler.setPosition(
        this.roadStage.getTravelerScreenX(),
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
      if (this.thermometerHud.hitTestFireball(pt.x, pt.y)) {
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

    if (mode === 'road') {
      // Advance zero-click sequential auto-dialogue queue
      if (this.dialogueHoldTimerSec > 0) {
        this.dialogueHoldTimerSec -= dtSec;
        if (this.dialogueHoldTimerSec <= 0) {
          this.playNextDialogueLine();
        }
      } else if (this.dialogueQueue.length > 0) {
        this.playNextDialogueLine();
      }
      const isHeadDropActive = this.roadStage.isHeadDropEggActive();
      const isAutoDialogueHolding =
        isHeadDropActive || this.dialogueHoldTimerSec > 0 || this.dialogueQueue.length > 0;
      const isStoryBeatBusy = isAutoDialogueHolding || this.traveler.isStoryBeatVisualActive();

      const speedMultiplier =
        this.traveler.mount.getSpeedBonus() *
        (this.traveler.isExhaustedNoodleMode() ? 0.5 : 1.0);
      const speedComp = this.roadStage.getCameraSpeedCompensation(this.director.getCurrentTU());
      const deltaTU = isAutoDialogueHolding
        ? 0
        : this.director.updateRoad(dtSec, speedMultiplier, speedComp);
      if (deltaTU > 0.0005 && this.visualCruiseOffsetTU > 0) {
        this.visualCruiseOffsetTU = Math.max(0, this.visualCruiseOffsetTU - deltaTU * 0.15);
      }

      const scaleMult = this.immersiveFullscreen ? 1.48 : 1.0;
      const maxStepUpY = Math.round(24 * scaleMult);
      const shouldStepUpToRoadsideNpc =
        isAutoDialogueHolding &&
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
      this.traveler.setPosition(
        this.roadStage.getTravelerScreenX(),
        Math.round(this.groundY + this.travelerRoadOffsetY)
      );

      const cruising =
        !isAutoDialogueHolding &&
        (this.propulsion.isCruising() || this.director.getIsReplaying());
      movedThisFrame = deltaTU > 0.0005 || cruising || isStoryBeatBusy || isSteppingY;

      if (isSteppingY && !cruising) {
        // Couple gentle forward ground glide during diagonal step-up/back so feet never drift vertically
        this.visualCruiseOffsetTU = Math.min(
          18 * speedComp,
          this.visualCruiseOffsetTU + 4.5 * speedComp * dtSec
        );
      }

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
        // Keep background scrolling smoothly at a steady walking pace during 1.8s cruise hold
        // even if `pendingTU` temporarily hit 0 between keystrokes.
        if (deltaTU <= 0.0005 && !this.director.getIsReplaying()) {
          const v = this.propulsion.getCruiseVelocityFactor();
          this.visualCruiseOffsetTU = Math.min(
            18 * speedComp,
            this.visualCruiseOffsetTU + 12.2 * v * speedComp * dtSec
          );
        }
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
      this.traveler.setGoggleVisible(this.storyDirector.isGoggleUnlocked());
      this.traveler.setHoverMode(
        this.storyDirector.isHoverUnlocked() && (currentAct?.act ?? 1) >= 2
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
      this.thermometerHud.setMiniFireballReady(this.storyDirector.isMiniFireballReadyToday());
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
      this.prologueStage.update(dtSec);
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
    const snapshot: JourneyTelemetrySnapshot = {
      currentMapId: map.manifest.id,
      currentMapName: this.localizeMapName(map.manifest.id, map.manifest.name, lang),
      currentCountry: map.manifest.country,
      currentMountId: mount.manifest.id,
      currentMountName: this.localizeMountName(mount.manifest.id, mount.manifest.name, lang),
      stageMode: this.director.getStageMode(),
      currentTU: Math.round(this.director.getCurrentTU() * 10) / 10,
      totalTU: map.route.totalTU,
      pendingTU: Math.round(this.propulsion.getPendingTU() * 10) / 10,
      todayTU: Math.round(this.propulsion.getTodayTU() * 10) / 10,
      todayWords: this.propulsion.getTodayWords(),
      todaySteps: this.propulsion.getTodaySteps(),
      loopCount: this.director.getLoopCount(),
      nextLandmarkName: nextLm ? this.localizeLandmarkName(nextLm.name, lang) : null,
      nextLandmarkDistanceTU: nextLm
        ? Math.max(0, Math.round(nextLm.triggerTU - this.director.getCurrentTU()))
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
      goggleUnlocked: this.storyDirector.isGoggleUnlocked(),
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

  private clearDialogueQueue(): void {
    this.dialogueQueue = [];
    this.dialogueHoldTimerSec = 0;
    this.activeDialogueEventId = null;
    this.pendingZone1OutroCutscene = false;
  }

  private enqueueDialogueLines(event: StoryBeatEvent): void {
    this.resetAndSuppressIdleTheater();
    this.activeDialogueEventId = event.id;
    const lang = this.storyDirector.getLanguage();
    const lines = event.lines ?? [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const speaker = line.speaker[lang];
      const text = line.text[lang];
      const formatted = lang === 'en' ? `${speaker}: ${text}` : `${speaker}：${text}`;
      const durationSec =
        line.durationSec ?? Math.min(4.8, Math.max(3.4, 2.8 + text.length * 0.045));
      this.dialogueQueue.push({
        text: formatted,
        durationSec,
        popup: line.popup,
        goggleExpr: line.goggleExpr,
        triggerFireballKo: event.effect === 'mini_fireball_ko' && i === 1,
      });
    }
    if (this.dialogueHoldTimerSec <= 0) {
      this.playNextDialogueLine();
    }
  }

  private playNextDialogueLine(): void {
    const next = this.dialogueQueue.shift();
    if (!next) {
      this.dialogueHoldTimerSec = 0;
      this.activeDialogueEventId = null;
      this.idleQuietSec = 0;
      if (this.pendingZone1OutroCutscene) {
        this.pendingZone1OutroCutscene = false;
        this.startZone1OutroCutscene();
      }
      return;
    }
    this.dialogueHoldTimerSec = next.durationSec;
    this.traveler.showStoryBubble(next.text, next.durationSec);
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

  private startZone1OutroCutscene(): void {
    this.propulsion.clearCruiseHold();
    this.dismissTravelerBubble();
    this.roadStage.onExit();
    this.weatherEnv.setOutdoorVisible(false);
    this.traveler.container.visible = false;
    this.director.setStageMode('video_cutscene');

    const mapId = this.director.getActiveMap().manifest.id;
    const src = PackAssetLoader.resolvePackVideoUrl('maps', mapId, 'cutscenes/zone1_outro.mp4');
    const lang = this.storyDirector.getLanguage();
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
    this.storyDirector.unlockHover();
    this.traveler.setHoverMode(true);
    this.traveler.setExhaustedNoodleMode(false);
    const jumped = this.storyDirector.jumpToAct(2, true);
    this.director.setCurrentTU(jumped ? jumped.startTU : 15000);
    if (this.director.getStageMode() !== 'overworld_transition') {
      this.traveler.container.visible = true;
      this.traveler.setPosition(this.roadStage.getTravelerScreenX(), this.groundY);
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
