export type PacePresetKey = 'leisure' | 'standard' | 'brisk';

export type WeatherCondition = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog' | 'windy';

export type TimeOfDayPreview = 'auto' | 'day' | 'dusk' | 'night';

export type StageMode =
  | 'prologue'
  | 'road'
  | 'landmark_interior'
  | 'airport_cutscene'
  | 'overworld_transition'
  | 'siguniang_cg'
  | 'video_cutscene';

export type SkillId =
  | 'bronze_starlight'
  | 'cute_fortune'
  | 'spicy_flight_proto'
  | 'chili_thruster'
  | 'wind_glide'
  | 'mini_fireball'
  | 'head_toss';

export interface BilingualText {
  zh: string;
  en: string;
}

export interface ChapterSegmentSpec {
  id: string;
  label: BilingualText;
  asset: string;
  startTU: number;
  endTU: number;
}

export interface ChapterNpcSpec {
  id: string;
  name: BilingualText;
  sheet: string;
  kind: 'static_cell' | 'anim_row';
  row: number;
  col: number;
  frames?: number;
  fps?: number;
  gridCols?: number;
  gridRows?: number;
  triggerTU: number;
  facing?: 1 | -1;
  patrolRangeTU?: number;
  displayHeight?: number;
  depthOffsetY?: number;
  depthScale?: number;
  behavior?: 'static' | 'showcase' | 'oncoming_walk';
  minTU?: number;
  maxTU?: number;
  walkSpeedTU?: number;
  panelIndex?: number;
  panelFrac?: number;
}

export interface StoryAct {
  act: number;
  id: string;
  title: BilingualText;
  startTU: number;
  endTU: number;
  midLayer: string;
  overworldPoint: { x: number; y: number };
  nightMode?: boolean;
  forcedStarryNight?: boolean;
  segments?: ChapterSegmentSpec[];
  npcs?: ChapterNpcSpec[];
  sponsorSlot?: {
    slotId: string;
    label: string;
    brandName: string;
  };
}

export type TravelerVisualVariant = 'bare' | 'twig' | 'exhausted' | 'mask';

export type StoryVisualAction =
  | { type: 'set_traveler_variant'; variant: TravelerVisualVariant }
  | { type: 'show_prop'; asset: string; label?: BilingualText; durationSec?: number }
  | { type: 'show_cg'; asset: string; fallbackTitle?: BilingualText; fadeSec?: number }
  | { type: 'hide_cg'; fadeSec?: number }
  | { type: 'set_tree_lit'; lit: boolean; litAsset?: string; fadeSec?: number }
  | { type: 'play_frames'; dir: string; fps?: number; onlyIfRealFrames?: boolean }
  | { type: 'set_broom_gag_frame'; frame: 1 | 2 | 3 | null }
  | { type: 'set_back_view'; active: boolean }
  | { type: 'twig_spark_fizzle' }
  | { type: 'bamboo_guide_firefly'; durationSec?: number }
  | { type: 'vanishing_passerby'; phase: 'appear' | 'vanish' }
  | { type: 'head_toss_stinger'; phase: 'lean_in' | 'throw' | 'reset' };

export interface StoryBeatLine {
  speaker: BilingualText;
  text: BilingualText;
  durationSec?: number;
  popup?: {
    text: string;
    shakePx?: number;
    color?: string;
  };
  goggleExpr?: 0 | 1 | 2 | 3 | 4 | 5;
  actions?: StoryVisualAction[];
}

export interface StoryBeatEvent {
  id: string;
  act: number;
  triggerTU: number;
  effect: string;
  durationSec: number;
  title?: BilingualText;
  bubble: BilingualText;
  lines?: StoryBeatLine[];
  actions?: StoryVisualAction[];
  videoFrames?: {
    dir: string;
    fps?: number;
    onlyIfRealFrames?: boolean;
    introTitle?: BilingualText;
    introSub?: BilingualText;
    outroTitle?: BilingualText;
    outroSub?: BilingualText;
    slowMoWindows?: Array<{
      startFrame: number;
      endFrame: number;
      speed: number;
      zoom?: number;
      popupFrame?: number;
      popupText?: string;
    }>;
  };
  unlockSkill?: {
    id: SkillId;
    name: BilingualText;
  };
}

export interface StoryHistoryEntry {
  id: string;
  act: number;
  triggerTU: number;
  timestampMs: number;
}

export interface StoryData {
  totalWords: number;
  overworldMap: string;
  finaleCG: string;
  prologue: {
    durationSec: number;
    caption: BilingualText;
    introFramesDir?: string;
    videoDurationSec?: number;
    titleMain?: string;
    titleSub?: string;
  };
  acts: StoryAct[];
  events: StoryBeatEvent[];
  easterEgg: {
    localTime: string;
    minTodayWords: number;
    maxTodayWords: number;
    durationSec: number;
    cg: string;
    title: BilingualText;
    caption: BilingualText;
  };
}

