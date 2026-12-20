import { markDailyReportSeen } from '../reportBookmark';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  BriefingCard,
  CompanionPreferences,
  NotificationView,
  WatchItem,
  WatchSourceKind,
} from '../../../shared/desktop-protocol';
import type {
  DailyActivityCategory,
  DailyJournalConfig,
  DailyJournalDayStats,
  DailyJournalSnapshot,
  DailyReportDocument,
  DailyReportEntry,
} from '../../../shared/desktop-api';
import { errorText, request } from '../api';
import { Icon } from './Icon';
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from './Pagination';

const CATEGORY_COLORS: Record<DailyActivityCategory, string> = {
  编程开发: '#60a5fa',
  效率写作: '#a78bfa',
  浏览调研: '#34d399',
  沟通协作: '#fbbf24',
  影音娱乐: '#f472b6',
  系统其他: '#94a3b8',
};

function formatDuration(seconds: number): string {
  const mins = Math.max(0, Math.round(seconds / 60));
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} 小时` : `${h}h ${m}m`;
}

function formatDayHeading(day: string): string {
  const parts = day.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return day;
  const date = new Date(parts[0]!, parts[1]! - 1, parts[2]!);
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()] ?? '';
  return `${parts[1]} 月 ${parts[2]} 日，${weekday}`;
}

function formatShortDay(day: string): string {
  const parts = day.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return day;
  return `${parts[1]}月${parts[2]}日`;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(<Fragment key={key++}>{text.slice(last, match.index)}</Fragment>);
    }
    if (match[2] && match[3]) {
      const href = match[3];
      nodes.push(
        <button
          key={key++}
          type="button"
          className="daily-md-link"
          onClick={() => { void window.lobuddy?.openExternal(href).catch(() => undefined); }}
        >
          {match[2]}
        </button>,
      );
    } else if (match[4]) {
      nodes.push(<code key={key++} className="daily-md-code">{match[4]}</code>);
    } else if (match[5]) {
      nodes.push(<strong key={key++}>{match[5]}</strong>);
    } else if (match[6]) {
      nodes.push(<em key={key++}>{match[6]}</em>);
    }
    last = match.index + match[0].length;
  }

  if (last < text.length) {
    nodes.push(<Fragment key={key++}>{text.slice(last)}</Fragment>);
  }
  return nodes;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map(cell => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

function DailyMarkdownView({ markdown }: { markdown: string }) {
  const blocks = useMemo(() => {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const out: ReactNode[] = [];
    // The date is already in the window masthead. Keep it in the exported file.
    let i = /^# 🌙 \d{4} 年 \d{1,2} 月 \d{1,2} 日 周. · 个人管家日报$/u.test(lines[0] ?? '') ? 1 : 0;
    const generated = i === 1;
    let detailsAt = -1;
    let key = 0;

    while (i < lines.length) {
      const raw = lines[i] ?? '';
      const trimmed = raw.trim();

      if (!trimmed) { i++; continue; }
      if (/^---+$/.test(trimmed)) {
        if (generated && detailsAt < 0 && lines[i + 2] === '## 📊 今日总览') detailsAt = out.length;
        else out.push(<hr key={key++} className="daily-md-hr" />);
        i++;
        continue;
      }

      const subMatch = trimmed.match(/^<sub>([\s\S]+?)<\/sub>$/i);
      if (subMatch) { out.push(<p key={key++} className="daily-md-footer-note">{renderInlineMarkdown(subMatch[1]!)}</p>); i++; continue; }

      const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1]!.length;
        const content = renderInlineMarkdown(headingMatch[2]!);
        if (level === 1) out.push(<h1 key={key++} className="daily-md-h1">{content}</h1>);
        else if (level === 2) out.push(<h2 key={key++} className="daily-md-h2">{content}</h2>);
        else out.push(<h3 key={key++} className="daily-md-h3">{content}</h3>);
        i++;
        continue;
      }

      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
          quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
          i++;
        }
        out.push(
          <blockquote key={key++} className="daily-md-callout">
            {quoteLines.map((ql, idx) => <p key={idx}>{renderInlineMarkdown(ql)}</p>)}
          </blockquote>,
        );
        continue;
      }

      if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
        const headers = splitTableRow(trimmed);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length) {
          const rowLine = (lines[i] ?? '').trim();
          if (!rowLine || !rowLine.includes('|')) break;
          rows.push(splitTableRow(rowLine));
          i++;
        }
        out.push(
          <div key={key++} className="daily-md-table-wrap">
            <table className="daily-md-table">
              <thead><tr>{headers.map((head, hIdx) => <th key={hIdx}>{renderInlineMarkdown(head)}</th>)}</tr></thead>
              <tbody>
                {rows.map((row, rIdx) => (
                  <tr key={rIdx}>{headers.map((_, cIdx) => <td key={cIdx}>{renderInlineMarkdown(row[cIdx] ?? '')}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }

      if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) {
        const items: Array<{ checked: boolean; text: string }> = [];
        while (i < lines.length) {
          const m = (lines[i] ?? '').trim().match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
          if (!m) break;
          items.push({ checked: m[1]!.toLowerCase() === 'x', text: m[2]! });
          i++;
        }
        out.push(
          <ul key={key++} className="daily-md-checklist">
            {items.map((item, idx) => (
              <li key={idx} className={item.checked ? 'is-checked' : ''}>
                <span className="daily-md-checkbox" aria-hidden="true">{item.checked ? <Icon name="check" size={12} /> : null}</span>
                <span>{renderInlineMarkdown(item.text)}</span>
              </li>
            ))}
          </ul>,
        );
        continue;
      }

      if (/^[-*]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length) {
          const lineTrim = (lines[i] ?? '').trim();
          if (!/^[-*]\s+/.test(lineTrim) || /^[-*]\s+\[[ xX]\]\s+/.test(lineTrim)) break;
          items.push(lineTrim.replace(/^[-*]\s+/, ''));
          i++;
        }
        out.push(
          <ul key={key++} className="daily-md-list">
            {items.map((item, idx) => <li key={idx}>{renderInlineMarkdown(item)}</li>)}
          </ul>,
        );
        continue;
      }

      const paraLines: string[] = [];
      while (i < lines.length) {
        const lineTrim = (lines[i] ?? '').trim();
        if (
          !lineTrim
          || /^#{1,3}\s+/.test(lineTrim)
          || lineTrim.startsWith('>')
          || /^---+$/.test(lineTrim)
          || /^[-*]\s+/.test(lineTrim)
          || /^<sub>/i.test(lineTrim)
          || (lineTrim.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? ''))
        ) break;
        paraLines.push(lineTrim);
        i++;
      }
      // An incomplete marker in an edited archive must still advance the parser.
      if (!paraLines.length) { paraLines.push(trimmed); i++; }
      out.push(<p key={key++} className="daily-md-p">{renderInlineMarkdown(paraLines.join(' '))}</p>);
    }

    if (detailsAt < 1) return out;
    return <>
      {out.slice(0, detailsAt)}
      <details className="daily-report-details">
        <summary><Icon name="chevron-right" size={14} />完整日报</summary>
        {out.slice(detailsAt)}
      </details>
    </>;
  }, [markdown]);

  return <article className="daily-md-article">{blocks}</article>;
}

export function DailyReportPanel({
  initialDay,
  companionName,
  onNavigateInbox,
}: {
  companionName: string;
  companionPreferences: CompanionPreferences;
  onNavigateInbox?: () => void;
  initialDay?:string;
}) {
  const [snapshot, setSnapshot] = useState<DailyJournalSnapshot | null>(null);
  const [reports, setReports] = useState<DailyReportEntry[]>([]);
  const [selectedDay, setSelectedDay] = useState<string>('');
  const [doc, setDoc] = useState<DailyReportDocument | null>(null);
  useEffect(()=>{
    const acknowledge=()=>{ if (doc && !document.hidden && document.hasFocus()) markDailyReportSeen(doc.entry.day); };
    acknowledge();
    window.addEventListener('focus',acknowledge);
    document.addEventListener('visibilitychange',acknowledge);
    return ()=>{
      window.removeEventListener('focus',acknowledge);
      document.removeEventListener('visibilitychange',acknowledge);
    };
  },[doc]);
  const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');
  const [showSettings, setShowSettings] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [liveTypingCount, setLiveTypingCount] = useState(0);

  // Quiet top whisper bar (unread notifications) + bottom footprint / watchlist tabs
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [watchItems, setWatchItems] = useState<WatchItem[]>([]);
  const [feedCards, setFeedCards] = useState<BriefingCard[]>([]);
  const [dailyBriefingLimit, setDailyBriefingLimit] = useState(15);
  const [bottomTab, setBottomTab] = useState<'footprint' | 'watchlist' | 'archive'>('footprint');
  const [showWatchForm, setShowWatchForm] = useState(false);
  const [watchTitle, setWatchTitle] = useState('');
  const [watchKind, setWatchKind] = useState<WatchSourceKind>('rss_atom');
  const [watchTarget, setWatchTarget] = useState('');
  const [watchBusy, setWatchBusy] = useState(false);

  const loadAux = async () => {
    const [n, watches, prefs] = await Promise.all([
      request('notification.list', {}).catch(() => [] as NotificationView[]),
      request('watchlist.list', {}).catch(() => [] as WatchItem[]),
      request('briefing.preferences.get', {}).catch(() => ({ daily_limit: 15, sources: [] })),
    ]);
    const cards = await request('briefing.feed.list', { status: 'all', limit: prefs.daily_limit }).catch(() => [] as BriefingCard[]);
    setNotifications(n);
    setWatchItems(watches);
    setDailyBriefingLimit(prefs.daily_limit);
    setFeedCards(cards);
  };

  const updateDailyBriefingLimit = async (nextLimit: number) => {
    const safe = Math.max(1, Math.min(100, Math.round(nextLimit)));
    setWatchBusy(true);
    setError('');
    try {
      const saved = await request('briefing.preferences.configure', { daily_limit: safe });
      setDailyBriefingLimit(saved.daily_limit);
      const cards = await request('briefing.feed.list', { status: 'all', limit: saved.daily_limit });
      setFeedCards(cards);
      setNotice(`每日简报上限已设为 ${saved.daily_limit} 条`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setWatchBusy(false);
    }
  };

  const loadListAndStatus = async (preferDay?: string) => {
    const api = window.lobuddy;
    if (!api?.dailyJournalStatus || !api?.dailyReportList) return;
    const [status, list] = await Promise.all([api.dailyJournalStatus(), api.dailyReportList()]);
    setSnapshot(status);
    setReports(list);
    const targetDay = (preferDay && list.some(item=>item.day===preferDay) ? preferDay : selectedDay) || list[0]?.day || status.today.day;
    setSelectedDay(targetDay);
    if (list.some(item => item.day === targetDay) && api.dailyReportRead) {
      const loaded = await api.dailyReportRead(targetDay);
      setDoc(loaded);
    } else {
      setDoc(null);
    }
  };

  useEffect(() => {
    let alive = true;
    void Promise.all([loadListAndStatus(initialDay), loadAux()]).catch(err => {
      if (alive) setError(err instanceof Error ? err.message : '加载今日简报失败');
    });

    // An automatic report should not turn the page under a reader.
    const stopReady = window.lobuddy?.onDailyReportReady?.(entry => {
      if (!alive || !entry.autoGenerated) return;
      void window.lobuddy?.dailyReportList?.().then(list=>{if (alive) setReports(list);}).catch(()=>undefined);
    });
    const stopConfig = window.lobuddy?.subscribe?.(event => {
      if (!alive) return;
      if (event.kind === 'config.changed') {
        void loadAux().catch(() => undefined);
      }
    });

    void window.lobuddy?.typingStatus?.()
      .then(s => { if (alive && s) setLiveTypingCount(s.todayCount); })
      .catch(() => undefined);
    const stopTyping = window.lobuddy?.onPetTyping?.(s => {
      if (alive) setLiveTypingCount(s.todayCount);
    });

    const timer = setInterval(() => {
      void window.lobuddy?.dailyJournalStatus?.().then(status => { if (alive && status) setSnapshot(status); }).catch(() => undefined);
    }, 10_000);

    return () => {
      alive = false;
      clearInterval(timer);
      stopReady?.();
      stopConfig?.();
      stopTyping?.();
    };
  }, []);

  const allDays = useMemo(() => {
    const days = reports.map(r => r.day);
    if (snapshot?.today.day && !days.includes(snapshot.today.day)) {
      return [snapshot.today.day, ...days];
    }
    return days;
  }, [reports, snapshot]);

  const currentDay = selectedDay || allDays[0] || snapshot?.today.day || '';
  const dayIdx = allDays.indexOf(currentDay);

  const selectDay = async (day: string) => {
    setSelectedDay(day);
    setError('');
    try {
      const loaded = await window.lobuddy?.dailyReportRead?.(day);
      setDoc(loaded ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取该日期的日报失败');
    }
  };

  const generateNow = async (day?: string) => {
    if (generating || !window.lobuddy?.dailyReportGenerate) return;
    setGenerating(true);
    setError('');
    setNotice('');
    try {
      const generated = await window.lobuddy.dailyReportGenerate(day);
      setDoc(generated);
      setSelectedDay(generated.entry.day);
      setNotice(`已刷新 ${generated.entry.day} 的 Markdown 简报`);
      await loadListAndStatus(generated.entry.day);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成每日报告失败');
    } finally {
      setGenerating(false);
    }
  };

  const updateConfig = async (patch: Partial<DailyJournalConfig>) => {
    if (!window.lobuddy?.dailyJournalConfigure) return;
    setSavingConfig(true);
    setNotice('');
    setError('');
    try {
      const updated = await window.lobuddy.dailyJournalConfigure(patch);
      setSnapshot(prev => (prev ? { ...prev, config: updated } : prev));
      setNotice('已保存');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存设置失败');
    } finally {
      setSavingConfig(false);
    }
  };

  const copyMarkdown = async () => {
    if (!doc?.markdown) return;
    try {
      await navigator.clipboard.writeText(doc.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('无法写入剪贴板，请切换到源码复制。');
    }
  };

  const markNoticeRead = async (id: string) => {
    try {
      const updated = await request('notification.read', { notification_id: id });
      setNotifications(list => list.map(n => (n.id === updated.id ? updated : n)));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const createWatch = async () => {
    if (!watchTitle.trim() || !watchTarget.trim() || watchBusy) return;
    setWatchBusy(true);
    setError('');
    try {
      const saved = await request('watchlist.save', {
        title: watchTitle.trim(),
        domain: '通用',
        keywords: [],
        sources: [{ kind: watchKind, target: watchTarget.trim(), label: watchTitle.trim() }],
        enabled: true,
      });
      setWatchTitle('');
      setWatchTarget('');
      setShowWatchForm(false);
      await request('watchlist.refresh', { watch_id: saved.id }).catch(() => null);
      await loadAux();
      setNotice('已加入关注速报并完成首次检查');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setWatchBusy(false);
    }
  };

  const refreshWatchlist = async () => {
    if (watchBusy) return;
    setWatchBusy(true);
    setError('');
    try {
      const res = await request('watchlist.refresh', {});
      await loadAux();
      setNotice(`已检查 ${res.refreshed} 项关注，新增 ${res.added} 条动态`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setWatchBusy(false);
    }
  };

  const archiveFeedCard = async (card: BriefingCard) => {
    setWatchBusy(true);
    try {
      await request('knowledge.archive', {
        card_id: card.id,
        title: card.title,
        summary: card.summary || card.title,
        url: card.url || undefined,
        source_label: card.watch_title || card.source_label || undefined,
      });
      setFeedCards(list => list.map(c => (c.id === card.id ? { ...c, status: 'saved' } : c)));
      setNotice(`已存入知识库：「${card.title}」`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setWatchBusy(false);
    }
  };

  const isViewingToday = Boolean(snapshot && (!currentDay || currentDay === snapshot.today.day));
  const activeStats: DailyJournalDayStats | null = isViewingToday
    ? (snapshot?.today ?? doc?.stats ?? null)
    : (doc?.stats ?? snapshot?.today ?? null);
  const displayedKeystrokes = activeStats && (!isViewingToday || (snapshot?.config.enabled && snapshot.config.trackTyping))
    ? (isViewingToday ? Math.max(activeStats.totalKeystrokes, liveTypingCount) : activeStats.totalKeystrokes)
    : 0;
  const unreadNotifs = notifications.filter(item => !['read', 'cancelled', 'missed'].includes(item.status || 'pending'));

  const categoryTotals = useMemo(() => {
    if (!activeStats) return [] as Array<{ category: DailyActivityCategory; seconds: number; percent: number }>;
    const map = new Map<DailyActivityCategory, number>();
    for (const app of activeStats.apps) {
      map.set(app.category, (map.get(app.category) ?? 0) + app.seconds);
    }
    const total = [...map.values()].reduce((acc, v) => acc + v, 0);
    if (total <= 0) return [];
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([category, seconds]) => ({
        category,
        seconds,
        percent: Math.max(2, Math.round((seconds / total) * 100)),
      }));
  }, [activeStats]);

  // Unified footprint items (apps + websites), 10 per page
  const footprintRows = useMemo(() => {
    if (!activeStats) return [] as Array<{ id: string; kind: 'app' | 'web'; name: string; sub: string; seconds: number; keys?: number; color: string }>;
    const appRows = activeStats.apps.map(a => ({
      id: `app-${a.name}`,
      kind: 'app' as const,
      name: a.name,
      sub: a.category,
      seconds: a.seconds,
      keys: a.keystrokes,
      color: CATEGORY_COLORS[a.category],
    }));
    const webRows = activeStats.websites.map(w => ({
      id: `web-${w.host}`,
      kind: 'web' as const,
      name: w.host,
      sub: w.title && w.title !== w.host ? w.title : '公开网页',
      seconds: w.seconds,
      color: '#34d399',
    }));
    return [...appRows, ...webRows].sort((a, b) => b.seconds - a.seconds);
  }, [activeStats]);

  const footprintPager = usePagination(footprintRows, DEFAULT_PAGE_SIZE, currentDay);
  const feedPager = usePagination(feedCards, DEFAULT_PAGE_SIZE);
  const archivePager = usePagination(reports, DEFAULT_PAGE_SIZE);

  const topTwoApps = (activeStats?.apps ?? []).filter(a => a.seconds > 0)
    .sort((a,b) => b.seconds - a.seconds).slice(0, 2).map(a => a.name).join(' · ');

  return (
    <section className="editorial-canvas daily-editorial-page" aria-label="今日简报">
      {/* Editorial Date Masthead + Whisper-quiet inline telemetry */}
      <header className="editorial-masthead">
        <div className="editorial-masthead-top">
          <h1 className="editorial-serif-title">{currentDay ? formatDayHeading(currentDay) : `${companionName} 的今日简报`}</h1>
          <div className="editorial-masthead-actions">
            {allDays.length > 1 && (
              <div className="date-stepper">
                <button
                  type="button"
                  className="icon-btn"
                  disabled={dayIdx < 0 || dayIdx >= allDays.length - 1}
                  title="前一天"
                  onClick={() => { if (dayIdx >= 0 && dayIdx + 1 < allDays.length) void selectDay(allDays[dayIdx + 1]!); }}
                >
                  <Icon name="chevron-left" size={14} />
                </button>
                <span className="date-stepper-label">{formatShortDay(currentDay)}</span>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={dayIdx <= 0}
                  title="后一天"
                  onClick={() => { if (dayIdx > 0) void selectDay(allDays[dayIdx - 1]!); }}
                >
                  <Icon name="chevron-right" size={14} />
                </button>
              </div>
            )}
            <button
              type="button"
              className="secondary-btn small"
              disabled={generating}
              onClick={() => { void generateNow(snapshot?.today.day); }}
            >
              {generating ? '撰写中…' : '刷新报告'}
            </button>
            <button
              type="button"
              className={showSettings ? 'icon-btn active' : 'icon-btn'}
              title="记录设置"
              aria-label="记录设置"
              onClick={() => setShowSettings(v => !v)}
            >
              <Icon name="sliders" size={15} />
            </button>
          </div>
        </div>

        {/* Single quiet metadata line instead of 4-card KPI grid */}
        <div className="editorial-telemetry">
          {activeStats ? (
            <>
              <span>活跃 <strong>{formatDuration(activeStats.activeSeconds)}</strong></span>
              {displayedKeystrokes > 0 && <>
                <span className="sep">·</span>
                <span>敲击 <strong>{displayedKeystrokes.toLocaleString()}</strong> 次</span>
              </>}
              {topTwoApps && (
                <>
                  <span className="sep">·</span>
                  <span>常用 <strong>{topTwoApps}</strong></span>
                </>
              )}
              <span className="sep">·</span>
              <span>
                {snapshot?.config.enabled
                  ? `${snapshot.config.reportTime} 自动归档`
                  : '自动记录已暂停'}
              </span>
            </>
          ) : (
            <span>正在读取记录…</span>
          )}
        </div>
      </header>

      {/* Collapsible Recording Settings */}
      {showSettings && snapshot && (
        <div className="quiet-form-sheet daily-settings-panel">
          <div className="daily-settings-grid">
            <label className="daily-setting-toggle">
              <input
                type="checkbox"
                checked={snapshot.config.enabled}
                disabled={savingConfig}
                onChange={e => { void updateConfig({ enabled: e.target.checked }); }}
              />
              <span>
                <strong>自动记录与日报</strong>
                <small>空闲 90 秒后暂停。模型可在日报和相关对话中使用活动摘要。</small>
              </span>
            </label>
            <label className="daily-setting-time">
              <span>每日生成时间</span>
              <input
                type="time"
                value={snapshot.config.reportTime}
                disabled={savingConfig}
                onChange={e => { void updateConfig({ reportTime: e.target.value }); }}
              />
            </label>
          </div>
          <div className="daily-settings-checks">
            <label>
              <input type="checkbox" checked={snapshot.config.trackApps} disabled={savingConfig || !snapshot.config.enabled} onChange={e => { void updateConfig({ trackApps: e.target.checked }); }} />
              <span>前台应用时长</span>
            </label>
            <label>
              <input type="checkbox" checked={snapshot.config.trackTyping} disabled={savingConfig || !snapshot.config.enabled} onChange={e => { void updateConfig({ trackTyping: e.target.checked }); }} />
              <span>打字次数（无原文）</span>
            </label>
            <label>
              <input type="checkbox" checked={snapshot.config.trackWebsites} disabled={savingConfig || !snapshot.config.enabled} onChange={e => { void updateConfig({ trackWebsites: e.target.checked }); }} />
              <span>网站与标题</span>
            </label>
            <label title="从多天的应用和网站时长中了解你的习惯。关闭后暂停引用，日报照常保留。">
              <input type="checkbox" checked={snapshot.config.learnFromActivity} disabled={savingConfig || !snapshot.config.enabled || (!snapshot.config.trackApps && !snapshot.config.trackWebsites)} onChange={e => { void updateConfig({ learnFromActivity: e.target.checked }); }} />
              <span>从日报了解我</span>
            </label>
            <label title="需辅助功能权限。本机读取前台控件，按天记下任务和结果标签。相关对话可将标签交给所选模型。关闭后停止读取和引用。">
              <input type="checkbox" checked={snapshot.config.taskAwareness} disabled={savingConfig || !snapshot.config.enabled || !snapshot.config.trackApps || !snapshot.config.learnFromActivity} onChange={e => { void updateConfig({ taskAwareness: e.target.checked }); }} />
              <span>实时感知（本机读控件）</span>
            </label>
          </div>
          <div className="daily-settings-foot">
            <button type="button" className="ghost-link" title={snapshot.reportsDir} onClick={() => { void window.lobuddy?.dailyReportOpenFolder?.().catch(() => undefined); }}>
              <Icon name="folder" size={14} /> 在访达中打开日报
            </button>
          </div>
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice-banner" role="status">{notice}</p>}

      {/* Whisper-quiet Pending Notice Bar (for unread notifications) */}
      {unreadNotifs.length > 0 && (
        <div className="whisper-notice">
          <div className="whisper-notice-main">
            <span className="status-dot tone-warning" aria-hidden="true" />
            <span>{unreadNotifs[0]!.text}{unreadNotifs.length > 1 ? `（另有 ${unreadNotifs.length - 1} 条待查看）` : ''}</span>
          </div>
          <div className="whisper-notice-actions">
            {onNavigateInbox && (
              <button type="button" className="ghost-link" onClick={onNavigateInbox}>查看全部</button>
            )}
            <button type="button" className="quiet-link" onClick={() => { void markNoticeRead(unreadNotifs[0]!.id); }}>知道了</button>
          </div>
        </div>
      )}

      {/* Editorial Markdown Report */}
      <section className="editorial-paper" aria-label="每日报告正文">
        {doc ? (
          <>
            <div className="editorial-paper-bar">
              <span className="editorial-paper-badge">
                {doc.narrativeSource === 'ai' ? '模型整理' : '本地整理'}
              </span>
              <div className="editorial-paper-tools">
                <button type="button" className="quiet-link" onClick={() => setViewMode(m => (m === 'rendered' ? 'raw' : 'rendered'))}>
                  {viewMode === 'rendered' ? '源码' : '排版'}
                </button>
                <button type="button" className="quiet-link" onClick={() => { void copyMarkdown(); }}>
                  {copied ? '已复制' : '复制'}
                </button>
                <button type="button" className="quiet-link" onClick={() => { void window.lobuddy?.dailyReportOpenFolder?.(doc.entry.day).catch(() => undefined); }}>
                  打开文件
                </button>
              </div>
            </div>
            {viewMode === 'rendered' ? (
              <DailyMarkdownView key={doc.entry.day} markdown={doc.markdown} />
            ) : (
              <pre className="daily-md-raw"><code>{doc.markdown}</code></pre>
            )}
          </>
        ) : (
          <div className="editorial-empty-paper">
            <p className="editorial-empty-title">
              {snapshot?.config.enabled ? `今日日报将在 ${snapshot.config.reportTime} 自动生成` : '自动记录已暂停'}
            </p>
            <button type="button" className="primary small" disabled={generating} onClick={() => { void generateNow(snapshot?.today.day); }}>
              <Icon name="sparkles" size={14} />
              <span>{generating ? '撰写中…' : '生成今日日报'}</span>
            </button>
          </div>
        )}

        {/* Minimal 5px Segmented Time Ribbon */}
        {categoryTotals.length > 0 && (
          <div className="editorial-ribbon-block">
            <div className="editorial-ribbon-head">
              <span>时间去向</span>
              <span>共 {formatDuration(activeStats?.activeSeconds ?? 0)}</span>
            </div>
            <div className="editorial-ribbon-bar">
              {categoryTotals.map(item => (
                <div
                  key={item.category}
                  style={{ width: `${item.percent}%`, backgroundColor: CATEGORY_COLORS[item.category] }}
                  title={`${item.category} · ${formatDuration(item.seconds)} (${item.percent}%)`}
                />
              ))}
            </div>
            <div className="editorial-ribbon-legend">
              {categoryTotals.map(item => (
                <span key={item.category}>
                  <i style={{ backgroundColor: CATEGORY_COLORS[item.category] }} />
                  {item.category} {formatDuration(item.seconds)}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Quiet Bottom Tabs: Footprint | Watchlist | Archive (ALL paginated 10/page) */}
      <section className="hairline-section">
        <div className="editorial-subtabs">
          <div className="editorial-subtab-list" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={bottomTab === 'footprint'}
              className={bottomTab === 'footprint' ? 'quiet-tab active' : 'quiet-tab'}
              onClick={() => setBottomTab('footprint')}
            >
              今日足迹（{footprintRows.length}）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={bottomTab === 'watchlist'}
              className={bottomTab === 'watchlist' ? 'quiet-tab active' : 'quiet-tab'}
              onClick={() => setBottomTab('watchlist')}
            >
              关注速报（{feedCards.length}）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={bottomTab === 'archive'}
              className={bottomTab === 'archive' ? 'quiet-tab active' : 'quiet-tab'}
              onClick={() => setBottomTab('archive')}
            >
              历史日报（{reports.length}）
            </button>
          </div>

          {bottomTab === 'watchlist' && (
            <div className="editorial-subtab-tools">
              <label className="briefing-limit-inline" title="限制每天抓取并显示的关注速报条数">
                <span>每日上限</span>
                <select
                  aria-label="每日简报数量上限"
                  disabled={watchBusy}
                  value={[5, 10, 15, 20, 30, 50].includes(dailyBriefingLimit) ? dailyBriefingLimit : 'custom'}
                  onChange={e => {
                    if (e.target.value !== 'custom') void updateDailyBriefingLimit(Number(e.target.value));
                  }}
                >
                  {[5, 10, 15, 20, 30, 50].map(n => (
                    <option key={n} value={n}>{n} 条</option>
                  ))}
                  {![5, 10, 15, 20, 30, 50].includes(dailyBriefingLimit) && (
                    <option value="custom">{dailyBriefingLimit} 条</option>
                  )}
                </select>
              </label>
              <button type="button" className="quiet-link" disabled={watchBusy} onClick={() => { void refreshWatchlist(); }}>
                {watchBusy ? '刷新中…' : '刷新动态'}
              </button>
              <button type="button" className="quiet-link" onClick={() => setShowWatchForm(v => !v)}>
                {showWatchForm ? '收起' : '+ 添加关注'}
              </button>
            </div>
          )}
        </div>

        {bottomTab === 'footprint' && (
          footprintRows.length > 0 ? (
            <>
              <div className="hairline-list">
                {footprintPager.pageItems.map(row => (
                  <div key={row.id} className="footprint-row">
                    <span className="footprint-dot" style={{ backgroundColor: row.color }} />
                    <span className="footprint-name">{row.name}</span>
                    <span className="footprint-sub">{row.sub}</span>
                    <span className="footprint-meta">
                      {formatDuration(row.seconds)}
                      {row.keys && row.keys > 0 ? ` · ${row.keys.toLocaleString()} 键` : ''}
                    </span>
                  </div>
                ))}
              </div>
              <PaginationBar
                page={footprintPager.page}
                totalPages={footprintPager.totalPages}
                total={footprintPager.total}
                pageSize={footprintPager.pageSize}
                onChange={footprintPager.setPage}
              />
            </>
          ) : (
            <p className="quiet-inline">正在后台静默记录，使用其他软件或浏览器后会在这里呈现。</p>
          )
        )}

        {bottomTab === 'watchlist' && (
          <div className="watchlist-drawer-body">
            {showWatchForm && (
              <form
                className="quiet-form-sheet"
                onSubmit={e => {
                  e.preventDefault();
                  void createWatch();
                }}
              >
                <div className="fields">
                  <label>
                    <span>关注主题</span>
                    <input required value={watchTitle} onChange={e => setWatchTitle(e.target.value)} placeholder="例如：OpenAI 动态 / GitHub 发布" />
                  </label>
                  <label>
                    <span>信息源类型</span>
                    <select value={watchKind} onChange={e => setWatchKind(e.target.value as WatchSourceKind)}>
                      <option value="rss_atom">RSS / Atom</option>
                      <option value="web_search">公开检索</option>
                      <option value="github_releases">GitHub 发布</option>
                    </select>
                  </label>
                  <label className="field-wide">
                    <span>订阅链接 / 关键词 / 仓库名</span>
                    <input required value={watchTarget} onChange={e => setWatchTarget(e.target.value)} placeholder="https://... 或 owner/repo" />
                  </label>
                </div>
                <div className="actions">
                  <button type="submit" className="primary small" disabled={watchBusy}>添加并抓取</button>
                  <button type="button" className="secondary-btn small" onClick={() => setShowWatchForm(false)}>取消</button>
                </div>
              </form>
            )}

            {watchItems.length > 0 && (
              <div className="watch-pills-strip">
                {watchItems.map(w => (
                  <span key={w.id} className="watch-pill">
                    <span>{w.title}</span>
                    <button
                      type="button"
                      aria-label={`移除 ${w.title}`}
                      onClick={() => {
                        void request('watchlist.delete', { watch_id: w.id }).then(() => loadAux()).catch(e => setError(errorText(e)));
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            {feedCards.length > 0 ? (
              <>
                <div className="hairline-list">
                  {feedPager.pageItems.map(card => (
                    <article key={card.id} className="feed-hairline-row">
                      <div className="feed-hairline-main">
                        <button
                          type="button"
                          className="feed-title-link"
                          onClick={() => {
                            if (card.url) void window.lobuddy?.openExternal(card.url).catch(() => undefined);
                          }}
                        >
                          {card.title}
                        </button>
                        <span className="footprint-sub">
                          {card.watch_title || card.source_label || '关注速报'}
                          {card.summary ? ` · ${card.summary}` : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="quiet-link"
                        disabled={watchBusy}
                        onClick={() => { void archiveFeedCard(card); }}
                      >
                        {card.status === 'saved' ? '已存知识库' : '存知识库'}
                      </button>
                    </article>
                  ))}
                </div>
                <PaginationBar
                  page={feedPager.page}
                  totalPages={feedPager.totalPages}
                  total={feedPager.total}
                  pageSize={feedPager.pageSize}
                  onChange={feedPager.setPage}
                />
              </>
            ) : (
              <p className="quiet-inline">暂无关注速报动态，点右上角「+ 添加关注」订阅你关心的博客、项目或关键词。</p>
            )}
          </div>
        )}

        {bottomTab === 'archive' && (
          reports.length > 0 ? (
            <>
              <div className="hairline-list">
                {archivePager.pageItems.map(entry => (
                  <button
                    key={entry.day}
                    type="button"
                    className={`footprint-row clickable${entry.day === currentDay ? ' active' : ''}`}
                    onClick={() => { void selectDay(entry.day); }}
                  >
                    <span className="footprint-name">{formatDayHeading(entry.day)}</span>
                    <span className="footprint-sub">{entry.headline}</span>
                    <span className="footprint-meta">{entry.activeMinutes} 分 · {entry.totalKeystrokes.toLocaleString()} 键</span>
                  </button>
                ))}
              </div>
              <PaginationBar
                page={archivePager.page}
                totalPages={archivePager.totalPages}
                total={archivePager.total}
                pageSize={archivePager.pageSize}
                onChange={archivePager.setPage}
              />
            </>
          ) : (
            <p className="quiet-inline">还没有历史日报归档。</p>
          )
        )}
      </section>
    </section>
  );
}
