import React from 'react';
import { RELEASE_CONFIG } from '@/config/release';
import type { SkillId } from '@/types';

interface Act1CompletionModalProps {
  visible: boolean;
  language: 'zh' | 'en';
  act1Completed: boolean;
  unlockedSkills: SkillId[];
  onClose: () => void;
  onReplayChapter1: () => void;
}

const ROADMAP_ITEMS = [
  {
    id: 'ch1',
    unlocked: true,
    badgeZh: '已解锁',
    badgeEn: 'PLAYABLE',
    badgeColor: '#58c996',
    titleZh: '第一章 · 广汉三星堆',
    titleEn: 'Chapter I · Sanxingdui',
    descZh: '青铜神树、演武场决战、瞪眼与丢头术 — 可随时重演与自由挂机',
    descEn: 'Sacred Bronze Tree, Arena duel, Goggle & Head-Toss — replay & free-roam anytime',
  },
  {
    id: 'ch2',
    unlocked: false,
    badgeZh: '免费更新 · 敬请期待',
    badgeEn: 'FREE UPDATE · SOON',
    badgeColor: '#f4c76a',
    titleZh: '第二章 · 成都熊猫基地',
    titleEn: 'Chapter II · Chengdu Panda Base',
    descZh: '乘着第一根金羽微光启程，邂逅熊猫花花，解锁「萌态生财术」',
    descEn: 'Glide into bamboo valley on your First Golden Feather, meet Panda Huahua & more',
  },
  {
    id: 'ch3_6',
    unlocked: false,
    badgeZh: '成都完整篇 · 敬请期待',
    badgeEn: 'FULL CHENGDU · SOON',
    badgeColor: '#9fb0cc',
    titleZh: '第三~六章 · 锦里 / 都江堰 / 四姑娘山',
    titleEn: 'Chapters III–VI · Jinli, Dujiangyan & Mt. Siguniang',
    descZh: '火锅骑拖把狂飞、云端酒店、道法御风与日照金山大结局',
    descEn: 'Spicy hotpot mop-flight, Skyline Hotel, Wind Glide & Golden Peak finale',
  },
  {
    id: 'world',
    unlocked: false,
    badgeZh: '跨国地图 · 敬请期待',
    badgeEn: 'WORLD TOUR · SOON',
    badgeColor: '#9fb0cc',
    titleZh: '世界环游 · 国家地理排名前十的国家',
    titleEn: 'World Tour · Top 10 National Geographic Countries',
    descZh: '解锁跨国航班，陪朱妮与瞪眼走遍国家地理 Top 10 精选国度，集齐真正的翅膀',
    descEn: 'Board flights across National Geographic’s Top 10 destinations and reclaim her true wings',
  },
];