export interface BalanceConfig {
  canvas: {
    logicalWidth: number;
    logicalHeight: number;
    groundY: number;
  };
  performance: {
    activeFps: number;
    idleFps: number;
    idleThresholdMs: number;
  };
  propulsion: {
    charsPerWord: number;
    kType: number;
    dailyWordSoftCap: number;
    wordSoftCapMultiplier: number;
    kStep: number;
    dailyStepSoftCap: number;
    stepSoftCapMultiplier: number;
    maxWalkSpeedTU: number;
    pacePresets: Record<PacePresetKey, { label: string; speedMultiplier: number }>;
  };
  antiPaste: {
    burstWindowMs: number;
    maxBurstChars: number;
  };
  journey: {
    pixelsPerTU: number;
    airportApproachDistanceTU: number;
    replaySpeedMultiplier: number;
  };
  weather: {
    refreshIntervalMinutes: number;
    defaultLatitude: number;
    defaultLongitude: number;
  };
}

export interface MapPackManifest {
  id: string;
  name: string;
  country: string;
  cityCode: string;
  version: string;
  isFree: boolean;
  description: string;
  location: {
    latitude: number;
    longitude: number;
  };
  routeFile: string;
}

export interface LandmarkSpot {
  id: string;
  x: number;
  label: string;
}

export type LandmarkActionType =
  | 'walk_to'
  | 'eat_local_food'
  | 'rest_and_sip'
  | 'buy_ticket'
  | 'watch_panda'
  | 'pray_blessing';

export interface LandmarkBehaviorStep {
  action: LandmarkActionType;
  targetSpotId: string;
  durationSec: number;
  bubbleText: string;
}

export interface LandmarkAssets {
  gate?: string;
  interiorBackground?: string;
}

export interface LandmarkDefinition {
  id: string;
  name: string;
  triggerTU: number;
  gateStyle: string;
  interiorTheme: string;
  interiorPalette: {
    wall: string;
    floor: string;
    accent: string;
    lantern: string;
  };
  spots: LandmarkSpot[];
  behaviorSequence: LandmarkBehaviorStep[];
  assets?: LandmarkAssets;
}

export interface AmbientNpcSpec {
  id: string;
  name: string;
  style: string;
  minTU: number;
  maxTU: number;
  speed: number;
}

export interface MapRouteAssets {
  sky?: string;
  skyOvercast?: string;
  skyNight?: string;
  farHill?: string;
  midScenery?: string;
  road?: string;
  airportGate?: string;
}

export interface MapRouteData {
  totalTU: number;
  airportName: string;
  palette: {
    skyTop: string;
    skyBottom: string;
    farHill: string;
    midHill: string;
    roadTop: string;
    roadBody: string;
    accent: string;
    foliage: string;
  };
  sceneryTheme: string;
  ambientNpcs: AmbientNpcSpec[];
  landmarks: LandmarkDefinition[];
  assets?: MapRouteAssets;
  chapterSegments?: ChapterSegmentSpec[];
}

export interface MapPack {
  manifest: MapPackManifest;
  route: MapRouteData;
}

export interface MountPackManifest {
  id: string;
  name: string;
  version: string;
  isFree: boolean;
  description: string;
  mountFile: string;
}

export interface MountSpriteAnimSpec {
  row: number;
  startCol?: number;
  frames: number;
  fps: number;
}

export interface MountAssets {
  spriteSheet?: string;
  rainSpriteSheet?: string;
  twigSpriteSheet?: string;
  exhaustedSpriteSheet?: string;
  maskSpriteSheet?: string;
  variantFrameWidth?: number;
  frameWidth?: number;
  frameHeight?: number;
  rainFrameWidth?: number;
  rainFrameHeight?: number;
  rainDisplayHeight?: number;
  idleActionsSheet?: string;
  idleActionsFrameWidth?: number;
  idleActionsFrameHeight?: number;
  idleActionsDisplayHeight?: number;
  spicyFlySheet?: string;
  spicyFlyFrameWidth?: number;
  spicyFlyFrameHeight?: number;
  spicyFlyDisplayHeight?: number;
  animations?: Partial<Record<'idle' | 'walk' | 'rest' | 'eat' | 'pray' | 'wave', MountSpriteAnimSpec>>;
  singleSprite?: string;
  mountSprite?: string;
  displayHeight?: number;
}

export interface MountData {
  id: string;
  kind: 'foot' | 'bicycle' | 'custom';
  speedBonus: number;
  bobAmplitudePx: number;
  strideFrequency: number;
  supportsRainGear: boolean;
  rainGearStyle: 'umbrella' | 'raincoat' | 'none';
  palette: {
    hat: string;
    skin: string;
    coat: string;
    pants: string;
    backpack: string;
    umbrella: string;
    vehicleFrame?: string;
    vehicleWheel?: string;
  };
  assets?: MountAssets;
}

export interface MountPack {
  manifest: MountPackManifest;
  data: MountData;
}

export interface WeatherSnapshot {
  temperatureC: number;
  windSpeedKmh: number;
  weatherCode: number;
  condition: WeatherCondition;
  cityName: string;
  updatedAtMs: number;
  isFallback: boolean;
}

export interface HitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HitRegionsPayload {
  traveler: HitRect | null;
  thermometer: HitRect | null;
  bubble: HitRect | null;
}

