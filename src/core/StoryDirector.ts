import type { SkillId, StoryAct, StoryBeatEvent, StoryData, StoryHistoryEntry } from '@/types';

const bundledStories = import.meta.glob<StoryData>('../../packs/maps/*/story.json', {
  eager: true,
  import: 'default',
});

export interface PrologueTriggerPayload {
  caption: string;
  durationSec: number;
  introFramesDir?: string;
  videoDurationSec?: number;
  titleMain?: string;
  titleSub?: string;
}

export interface StoryDirectorCallbacks {
  onStartPrologue: (payload: PrologueTriggerPayload) => void;
  onActChanged: (fromAct: StoryAct | null, toAct: StoryAct, showOverworldTransition: boolean) => void;
  onStoryBeatTriggered: (event: StoryBeatEvent, localizedBubble: string) => void;
  onSkillUnlocked: (skillId: SkillId, localizedName: string) => void;
  onTriggerFinaleCG: (caption: string, durationSec: number) => void;
  onTriggerEasterEgg: (title: string, caption: string, durationSec: number) => void;
}

const PROLOGUE_SEEN_KEY = 'pj_story_prologue_seen_v2';
const SKILLS_STORAGE_KEY = 'pj_story_unlocked_skills_v1';
const MINI_FIREBALL_DATE_KEY = 'pj_mini_fireball_date_v1';
const GOGGLE_UNLOCKED_KEY = 'pj_goggle_unlocked_v1';
const HOVER_UNLOCKED_KEY = 'pj_hover_unlocked_v1';

/**
 * Orchestrates the 100,000-word 6-act Chengdu narrative, skill unlocks,
 * 2.5D Overworld map transitions, Act 6 Siguniang finale, and 20:08 Easter egg.
 */
export class StoryDirector {
  private readonly callbacks: StoryDirectorCallbacks;
  private story: StoryData | null = null;
  private language: 'zh' | 'en' = 'zh';
  private currentActNumber = 1;
  private triggeredEventIds = new Set<string>();
  private unlockedSkills = new Set<SkillId>();
  private easterEggTriggeredDate: string | null = null;
  private miniFireballCooldownUntilMs = 0;
  private headTossCooldownUntilMs = 0;
  private goggleUnlocked = false;
  private hoverUnlocked = false;

  constructor(initialMapId: string, callbacks: StoryDirectorCallbacks) {
    this.callbacks = callbacks;
    this.loadUnlockedSkills();
    this.loadCompanionState();
    this.loadStoryForMap(initialMapId);
  }

  public loadStoryForMap(mapId: string): void {
    const key = `../../packs/maps/${mapId}/story.json`;
    this.story = bundledStories[key] ?? null;
    this.currentActNumber = 1;
    this.triggeredEventIds.clear();
    // Fresh map session starts at 0 TU (before T1.4 Goggle awakening & Act 2 hover)
    this.goggleUnlocked = false;
    this.hoverUnlocked = false;
  }

  public hasStory(): boolean {
    return this.story !== null;
  }

  public getStory(): StoryData | null {
    return this.story;
  }

  public setLanguage(lang: 'zh' | 'en'): void {
    this.language = lang;
  }

  public getLanguage(): 'zh' | 'en' {
    return this.language;
  }

  public getCurrentAct(): StoryAct | null {
    if (!this.story) return null;
    return this.story.acts.find((a) => a.act === this.currentActNumber) ?? this.story.acts[0] ?? null;
  }

  public getCurrentActTitle(): string {
    const act = this.getCurrentAct();
    if (!act) return '';
    return act.title[this.language];
  }

  public getUnlockedSkills(): SkillId[] {
    return Array.from(this.unlockedSkills);
  }

  public hasSkill(id: SkillId): boolean {
    return this.unlockedSkills.has(id);
  }

  public isMiniFireballReadyToday(): boolean {
    return Date.now() >= this.miniFireballCooldownUntilMs;
  }

  public consumeMiniFireballToday(): boolean {
    const now = Date.now();
    if (now < this.miniFireballCooldownUntilMs) {
      return false;
    }
    this.miniFireballCooldownUntilMs = now + 2000;
    this.unlockedSkills.add('mini_fireball');
    this.saveUnlockedSkills();
    return true;
  }

  public isHeadTossReady(): boolean {
    return this.unlockedSkills.has('head_toss') && Date.now() >= this.headTossCooldownUntilMs;
  }

  public consumeHeadToss(): boolean {
    if (!this.unlockedSkills.has('head_toss')) {
      return false;
    }
    const now = Date.now();
    if (now < this.headTossCooldownUntilMs) {
      return false;
    }
    this.headTossCooldownUntilMs = now + 3000;
    return true;
  }

  public isGoggleUnlocked(): boolean {
    return this.goggleUnlocked;
  }

  public unlockGoggle(): void {
    if (this.goggleUnlocked) return;
    this.goggleUnlocked = true;
    try {
      localStorage.setItem(GOGGLE_UNLOCKED_KEY, '1');
    } catch {
      // Ignore
    }
  }

