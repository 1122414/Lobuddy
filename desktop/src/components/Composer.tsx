import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react';
import type { ImageInfo } from '../../../shared/desktop-protocol';
import { Icon } from './Icon';

export const composerDraftKey = 'lobuddy-composer-draft';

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
  onDetailedDraft,
  lineName,
}: {
  compact?: boolean;
  onDetailedDraft?: (detailed: boolean) => void;
  lineName?: string;
  disabled: boolean;
  onSend: (text: string, lane: 'foreground' | 'background', imageId?: string) => Promise<unknown>;
  projectSlot?: ReactNode;
}) {
  const [image, setImage] = useState<ImageInfo | null>(null);
  const [clipboardImage, setClipboardImage] = useState('');
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [text, setText] = useState('');
  const [lane, setLane] = useState<'foreground' | 'background'>('foreground');
  const [sending, setSending] = useState(false);
  const [guide, setGuide] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const locked = useRef(false);

  useEffect(() => {
    if (!compact || disabled || sending || guide) return;
    let live = true;
    let latest = 0;
    const receive = async () => {
      const token = localStorage.getItem(composerDraftKey);
      if (!token) return;
      localStorage.removeItem(composerDraftKey);
      const requestId = ++latest;
      try {
        const draft = await window.lobuddy?.petPresenceConsumeOffer(token);
        if (!live || requestId !== latest) return;
        if (!draft) { setImageError('草稿已过期。'); return; }
        setImageError('');
        if (draft.kind === 'work') {
          setText(previous => previous || draft.text);
        } else if (draft.kind === 'text') {
          setText(previous => previous ? previous + '\n' + draft.text : draft.text);
        } else {
          setImage(null);
          setClipboardImage('data:image/png;base64,' + draft.base64Data);
        }
      } catch {
        if (live) setImageError('草稿暂不可用。');
      }
    };
    const onStorage = (event: StorageEvent) => { if (event.key === composerDraftKey) void receive(); };
    window.addEventListener('storage', onStorage);
    void receive();
    return () => { live = false; window.removeEventListener('storage', onStorage); };
  }, [compact, disabled, sending, guide]);

  useEffect(() => window.lobuddy?.onQuickOpen(() => {
    if (document.querySelector('dialog[open]')) return;
    input.current?.focus({ preventScroll: true });
  }), []);

  const tooLong = guide ? text.trim().length > 220 : [...text.trim()].length > 4000;
  const canSend = !tooLong && !disabled && !sending && !imageLoading && (Boolean(text.trim()) || Boolean(image || clipboardImage));

  const detailed = Boolean(image || clipboardImage || imageError || imageLoading || guide || tooLong);
  useEffect(() => {
    onDetailedDraft?.(detailed);
    return () => onDetailedDraft?.(false);
  }, [detailed, onDetailedDraft]);

  const importBlob = async (file: File) => {
    if (guide) return;
    if (!window.lobuddy?.importImageData) {
      setImageError('请在桌面应用中使用图片功能');
      return;
    }
    setImageError('');
    setImageLoading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const imported = await window.lobuddy.importImageData(dataUrl);
      if (imported) { setClipboardImage(''); setImage(imported); }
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
      const outgoingText = guide ? '只指路：'+text.trim() : text.trim() || '请帮我看看这张图片';
      let attachment = image;
      if (clipboardImage) {
        try {
          attachment = await window.lobuddy!.importImageData(clipboardImage);
          if (!attachment) throw Error();
          setImage(attachment);
          setClipboardImage('');
        } catch {
          setImageError('截图无法导入，请重新选择图片。');
          return;
        }
      }
      await onSend(outgoingText, lineName ? 'foreground' : lane, attachment?.image_id);
      setGuide(false);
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
      {(image || clipboardImage) && (
        <div className="image-selection">
          <img src={clipboardImage || image?.preview} alt="待发送图片" />
          <button type="button" onClick={() => { setImage(null); setClipboardImage(''); }}>移除图片</button>
        </div>
      )}
      {imageLoading && <p className="quiet" role="status">正在处理图片…</p>}
      {tooLong && <p role="status">{guide ? '指路只需控件名。' : '单条消息最多 4000 字，请缩短草稿后发送。'}</p>}
      {imageError && <p className="error" role="alert">{imageError}
        <button type="button" aria-label="关闭图片提示" onClick={() => setImageError('')}><Icon name="close" size={14} /></button>
      </p>}
      <textarea
        aria-label="消息"
        ref={input}
        placeholder={guide ? '控件名，如 设置 → 导出' : lineName ? '输入指令或粘贴图片' : '说点什么…'}
        rows={lineName ? 1 : undefined}
        value={text}
        maxLength={4000}
        onPaste={handlePaste}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (guide && event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            setGuide(false);
            return;
          }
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
            title="添加图片，也可按 Cmd+V 粘贴"
            disabled={guide || disabled || sending || imageLoading}
            onClick={() => {
              setImageError('');
              setImageLoading(true);
              void (window.lobuddy ? window.lobuddy.pickImage() : Promise.reject(Error('请在桌面应用中使用')))
                .then(value => { if (value) { setClipboardImage(''); setImage(value); } })
                .catch(() => setImageError('图片无法读取，请确认格式、大小和尺寸。'))
                .finally(() => setImageLoading(false));
            }}
          >
            <Icon name="attach" size={17} />
          </button>
          <button
            type="button"
            className="guide-toggle"
            aria-label="只指路"
            aria-pressed={guide}
            title={guide ? '退出指路 · Esc' : '只指路，圈出控件位置'}
            disabled={disabled || sending || imageLoading || Boolean(image || clipboardImage)}
            onClick={() => {
              setLane('foreground');
              setGuide(!guide);
              input.current?.focus();
            }}
          >
            <Icon name="target" size={17} />
          </button>
          {projectSlot}
        </div>
        <div className={compact ? 'mode compact-mode' : 'mode'} role="group" aria-label="对话模式">
          <button type="button" aria-pressed={lane === 'foreground'} onClick={() => setLane('foreground')}>
            <Icon name="chat" size={14} />聊天
          </button>
          <button type="button" aria-pressed={lane === 'background'} disabled={guide} onClick={() => setLane('background')}>
            <Icon name="work" size={14} />后台任务
          </button>
        </div>
        <button className="primary" type="submit" aria-label={sending ? '发送中' : '发送'} title="发送" disabled={!canSend}>
          <Icon name={sending ? 'clock' : 'send'} size={17} />
        </button>
      </div>
    </form>
  );
}