export interface TypingDeltaPayload {
  deltaChars: number;
  timestampMs: number;
  source: 'typing';
}

export interface StepDeltaPayload {
  deltaSteps: number;
  totalSteps: number;
  source: 'steps';
  timestampMs: number;
}

export interface StepBridgeStatus {
  enabled: boolean;
  sourcePath: string | null;
  todaySteps: number;
  lastSyncDate: string;
}

export interface ActivationResult {
  valid: boolean;
  packId: string | null;
  kind: string | null;
  message: string;
  unlockedPacks: string[];
}

export interface ReplayEventRecord {
  timestampMs: number;
  type: 'distance_node' | 'landmark_visit' | 'city_loop' | 'airport_transfer' | 'step_sync';
  mapId: string;
  tu: number;
  deltaTU?: number;
  landmarkId?: string;
  landmarkName?: string;
  targetMapId?: string;
  source?: 'typing' | 'steps';
}

export interface TravelerBubbleState {
  visible: boolean;
  screenX: number;
  screenY: number;
  title: string;
  subtitle: string;
  actionLabel: string;
  isResting: boolean;
  language?: 'zh' | 'en';
}

export interface MonitorInfo {
  index: number;
  name: string;
  isPrimary: boolean;
  position: { x: number; y: number };
  size: { width: number; height: number };
  scaleFactor: number;
}

export interface JourneyTelemetrySnapshot {
  currentMapId: string;
  currentMapName: string;
  currentCountry: string;
  currentMountId: string;
  currentMountName: string;
  stageMode: StageMode;
  currentTU: number;
  totalTU: number;
  pendingTU: number;
  todayTU: number;
  todayWords: number;
  todaySteps: number;
  loopCount: number;
  nextLandmarkName: string | null;
  nextLandmarkDistanceTU: number | null;
  activeLandmarkName: string | null;
  pendingAirportTargetName: string | null;
  pacePreset: PacePresetKey;
  isReplaying: boolean;
  replayEventCount: number;
  currentFpsTarget: number;
  isIdle: boolean;
  weather: WeatherSnapshot;
  unlockedPacks: string[];
  availableMaps: Array<{ id: string; name: string; country: string; isFree: boolean; unlocked: boolean }>;
  availableMounts: Array<{ id: string; name: string; isFree: boolean; unlocked: boolean }>;
  stepSyncEnabled: boolean;
  thermometerVisible: boolean;
  thermometerLocked: boolean;
  timePreview: TimeOfDayPreview;
  currentActNumber: number;
  currentActTitle: string;
  unlockedSkills: SkillId[];
  miniFireballReadyToday: boolean;
  headTossReady?: boolean;
  goggleUnlocked: boolean;
  act1Completed?: boolean;
  autoWalkActive?: boolean;
  autoWalkSpeed?: 1 | 3;
  storyLanguage: 'zh' | 'en';
  monitors: MonitorInfo[];
  activeMonitorIndex: number;
  immersiveFullscreen: boolean;
  storyHistory: StoryHistoryEntry[];
  storyJournalItems: Array<{
    id: string;
    act: number;
    triggerTU: number;
    title: string;
    summary: string;
    timestampMs: number;
  }>;
}

export type PopoverCommand =
  | { type: 'start_replay' }
  | { type: 'stop_replay' }
  | { type: 'switch_map'; mapId: string }
  | { type: 'switch_mount'; mountId: string }
  | { type: 'set_pace'; pace: PacePresetKey }
  | { type: 'inject_steps'; deltaSteps: number }
  | { type: 'simulate_typing'; deltaChars: number }
  | { type: 'toggle_step_sync'; enabled: boolean }
  | { type: 'sync_steps_now' }
  | { type: 'refresh_weather' }
  | { type: 'set_weather_debug'; condition: WeatherCondition }
  | { type: 'refresh_entitlements'; unlockedPacks: string[] }
  | { type: 'toggle_thermometer_visible'; visible: boolean }
  | { type: 'toggle_thermometer_locked'; locked: boolean }
  | { type: 'reset_thermometer_position' }
  | { type: 'set_time_preview'; time: TimeOfDayPreview }
  | { type: 'story_reset_prologue' }
  | { type: 'story_jump_act'; actNumber: number }
  | { type: 'story_trigger_spicy_fly' }
  | { type: 'story_preview_easter_egg' }
  | { type: 'story_set_language'; lang: 'zh' | 'en' }
  | { type: 'move_to_monitor'; index: number }
  | { type: 'cycle_monitor' }
  | { type: 'story_jump_tu'; tu: number }
  | { type: 'story_replay_beat'; eventId: string }
  | { type: 'story_trigger_head_drop_egg' }
  | { type: 'toggle_immersive_fullscreen'; enabled: boolean }
  | { type: 'cast_mini_fireball' }
  | { type: 'cast_head_toss' }
  | { type: 'open_roadmap_postcard' }
  | { type: 'start_initial_prologue' }
  | { type: 'story_toggle_auto_walk'; enabled: boolean; fromStart?: boolean }
  | { type: 'story_set_auto_walk_speed'; speed: 1 | 3 };