  public isHoverUnlocked(): boolean {
    return this.hoverUnlocked;
  }

  public unlockHover(): void {
    if (this.hoverUnlocked) return;
    this.hoverUnlocked = true;
    try {
      localStorage.setItem(HOVER_UNLOCKED_KEY, '1');
    } catch {
      // Ignore
    }
  }

  public maybeTriggerInitialPrologue(): boolean {
    if (!this.story) return false;
    try {
      if (localStorage.getItem(PROLOGUE_SEEN_KEY) === '1') {
        return false;
      }
      localStorage.setItem(PROLOGUE_SEEN_KEY, '1');
    } catch {
      // Ignore storage failures
    }
    this.callbacks.onStartPrologue({
      caption: this.story.prologue.caption[this.language],
      durationSec: this.story.prologue.durationSec,
      introFramesDir: this.story.prologue.introFramesDir,
      videoDurationSec: this.story.prologue.videoDurationSec,
      titleMain: this.story.prologue.titleMain,
      titleSub: this.story.prologue.titleSub,
    });
    return true;
  }

  public resetPrologue(): void {
    if (!this.story) return;
    this.goggleUnlocked = false;
    this.hoverUnlocked = false;
    this.miniFireballCooldownUntilMs = 0;
    this.headTossCooldownUntilMs = 0;
    try {
      localStorage.removeItem(PROLOGUE_SEEN_KEY);
      localStorage.removeItem(GOGGLE_UNLOCKED_KEY);
      localStorage.removeItem(HOVER_UNLOCKED_KEY);
      localStorage.removeItem(MINI_FIREBALL_DATE_KEY);
    } catch {
      // Ignore
    }
    this.callbacks.onStartPrologue({
      caption: this.story.prologue.caption[this.language],
      durationSec: this.story.prologue.durationSec,
      introFramesDir: this.story.prologue.introFramesDir,
      videoDurationSec: this.story.prologue.videoDurationSec,
      titleMain: this.story.prologue.titleMain,
      titleSub: this.story.prologue.titleSub,
    });
  }

  public jumpToAct(actNumber: number, showOverworld = true): StoryAct | null {
    if (!this.story) return null;
    const targetAct = this.story.acts.find((a) => a.act === actNumber);
    if (!targetAct) return null;

    const prevAct = this.getCurrentAct();
    this.currentActNumber = targetAct.act;

    // Mark events strictly before targetAct.startTU as already passed, allow events within/after
    this.triggeredEventIds.clear();
    for (const ev of this.story.events) {
      if (ev.triggerTU < targetAct.startTU) {
        this.triggeredEventIds.add(ev.id);
        if (ev.unlockSkill) {
          this.unlockedSkills.add(ev.unlockSkill.id);
        }
      }
    }
    this.saveUnlockedSkills();
    if (targetAct.act >= 2) {
      this.unlockGoggle();
      this.unlockHover();
    }

    this.callbacks.onActChanged(prevAct, targetAct, showOverworld);
    return targetAct;
  }

  public triggerSpicyFlyManual(): void {
    if (!this.story) return;
    const ev = this.story.events.find((e) => e.effect === 'spicy_fly_cutscene');
    if (ev) {
      this.fireStoryEvent(ev);
    }
  }

  public getEventById(eventId: string): StoryBeatEvent | null {
    return this.story?.events.find((e) => e.id === eventId) ?? null;
  }

  public jumpToTU(tu: number): StoryAct | null {
    if (!this.story) return null;
    const matchedAct =
      this.story.acts.find((a) => tu >= a.startTU && tu < a.endTU) ??
      this.story.acts[this.story.acts.length - 1];
    if (!matchedAct) return null;

    const prevAct = this.getCurrentAct();
    this.currentActNumber = matchedAct.act;
    this.triggeredEventIds.clear();
    for (const ev of this.story.events) {
      if (ev.triggerTU < tu - 1) {
        this.triggeredEventIds.add(ev.id);
      }
    }
    if (tu >= 3500) {
      this.unlockGoggle();
    } else {
      this.goggleUnlocked = false;
    }
    if (tu >= 15000) {
      this.unlockHover();
    } else {
      this.hoverUnlocked = false;
    }
    this.callbacks.onActChanged(prevAct, matchedAct, false);
    return matchedAct;
  }

  public replayEventById(eventId: string): StoryBeatEvent | null {
    const ev = this.getEventById(eventId);
    if (!ev) return null;
    this.jumpToTU(Math.max(0, ev.triggerTU - 30));
    this.triggeredEventIds.add(ev.id);
    this.fireStoryEvent(ev);
    return ev;
  }

