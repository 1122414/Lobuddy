import { useState } from 'react';
import { Icon } from './Icon';

export { extractThinking, type ExtractedThinking } from '../thinking';

export function ThinkingBlock({
  reasoning,
  streaming = false,
}: {
  reasoning: string;
  streaming?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const text = reasoning.trim();
  if (!text) return null;

  const charCount = [...text].length;

  return (
    <div className={`thinking-block${expanded ? ' is-expanded' : ''}${streaming ? ' is-streaming' : ''}`}>
      <button
        type="button"
        className="thinking-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded(prev => !prev)}
      >
        <span className="thinking-toggle-left">
          <span className={`thinking-dot${streaming ? ' pulse' : ''}`} aria-hidden="true" />
          <Icon name="memory" size={13} className="thinking-icon" />
          <span className="thinking-label">
            {streaming ? '正在深度思考…' : '已深度思考'}
          </span>
          <span className="thinking-count">{charCount} 字</span>
        </span>
        <span className="thinking-toggle-right">
          <span>{expanded ? '收起' : '展开'}</span>
          <Icon name="chevron-right" size={13} className="thinking-chevron" />
        </span>
      </button>
      {expanded && (
        <div className="thinking-body" role="region" aria-label="模型思考过程">
          <div className="thinking-text">{text}</div>
        </div>
      )}
    </div>
  );
}
