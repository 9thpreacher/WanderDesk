import { Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { PackAssetLoader } from '@/core/PackAssetLoader';

export interface FrameSlowMoWindow {
  startFrame: number;
  endFrame: number;
  speed: number;
  zoom?: number;
  popupFrame?: number;
  popupText?: string;
}

export interface FrameSequenceOptions {
  dir: string;
  fps?: number;
  onlyIfRealFrames?: boolean;
  introTitle?: string;
  introSub?: string;
  outroTitle?: string;
  outroSub?: string;
  slowMoWindows?: FrameSlowMoWindow[];
  onPopupMoment?: (text: string) => void;
  onOutroMidpoint?: () => void;
  onComplete?: () => void;
}

type FrameSeqPhase = 'idle' | 'intro' | 'playing' | 'outro';

/**
 * Independent data-driven story action overlay & backdrop layer (`Plan B`).
 * Renders optional non-bubble visual instructions without altering `SceneryRoadStage`:
 * - Sacred Tree Dim <-> Lit cross-fade backdrop (`backdropContainer`)
 * - Full-screen CG fade-in/out with graceful fallback card (`overlayContainer`)
 * - Small prop icon popups (`bamboo_twig`, `bronze_earrings`, `cowries`, `mask`, `feather`)
 * - Configurable streaming frame-sequence player with optional battle intro/outro curtains
 */
export class StoryActionLayer {
  public readonly backdropContainer = new Container();
  public readonly overlayContainer = new Container();

  private logicalWidth: number;
  private logicalHeight: number;
  private fullscreenMode = true;

  // 1. Sacred Tree Dim <-> Lit cross-fade backdrop (aligned with shenshu segment TU 13100..15000)
  private treeLitSprite: Sprite | null = null;
  private treeTargetAlpha = 0;
  private treeFadeRate = 0.7;
  private treeLoadToken = 0;
  private treeWorldStartTU = 13350;
  private treeWorldEndTU = 15000;

  // 2. Fullscreen CG overlay + fallback card + cinema subtitle card
  private readonly cgContainer = new Container();
  private readonly cgFallbackBg = new Graphics();
  private readonly cgFallbackLabel: Text;
  private cgSprite: Sprite | null = null;
  private cgTargetAlpha = 0;
  private cgFadeRate = 1.4;
  private cgLoadToken = 0;
  private readonly cgSubtitleContainer = new Container();
  private readonly cgSubtitleBg = new Graphics();
  private readonly cgSubtitleText: Text;
  private cgSubtitleRawText = '';

  // 3. Small prop popup badge
  private readonly propContainer = new Container();
  private readonly propBg = new Graphics();
  private readonly propSprite = new Sprite();
  private readonly propLabel: Text;
  private propTimerSec = 0;
  private propTotalSec = 3.2;
  private propAnchorX = 0;
  private propAnchorY = 0;
  private propLoadToken = 0;

  // 4. Configurable streaming frame-sequence player (assets/zone1/video_frames/*)
  private readonly frameSeqContainer = new Container();
  private readonly frameSeqBackdrop = new Graphics();
  private readonly frameSeqSprite = new Sprite();
  private readonly frameSeqCurtain = new Container();
  private readonly frameSeqCurtainBg = new Graphics();
  private readonly frameSeqCurtainAccent = new Graphics();
  private readonly frameSeqCurtainTitle: Text;
  private readonly frameSeqCurtainSub: Text;
  private frameSeqUrls: string[] = [];
  private frameSeqCache = new Map<number, Texture>();
  private frameSeqInFlight = new Set<number>();
  private frameSeqLastDrawnIdx = -1;
  private frameSeqPhase: FrameSeqPhase = 'idle';
  private frameSeqPhaseElapsed = 0;
  private frameSeqActive = false;
  private frameSeqIsPlaceholderOnly = false;
  private frameSeqElapsed = 0;
  private frameSeqFps = 12;
  private frameSeqIntroTitle = '';
  private frameSeqIntroSub = '';
  private frameSeqOutroTitle = '';
  private frameSeqOutroSub = '';
  private frameSeqOutroMidpointFired = false;
  private frameSeqOnOutroMidpoint: (() => void) | null = null;
  private frameSeqOnComplete: (() => void) | null = null;
  private frameSeqSlowMoWindows: FrameSlowMoWindow[] = [];
  private frameSeqFiredPopupFrames = new Set<number>();
  private frameSeqOnPopupMoment: ((text: string) => void) | null = null;
  private frameSeqZoom = 1.0;
  private frameSeqLoadToken = 0;

  // 5. Bamboo Forest Guiding Golden Firefly Orb
  private readonly guideFireflyGfx = new Graphics();
  private guideFireflyTimerSec = 0;
  private guideFireflyTotalSec = 9.0;
  private guideFireflyBaseX = 0;
  private guideFireflyBaseY = 0;

  // 6. Vanishing Bronze-Mask Passerby (zulin3 mysterious encounter before T1.3)
  private readonly vanishContainer = new Container();
  private readonly vanishSprite = new Sprite(Texture.EMPTY);
  private readonly vanishDustGfx = new Graphics();
  private vanishState: 'hidden' | 'present' | 'vanishing' = 'hidden';
  private vanishTimerSec = 0;
  private vanishAnchorX = 0;
  private vanishAnchorY = 0;
  private vanishTexLoaded = false;
  private vanishTexLoading = false;

  // 7. Post-Credits Stinger top-center pill banner
  private readonly stingerBanner = new Container();
  private readonly stingerBannerBg = new Graphics();
  private readonly stingerBannerText: Text;
  private stingerBannerTimerSec = 0;
  private stingerBannerTotalSec = 10;

  private animTime = 0;

  constructor(logicalWidth: number, logicalHeight: number) {
    this.logicalWidth = logicalWidth;
    this.logicalHeight = logicalHeight;

    // CG Layer
    this.cgFallbackLabel = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Display", sans-serif',
        fontSize: 32,
        fontWeight: '600',
        fill: 0xffe49c,
        stroke: { color: 0x161826, width: 5 },
      }),
    });
    this.cgFallbackLabel.anchor.set(0.5);
    this.cgContainer.addChild(this.cgFallbackBg);
    this.cgContainer.addChild(this.cgFallbackLabel);
    this.cgContainer.alpha = 0;
    this.cgContainer.visible = false;

    // Cinema subtitle card rendered above fullscreen CG
    this.cgSubtitleText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Text", "Hiragino Sans GB", sans-serif',
        fontSize: 28,
        fontWeight: '600',
        fill: 0xfff8e7,
        align: 'center',
        wordWrap: true,
        breakWords: true,
        wordWrapWidth: Math.max(420, Math.min(1040, logicalWidth - 180)),
        lineHeight: 40,
      }),
    });
    this.cgSubtitleText.anchor.set(0.5);
    this.cgSubtitleContainer.addChild(this.cgSubtitleBg);
    this.cgSubtitleContainer.addChild(this.cgSubtitleText);
    this.cgSubtitleContainer.alpha = 0;
    this.cgSubtitleContainer.visible = false;

    // Prop Popup Badge
    this.propSprite.anchor.set(0.5);
    this.propLabel = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Text", sans-serif',
        fontSize: 18,
        fontWeight: '600',
        fill: 0xfff6dc,
        stroke: { color: 0x211914, width: 3 },
      }),
    });
    this.propLabel.anchor.set(0.5, 0);
    this.propContainer.addChild(this.propBg);
    this.propContainer.addChild(this.propSprite);
    this.propContainer.addChild(this.propLabel);
    this.propContainer.visible = false;

    // Frame Sequence Player Layer + 入战场/出战场 Transition Curtain
    this.frameSeqSprite.anchor.set(0.5);
    this.frameSeqCurtainTitle = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Display", Georgia, serif',
        fontSize: 44,
        fontWeight: '700',
        letterSpacing: 3,
        fill: 0xfbe19c,
        stroke: { color: 0x161210, width: 5 },
      }),
    });
    this.frameSeqCurtainTitle.anchor.set(0.5);
    this.frameSeqCurtainSub = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Text", sans-serif',
        fontSize: 22,
        fontWeight: '500',
        letterSpacing: 1.5,
        fill: 0xe9dfd0,
        stroke: { color: 0x121114, width: 3 },
      }),
    });
    this.frameSeqCurtainSub.anchor.set(0.5);
    this.frameSeqCurtain.addChild(this.frameSeqCurtainBg);
    this.frameSeqCurtain.addChild(this.frameSeqCurtainAccent);
    this.frameSeqCurtain.addChild(this.frameSeqCurtainTitle);
    this.frameSeqCurtain.addChild(this.frameSeqCurtainSub);
    this.frameSeqCurtain.visible = false;

    this.frameSeqContainer.addChild(this.frameSeqBackdrop);
    this.frameSeqContainer.addChild(this.frameSeqSprite);
    this.frameSeqContainer.addChild(this.frameSeqCurtain);
    this.frameSeqContainer.visible = false;

    // Guiding Firefly & Vanishing Passerby (rendered behind CG/frame-seq overlays)
    this.vanishSprite.anchor.set(0.5, 1.0);
    this.vanishContainer.addChild(this.vanishSprite);
    this.vanishContainer.addChild(this.vanishDustGfx);
    this.vanishContainer.visible = false;

    // Post-Credits Stinger Banner
    this.stingerBannerText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: '"PingFang SC", "SF Pro Display", serif',
        fontSize: 20,
        fontWeight: '600',
        letterSpacing: 2,
        fill: 0xfbe19c,
      }),
    });
    this.stingerBannerText.anchor.set(0.5);
    this.stingerBanner.addChild(this.stingerBannerBg);
    this.stingerBanner.addChild(this.stingerBannerText);
    this.stingerBanner.visible = false;

    this.overlayContainer.addChild(this.guideFireflyGfx);
    this.overlayContainer.addChild(this.vanishContainer);
    this.overlayContainer.addChild(this.cgContainer);
    this.overlayContainer.addChild(this.cgSubtitleContainer);
    this.overlayContainer.addChild(this.propContainer);
    this.overlayContainer.addChild(this.stingerBanner);
    this.overlayContainer.addChild(this.frameSeqContainer);
  }

  public updateLogicalSize(width: number, height: number, fullscreenMode: boolean): void {
    this.logicalWidth = Math.max(320, width);
    this.logicalHeight = Math.max(240, height);
    this.fullscreenMode = fullscreenMode;
    this.layoutCG();
    this.layoutCgSubtitle();
    this.layoutFrameSequence();
  }

  public setTreeLit(
    lit: boolean,
    packId: string,
    litAsset = 'chapters/act1/shenshu.jpeg',
    fadeSec = 1.4
  ): void {
    this.treeTargetAlpha = lit ? 1 : 0;
    this.treeFadeRate = 1 / Math.max(0.2, fadeSec);
    if (!lit && !this.treeLitSprite) {
      return;
    }
    if (this.treeLitSprite) {
      this.treeLitSprite.visible = true;
      return;
    }

    const token = ++this.treeLoadToken;
    void PackAssetLoader.loadPackTexture('maps', packId, litAsset).then((tex) => {
      if (token !== this.treeLoadToken || !tex) return;
      const sp = new Sprite(tex);
      sp.alpha = 0;
      sp.visible = this.treeTargetAlpha > 0;
      this.backdropContainer.removeChildren();
      this.backdropContainer.addChild(sp);
      this.treeLitSprite = sp;
    });
  }

  public showCG(
    packId: string,
    asset: string,
    fallbackTitle = '',
    fadeSec = 0.7
  ): void {
    this.cgTargetAlpha = 1;
    this.cgFadeRate = 1 / Math.max(0.2, fadeSec);
    this.cgContainer.visible = true;
    this.cgFallbackLabel.text = fallbackTitle;

    const token = ++this.cgLoadToken;
    void PackAssetLoader.loadPackTexture('maps', packId, asset).then((tex) => {
      if (token !== this.cgLoadToken) return;
      if (this.cgSprite) {
        this.cgSprite.destroy();
        this.cgSprite = null;
      }
      if (tex) {
        const sp = new Sprite(tex);
        sp.anchor.set(0.5);
        this.cgContainer.addChild(sp);
        this.cgSprite = sp;
        this.cgFallbackBg.visible = false;
        this.cgFallbackLabel.visible = false;
      } else {
        this.cgFallbackBg.visible = true;
        this.cgFallbackLabel.visible = Boolean(fallbackTitle);
      }
      this.layoutCG();
    });
    this.layoutCG();
  }

  public hideCG(fadeSec = 0.65): void {
    this.cgTargetAlpha = 0;
    this.cgFadeRate = 1 / Math.max(0.2, fadeSec);
    this.cgLoadToken++;
  }

  public isCgActive(): boolean {
    return this.cgTargetAlpha > 0 || (this.cgContainer.visible && this.cgContainer.alpha > 0.05);
  }

  public setCgSubtitle(text: string | null): void {
    const clean = (text ?? '').trim();
    this.cgSubtitleRawText = clean;
    if (!clean) {
      this.cgSubtitleText.text = '';
      this.cgSubtitleContainer.visible = false;
      this.cgSubtitleContainer.alpha = 0;
      return;
    }
    this.cgSubtitleText.text = clean;
    this.layoutCgSubtitle();
  }

  public showProp(
    packId: string,
    asset: string,
    label = '',
    durationSec = 3.2,
    anchorX = Math.round(this.logicalWidth * 0.34),
    anchorY = Math.round(this.logicalHeight * 0.68)
  ): void {
    this.propAnchorX = anchorX;
    this.propAnchorY = anchorY;
    this.propTotalSec = Math.max(1.0, durationSec);
    this.propTimerSec = this.propTotalSec;
    this.propLabel.text = label;
    this.propContainer.visible = true;

    const token = ++this.propLoadToken;
    void PackAssetLoader.loadPackTexture('maps', packId, asset).then((tex) => {
      if (token !== this.propLoadToken || !tex) return;
      this.propSprite.texture = tex;
      const box = this.fullscreenMode ? 76 : 56;
      const s = box / Math.max(1, tex.width, tex.height);
      this.propSprite.scale.set(s);
      this.propSprite.y = label ? -10 : 0;

      const labelW = label ? Math.ceil(this.propLabel.width) + 28 : 0;
      const badgeW = Math.max(box + 28, labelW);
      const badgeH = label ? box + 48 : box + 24;

      this.propBg.clear();
      this.propBg
        .roundRect(-badgeW / 2, -badgeH / 2, badgeW, badgeH, 16)
        .fill({ color: 0x1a1e2e, alpha: 0.9 });
      this.propBg
        .roundRect(-badgeW / 2, -badgeH / 2, badgeW, badgeH, 16)
        .stroke({ color: 0xf7d07a, width: 2.5 });
      this.propLabel.y = box * 0.44;
      this.propLabel.visible = Boolean(label);
    });
  }

  public tryStartFrameSequence(
    dirOrOpts: string | FrameSequenceOptions,
    fps = 12,
    onlyIfRealFrames = true,
    onComplete?: () => void
  ): boolean {
    const opts: FrameSequenceOptions =
      typeof dirOrOpts === 'string'
        ? { dir: dirOrOpts, fps, onlyIfRealFrames, onComplete }
        : dirOrOpts;
    const urls = PackAssetLoader.listWorkspaceFrameUrls(opts.dir);
    if (urls.length === 0) return false;
    if ((opts.onlyIfRealFrames ?? true) && urls.length <= 1) return false;

    this.cancelFrameSequence();
    this.frameSeqActive = true;
    this.frameSeqIsPlaceholderOnly = urls.length === 1;
    this.frameSeqUrls = urls;
    this.frameSeqElapsed = 0;
    this.frameSeqPhaseElapsed = 0;
    this.frameSeqLastDrawnIdx = -1;
    this.frameSeqFps = Math.max(1, opts.fps ?? 12);
    this.frameSeqIntroTitle = opts.introTitle ?? '';
    this.frameSeqIntroSub = opts.introSub ?? '';
    this.frameSeqOutroTitle = opts.outroTitle ?? '';
    this.frameSeqOutroSub = opts.outroSub ?? '';
    this.frameSeqOutroMidpointFired = false;
    this.frameSeqOnOutroMidpoint = opts.onOutroMidpoint ?? null;
    this.frameSeqOnComplete = opts.onComplete ?? null;
    this.frameSeqSlowMoWindows = opts.slowMoWindows ?? [];
    this.frameSeqFiredPopupFrames.clear();
    this.frameSeqOnPopupMoment = opts.onPopupMoment ?? null;
    this.frameSeqZoom = 1.0;
    this.frameSeqContainer.visible = true;
    this.frameSeqContainer.alpha = 1;
    this.frameSeqBackdrop.alpha = 0;
    this.frameSeqSprite.alpha = 0;
    this.frameSeqSprite.visible = false;

    const hasIntroCard = !this.frameSeqIsPlaceholderOnly && Boolean(this.frameSeqIntroTitle);
    if (hasIntroCard) {
      this.frameSeqPhase = 'intro';
      this.frameSeqCurtainTitle.text = this.frameSeqIntroTitle;
      this.frameSeqCurtainSub.text = this.frameSeqIntroSub;
      this.frameSeqCurtain.visible = true;
      this.frameSeqCurtain.alpha = 0;
    } else {
      this.frameSeqPhase = 'playing';
      this.frameSeqCurtain.visible = false;
      this.frameSeqCurtain.alpha = 0;
    }

    this.frameSeqLoadToken++;
    this.layoutFrameSequence();
    this.pumpFrameBuffer(0);
    return true;
  }

  private pumpFrameBuffer(centerIdx: number): void {
    if (!this.frameSeqActive || this.frameSeqUrls.length === 0) return;
    const token = this.frameSeqLoadToken;

    // Immediately evict frames already played to keep VRAM tiny (<60MB)
    const evictBefore = Math.max(0, centerIdx - 2);
    for (const [idx, tex] of this.frameSeqCache.entries()) {
      if (idx < evictBefore && idx !== this.frameSeqLastDrawnIdx) {
        tex.destroy(true);
        this.frameSeqCache.delete(idx);
      }
    }

    // Buffer up to 14 frames ahead with at most 4 concurrent decodes
    const maxAhead = Math.min(this.frameSeqUrls.length - 1, centerIdx + 14);
    for (let i = centerIdx; i <= maxAhead && this.frameSeqInFlight.size < 4; i++) {
      if (this.frameSeqCache.has(i) || this.frameSeqInFlight.has(i)) continue;
      this.frameSeqInFlight.add(i);
      const url = this.frameSeqUrls[i];
      void PackAssetLoader.loadTransientUrlTexture(url).then((tex) => {
        this.frameSeqInFlight.delete(i);
        if (token !== this.frameSeqLoadToken) {
          tex?.destroy(true);
          return;
        }
        if (tex) {
          if (i < this.frameSeqLastDrawnIdx - 1) {
            tex.destroy(true);
          } else {
            this.frameSeqCache.set(i, tex);
          }
        }
        if (this.frameSeqActive) {
          const curIdx = Math.max(0, Math.floor(this.frameSeqElapsed * this.frameSeqFps));
          this.pumpFrameBuffer(curIdx);
        }
      });
    }
  }

  public isFrameSequenceActive(): boolean {
    return this.frameSeqActive;
  }

  public cancelFrameSequence(): void {
    this.frameSeqLoadToken++;
    this.frameSeqActive = false;
    this.frameSeqPhase = 'idle';
    this.frameSeqPhaseElapsed = 0;
    this.frameSeqIsPlaceholderOnly = false;
    this.frameSeqElapsed = 0;
    this.frameSeqLastDrawnIdx = -1;
    this.frameSeqUrls = [];
    this.frameSeqOutroMidpointFired = false;
    this.frameSeqOnOutroMidpoint = null;
    this.frameSeqOnComplete = null;
    this.frameSeqSlowMoWindows = [];
    this.frameSeqFiredPopupFrames.clear();
    this.frameSeqOnPopupMoment = null;
    this.frameSeqZoom = 1.0;
    this.frameSeqContainer.visible = false;
    this.frameSeqCurtain.visible = false;
    this.frameSeqSprite.visible = false;
    this.frameSeqSprite.texture = Texture.EMPTY;
    this.frameSeqInFlight.clear();
    for (const tex of this.frameSeqCache.values()) {
      tex.destroy(true);
    }
    this.frameSeqCache.clear();
  }

  public reset(): void {
    this.treeTargetAlpha = 0;
    this.treeLoadToken++;
    if (this.treeLitSprite) {
      this.treeLitSprite.alpha = 0;
      this.treeLitSprite.visible = false;
    }
    this.cgTargetAlpha = 0;
    this.cgLoadToken++;
    this.cgContainer.alpha = 0;
    this.cgContainer.visible = false;
    this.cgSubtitleRawText = '';
    this.cgSubtitleText.text = '';
    this.cgSubtitleContainer.alpha = 0;
    this.cgSubtitleContainer.visible = false;
    this.propTimerSec = 0;
    this.propLoadToken++;
    this.propContainer.visible = false;
    this.guideFireflyTimerSec = 0;
    this.guideFireflyGfx.clear();
    this.vanishState = 'hidden';
    this.vanishTimerSec = 0;
    this.vanishContainer.visible = false;
    this.vanishDustGfx.clear();
    this.stingerBannerTimerSec = 0;
    this.stingerBanner.visible = false;
    this.cancelFrameSequence();
  }

  public triggerBambooGuideFirefly(durationSec: number, juniX: number, groundY: number): void {
    this.guideFireflyTotalSec = Math.max(2.0, durationSec);
    this.guideFireflyTimerSec = this.guideFireflyTotalSec;
    this.guideFireflyBaseX = juniX;
    this.guideFireflyBaseY = groundY;
  }

  public setVanishingPasserby(
    phase: 'appear' | 'vanish',
    packId: string,
    juniX: number,
    groundY: number
  ): void {
    const scaleMult = this.fullscreenMode ? 1.48 : 1.0;
    if (phase === 'appear') {
      this.vanishState = 'present';
      this.vanishTimerSec = 0;
      this.vanishAnchorX = Math.round(juniX + 185 * scaleMult);
      this.vanishAnchorY = groundY;
      this.vanishContainer.visible = true;
      this.vanishSprite.alpha = 0;
      this.vanishDustGfx.clear();

      if (!this.vanishTexLoaded && !this.vanishTexLoading) {
        this.vanishTexLoading = true;
        void PackAssetLoader.loadPackTexture(
          'maps',
          packId,
          'npcs/passers_merchants.png'
        ).then((sheet) => {
          this.vanishTexLoading = false;
          if (!sheet) return;
          const cw = Math.floor(sheet.width / 5);
          const ch = Math.floor(sheet.height / 4);
          const frames = PackAssetLoader.sliceSpriteSheet(sheet, cw, ch, 0, 1, 0);
          if (frames[0]) {
            this.vanishSprite.texture = frames[0];
            this.vanishTexLoaded = true;
          }
        });
      }
    } else if (phase === 'vanish' && this.vanishState !== 'hidden') {
      this.vanishState = 'vanishing';
      this.vanishTimerSec = 0;
    }
  }

  public showStingerBanner(text: string, durationSec = 18): void {
    this.stingerBannerText.text = text;
    const w = Math.max(260, Math.ceil(this.stingerBannerText.width) + 48);
    const h = 42;
    this.stingerBannerBg.clear();
    this.stingerBannerBg
      .roundRect(-w / 2, -h / 2, w, h, 21)
      .fill({ color: 0x101422, alpha: 0.86 });
    this.stingerBannerBg
      .roundRect(-w / 2, -h / 2, w, h, 21)
      .stroke({ color: 0xebd07f, width: 1.8, alpha: 0.85 });
    this.stingerBanner.x = Math.round(this.logicalWidth / 2);
    this.stingerBanner.y = 58;
    this.stingerBannerTotalSec = Math.max(3, durationSec);
    this.stingerBannerTimerSec = this.stingerBannerTotalSec;
    this.stingerBanner.alpha = 0;
    this.stingerBanner.visible = true;
  }

  public hideStingerBanner(): void {
    this.stingerBannerTimerSec = 0;
    this.stingerBanner.visible = false;
  }

  public update(dtSec: number, currentTU: number, fullscreenMode: boolean): void {
    this.animTime += dtSec;
    this.fullscreenMode = fullscreenMode;

    // 1. Update Sacred Tree cross-fade sprite transform + alpha
    if (this.treeLitSprite) {
      const diff = this.treeTargetAlpha - this.treeLitSprite.alpha;
      if (Math.abs(diff) <= this.treeFadeRate * dtSec) {
        this.treeLitSprite.alpha = this.treeTargetAlpha;
      } else {
        this.treeLitSprite.alpha += Math.sign(diff) * this.treeFadeRate * dtSec;
      }
      this.treeLitSprite.visible = this.treeLitSprite.alpha > 0.005;

      if (this.treeLitSprite.visible && this.treeLitSprite.texture !== Texture.EMPTY) {
        const stripHeight = this.fullscreenMode
          ? this.logicalHeight
          : Math.min(620, this.logicalHeight);
        const stripY = this.logicalHeight - stripHeight;
        const tex = this.treeLitSprite.texture;
        const naturalW = Math.round((tex.width / Math.max(1, tex.height)) * stripHeight);
        const scrollSpan = Math.max(0, naturalW - this.logicalWidth);
        const frac = Math.max(
          0,
          Math.min(
            1,
            (currentTU - this.treeWorldStartTU) /
              Math.max(1, this.treeWorldEndTU - this.treeWorldStartTU)
          )
        );
        this.treeLitSprite.width = naturalW;
        this.treeLitSprite.height = stripHeight;
        this.treeLitSprite.x = -Math.round(scrollSpan * frac);
        this.treeLitSprite.y = stripY;
      }
    }

    // 2. Update CG alpha fade
    if (this.cgContainer.visible || this.cgTargetAlpha > 0) {
      const diff = this.cgTargetAlpha - this.cgContainer.alpha;
      if (Math.abs(diff) <= this.cgFadeRate * dtSec) {
        this.cgContainer.alpha = this.cgTargetAlpha;
      } else {
        this.cgContainer.alpha += Math.sign(diff) * this.cgFadeRate * dtSec;
      }
      if (this.cgContainer.alpha <= 0.005 && this.cgTargetAlpha === 0) {
        this.cgContainer.visible = false;
      } else {
        this.cgContainer.visible = true;
      }
    }

    // 2b. Sync cinema subtitle card visibility/alpha over fullscreen CG
    if (
      this.cgSubtitleRawText.length > 0 &&
      (this.cgContainer.visible || this.cgTargetAlpha > 0) &&
      !this.frameSeqActive
    ) {
      const subAlpha = Math.min(1, this.cgContainer.alpha * 1.15);
      this.cgSubtitleContainer.visible = subAlpha > 0.08;
      this.cgSubtitleContainer.alpha = subAlpha;
    } else {
      this.cgSubtitleContainer.visible = false;
      this.cgSubtitleContainer.alpha = 0;
    }

    // 3. Update Prop Popup badge
    if (this.propTimerSec > 0) {
      this.propTimerSec -= dtSec;
      const elapsed = this.propTotalSec - Math.max(0, this.propTimerSec);
      const fadeIn = Math.min(1, elapsed / 0.25);
      const fadeOut = Math.min(1, Math.max(0, this.propTimerSec) / 0.35);
      this.propContainer.alpha = Math.min(fadeIn, fadeOut);
      const bob = Math.sin(this.animTime * 4.2) * 5;
      const scaleMult = this.fullscreenMode ? 1.35 : 1.0;
      this.propContainer.x = Math.round(this.propAnchorX + 95 * scaleMult);
      this.propContainer.y = Math.round(this.propAnchorY - 115 * scaleMult + bob);
      if (this.propTimerSec <= 0) {
        this.propContainer.visible = false;
      }
    }

    // 3b. Guiding Golden Firefly Orb in Bamboo Forest
    this.guideFireflyGfx.clear();
    if (this.guideFireflyTimerSec > 0) {
      this.guideFireflyTimerSec = Math.max(0, this.guideFireflyTimerSec - dtSec);
      const elapsed = this.guideFireflyTotalSec - this.guideFireflyTimerSec;
      const fadeIn = Math.min(1, elapsed / 0.8);
      const fadeOut = Math.min(1, this.guideFireflyTimerSec / 1.0);
      const alpha = Math.min(fadeIn, fadeOut);
      const scaleMult = this.fullscreenMode ? 1.48 : 1.0;
      const driftX = Math.sin(elapsed * 0.9) * 75 * scaleMult;
      const fx = this.guideFireflyBaseX + 270 * scaleMult + driftX;
      const fy =
        this.guideFireflyBaseY -
        145 * scaleMult +
        Math.sin(elapsed * 2.4) * 26 * scaleMult;
      const pulse = 0.78 + 0.22 * Math.sin(this.animTime * 6.5);
      // Soft golden guiding orb + trailing starlight motes
      this.guideFireflyGfx
        .circle(fx, fy, 26 * scaleMult * pulse)
        .fill({ color: 0xffe27a, alpha: 0.16 * alpha });
      this.guideFireflyGfx
        .circle(fx, fy, 11 * scaleMult * pulse)
        .fill({ color: 0xffea96, alpha: 0.42 * alpha });
      this.guideFireflyGfx
        .circle(fx, fy, 4.5 * scaleMult)
        .fill({ color: 0xfffbe0, alpha: 0.95 * alpha });
      for (let i = 1; i <= 4; i++) {
        const te = elapsed - i * 0.16;
        const tx = this.guideFireflyBaseX + 270 * scaleMult + Math.sin(te * 0.9) * 75 * scaleMult;
        const ty =
          this.guideFireflyBaseY - 145 * scaleMult + Math.sin(te * 2.4) * 26 * scaleMult;
        this.guideFireflyGfx
          .circle(tx, ty, (3.2 - i * 0.5) * scaleMult)
          .fill({ color: 0xffdf78, alpha: Math.max(0, (0.65 - i * 0.14) * alpha) });
      }
    }

    // 3c. Vanishing Bronze-Mask Passerby in zulin3
    if (this.vanishState !== 'hidden') {
      this.vanishTimerSec += dtSec;
      const scaleMult = this.fullscreenMode ? 1.48 : 1.0;
      this.vanishDustGfx.clear();
      if (this.vanishTexLoaded && this.vanishSprite.texture !== Texture.EMPTY) {
        const targetH = 150 * scaleMult;
        const s = targetH / Math.max(1, this.vanishSprite.texture.height);
        this.vanishSprite.scale.set(-s, s);
        this.vanishSprite.x = this.vanishAnchorX;
        this.vanishSprite.y = this.vanishAnchorY;
      }
      if (this.vanishState === 'present') {
        const fadeIn = Math.min(1, this.vanishTimerSec / 0.45);
        this.vanishSprite.alpha = fadeIn * (0.92 + 0.08 * Math.sin(this.animTime * 4.5));
      } else if (this.vanishState === 'vanishing') {
        const dur = 0.95;
        const p = Math.min(1, this.vanishTimerSec / dur);
        this.vanishSprite.alpha = Math.max(0, 1 - p * p);
        this.vanishSprite.y = this.vanishAnchorY - Math.round(p * 26 * scaleMult);
        // Swirling golden bronze dust motes dispersing as passerby vanishes
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI * 2 + p * 2.8;
          const r = (14 + p * 78) * scaleMult;
          const mx = this.vanishAnchorX + Math.cos(ang) * r * 0.75;
          const my =
            this.vanishAnchorY -
            (40 + (i % 5) * 22 + p * 65) * scaleMult +
            Math.sin(ang) * 18 * scaleMult;
          this.vanishDustGfx
            .circle(mx, my, (3.2 - p * 1.8) * scaleMult)
            .fill({ color: i % 2 === 0 ? 0xffe48c : 0x8ad8c4, alpha: Math.max(0, (1 - p) * 0.85) });
        }
        if (p >= 1) {
          this.vanishState = 'hidden';
          this.vanishContainer.visible = false;
          this.vanishDustGfx.clear();
        }
      }
    }

    // 3d. Post-Credits Stinger top-center banner
    if (this.stingerBannerTimerSec > 0) {
      this.stingerBannerTimerSec = Math.max(0, this.stingerBannerTimerSec - dtSec);
      const elapsed = this.stingerBannerTotalSec - this.stingerBannerTimerSec;
      const fadeIn = Math.min(1, elapsed / 0.4);
      const fadeOut = Math.min(1, this.stingerBannerTimerSec / 0.5);
      this.stingerBanner.alpha = Math.min(fadeIn, fadeOut);
      this.stingerBanner.x = Math.round(this.logicalWidth / 2);
      if (this.stingerBannerTimerSec <= 0) {
        this.stingerBanner.visible = false;
      }
    }

    // 4. Update Streaming Frame Sequence Player + 入战场 / 出战场 Transition Curtains
    if (this.frameSeqActive && this.frameSeqUrls.length > 0) {
      if (this.frameSeqIsPlaceholderOnly) {
        this.pumpFrameBuffer(0);
        const tex = this.frameSeqCache.get(0);
        if (tex) {
          if (this.frameSeqSprite.texture !== tex) {
            this.frameSeqSprite.texture = tex;
            this.frameSeqSprite.visible = true;
            this.layoutFrameSequence();
          }
          this.frameSeqElapsed += dtSec;
          const dur = 2.4;
          const p = this.frameSeqElapsed;
          const a = p < 0.35 ? p / 0.35 : p > dur - 0.45 ? Math.max(0, (dur - p) / 0.45) : 1;
          this.frameSeqBackdrop.alpha = a;
          this.frameSeqSprite.alpha = a;
          if (p >= dur) {
            const done = this.frameSeqOnComplete;
            this.cancelFrameSequence();
            done?.();
          }
        }
      } else if (this.frameSeqPhase === 'intro') {
        // 入战场 transition curtain (~1.9s: 0.45s fade in, 1.0s hold, 0.45s dissolve into Frame 0)
        this.pumpFrameBuffer(0);
        this.frameSeqPhaseElapsed += dtSec;
        const t = this.frameSeqPhaseElapsed;
        const fadeIn = 0.45;
        const holdEnd = 1.45;
        const dissolveEnd = 1.9;
        this.frameSeqCurtain.visible = true;
        if (t < fadeIn) {
          const p = t / fadeIn;
          this.frameSeqCurtain.alpha = p * p * (3 - 2 * p);
          this.frameSeqBackdrop.alpha = 0;
          this.frameSeqSprite.visible = false;
        } else if (t < holdEnd) {
          this.frameSeqCurtain.alpha = 1;
          this.frameSeqBackdrop.alpha = 1;
        } else {
          // Ensure Frame 0 is decoded before dissolving the intro curtain
          const firstTex = this.frameSeqCache.get(0);
          if (!firstTex) {
            this.frameSeqPhaseElapsed = holdEnd;
          } else {
            if (this.frameSeqLastDrawnIdx < 0) {
              this.frameSeqSprite.texture = firstTex;
              this.frameSeqLastDrawnIdx = 0;
              this.frameSeqSprite.visible = true;
              this.frameSeqSprite.alpha = 1;
              this.frameSeqBackdrop.alpha = 1;
              this.layoutFrameSequence();
            }
            const p = Math.min(1, (t - holdEnd) / (dissolveEnd - holdEnd));
            this.frameSeqCurtain.alpha = 1 - p * p * (3 - 2 * p);
            if (p >= 1) {
              this.frameSeqCurtain.visible = false;
              this.frameSeqCurtain.alpha = 0;
              this.frameSeqPhase = 'playing';
              this.frameSeqPhaseElapsed = 0;
              this.frameSeqElapsed = 0;
            }
          }
        }
      } else if (this.frameSeqPhase === 'playing') {
        const targetIdx = Math.floor(this.frameSeqElapsed * this.frameSeqFps);
        this.pumpFrameBuffer(Math.min(targetIdx, this.frameSeqUrls.length - 1));

        if (targetIdx >= this.frameSeqUrls.length) {
          if (this.frameSeqOutroTitle) {
            this.frameSeqPhase = 'outro';
            this.frameSeqPhaseElapsed = 0;
            this.frameSeqCurtainTitle.text = this.frameSeqOutroTitle;
            this.frameSeqCurtainSub.text = this.frameSeqOutroSub;
            this.frameSeqCurtain.visible = true;
            this.frameSeqCurtain.alpha = 0;
            this.layoutFrameSequence();
          } else {
            const midpoint = this.frameSeqOnOutroMidpoint;
            const done = this.frameSeqOnComplete;
            this.cancelFrameSequence();
            midpoint?.();
            done?.();
          }
        } else {
          const tex = this.frameSeqCache.get(targetIdx);
          if (tex) {
            if (this.frameSeqLastDrawnIdx !== targetIdx) {
              this.frameSeqSprite.texture = tex;
              this.frameSeqLastDrawnIdx = targetIdx;
              if (!this.frameSeqSprite.visible) {
                this.frameSeqSprite.visible = true;
                this.layoutFrameSequence();
              }
            }
            // Apply cinematic slow-motion speed & micro-zoom during epic impact windows
            let speedMult = 1.0;
            let targetZoom = 1.0;
            for (const win of this.frameSeqSlowMoWindows) {
              if (targetIdx >= win.startFrame && targetIdx <= win.endFrame) {
                speedMult = Math.min(speedMult, Math.max(0.2, win.speed));
                targetZoom = Math.max(targetZoom, win.zoom ?? 1.0);
              }
              if (
                win.popupFrame !== undefined &&
                win.popupText &&
                targetIdx >= win.popupFrame &&
                !this.frameSeqFiredPopupFrames.has(win.popupFrame)
              ) {
                this.frameSeqFiredPopupFrames.add(win.popupFrame);
                this.frameSeqOnPopupMoment?.(win.popupText);
              }
            }
            const zoomLerp = Math.min(1, dtSec * 4.5);
            if (Math.abs(targetZoom - this.frameSeqZoom) > 0.0005) {
              this.frameSeqZoom += (targetZoom - this.frameSeqZoom) * zoomLerp;
              this.layoutFrameSequence();
            }
            const fadeAlpha = this.frameSeqIntroTitle
              ? 1
              : Math.min(1, this.frameSeqElapsed / 0.25);
            this.frameSeqBackdrop.alpha = fadeAlpha;
            this.frameSeqSprite.alpha = fadeAlpha;
            this.frameSeqElapsed += dtSec * speedMult;
          } else if (this.frameSeqLastDrawnIdx >= 0) {
            // Brief buffer hold so we never skip frames
            this.frameSeqElapsed = Math.min(
              this.frameSeqElapsed + dtSec * 0.15,
              (targetIdx + 0.9) / this.frameSeqFps
            );
          }
        }
      } else if (this.frameSeqPhase === 'outro') {
        // 出战场 transition curtain (~1.95s: 0.48s fade over final frame -> swap world behind curtain -> hold -> 0.52s fade back to arena)
        this.frameSeqPhaseElapsed += dtSec;
        const t = this.frameSeqPhaseElapsed;
        const fadeIn = 0.48;
        const holdEnd = 1.43;
        const fadeOutEnd = 1.95;
        this.frameSeqCurtain.visible = true;
        if (t < fadeIn) {
          const p = t / fadeIn;
          this.frameSeqCurtain.alpha = p * p * (3 - 2 * p);
        } else if (t < holdEnd) {
          this.frameSeqCurtain.alpha = 1;
          if (!this.frameSeqOutroMidpointFired) {
            this.frameSeqOutroMidpointFired = true;
            // Release all video frame textures immediately while curtain is opaque
            this.frameSeqSprite.visible = false;
            this.frameSeqSprite.texture = Texture.EMPTY;
            this.frameSeqBackdrop.alpha = 0;
            for (const tex of this.frameSeqCache.values()) {
              tex.destroy(true);
            }
            this.frameSeqCache.clear();
            this.frameSeqOnOutroMidpoint?.();
          }
        } else {
          const p = Math.min(1, (t - holdEnd) / (fadeOutEnd - holdEnd));
          this.frameSeqCurtain.alpha = 1 - p * p * (3 - 2 * p);
          if (p >= 1) {
            const done = this.frameSeqOnComplete;
            this.cancelFrameSequence();
            done?.();
          }
        }
      }
    }
  }

  private layoutCG(): void {
    this.cgFallbackBg.clear();
    this.cgFallbackBg
      .rect(0, 0, this.logicalWidth, this.logicalHeight)
      .fill({ color: 0x0f1424, alpha: 0.92 });
    this.cgFallbackBg
      .roundRect(
        40,
        40,
        Math.max(100, this.logicalWidth - 80),
        Math.max(100, this.logicalHeight - 80),
        20
      )
      .stroke({ color: 0xf7cf74, width: 3, alpha: 0.65 });
    this.cgFallbackLabel.x = this.logicalWidth / 2;
    this.cgFallbackLabel.y = this.logicalHeight / 2;

    if (this.cgSprite && this.cgSprite.texture !== Texture.EMPTY) {
      const tex = this.cgSprite.texture;
      const scale = Math.max(
        this.logicalWidth / Math.max(1, tex.width),
        this.logicalHeight / Math.max(1, tex.height)
      );
      this.cgSprite.scale.set(scale);
      this.cgSprite.x = this.logicalWidth / 2;
      this.cgSprite.y = this.logicalHeight / 2;
    }
  }

  private layoutCgSubtitle(): void {
    const wrapW = Math.max(420, Math.min(1040, this.logicalWidth - 180));
    this.cgSubtitleText.style.wordWrapWidth = wrapW;
    if (!this.cgSubtitleRawText) return;
    const padX = 36;
    const padY = 20;
    const boxW = Math.max(340, Math.min(wrapW + padX * 2, Math.ceil(this.cgSubtitleText.width) + padX * 2));
    const boxH = Math.max(66, Math.ceil(this.cgSubtitleText.height) + padY * 2);
    this.cgSubtitleBg.clear();
    this.cgSubtitleBg
      .roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 18)
      .fill({ color: 0x0e1322, alpha: 0.86 });
    this.cgSubtitleBg
      .roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 18)
      .stroke({ color: 0xf0cc7a, width: 2, alpha: 0.78 });
    this.cgSubtitleContainer.x = Math.round(this.logicalWidth / 2);
    this.cgSubtitleContainer.y = Math.round(this.logicalHeight - Math.max(82, boxH / 2 + 46));
  }

  private layoutFrameSequence(): void {
    this.frameSeqBackdrop.clear();
    this.frameSeqBackdrop
      .rect(0, 0, this.logicalWidth, this.logicalHeight)
      .fill({ color: 0x090c14, alpha: 0.98 });

    // Layout 入战场 / 出战场 cinematic bronze-gold transition curtain
    const cx = this.logicalWidth / 2;
    const cy = this.logicalHeight / 2;
    this.frameSeqCurtainBg.clear();
    this.frameSeqCurtainBg
      .rect(0, 0, this.logicalWidth, this.logicalHeight)
      .fill({ color: 0x0b0e18, alpha: 0.96 });

    const ruleHalfW = Math.min(260, Math.round(this.logicalWidth * 0.2));
    this.frameSeqCurtainAccent.clear();
    this.frameSeqCurtainAccent
      .moveTo(cx - ruleHalfW, cy - 54)
      .lineTo(cx + ruleHalfW, cy - 54)
      .stroke({ color: 0xe6bf6e, width: 2, alpha: 0.72 });
    this.frameSeqCurtainAccent
      .moveTo(cx - ruleHalfW * 0.65, cy + 56)
      .lineTo(cx + ruleHalfW * 0.65, cy + 56)
      .stroke({ color: 0xe6bf6e, width: 1.5, alpha: 0.55 });
    // Center bronze diamond motif above title
    this.frameSeqCurtainAccent
      .poly([cx, cy - 62, cx + 8, cy - 54, cx, cy - 46, cx - 8, cy - 54])
      .fill({ color: 0xf6d37e, alpha: 0.9 });

    this.frameSeqCurtainTitle.x = cx;
    this.frameSeqCurtainTitle.y = cy - 12;
    this.frameSeqCurtainSub.x = cx;
    this.frameSeqCurtainSub.y = cy + 28;

    if (this.frameSeqSprite.texture !== Texture.EMPTY) {
      const tex = this.frameSeqSprite.texture;
      // Full-bleed cover for real video frames (zero black letterbox bars on 16:10 / ultrawide screens);
      // keep contain only for single-frame placeholder cards so text stays readable.
      const baseScale = this.frameSeqIsPlaceholderOnly
        ? Math.min(
            this.logicalWidth / Math.max(1, tex.width),
            this.logicalHeight / Math.max(1, tex.height)
          )
        : Math.max(
            this.logicalWidth / Math.max(1, tex.width),
            this.logicalHeight / Math.max(1, tex.height)
          );
      this.frameSeqSprite.scale.set(baseScale * this.frameSeqZoom);
      this.frameSeqSprite.x = cx;
      this.frameSeqSprite.y = cy;
    }
  }
}