  /**
   * Fires a follow-up story beat immediately in place without moving the camera or TU
   * (used to seamlessly chain Sacred Tree T5.2 -> T5.3 -> T5.4 -> T5.5 while Juni stands still).
   */
  public triggerChainedEventById(eventId: string): StoryBeatEvent | null {
    const ev = this.getEventById(eventId);
    if (!ev) return null;
    this.triggeredEventIds.add(ev.id);
    this.fireStoryEvent(ev);
    return ev;
  }

  public buildJournalItems(history: StoryHistoryEntry[]): Array<{
    id: string;
    act: number;
    triggerTU: number;
    title: string;
    summary: string;
    timestampMs: number;
  }> {
    if (!this.story) return [];
    const prologueEntry = history.find((h) => h.id === 'act1_prologue_intro');
    const items: Array<{
      id: string;
      act: number;
      triggerTU: number;
      title: string;
      summary: string;
      timestampMs: number;
    }> = [
      {
        id: 'act1_prologue_intro',
        act: 1,
        triggerTU: 0,
        title:
          this.language === 'en' ? 'Prologue · Sanxingdui Intro' : '序章 · 三星堆奇遇片头',
        summary:
          this.language === 'en'
            ? '10s cinematic opening & Yazi Riverbank landing'
            : '10秒片头序幕与鸭子河畔迫降启程',
        timestampMs: prologueEntry?.timestampMs ?? 0,
      },
    ];
    for (const entry of history) {
      if (entry.id === 'act1_prologue_intro') continue;
      const ev = this.getEventById(entry.id);
      if (!ev) continue;
      items.push({
        id: ev.id,
        act: ev.act,
        triggerTU: ev.triggerTU,
        title: ev.title?.[this.language] ?? ev.id,
        summary: ev.bubble[this.language],
        timestampMs: entry.timestampMs,
      });
    }
    return items.sort((a, b) => a.triggerTU - b.triggerTU);
  }

  public triggerEasterEggManual(): void {
    if (!this.story) return;
    const egg = this.story.easterEgg;
    this.callbacks.onTriggerEasterEgg(
      egg.title[this.language],
      egg.caption[this.language],
      egg.durationSec
    );
  }

  /**
   * Evaluates act transitions, story beat triggers, and the 20:08 Easter egg.
   */
  public evaluateProgress(currentTU: number, todayWords: number): void {
    if (!this.story) return;

    // 1. Check Act boundary crossing
    const matchedAct =
      this.story.acts.find((a) => currentTU >= a.startTU && currentTU < a.endTU) ??
      this.story.acts[this.story.acts.length - 1];

    if (matchedAct && matchedAct.act !== this.currentActNumber) {
      const prevAct = this.getCurrentAct();
      this.currentActNumber = matchedAct.act;
      const forwardTransition = prevAct !== null && matchedAct.act > prevAct.act;
      this.callbacks.onActChanged(prevAct, matchedAct, forwardTransition);
    }

    // 2. Check story beat events
    for (const ev of this.story.events) {
      if (!this.triggeredEventIds.has(ev.id) && currentTU >= ev.triggerTU) {
        this.triggeredEventIds.add(ev.id);
        this.fireStoryEvent(ev);
      }
    }

    // 3. Check 20:08 + 800~816 todayWords romantic Easter egg
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(
      2,
      '0'
    )}`;
    const todayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    const egg = this.story.easterEgg;
    if (
      hhmm === egg.localTime &&
      todayWords >= egg.minTodayWords &&
      todayWords <= egg.maxTodayWords &&
      this.easterEggTriggeredDate !== todayKey
    ) {
      this.easterEggTriggeredDate = todayKey;
      this.triggerEasterEggManual();
    }
  }

  private fireStoryEvent(ev: StoryBeatEvent): void {
    if (ev.unlockSkill && !this.unlockedSkills.has(ev.unlockSkill.id)) {
      this.unlockedSkills.add(ev.unlockSkill.id);
      this.saveUnlockedSkills();
      this.callbacks.onSkillUnlocked(ev.unlockSkill.id, ev.unlockSkill.name[this.language]);
    }

    if (ev.effect === 'siguniang_finale_cg' && this.story) {
      this.callbacks.onTriggerFinaleCG(ev.bubble[this.language], ev.durationSec);
      return;
    }

    this.callbacks.onStoryBeatTriggered(ev, ev.bubble[this.language]);
  }

  private loadUnlockedSkills(): void {
    try {
      const raw = localStorage.getItem(SKILLS_STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw) as SkillId[];
        for (const s of list) this.unlockedSkills.add(s);
      }
    } catch {
      // Ignore
    }
  }

  private saveUnlockedSkills(): void {
    try {
      localStorage.setItem(SKILLS_STORAGE_KEY, JSON.stringify(Array.from(this.unlockedSkills)));
    } catch {
      // Ignore
    }
  }

  private loadCompanionState(): void {
    try {
      this.goggleUnlocked = localStorage.getItem(GOGGLE_UNLOCKED_KEY) === '1';
      this.hoverUnlocked = localStorage.getItem(HOVER_UNLOCKED_KEY) === '1';
    } catch {
      // Ignore
    }
  }
}