export const Act1CompletionModal: React.FC<Act1CompletionModalProps> = ({
  visible,
  language,
  act1Completed,
  unlockedSkills,
  onClose,
  onReplayChapter1,
}) => {
  if (!visible) return null;
  const isEn = language === 'en';

  const hasFireball = unlockedSkills.includes('mini_fireball');
  const hasStarlight = unlockedSkills.includes('bronze_starlight');
  const hasHeadToss = unlockedSkills.includes('head_toss');

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        background: 'rgba(8, 11, 20, 0.78)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        pointerEvents: 'auto',
      }}
    >
      <div
        style={{
          width: 'min(640px, 94vw)',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: 20,
          background: 'linear-gradient(165deg, #171d2f 0%, #101524 100%)',
          border: '1.5px solid rgba(244, 202, 114, 0.55)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 240, 200, 0.14)',
          color: '#f5efe0',
          padding: '26px 28px 22px',
          fontFamily: '"PingFang SC", "SF Pro Display", -apple-system, sans-serif',
        }}
      >
        {/* Header Stamp */}
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div
            style={{
              display: 'inline-block',
              padding: '4px 14px',
              borderRadius: 999,
              border: '1px solid rgba(244, 202, 114, 0.55)',
              background: 'rgba(244, 202, 114, 0.12)',
              color: '#f7d688',
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: 1.5,
              marginBottom: 10,
            }}
          >
            {act1Completed
              ? isEn
                ? '✦ CHAPTER I STAMP UNLOCKED ✦'
                : '✦ 第一章 · 广汉三星堆 通关邮戳 ✦'
              : isEn
                ? '✦ JOURNEY ROADMAP ✦'
                : '✦ 旅途路线与后续章节预告 ✦'}
          </div>
          <h2
            style={{
              margin: '0 0 6px',
              fontSize: 24,
              fontWeight: 700,
              color: '#fff7e4',
              letterSpacing: 0.6,
            }}
          >
            {act1Completed
              ? isEn
                ? 'The First Golden Feather Is Yours!'
                : '恭喜获得第一根「金羽」！'
              : isEn
                ? 'Where Juni & Goggle Go Next'
                : '朱妮与瞪眼的下一站'}
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: '#bcc6da', lineHeight: 1.55 }}>
            {act1Completed
              ? isEn
                ? 'Thank you for walking through Sanxingdui with Juni & Goggle. Chapter II (Panda Base) is coming as a FREE update!'
                : '感谢你陪伴朱妮与瞪眼走完三星堆秘境！第二章《成都熊猫基地》将作为免费更新上线。'
              : isEn
                ? 'Chapter I is playable now; Chapter II will arrive as a free update, followed by the full Chengdu pass and world packs.'
                : '当前版本开放第一章完整体验；第二章将免费更新，后续陆续开放成都完整篇与世界各国地图。'}
          </p>
        </div>

        {/* Unlocked Act 1 Keepsakes */}
        {(hasFireball || hasStarlight || hasHeadToss) && (
          <div
            style={{
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 232, 178, 0.16)',
              borderRadius: 12,
              padding: '10px 14px',
              marginBottom: 16,
            }}
          >
            <div style={{ fontSize: 11.5, color: '#e6c880', fontWeight: 600, marginBottom: 6 }}>
              {isEn ? 'Unlocked Keepsakes & Skills' : '已解锁技能与纪念'}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {hasStarlight && (
                <span style={pillStyle}>
                  {isEn ? '🪶 First Golden Feather & Starlight' : '🪶 第一根金羽 · 古蜀星光术'}
                </span>
              )}
              {hasFireball && (
                <span style={pillStyle}>
                  {isEn ? '🔥 Mini Fireball (HUD)' : '🔥 迷你火球术（右上角可点）'}
                </span>
              )}
              {hasHeadToss && (
                <span style={pillStyle}>
                  {isEn ? '☄️ Head-Toss Art (HUD)' : '☄️ 丢头术（右上角可点）'}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Locked Roadmap List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginBottom: 20 }}>
          {ROADMAP_ITEMS.map((item) => (
            <div
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 12,
                padding: '10px 14px',
                borderRadius: 12,
                background: item.unlocked
                  ? 'rgba(88, 201, 150, 0.10)'
                  : 'rgba(255, 255, 255, 0.03)',
                border: item.unlocked
                  ? '1px solid rgba(88, 201, 150, 0.35)'
                  : '1px solid rgba(255, 255, 255, 0.09)',
                opacity: item.unlocked ? 1 : 0.9,
              }}
            >
              <div style={{ fontSize: 16, lineHeight: '22px', flexShrink: 0 }}>
                {item.unlocked ? '✓' : '🔒'}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 14, fontWeight: 600, color: '#f7f1e3' }}>
                    {isEn ? item.titleEn : item.titleZh}
                  </span>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      letterSpacing: 0.6,
                      color: item.badgeColor,
                      padding: '2px 8px',
                      borderRadius: 999,
                      border: `1px solid ${item.badgeColor}55`,
                      background: `${item.badgeColor}18`,
                    }}
                  >
                    {isEn ? item.badgeEn : item.badgeZh}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#a9b5cc', marginTop: 3, lineHeight: 1.45 }}>
                  {isEn ? item.descEn : item.descZh}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Action Buttons */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            justifyContent: 'center',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '10px 20px',
              borderRadius: 10,
              border: '1px solid rgba(246, 206, 118, 0.85)',
              background: 'linear-gradient(180deg, #f3c86a 0%, #d89b3c 100%)',
              color: '#1b1410',
              fontSize: 13.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {isEn ? '✨ Stay & Free-Roam in Sanxingdui' : '✨ 留在三星堆自由漫步'}
          </button>
          <button
            type="button"
            onClick={onReplayChapter1}
            style={{
              padding: '10px 16px',
              borderRadius: 10,
              border: '1px solid rgba(255, 255, 255, 0.22)',
              background: 'rgba(255, 255, 255, 0.08)',
              color: '#f5efe0',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isEn ? '↺ Replay Chapter I' : '↺ 重温第一章'}
          </button>
          <a
            href={RELEASE_CONFIG.itchPageUrl}
            target="_blank"
            rel="noreferrer"
            style={{
              padding: '10px 16px',
              borderRadius: 10,
              border: '1px solid rgba(250, 115, 130, 0.45)',
              background: 'rgba(250, 92, 92, 0.16)',
              color: '#ffd4d8',
              fontSize: 13,
              fontWeight: 600,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            {isEn ? '💛 Follow for Chapter II (itch.io)' : '💛 关注第二章免费更新 (itch.io)'}
          </a>
        </div>

        <div
          style={{
            marginTop: 14,
            textAlign: 'center',
            fontSize: 11,
            color: '#7f8ca6',
          }}
        >
          WanderDesk · {RELEASE_CONFIG.versionLabel}
        </div>
      </div>
    </div>
  );
};

const pillStyle: React.CSSProperties = {
  fontSize: 12,
  padding: '4px 10px',
  borderRadius: 999,
  background: 'rgba(244, 202, 114, 0.14)',
  border: '1px solid rgba(244, 202, 114, 0.35)',
  color: '#fbe6b2',
};
