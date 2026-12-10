import React from 'react';
import type { TravelerBubbleState } from '@/types';

interface TravelerBubbleProps {
  state: TravelerBubbleState;
  onToggleRest: () => void;
  onClose: () => void;
}

/**
 * Minimal pixel-styled floating speech bubble anchored directly above the
 * protagonist when clicked. Auto-dismisses as soon as the user resumes typing.
 */
export const TravelerBubble: React.FC<TravelerBubbleProps> = ({
  state,
  onToggleRest,
  onClose,
}) => {
  if (!state.visible) return null;
  const isEn = state.language === 'en';

  return (
    <div
      className="pj-traveler-bubble"
      style={{
        left: `${Math.round(state.screenX)}px`,
        top: `${Math.round(state.screenY)}px`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="pj-bubble-header">
        <span className="pj-bubble-title">{state.title}</span>
        <button
          type="button"
          className="pj-bubble-close"
          onClick={onClose}
          aria-label={isEn ? 'Close bubble' : '关闭气泡'}
        >
          ×
        </button>
      </div>
      <div className="pj-bubble-sub">{state.subtitle}</div>
      <div className="pj-bubble-actions">
        <button type="button" className="pj-pixel-btn pj-pixel-btn-sm" onClick={onToggleRest}>
          {state.isResting ? '▶ ' : '☕ '}
          {state.actionLabel}
        </button>
      </div>
      <div className="pj-bubble-tip">
        {isEn ? 'Auto-hides when you resume typing' : '继续打字时自动收起'}
      </div>
      <div className="pj-bubble-tail" />
    </div>
  );
};
