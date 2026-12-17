import React, { useState } from 'react';
import { TauriBridge } from '@/bridge/TauriBridge';
import type {
  JourneyTelemetrySnapshot,
  PacePresetKey,
  PopoverCommand,
  SkillId,
  TimeOfDayPreview,
  WeatherCondition,
} from '@/types';

const SKILL_LABELS: Record<SkillId, { zh: string; en: string }> = {
  bronze_starlight: { zh: '✨ 古蜀星光术', en: '✨ Ancient Shu Starlight' },
  cute_fortune: { zh: '🐾 萌态生财术', en: '🐾 Cuteness Fortune' },
  spicy_flight_proto: { zh: '🔥 吃辣能飞', en: '🔥 Spicy Flight' },
  chili_thruster: { zh: '🌶️ 辣椒推进器', en: '🌶️ Chili Thruster' },
  wind_glide: { zh: '🍃 顺势御风诀', en: '🍃 Wind Glide' },
  mini_fireball: { zh: '🔥 迷你火球术', en: '🔥 Mini Fireball' },
  head_toss: { zh: '☄️ 丢头术', en: '☄️ Head-Toss Art' },
};

interface MenuBarPopoverProps {
  telemetry: JourneyTelemetrySnapshot | null;
  onCommand: (cmd: PopoverCommand) => void;
  isStandaloneWindow?: boolean;
}

const PACE_OPTIONS: Array<{ key: PacePresetKey; zh: string; en: string }> = [
  { key: 'leisure', zh: '悠闲', en: 'Leisure' },
  { key: 'standard', zh: '标准', en: 'Standard' },
  { key: 'brisk', zh: '轻快', en: 'Brisk' },
];

const WEATHER_DEBUG_OPTIONS: Array<{ key: WeatherCondition; zh: string; en: string }> = [
  { key: 'clear', zh: '晴', en: 'Clear' },
  { key: 'cloudy', zh: '阴', en: 'Cloudy' },
  { key: 'rain', zh: '雨', en: 'Rain' },
  { key: 'snow', zh: '雪', en: 'Snow' },
  { key: 'fog', zh: '雾', en: 'Fog' },
  { key: 'windy', zh: '风', en: 'Windy' },
];

const ACT1_SEGMENT_JUMPS: Array<{ tu: number; zh: string; en: string }> = [
  { tu: 0, zh: '0 TU 开场', en: '0 TU Intro' },
  { tu: 1250, zh: '竹林', en: 'Bamboo' },
  { tu: 2550, zh: '掉头', en: 'Clunk' },
  { tu: 3450, zh: '瞪眼', en: 'Goggle' },
  { tu: 4800, zh: '集市', en: 'Market' },
  { tu: 7150, zh: '演武场', en: 'Arena' },
  { tu: 9450, zh: '回集市', en: 'Backtrack' },
  { tu: 13350, zh: '神树', en: 'Tree' },
  { tu: 14850, zh: '终章', en: 'End' },
];

const TIME_PREVIEW_OPTIONS: Array<{ key: TimeOfDayPreview; zh: string; en: string }> = [
  { key: 'auto', zh: '自动', en: 'Auto' },
  { key: 'day', zh: '白天', en: 'Day' },
  { key: 'dusk', zh: '黄昏', en: 'Dusk' },
  { key: 'night', zh: '夜晚', en: 'Night' },
];

/**
 * Lightweight macOS System Tray control popover.
 * Displays today's mileage & landmark progress, daily replay trigger,
 * map/mount switching, pace presets, offline DLC activation, and hidden step debug tools.
 */
