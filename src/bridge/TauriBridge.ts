import type {
  ActivationResult,
  HitRegionsPayload,
  JourneyTelemetrySnapshot,
  MonitorInfo,
  PopoverCommand,
  StepBridgeStatus,
  StepDeltaPayload,
  StoryHistoryEntry,
  TypingDeltaPayload,
  WeatherSnapshot,
} from '@/types';

type UnlistenFn = () => void;

interface DiscoveredExternalPack {
  id: string;
  kind: 'map' | 'mount';
  manifest: Record<string, unknown>;
  data: Record<string, unknown>;
}

const CHANNEL_NAME = 'pixel-journey-desktop-bus';

/**
 * Clean abstraction over Tauri v2 IPC (`@tauri-apps/api`) with seamless browser
 * fallback (`BroadcastChannel` + localStorage) so the app can also be previewed in Vite.
 */
export class TauriBridge {
  private static readonly isTauriEnv =
    typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  private static browserBus: BroadcastChannel | null =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;

  private static readonly localListeners = new Map<string, Set<(payload: unknown) => void>>();

  public static isTauri(): boolean {
    return this.isTauriEnv;
  }

  private static async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    const core = await import('@tauri-apps/api/core');
    return core.invoke<T>(cmd, args);
  }

  private static async listen<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
    const evt = await import('@tauri-apps/api/event');
    return evt.listen<T>(event, (e) => handler(e.payload));
  }

  public static async updateHitRegions(regions: HitRegionsPayload): Promise<void> {
    if (!this.isTauriEnv) return;
    try {
      await this.invoke('update_hit_regions', { regions });
    } catch {
      // Ignore transient IPC errors during window teardown
    }
  }

  public static async setPointerDragActive(active: boolean): Promise<void> {
    if (!this.isTauriEnv) return;
    try {
      await this.invoke('set_pointer_drag_active', { active });
    } catch {
      // Ignore transient IPC errors during window teardown
    }
  }

  public static async setImmersiveFullscreen(enabled: boolean): Promise<void> {
    if (!this.isTauriEnv) return;
    try {
      await this.invoke('set_immersive_fullscreen', { enabled });
    } catch {
      // Ignore transient IPC errors during window teardown
    }
  }

  public static async scanExternalPacks(): Promise<DiscoveredExternalPack[]> {
    if (!this.isTauriEnv) return [];
    try {
      return await this.invoke<DiscoveredExternalPack[]>('scan_external_packs');
    } catch {
      return [];
    }
  }

  public static async readPackAssetDataUrl(
    kind: 'maps' | 'mounts',
    packId: string,
    relativePath: string
  ): Promise<string | null> {
    if (!this.isTauriEnv) return null;
    try {
      return await this.invoke<string | null>('read_pack_asset_data_url', {
        kind,
        packId,
        relativePath,
      });
    } catch {
      return null;
    }
  }

  public static async listUnlockedEntitlements(): Promise<string[]> {
    if (this.isTauriEnv) {
      try {
        return await this.invoke<string[]>('list_unlocked_entitlements');
      } catch {
        return ['chengdu_base', 'walk_default'];
      }
    }
    const stored = localStorage.getItem('pj_unlocked_packs');
    if (stored) {
      try {
        return JSON.parse(stored) as string[];
      } catch {
        // fall through
      }
    }
    return ['chengdu_base', 'walk_default'];
  }

  public static async verifyActivationCode(code: string): Promise<ActivationResult> {
    if (this.isTauriEnv) {
      return this.invoke<ActivationResult>('verify_activation_code', { code });
    }

    const normalized = code.trim().toUpperCase();
    const current = new Set(await this.listUnlockedEntitlements());
    if (normalized === 'PJ-KYOTO-DEMO') {
      current.add('kyoto_dlc');
      const unlockedPacks = Array.from(current);
      localStorage.setItem('pj_unlocked_packs', JSON.stringify(unlockedPacks));
      this.emitLocalBrowserEvent('entitlements-updated', unlockedPacks);
      this.browserBus?.postMessage({ event: 'entitlements-updated', payload: unlockedPacks });
      return {
        valid: true,
        packId: 'kyoto_dlc',
        kind: 'map',
        message: '激活成功：已解锁 kyoto_dlc',
        unlockedPacks,
      };
    }
    if (normalized === 'PJ-BIKE-DEMO') {
      current.add('retro_bike_dlc');
      const unlockedPacks = Array.from(current);
      localStorage.setItem('pj_unlocked_packs', JSON.stringify(unlockedPacks));
      this.emitLocalBrowserEvent('entitlements-updated', unlockedPacks);
      this.browserBus?.postMessage({ event: 'entitlements-updated', payload: unlockedPacks });
      return {
        valid: true,
        packId: 'retro_bike_dlc',
        kind: 'mount',
        message: '激活成功：已解锁 retro_bike_dlc',
        unlockedPacks,
      };
    }
    return {
      valid: false,
      packId: null,
      kind: null,
      message: '激活码无效（示例：PJ-KYOTO-DEMO / PJ-BIKE-DEMO）',
      unlockedPacks: Array.from(current),
    };
  }

  public static async setWeatherLocation(
    latitude: number,
    longitude: number,
    cityName: string
  ): Promise<WeatherSnapshot | null> {
    if (this.isTauriEnv) {
      try {
        return await this.invoke<WeatherSnapshot>('set_weather_location', {
          latitude,
          longitude,
          cityName,
        });
      } catch {
        return null;
      }
    }
    return null;
  }

  public static async fetchWeatherNow(): Promise<WeatherSnapshot | null> {
    if (this.isTauriEnv) {
      try {
        return await this.invoke<WeatherSnapshot>('fetch_weather_now');
      } catch {
        return null;
      }
    }
    return null;
  }

  public static async getStepStatus(): Promise<StepBridgeStatus> {
    if (this.isTauriEnv) {
      return this.invoke<StepBridgeStatus>('get_step_status');
    }
    return {
      enabled: false,
      sourcePath: null,
      todaySteps: 0,
      lastSyncDate: new Date().toISOString().slice(0, 10),
    };
  }

  public static async setStepSyncEnabled(enabled: boolean): Promise<StepBridgeStatus> {
    if (this.isTauriEnv) {
      return this.invoke<StepBridgeStatus>('set_step_sync_enabled', { enabled });
    }
    return {
      enabled,
      sourcePath: null,
      todaySteps: 0,
      lastSyncDate: new Date().toISOString().slice(0, 10),
    };
  }

  public static async injectDebugSteps(deltaSteps: number): Promise<void> {
    if (this.isTauriEnv) {
      await this.invoke('inject_debug_steps', { deltaSteps });
      return;
    }
    const payload: StepDeltaPayload = {
      deltaSteps,
      totalSteps: deltaSteps,
      source: 'steps',
      timestampMs: Date.now(),
    };
    this.emitLocalBrowserEvent('step-delta', payload);
    this.browserBus?.postMessage({ event: 'step-delta', payload });
  }

  public static async syncStepsNow(): Promise<void> {
    if (this.isTauriEnv) {
      await this.invoke('sync_steps_now');
    }
  }

  public static async emitSimulatedTyping(deltaChars: number): Promise<void> {
    if (this.isTauriEnv) {
      await this.invoke('emit_simulated_typing', { deltaChars });
      return;
    }
    const payload: TypingDeltaPayload = {
      deltaChars,
      timestampMs: Date.now(),
      source: 'typing',
    };
    this.emitLocalBrowserEvent('typing-delta', payload);
    this.browserBus?.postMessage({ event: 'typing-delta', payload });
  }

  public static async dispatchPopoverCommand(command: PopoverCommand): Promise<void> {
    if (this.isTauriEnv) {
      await this.invoke('dispatch_popover_command', { command });
      return;
    }
    this.emitLocalBrowserEvent('popover-command', command);
    this.browserBus?.postMessage({ event: 'popover-command', payload: command });
  }

  public static async publishJourneyState(snapshot: JourneyTelemetrySnapshot): Promise<void> {
    if (this.isTauriEnv) {
      await this.invoke('publish_journey_state', { snapshot });
      return;
    }
    this.emitLocalBrowserEvent('journey-state-sync', snapshot);
    this.browserBus?.postMessage({ event: 'journey-state-sync', payload: snapshot });
  }

  public static async hideTrayPopover(): Promise<void> {
    if (this.isTauriEnv) {
      await this.invoke('hide_tray_popover');
    }
  }

  public static async getMonitors(): Promise<MonitorInfo[]> {
    if (this.isTauriEnv) {
      return this.invoke<MonitorInfo[]>('get_monitors');
    }
    return [
      {
        index: 0,
        name: 'Primary Display',
        isPrimary: true,
        position: { x: 0, y: 0 },
        size: { width: window.innerWidth, height: window.innerHeight },
        scaleFactor: window.devicePixelRatio || 1,
      },
    ];
  }

  public static async moveToMonitor(index: number): Promise<MonitorInfo | null> {
    if (this.isTauriEnv) {
      return this.invoke<MonitorInfo>('move_to_monitor', { index });
    }
    return null;
  }

  public static async onMonitorChanged(handler: (m: MonitorInfo) => void): Promise<UnlistenFn> {
    if (this.isTauriEnv) {
      return this.listen<MonitorInfo>('monitor-changed', handler);
    }
    return () => {};
  }

  public static async loadStoryHistory(): Promise<StoryHistoryEntry[]> {
    if (this.isTauriEnv) {
      return this.invoke<StoryHistoryEntry[]>('load_story_history');
    }
    try {
      const raw = localStorage.getItem('pj_story_history_v1');
      return raw ? (JSON.parse(raw) as StoryHistoryEntry[]) : [];
    } catch {
      return [];
    }
  }

  public static async appendStoryHistory(entry: StoryHistoryEntry): Promise<StoryHistoryEntry[]> {
    if (this.isTauriEnv) {
      return this.invoke<StoryHistoryEntry[]>('append_story_history', { entry });
    }
    const existing = await this.loadStoryHistory();
    const idx = existing.findIndex((item) => item.id === entry.id);
    if (idx >= 0) {
      existing[idx] = entry;
    } else {
      existing.push(entry);
    }
    try {
      localStorage.setItem('pj_story_history_v1', JSON.stringify(existing));
    } catch {
      // Ignore
    }
    return existing;
  }

  public static async onTypingDelta(handler: (p: TypingDeltaPayload) => void): Promise<UnlistenFn> {
    if (this.isTauriEnv) {
      return this.listen<TypingDeltaPayload>('typing-delta', handler);
    }
    return this.subscribeBrowserBus<TypingDeltaPayload>('typing-delta', handler);
  }

  public static async onStepDelta(handler: (p: StepDeltaPayload) => void): Promise<UnlistenFn> {
    if (this.isTauriEnv) {
      return this.listen<StepDeltaPayload>('step-delta', handler);
    }
    return this.subscribeBrowserBus<StepDeltaPayload>('step-delta', handler);
  }

  public static async onWeatherUpdate(handler: (p: WeatherSnapshot) => void): Promise<UnlistenFn> {
    if (this.isTauriEnv) {
      return this.listen<WeatherSnapshot>('weather-update', handler);
    }
    return this.subscribeBrowserBus<WeatherSnapshot>('weather-update', handler);
  }

  public static async onPopoverCommand(handler: (p: PopoverCommand) => void): Promise<UnlistenFn> {
    if (this.isTauriEnv) {
      return this.listen<PopoverCommand>('popover-command', handler);
    }
    return this.subscribeBrowserBus<PopoverCommand>('popover-command', handler);
  }

  public static async onJourneyStateSync(
    handler: (p: JourneyTelemetrySnapshot) => void
  ): Promise<UnlistenFn> {
    if (this.isTauriEnv) {
      return this.listen<JourneyTelemetrySnapshot>('journey-state-sync', handler);
    }
    return this.subscribeBrowserBus<JourneyTelemetrySnapshot>('journey-state-sync', handler);
  }

  public static async onEntitlementsUpdated(
    handler: (unlocked: string[]) => void
  ): Promise<UnlistenFn> {
    if (this.isTauriEnv) {
      return this.listen<string[]>('entitlements-updated', handler);
    }
    return this.subscribeBrowserBus<string[]>('entitlements-updated', handler);
  }

  private static emitLocalBrowserEvent<T>(eventName: string, payload: T): void {
    const set = this.localListeners.get(eventName);
    if (!set) return;
    for (const fn of set) {
      fn(payload);
    }
  }

  private static subscribeBrowserBus<T>(eventName: string, handler: (payload: T) => void): UnlistenFn {
    let set = this.localListeners.get(eventName);
    if (!set) {
      set = new Set();
      this.localListeners.set(eventName, set);
    }
    const wrapped = handler as (payload: unknown) => void;
    set.add(wrapped);

    const listener = (msg: MessageEvent<{ event: string; payload: T }>) => {
      if (msg.data?.event === eventName) {
        handler(msg.data.payload);
      }
    };
    this.browserBus?.addEventListener('message', listener);

    return () => {
      this.localListeners.get(eventName)?.delete(wrapped);
      this.browserBus?.removeEventListener('message', listener);
    };
  }
}
