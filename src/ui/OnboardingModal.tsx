import React from 'react';

interface OnboardingModalProps {
  visible: boolean;
  language: 'zh' | 'en';
  onChangeLanguage: (lang: 'zh' | 'en') => void;
  onStart: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  visible,
  language,
  onChangeLanguage,
  onStart,
}) => {
  if (!visible) return null;
  const isEn = language === 'en';
  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 130,
        background: 'rgba(8, 11, 20, 0.82)',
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
          width: 'min(540px, 92vw)',
          borderRadius: 20,
          background: 'linear-gradient(165deg, #182034 0%, #101524 100%)',
          border: '1.5px solid rgba(244, 202, 114, 0.5)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
          color: '#f5efe0',
          padding: '24px 26px 22px',
          fontFamily: '"PingFang SC", "SF Pro Display", -apple-system, sans-serif',
        }}
      >
        {/* Top Row: Language Toggle */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 14,
          }}
        >
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              letterSpacing: 1.6,
              color: '#f4ca72',
            }}
          >
            WANDERDESK · CHAPTER I
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() => onChangeLanguage('zh')}
              style={{
                padding: '4px 10px',
                borderRadius: 999,
                border: `1px solid ${!isEn ? '#f4ca72' : 'rgba(255,255,255,0.2)'}`,
                background: !isEn ? 'rgba(244, 202, 114, 0.22)' : 'transparent',
                color: !isEn ? '#fff4d4' : '#a7b3c9',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              中文
            </button>
            <button
              type="button"
              onClick={() => onChangeLanguage('en')}
              style={{
                padding: '4px 10px',
                borderRadius: 999,
                border: `1px solid ${isEn ? '#f4ca72' : 'rgba(255,255,255,0.2)'}`,
                background: isEn ? 'rgba(244, 202, 114, 0.22)' : 'transparent',
                color: isEn ? '#fff4d4' : '#a7b3c9',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              English
            </button>
          </div>
        </div>

        <h2 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 700, color: '#fff8e8' }}>
          {isEn ? 'Welcome to WanderDesk' : '欢迎来到《旅行桌面》'}
        </h2>
        <p style={{ margin: '0 0 16px', fontSize: 13.5, color: '#c4cee2', lineHeight: 1.6 }}>
          {isEn
            ? 'A 100% silent desktop companion story. Every word you type in any app walks Juni forward through Ancient Sanxingdui—zero clicking required.'
            : '这是一款 100% 静音的桌面治愈陪伴故事。你在任何软件里敲下的字，都会化作小女巫朱妮前行的脚步，全程零点击自动演绎。'}
        </p>

        {/* Privacy Promise Card */}
        <div
          style={{
            borderRadius: 12,
            padding: '12px 14px',
            background: 'rgba(88, 201, 150, 0.11)',
            border: '1px solid rgba(88, 201, 150, 0.38)',
            marginBottom: 14,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 700, color: '#8ef0c2', marginBottom: 4 }}>
            {isEn
              ? '🔒 100% Privacy Promise — Zero Keylogging'
              : '🔒 100% 隐私承诺 — 绝不记录输入内容'}
          </div>
          <div style={{ fontSize: 12.5, color: '#d4e9df', lineHeight: 1.55 }}>
            {isEn
              ? 'We ONLY count typing rhythm (+1) locally to animate Juni walking. We never read, store, or transmit what you type—and copy-paste bursts are ignored.'
              : '程序仅在本地统计敲击次数（+1）驱动角色行走，绝不读取、保存或上传你输入的任何字符，也不会记录粘贴内容。'}
          </div>
          {isMac && (
            <div style={{ fontSize: 11.5, color: '#a5d4be', marginTop: 6, lineHeight: 1.45 }}>
              {isEn
                ? 'macOS tip: To walk while typing in other apps, enable WanderDesk in System Settings → Privacy & Security → Accessibility.'
                : 'macOS 提示：如需在其他软件打字时联动前行，请在「系统设置 → 隐私与安全性 → 辅助功能」中勾选本应用。'}
            </div>
          )}
        </div>

        {/* Quick Tips */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 10,
            marginBottom: 18,
            fontSize: 12,
            color: '#bac6dc',
            lineHeight: 1.5,
          }}
        >
          <div
            style={{
              padding: '9px 11px',
              borderRadius: 10,
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <strong style={{ color: '#f7d688', display: 'block', marginBottom: 2 }}>
              {isEn ? '🖥 Desktop / Fullscreen' : '🖥 桌面伴侣 / 全屏切换'}
            </strong>
            {isEn
              ? 'Press Esc or click the tray icon to switch between immersive fullscreen & click-through desktop mode.'
              : '按 Esc 或点击系统托盘图标，可随时切换全屏沉浸与桌面穿透挂机模式。'}
          </div>
          <div
            style={{
              padding: '9px 11px',
              borderRadius: 10,
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <strong style={{ color: '#f7d688', display: 'block', marginBottom: 2 }}>
              {isEn ? '🌦 Live Weather & Skills' : '🌦 实时天气联动与技能'}
            </strong>
            {isEn
              ? 'Sky & umbrella react to live local weather. Drag the thermometer anywhere or click unlocked skills below it!'
              : '晴雨雪风随当地实时天气变化（下雨会自动撑伞）；温度计可拖拽，下方可点击释放技能。'}
          </div>
        </div>

        <div style={{ textAlign: 'center' }}>
          <button
            type="button"
            onClick={onStart}
            style={{
              padding: '11px 28px',
              borderRadius: 12,
              border: '1px solid rgba(246, 206, 118, 0.9)',
              background: 'linear-gradient(180deg, #f3c86a 0%, #d89b3c 100%)',
              color: '#1b1410',
              fontSize: 14.5,
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 6px 20px rgba(243, 200, 106, 0.28)',
            }}
          >
            {isEn ? '✨ Begin Chapter I · Sanxingdui' : '✨ 开启第一章 · 广汉三星堆'}
          </button>
        </div>
      </div>
    </div>
  );
};