export const MenuBarPopover: React.FC<MenuBarPopoverProps> = ({
  telemetry,
  onCommand,
  isStandaloneWindow = false,
}) => {
  const [activationCode, setActivationCode] = useState('');
  const [activationMsg, setActivationMsg] = useState<string | null>(null);
  const [showHiddenStepTools, setShowHiddenStepTools] = useState(false);
  const [showTravelJournal, setShowTravelJournal] = useState(false);
  const [devUnlockClicks, setDevUnlockClicks] = useState(0);
  const devToolsVisible = import.meta.env.DEV || devUnlockClicks >= 5;

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activationCode.trim()) return;
    const res = await TauriBridge.verifyActivationCode(activationCode);
    setActivationMsg(res.message);
    if (res.valid) {
      setActivationCode('');
      onCommand({ type: 'refresh_entitlements', unlockedPacks: res.unlockedPacks });
    }
  };

  const lang = telemetry?.storyLanguage ?? 'zh';
  const isEn = lang === 'en';
  const progressPct = telemetry
    ? Math.min(100, Math.round((telemetry.currentTU / Math.max(1, telemetry.totalTU)) * 100))
    : 0;

  return (
    <div className={`pj-popover ${isStandaloneWindow ? 'pj-popover-standalone' : ''}`}>
      <header className="pj-popover-header">
        <div>
          <div
            className="pj-popover-title"
            onClick={() => setDevUnlockClicks((c) => c + 1)}
            style={{ cursor: 'default', userSelect: 'none' }}
          >
            WANDERDESK
          </div>
          <div className="pj-popover-subtitle">
            {telemetry
              ? `${telemetry.currentActTitle || telemetry.currentMapName} · ${
                  telemetry.currentFpsTarget
                } FPS (${
                  telemetry.isIdle
                    ? isEn
                      ? 'Eco Idle'
                      : '省电静默'
                    : isEn
                      ? 'Active Cruise'
                      : '活跃推进'
                })`
              : isEn
                ? 'Connecting to desktop engine...'
                : '正在连接桌面漫游引擎...'}
          </div>
        </div>
        {isStandaloneWindow && (
          <button
            type="button"
            className="pj-pixel-btn pj-pixel-btn-xs"
            onClick={() => void TauriBridge.hideTrayPopover()}
          >
            {isEn ? 'Hide' : '收起'}
          </button>
        )}
      </header>

      {/* Today's mileage & landmark status */}
      <section className="pj-section">
        <div className="pj-stats-grid">
          <div className="pj-stat-card">
            <span className="pj-stat-label">{isEn ? 'Today Distance' : '今日里程'}</span>
            <span className="pj-stat-value">{telemetry ? telemetry.todayTU.toFixed(1) : '0.0'} TU</span>
          </div>
          <div className="pj-stat-card">
            <span className="pj-stat-label">{isEn ? 'Words Typed' : '有效打字'}</span>
            <span className="pj-stat-value">
              {telemetry?.todayWords ?? 0} {isEn ? 'w' : '词'}
            </span>
          </div>
          <div className="pj-stat-card">
            <span className="pj-stat-label">{isEn ? 'Buffer' : '缓冲池'}</span>
            <span className="pj-stat-value">{telemetry ? telemetry.pendingTU.toFixed(1) : '0.0'} TU</span>
          </div>
        </div>

        <div className="pj-progress-meta">
          <span>
            {telemetry?.activeLandmarkName
              ? isEn
                ? `At Landmark: ${telemetry.activeLandmarkName}`
                : `景点演出中：${telemetry.activeLandmarkName}`
              : telemetry?.pendingAirportTargetName
                ? isEn
                  ? `✈ Heading to Airport → ${telemetry.pendingAirportTargetName}`
                  : `✈ 前往机场 → ${telemetry.pendingAirportTargetName}`
                : telemetry?.nextLandmarkName
                  ? isEn
                    ? `Next: ${telemetry.nextLandmarkName} (${telemetry.nextLandmarkDistanceTU} TU)`
                    : `下一景点：${telemetry.nextLandmarkName} (${telemetry.nextLandmarkDistanceTU} TU)`
                  : telemetry?.act1Completed
                    ? isEn
                      ? '✦ Chapter I Complete · Free Roam'
                      : '✦ 第一章已通关 · 自由漫步中'
                    : isEn
                      ? 'Chapter I · Sanxingdui (0 ~ 15,000 TU)'
                      : '第一章 · 广汉三星堆进度'}
          </span>
          <span>{progressPct}%</span>
        </div>
        <div className="pj-progress-bar">
          <div className="pj-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>

        <div className="pj-row-actions">
          <button
            type="button"
            className="pj-pixel-btn pj-pixel-btn-primary"
            onClick={() =>
              onCommand({ type: telemetry?.isReplaying ? 'stop_replay' : 'start_replay' })
            }
          >
            {telemetry?.isReplaying
              ? isEn
                ? '■ Stop Replay'
                : '■ 停止回放'
              : isEn
                ? `▶ Replay Today (${telemetry?.replayEventCount ?? 0})`
                : `▶ 回放今日旅途 (${telemetry?.replayEventCount ?? 0})`}
          </button>
          <button
            type="button"
            className="pj-pixel-btn"
            onClick={() => onCommand({ type: 'open_roadmap_postcard' })}
          >
            {isEn ? '🗺 Roadmap' : '🗺 后续章节'}
          </button>
          <button
            type="button"
            className="pj-pixel-btn pj-pixel-btn-xs"
            onClick={() =>
              onCommand({ type: 'story_set_language', lang: isEn ? 'zh' : 'en' })
            }
            title={isEn ? 'Switch language' : '切换中英文'}
          >
            {isEn ? '中文' : 'EN'}
          </button>
          {devToolsVisible && (
            <button
              type="button"
              className="pj-pixel-btn"
              onClick={() => onCommand({ type: 'simulate_typing', deltaChars: 90 })}
              title={isEn ? 'Simulate 20 words typed' : '模拟敲击 20 词推进旅途'}
            >
              {isEn ? '⌨ +20w' : '⌨ +20词'}
            </button>
          )}
        </div>

        {devToolsVisible && (
          <div className="pj-row-actions" style={{ marginTop: 6 }}>
            <button
              type="button"
              className={`pj-pixel-btn ${telemetry?.autoWalkActive ? 'pj-pixel-btn-primary' : ''}`}
              onClick={() =>
                onCommand({
                  type: 'story_toggle_auto_walk',
                  enabled: !telemetry?.autoWalkActive,
                })
              }
              title={
                isEn
                  ? 'Automatically walk through all of Act 1, pausing cleanly at interactive story beats'
                  : '自动持续前行并完整演绎第一章剧情（遇关键互动自动停步，演完自动继续）'
              }
            >
              {telemetry?.autoWalkActive
                ? isEn
                  ? '■ Stop Auto-Walk'
                  : '■ 停止自动走完剧情'
                : isEn
                  ? '▶ Auto-Walk Act 1'
                  : '▶ 自动走完第一章剧情'}
            </button>
            <button
              type="button"
              className={`pj-pixel-btn pj-pixel-btn-xs ${(telemetry?.autoWalkSpeed ?? 1) === 1 ? 'pj-pixel-btn-primary' : ''}`}
              onClick={() => onCommand({ type: 'story_set_auto_walk_speed', speed: 1 })}
              title={isEn ? 'Normal speed (1x)' : '正常倍速（1x）'}
            >
              1x
            </button>
            <button
              type="button"
              className={`pj-pixel-btn pj-pixel-btn-xs ${telemetry?.autoWalkSpeed === 3 ? 'pj-pixel-btn-primary' : ''}`}
              onClick={() => onCommand({ type: 'story_set_auto_walk_speed', speed: 3 })}
              title={isEn ? 'Fast QA speed (3x walk & dialogue)' : '三倍速快速巡检（走路与对话同步加速）'}
            >
              3x
            </button>
            <button
              type="button"
              className="pj-pixel-btn"
              onClick={() =>
                onCommand({
                  type: 'story_toggle_auto_walk',
                  enabled: true,
                  fromStart: true,
                })
              }
              title={
                isEn
                  ? 'Reset to 0 TU (Prologue) and auto-walk the entire Act 1'
                  : '从 0 TU 序章开始一键自动走完第一章完整剧情'
              }
            >
              {isEn ? '↺ Auto from 0' : '↺ 从头自动看'}
            </button>
          </div>
        )}
      </section>

      {/* City map packs */}
      <section className="pj-section">
        <div className="pj-section-title">
          {isEn ? 'City Map Packs (Cross-country triggers flight)' : '城市地图包（切换跨国包将触发机场航班）'}
        </div>
        <div className="pj-chip-list">
          {(telemetry?.availableMaps ?? []).map((m) => {
            const active = telemetry?.currentMapId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={!m.unlocked}
                className={`pj-chip ${active ? 'is-active' : ''} ${!m.unlocked ? 'is-locked' : ''}`}
                onClick={() => onCommand({ type: 'switch_map', mapId: m.id })}
              >
                {m.unlocked ? (active ? '● ' : '○ ') : '🔒 '}
                {m.name}
              </button>
            );
          })}
        </div>
      </section>

      {/* Mounts & Pace */}
      <section className="pj-section">
        <div className="pj-section-title">{isEn ? 'Mounts & Pace' : '坐骑与步进节奏'}</div>
        <div className="pj-chip-list">
          {(telemetry?.availableMounts ?? []).map((mt) => {
            const active = telemetry?.currentMountId === mt.id;
            return (
              <button
                key={mt.id}
                type="button"
                disabled={!mt.unlocked}
                className={`pj-chip ${active ? 'is-active' : ''} ${!mt.unlocked ? 'is-locked' : ''}`}
                onClick={() => onCommand({ type: 'switch_mount', mountId: mt.id })}
              >
                {mt.unlocked ? (active ? '★ ' : '') : '🔒 '}
                {mt.name}
              </button>
            );
          })}
        </div>
        <div className="pj-pace-row">
          {PACE_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`pj-pixel-btn pj-pixel-btn-xs ${
                telemetry?.pacePreset === p.key ? 'pj-pixel-btn-primary' : ''
              }`}
              onClick={() => onCommand({ type: 'set_pace', pace: p.key })}
            >
              {isEn ? p.en : p.zh}
            </button>
          ))}
        </div>
      </section>

      {/* Display Monitor Selection */}
      <section className="pj-section">
        <div className="pj-section-title">
          {isEn ? 'Display Monitor (Primary / Secondary)' : '显示屏幕（主屏 / 副屏）'}
        </div>
        <div className="pj-chip-list" style={{ marginBottom: 4 }}>
          {(telemetry?.monitors ?? []).map((m) => {
            const active = telemetry?.activeMonitorIndex === m.index;
            return (
              <button
                key={m.index}
                type="button"
                className={`pj-chip ${active ? 'is-active' : ''}`}
                onClick={() => onCommand({ type: 'move_to_monitor', index: m.index })}
              >
                {active ? '★ ' : ''}
                {m.isPrimary
                  ? isEn
                    ? '[Primary] '
                    : '[主屏] '
                  : isEn
                    ? '[Secondary] '
                    : '[副屏] '}
                {m.name} ({m.size.width}×{m.size.height})
              </button>
            );
          })}
          {(telemetry?.monitors?.length ?? 0) > 1 && (
            <button
              type="button"
              className="pj-chip"
              onClick={() => onCommand({ type: 'cycle_monitor' })}
            >
              {isEn ? '🖥 Switch Screen' : '🖥 一键切换屏幕'}
            </button>
          )}
          <button
            type="button"
            className={`pj-chip ${telemetry?.immersiveFullscreen ? 'pj-chip-active' : ''}`}
            onClick={() =>
              onCommand({
                type: 'toggle_immersive_fullscreen',
                enabled: !telemetry?.immersiveFullscreen,
              })
            }
          >
            {isEn
              ? telemetry?.immersiveFullscreen
                ? '🖥 Fullscreen: On (Restore Desktop)'
                : '🖥 Desktop Mode (Enter Fullscreen)'
              : telemetry?.immersiveFullscreen
                ? '🖥 全屏沉浸：已开启（点此恢复桌面）'
                : '🖥 桌面壁纸模式（点此进入全屏）'}
          </button>
        </div>
        {(telemetry?.monitors?.length ?? 0) <= 1 && (
          <div style={{ fontSize: 11, color: '#8f99a8' }}>
            {isEn
              ? 'Only 1 display detected. Connect an external monitor to switch.'
              : '当前仅检测到 1 个显示器，接入外接副屏后可一键切换。'}
          </div>
        )}
      </section>

      {/* Thermometer Widget Controls */}
      <section className="pj-section">
        <div className="pj-section-title">{isEn ? 'Thermometer Widget' : '温度计小组件'}</div>
        <div className="pj-chip-list" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`pj-chip ${telemetry?.thermometerVisible !== false ? 'is-active' : ''}`}
            onClick={() =>
              onCommand({
                type: 'toggle_thermometer_visible',
                visible: telemetry?.thermometerVisible === false,
              })
            }
          >
            {telemetry?.thermometerVisible === false
              ? isEn
                ? '👁 Show Thermometer'
                : '👁 显示温度计'
              : isEn
                ? '🙈 Hide Thermometer'
                : '🙈 隐藏温度计'}
          </button>
          <button
            type="button"
            className={`pj-chip ${telemetry?.thermometerLocked ? 'is-active' : ''}`}
            onClick={() =>
              onCommand({
                type: 'toggle_thermometer_locked',
                locked: !(telemetry?.thermometerLocked ?? false),
              })
            }
          >
            {telemetry?.thermometerLocked
              ? isEn
                ? '🔓 Unlock Position'
                : '🔓 解锁温度计位置'
              : isEn
                ? '🔒 Lock Position'
                : '🔒 锁定温度计位置'}
          </button>
          <button
            type="button"
            className="pj-chip"
            onClick={() => onCommand({ type: 'reset_thermometer_position' })}
          >
            {isEn ? '↺ Reset Pos' : '↺ 重置位置'}
          </button>
        </div>
      </section>

      {/* DLC Activation Code */}
      <section className="pj-section">
        <div className="pj-section-title">
          {isEn ? 'Offline DLC Code (Maps / Mounts)' : 'DLC 离线激活码（城市包 / 坐骑）'}
        </div>
        <form className="pj-activation-form" onSubmit={handleActivate}>
          <input
            type="text"
            className="pj-pixel-input"
            placeholder={isEn ? 'e.g. PJ-KYOTO-DEMO / PJ-BIKE-DEMO' : '如 PJ-KYOTO-DEMO / PJ-BIKE-DEMO'}
            value={activationCode}
            onChange={(e) => setActivationCode(e.target.value)}
          />
          <button type="submit" className="pj-pixel-btn pj-pixel-btn-xs">
            {isEn ? 'Activate' : '激活'}
          </button>
        </form>
        {activationMsg && <div className="pj-activation-msg">{activationMsg}</div>}
      </section>

      {/* Travel Journal (Unlocked Story History + Replay) */}
      <section className="pj-section">
        <button
          type="button"
          className="pj-link-toggle"
          onClick={() => setShowTravelJournal((prev) => !prev)}
        >
          {showTravelJournal
            ? isEn
              ? `▾ Travel Journal (${(telemetry?.storyJournalItems ?? []).length})`
              : `▾ 收起旅行手账 (${(telemetry?.storyJournalItems ?? []).length})`
            : isEn
              ? `▸ Travel Journal (${(telemetry?.storyJournalItems ?? []).length})`
              : `▸ 旅行手账 (${(telemetry?.storyJournalItems ?? []).length})`}
        </button>

        {showTravelJournal && (
          <div className="pj-hidden-panel" style={{ maxHeight: 190, overflowY: 'auto' }}>
            {(telemetry?.storyJournalItems ?? []).length === 0 ? (
              <div style={{ fontSize: 11, color: '#8f99a8' }}>
                {isEn
                  ? 'No story beats unlocked yet. Keep typing to explore!'
                  : '暂未解锁剧情记录，继续打字漫步即可自动收录～'}
              </div>
            ) : (
              (telemetry?.storyJournalItems ?? []).map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '4px 0',
                    borderBottom: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: '#f4e8c8' }}>
                      {item.title}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: '#b4bfd0',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {item.summary}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="pj-pixel-btn pj-pixel-btn-xs"
                    onClick={() => onCommand({ type: 'story_replay_beat', eventId: item.id })}
                  >
                    {isEn ? '▶ Replay' : '▶ 重演此段'}
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* Hidden Step Bridge & Weather Debug (Dev Mode or 5x title click) */}
      {devToolsVisible && (
        <section className="pj-section pj-section-footer">
        <button
          type="button"
          className="pj-link-toggle"
          onClick={() => setShowHiddenStepTools((prev) => !prev)}
        >
          {showHiddenStepTools
            ? isEn
              ? '▾ Hide Step Sync & Debug Tools'
              : '▾ 收起隐藏步数同步与调试'
            : isEn
              ? '▸ Show Step Sync & Debug Tools'
              : '▸ 展开隐藏步数同步 / 天气调试'}
        </button>

        {showHiddenStepTools && (
          <div className="pj-hidden-panel">
            <label className="pj-checkbox-row">
              <input
                type="checkbox"
                checked={telemetry?.stepSyncEnabled ?? false}
                onChange={(e) =>
                  onCommand({ type: 'toggle_step_sync', enabled: e.target.checked })
                }
              />
              <span>
                {isEn
                  ? `Auto-sync local steps JSON (Today: ${telemetry?.todaySteps ?? 0} steps)`
                  : `启用本地步数 JSON 自动同步（今日 ${telemetry?.todaySteps ?? 0} 步）`}
              </span>
            </label>
            <div className="pj-row-actions">
              <button
                type="button"
                className="pj-pixel-btn pj-pixel-btn-xs"
                onClick={() => onCommand({ type: 'inject_steps', deltaSteps: 600 })}
              >
                {isEn ? '+600 Steps' : '+600 现实步数'}
              </button>
              <button
                type="button"
                className="pj-pixel-btn pj-pixel-btn-xs"
                onClick={() => onCommand({ type: 'sync_steps_now' })}
              >
                {isEn ? 'Read Snapshot' : '立即读取快照'}
              </button>
            </div>
            <div className="pj-weather-debug-row">
              <span>{isEn ? 'Time:' : '时间预览：'}</span>
              {TIME_PREVIEW_OPTIONS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`pj-pixel-btn pj-pixel-btn-xs ${
                    (telemetry?.timePreview ?? 'auto') === t.key ? 'pj-pixel-btn-primary' : ''
                  }`}
                  onClick={() => onCommand({ type: 'set_time_preview', time: t.key })}
                >
                  {isEn ? t.en : t.zh}
                </button>
              ))}
            </div>
            <div className="pj-weather-debug-row">
              <span>{isEn ? 'Weather:' : '天气预览：'}</span>
              {WEATHER_DEBUG_OPTIONS.map((w) => (
                <button
                  key={w.key}
                  type="button"
                  className={`pj-pixel-btn pj-pixel-btn-xs ${
                    telemetry?.weather.condition === w.key ? 'pj-pixel-btn-primary' : ''
                  }`}
                  onClick={() => onCommand({ type: 'set_weather_debug', condition: w.key })}
                >
                  {isEn ? w.en : w.zh}
                </button>
              ))}
            </div>
            <div className="pj-section-title" style={{ marginTop: 6, marginBottom: 4 }}>
              {isEn
                ? `Story Debug (${telemetry?.currentActTitle || 'Act 1'} · ${(telemetry?.unlockedSkills ?? []).length}/7 Skills)`
                : `剧情调试（${telemetry?.currentActTitle || '第一幕'} · ${(telemetry?.unlockedSkills ?? []).length}/7 技能）`}
            </div>
            {(telemetry?.unlockedSkills ?? []).length > 0 && (
              <div className="pj-chip-list" style={{ marginBottom: 4 }}>
                {(telemetry?.unlockedSkills ?? []).map((sk) => (
                  <span key={sk} className="pj-chip is-active" style={{ cursor: 'default' }}>
                    {SKILL_LABELS[sk]?.[lang] ?? sk}
                  </span>
                ))}
              </div>
            )}
            <div className="pj-weather-debug-row">
              <span>{isEn ? 'Act 1:' : '一幕段落：'}</span>
              {ACT1_SEGMENT_JUMPS.map((seg) => (
                <button
                  key={seg.tu}
                  type="button"
                  className="pj-pixel-btn pj-pixel-btn-xs"
                  onClick={() => onCommand({ type: 'story_jump_tu', tu: seg.tu })}
                >
                  {isEn ? seg.en : seg.zh}
                </button>
              ))}
            </div>
            <div className="pj-weather-debug-row">
              <span>{isEn ? 'Jump:' : '跳转：'}</span>
              {[1, 2, 3, 4, 5, 6].map((actNum) => (
                <button
                  key={actNum}
                  type="button"
                  className={`pj-pixel-btn pj-pixel-btn-xs ${
                    telemetry?.currentActNumber === actNum ? 'pj-pixel-btn-primary' : ''
                  }`}
                  onClick={() => onCommand({ type: 'story_jump_act', actNumber: actNum })}
                >
                  {isEn ? `Act ${actNum}` : `${actNum}幕`}
                </button>
              ))}
            </div>
            <div className="pj-row-actions">
              <button
                type="button"
                className="pj-pixel-btn pj-pixel-btn-xs"
                onClick={() => onCommand({ type: 'story_reset_prologue' })}
              >
                {isEn ? '↺ Prologue' : '↺ 重置序章'}
              </button>
              <button
                type="button"
                className="pj-pixel-btn pj-pixel-btn-xs"
                onClick={() => onCommand({ type: 'story_trigger_head_drop_egg' })}
              >
                {isEn ? '🎭 Head-Drop Egg' : '🎭 掉头赔礼彩蛋'}
              </button>
              <button
                type="button"
                className="pj-pixel-btn pj-pixel-btn-xs"
                onClick={() => onCommand({ type: 'story_trigger_spicy_fly' })}
              >
                {isEn ? '🌶 Spicy Fly' : '🌶 吃火锅狂飞'}
              </button>
              <button
                type="button"
                className="pj-pixel-btn pj-pixel-btn-xs"
                onClick={() => onCommand({ type: 'story_preview_easter_egg' })}
              >
                {isEn ? '🏔 Golden Peak' : '🏔 日照金山彩蛋'}
              </button>
              <button
                type="button"
                className={`pj-pixel-btn pj-pixel-btn-xs ${
                  telemetry?.miniFireballReadyToday ? 'pj-pixel-btn-primary' : ''
                }`}
                onClick={() => onCommand({ type: 'cast_mini_fireball' })}
              >
                {isEn
                  ? `🔥 Fireball (${telemetry?.miniFireballReadyToday ? 'Ready' : 'Used'})`
                  : `🔥 火球术 (${telemetry?.miniFireballReadyToday ? '可用' : '冷却中'})`}
              </button>
              {(telemetry?.unlockedSkills ?? []).includes('head_toss') && (
                <button
                  type="button"
                  className={`pj-pixel-btn pj-pixel-btn-xs ${
                    telemetry?.headTossReady ? 'pj-pixel-btn-primary' : ''
                  }`}
                  onClick={() => onCommand({ type: 'cast_head_toss' })}
                >
                  {isEn
                    ? `☄️ Head-Toss (${telemetry?.headTossReady ? 'Ready' : 'Cooldown'})`
                    : `☄️ 丢头术 (${telemetry?.headTossReady ? '可用' : '冷却中'})`}
                </button>
              )}
            </div>
            <div className="pj-weather-debug-row">
              <span>{isEn ? 'Language:' : '语言：'}</span>
              <button
                type="button"
                className={`pj-pixel-btn pj-pixel-btn-xs ${
                  (telemetry?.storyLanguage ?? 'zh') === 'zh' ? 'pj-pixel-btn-primary' : ''
                }`}
                onClick={() => onCommand({ type: 'story_set_language', lang: 'zh' })}
              >
                中文
              </button>
              <button
                type="button"
                className={`pj-pixel-btn pj-pixel-btn-xs ${
                  telemetry?.storyLanguage === 'en' ? 'pj-pixel-btn-primary' : ''
                }`}
                onClick={() => onCommand({ type: 'story_set_language', lang: 'en' })}
              >
                EN
              </button>
            </div>
          </div>
        )}
        </section>
      )}
    </div>
  );
};
