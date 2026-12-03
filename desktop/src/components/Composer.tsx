import { useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react';
import type { ImageInfo } from '../../../shared/desktop-protocol';
import { Icon } from './Icon';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('无法读取图片文件'));
    reader.readAsDataURL(file);
  });
}

export function Composer({
  disabled,
  onSend,
  compact = false,
  projectSlot,
}: {
  compact?: boolean;
  disabled: boolean;
  onSend: (text: string, lane: 'foreground' | 'background', imageId?: string) => Promise<void>;
  projectSlot?: ReactNode;
}) {
  const [image, setImage] = useState<ImageInfo | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [text, setText] = useState('');
  const [lane, setLane] = useState<'foreground' | 'background'>('foreground');
  const [sending, setSending] = useState(false);
  const locked = useRef(false);

  const canSend = !disabled && !sending && !imageLoading && (Boolean(text.trim()) || Boolean(image));

  const importBlob = async (file: File) => {
    if (!window.lobuddy?.importImageData) {
      setImageError('请在桌面应用中使用图片功能');
      return;
    }
    setImageError('');
    setImageLoading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const imported = await window.lobuddy.importImageData(dataUrl);
      if (imported) setImage(imported);
    } catch {
      setImageError('图片无法读取，请确认格式、大小和尺寸。');
    } finally {
      setImageLoading(false);
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          void importBlob(file);
          return;
        }
      }
    }
  };

  const handleDrop = (event: DragEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled || sending) return;
    const file = Array.from(event.dataTransfer?.files ?? []).find(f => f.type.startsWith('image/'));
    if (file) {
      void importBlob(file);
    }
  };

  const send = async () => {
    if (locked.current || !canSend) return;
    locked.current = true;
    setSending(true);
    try {
      const outgoingText = text.trim() || '请帮我看看这张图片';
      await onSend(outgoingText, lane, image?.image_id);
      setText('');
      setImage(null);
      setImageError('');
    } finally {
      locked.current = false;
      setSending(false);
    }
  };

  return (
    <form
      className={dragging ? 'composer is-dragging' : 'composer'}
      onDragOver={event => {
        event.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      onSubmit={event => { event.preventDefault(); void send().catch(() => undefined); }}
    >
      {image && (
        <div className="image-selection">
          <img src={image.preview} alt="待发送图片" />
          <button type="button" onClick={() => setImage(null)}>移除图片</button>
        </div>
      )}
      {imageLoading && <p className="quiet" role="status">正在处理图片…</p>}
      {imageError && <p className="error" role="alert">{imageError}</p>}
      <textarea
        aria-label="消息"
        placeholder={compact ? '说点什么，或直接 Cmd+V 粘贴截图…（Esc 收起）' : '随口聊聊、Cmd+V 粘贴截图，或者把想办的事丢给我…'}
        value={text}
        maxLength={4000}
        onPaste={handlePaste}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send().catch(() => undefined);
          }
        }}
      />
      <div className="composer-actions">
        <div className="composer-left-tools">
          <button
            type="button"
            aria-label="添加图片"
            disabled={disabled || sending || imageLoading}
            onClick={() => {
              setImageError('');
              setImageLoading(true);
              void (window.lobuddy ? window.lobuddy.pickImage() : Promise.reject(Error('请在桌面应用中使用')))
                .then(value => { if (value) setImage(value); })
                .catch(() => setImageError('图片无法读取，请确认格式、大小和尺寸。'))
                .finally(() => setImageLoading(false));
            }}
          >
            {compact ? <Icon name="attach" size={15} /> : <><Icon name="attach" size={15} />图片</>}
          </button>
          {projectSlot}
        </div>
        <div className={compact ? 'mode compact-mode' : 'mode'} role="group" aria-label="对话模式">
          <button type="button" aria-pressed={lane === 'foreground'} onClick={() => setLane('foreground')}>
            <Icon name="chat" size={14} />聊天
          </button>
          <button type="button" aria-pressed={lane === 'background'} onClick={() => setLane('background')}>
            <Icon name="work" size={14} />后台任务
          </button>
        </div>
        <button className="primary" type="submit" disabled={!canSend}>
          <Icon name="send" size={15} />{sending ? '发送中' : '发送'}
        </button>
      </div>
    </form>
  );
}
