import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TauriBridge } from '@/bridge/TauriBridge';
import { ONBOARDING_SEEN_KEY } from '@/config/release';
import { EngineApp } from '@/core/EngineApp';
import { Act1CompletionModal } from '@/ui/Act1CompletionModal';
import { MenuBarPopover } from '@/ui/MenuBarPopover';
import { OnboardingModal } from '@/ui/OnboardingModal';
import { TravelerBubble } from '@/ui/TravelerBubble';
import type {
  JourneyTelemetrySnapshot,
  PopoverCommand,
  TravelerBubbleState,
} from '@/types';

const INITIAL_BUBBLE: TravelerBubbleState = {
  visible: false,
  screenX: 0,
  screenY: 0,
  title: '',
  subtitle: '',
  actionLabel: '路边歇一会儿',
  isResting: false,
};

const PopoverWindowView: React.FC = () => {
  const [telemetry, setTelemetry] = useState<JourneyTelemetrySnapshot | null>(null);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void TauriBridge.onJourneyStateSync((snapshot) => {
      if (!disposed) {
        setTelemetry(snapshot);
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const handleCommand = useCallback((cmd: PopoverCommand) => {
    void TauriBridge.dispatchPopoverCommand(cmd);
  }, []);

  return (
    <div className="pj-popover-window-root">
      <MenuBarPopover telemetry={telemetry} onCommand={handleCommand} isStandaloneWindow />
    </div>
  );
};

const DesktopCanvasView: React.FC = () => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<EngineApp | null>(null);

  const [bubble, setBubble] = useState<TravelerBubbleState>(INITIAL_BUBBLE);
  const [telemetry, setTelemetry] = useState<JourneyTelemetrySnapshot | null>(null);
  const [devPopoverOpen, setDevPopoverOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDING_SEEN_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [roadmapModalOpen, setRoadmapModalOpen] = useState(false);
  const [roadmapAct1Completed, setRoadmapAct1Completed] = useState(false);
  const [cutsceneVideo, setCutsceneVideo] = useState<{
    active: boolean;
    src: string | null;
    fallbackText: string;
  } | null>(null);
  const [videoLoadFailed, setVideoLoadFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const engine = new EngineApp(host, {
      onBubbleChange: setBubble,
      onTelemetryChange: setTelemetry,
      onCutsceneVideoChange: (state) => {
        setVideoLoadFailed(false);
        setCutsceneVideo(state);
      },
      onRoadmapPostcardChange: (open, completed) => {
        setRoadmapAct1Completed(completed);
        setRoadmapModalOpen(open);
      },
    });
    engineRef.current = engine;
    void engine.init().catch((err) => {
      console.error('[EngineApp] init failed:', err);
    });

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // In browser preview (non-Tauri), allow typing on the page to directly test pure-typing propulsion
  useEffect(() => {
    if (TauriBridge.isTauri()) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.length === 1) {
        engineRef.current?.handlePopoverCommand({ type: 'simulate_typing', deltaChars: 1 });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleDirectCommand = useCallback((cmd: PopoverCommand) => {
    if (cmd.type === 'open_roadmap_postcard') {
      setDevPopoverOpen(false);
    }
    engineRef.current?.handlePopoverCommand(cmd);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && telemetry?.immersiveFullscreen) {
        engineRef.current?.handlePopoverCommand({
          type: 'toggle_immersive_fullscreen',
          enabled: false,
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [telemetry?.immersiveFullscreen]);

  useEffect(() => {
    if (!TauriBridge.isTauri()) return;
    const modalActive = onboardingOpen || roadmapModalOpen;
    void TauriBridge.setPointerDragActive(modalActive);
    return () => {
      if (modalActive) {
        void TauriBridge.setPointerDragActive(false);
      }
    };
  }, [onboardingOpen, roadmapModalOpen]);

  const handleCompleteOnboarding = useCallback(() => {
    try {
      localStorage.setItem(ONBOARDING_SEEN_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setOnboardingOpen(false);
    engineRef.current?.handlePopoverCommand({ type: 'start_initial_prologue' });
  }, []);

  useEffect(() => {
    if (!cutsceneVideo?.active) return;
    if (!cutsceneVideo.src || videoLoadFailed) {
      const timer = window.setTimeout(() => {
        engineRef.current?.completeVideoCutscene();
      }, 2000);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [cutsceneVideo, videoLoadFailed]);

  return (
    <div className="pj-desktop-root">
      <div ref={hostRef} className="pj-canvas-host" />

      {cutsceneVideo?.active && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            background: '#000000',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'auto',
          }}
        >
          {cutsceneVideo.src && !videoLoadFailed ? (
            <video
              src={cutsceneVideo.src}
              muted
              autoPlay
              playsInline
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              onEnded={() => engineRef.current?.completeVideoCutscene()}
              onError={() => setVideoLoadFailed(true)}
            />
          ) : (
            <div
              style={{
                color: '#f5e8c7',
                fontFamily: '"Georgia", "PingFang SC", serif',
                fontSize: 28,
                letterSpacing: 1.5,
                textAlign: 'center',
                padding: 24,
              }}
            >
              {cutsceneVideo.fallbackText}
            </div>
          )}
        </div>
      )}

      {telemetry?.immersiveFullscreen && (
        <button
          type="button"
          onClick={() =>
            handleDirectCommand({ type: 'toggle_immersive_fullscreen', enabled: false })
          }
          style={{
            position: 'fixed',
            top: 14,
            left: 16,
            zIndex: 50,
            padding: '5px 11px',
            borderRadius: 999,
            border: '1px solid rgba(255, 255, 255, 0.25)',
            background: 'rgba(15, 20, 34, 0.56)',
            color: 'rgba(244, 240, 232, 0.9)',
            fontSize: 12,
            backdropFilter: 'blur(6px)',
            cursor: 'pointer',
            pointerEvents: 'auto',
          }}
        >
          {telemetry?.storyLanguage === 'en' ? '✕ Exit Fullscreen (Esc)' : '✕ 退出全屏 (Esc)'}
        </button>
      )}

      <TravelerBubble
        state={bubble}
        onToggleRest={() => engineRef.current?.toggleRestInteraction()}
        onClose={() => engineRef.current?.dismissTravelerBubble()}
      />

      <OnboardingModal
        visible={onboardingOpen}
        language={telemetry?.storyLanguage ?? 'zh'}
        onChangeLanguage={(lang) => handleDirectCommand({ type: 'story_set_language', lang })}
        onStart={handleCompleteOnboarding}
      />

      <Act1CompletionModal
        visible={roadmapModalOpen && !onboardingOpen}
        language={telemetry?.storyLanguage ?? 'zh'}
        act1Completed={roadmapAct1Completed || Boolean(telemetry?.act1Completed)}
        unlockedSkills={telemetry?.unlockedSkills ?? []}
        onClose={() => setRoadmapModalOpen(false)}
        onReplayChapter1={() => {
          setRoadmapModalOpen(false);
          handleDirectCommand({ type: 'story_reset_prologue' });
        }}
      />

      {/* Browser preview helper for opening the MenuBarPopover outside macOS System Tray */}
      {!TauriBridge.isTauri() && (
        <div className="pj-dev-tray-wrapper">
          <button
            type="button"
            className="pj-pixel-btn pj-dev-tray-toggle"
            onClick={() => setDevPopoverOpen((v) => !v)}
          >
            {telemetry?.storyLanguage === 'en' ? '🧭 Menu Panel' : '🧭 菜单栏面板'}
          </button>
          {devPopoverOpen && (
            <div className="pj-dev-popover-anchor">
              <MenuBarPopover telemetry={telemetry} onCommand={handleDirectCommand} />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const isPopover = params.get('view') === 'popover';
  return isPopover ? <PopoverWindowView /> : <DesktopCanvasView />;
};

export default App;
