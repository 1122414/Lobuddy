import { markDailyReportSeen } from '../reportBookmark';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  BriefingCard,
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
import type { BriefingPreferences } from '@lobuddy/contracts';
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
        // The live headlines are already above the paper. Keep the archived
        // list with the original report details, including after a feed update.
        if (generated && detailsAt < 0 && trimmed === '## 兴趣动态 · 当日收录') detailsAt = out.length;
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
  onNavigateInbox?: () => void;
  initialDay?:string;
}) {
  const [snapshot, setSnapshot] = useState<DailyJournalSnapshot | null>(null);
  const [reports, setReports] = useState<DailyReportEntry[]>([]);
  const [selectedDay, setSelectedDay] = useState(initialDay ?? '');
  const currentDay = selectedDay || snapshot?.today.day || '';
  const [reportRevision, setReportRevision] = useState(0);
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
  const [feedPrefs, setFeedPrefs] = useState<BriefingPreferences>({ daily_limit: 15, sources: [] });
  const dailyBriefingLimit = feedPrefs.daily_limit;
  const [feedScope, setFeedScope] = useState<'day' | 'saved' | 'all'>('day');
  const [otherCards, setOtherCards] = useState<BriefingCard[]>([]);
  const [feedRevision, setFeedRevision] = useState(0);
  const watchlistSection = useRef<HTMLElement>(null);
  const [bottomTab, setBottomTab] = useState<'footprint' | 'watchlist' | 'archive'>('footprint');
  const [showWatchForm, setShowWatchForm] = useState(false);
  const [watchTitle, setWatchTitle] = useState('');
  const [watchKind, setWatchKind] = useState<WatchSourceKind>('rss_atom');
  const [watchTarget, setWatchTarget] = useState('');
  const [watchBusy, setWatchBusy] = useState(false);

  const reloadFeed = useCallback(() => setFeedRevision(revision => revision + 1), []);
  useEffect(() => {
    if (!currentDay) return;
    let alive = true;
    void Promise.all([
      request('notification.list', {}),
      request('watchlist.list', {}),
      request('briefing.preferences.get', {}),
      request('briefing.feed.list', { day: currentDay, status: 'all', limit: 100 }),
      feedScope === 'day' ? [] : request('briefing.feed.list', { status: feedScope, limit: 100 }),
    ]).then(([notices, watches, prefs, cards, other]) => {
      if (!alive) return;
      setNotifications(notices);
      setWatchItems(watches);
      setFeedPrefs(prefs);
      setFeedCards(cards);
      setOtherCards(other);
    }).catch(err => { if (alive) setError(errorText(err)); });
    return () => { alive = false; };
  }, [currentDay, feedRevision, feedScope]);

  const showInterests = () => {
    setBottomTab('watchlist');
    setFeedScope('day');
    setShowWatchForm(!watchItems.length);
    requestAnimationFrame(() => watchlistSection.current?.scrollIntoView({ block: 'start' }));
  };

  const feedback = async (card: BriefingCard, action: 'open' | 'save' | 'dismiss' | 'unread') => {
    setWatchBusy(true);
    try {
      if (action === 'open' && card.url) await window.lobuddy?.openExternal(card.url);
      await request('briefing.feed.feedback', { card_id: card.id, action });
      reloadFeed();
    } catch (err) { setError(errorText(err)); }
    finally { setWatchBusy(false); }
  };

  const updateDailyBriefingLimit = async (nextLimit: number) => {
    const safe = Math.max(1, Math.min(100, Math.round(nextLimit)));
    setWatchBusy(true);
    setError('');
    try {
      const saved = await request('briefing.preferences.configure', { daily_limit: safe });
      setFeedPrefs(saved);
      reloadFeed();
      setNotice(`每日简报上限已设为 ${saved.daily_limit} 条`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setWatchBusy(false);
    }
  };

  useEffect(() => {
    if (!currentDay) return;
    let alive = true;
    void window.lobuddy?.dailyReportRead(currentDay).then(loaded => {
      if (alive) setDoc(loaded);
    }).catch(err => { if (alive) setError(errorText(err)); });
    return () => { alive = false; };
  }, [currentDay, reportRevision]);

  useEffect(() => {
    let alive = true;
    const api = window.lobuddy;
    if (!api) return;
    const refresh = () => {
      void Promise.all([api.dailyJournalStatus(), api.dailyReportList()]).then(([status, list]) => {
        if (!alive) return;
        setSnapshot(status);
        setReports(list);
        setSelectedDay(day => day && list.some(item => item.day === day) ? day : '');
      }).catch(err => { if (alive) setError(errorText(err)); });
    };
    refresh();
    const stopReady = api.onDailyReportReady(() => {
      refresh();
      setReportRevision(revision => revision + 1);
    });
    const stopConfig = api.subscribe(event => {
      if (event.kind === 'config.changed') reloadFeed();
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
  }, [reloadFeed]);

  const allDays = useMemo(() => {
    const days = reports.map(r => r.day);
    if (snapshot?.today.day && !days.includes(snapshot.today.day)) {
      return [snapshot.today.day, ...days];
    }
    return days;
  }, [reports, snapshot]);

  const dayIdx = allDays.indexOf(currentDay);
  const selectDay = (day: string) => {
    setSelectedDay(day === snapshot?.today.day ? '' : day);
    setError('');
    setNotice('');
    setFeedCards([]);
    setFeedScope('day');
    setViewMode('rendered');
    setDoc(null);
    setReportRevision(revision => revision + 1);
  };

  const generateNow = async (day?: string) => {
    if (generating || !window.lobuddy?.dailyReportGenerate) return;
    setGenerating(true);
    setError('');
    setNotice('');
    try {
      const generated = await window.lobuddy.dailyReportGenerate(day);
      setSelectedDay('');
      setDoc(generated);
      setNotice(generated.narrativeSource === 'ai' ? '今日手账已整理，今天不会再次请求模型。' : '已用本地统计整理今日手账。');
      setReports(await window.lobuddy.dailyReportList());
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
      reloadFeed();
      const first = await request('watchlist.refresh', { watch_id: saved.id });
      reloadFeed();
      setNotice(first.errors.length ? '已保存关注，暂未取得新动态。' : '已添加关注，新增 ' + first.added + ' 条动态。');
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
      reloadFeed();
      setNotice('已检查 ' + res.refreshed + ' 项关注，新增 ' + res.added + ' 条动态。' +
        (res.errors.length ? res.errors.length + ' 项暂时无法访问。' : ''));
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
        title: [...card.title].slice(0, 120).join(''),
        summary: [...(card.summary || card.title)].slice(0, 1600).join(''),
        url: card.url || undefined,
        source_label: card.watch_title || card.source_label || undefined,
      });
      reloadFeed();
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
    : (doc?.stats ?? null);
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
  const feedPager = usePagination(feedScope === 'day' ? feedCards : otherCards, DEFAULT_PAGE_SIZE, currentDay + feedScope);
  const archivePager = usePagination(reports, DEFAULT_PAGE_SIZE);

  const topTwoApps = (activeStats?.apps ?? []).filter(a => a.seconds > 0)
    .sort((a,b) => b.seconds - a.seconds).slice(0, 2).map(a => a.name).join(' · ');

  return (
    <section className="editorial-canvas daily-editorial-page" aria-label="今日手账">
      {/* Editorial Date Masthead + Whisper-quiet inline telemetry */}
      <header className="editorial-masthead">
        <div className="editorial-masthead-top">
          <h1 className="editorial-serif-title">{currentDay ? formatDayHeading(currentDay) : `${companionName} 的今日手账`}</h1>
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
            {!isViewingToday && snapshot && <button type="button" className="secondary-btn small"
              onClick={() => selectDay(snapshot.today.day)}>回到今天</button>}
            {isViewingToday && doc?.narrativeSource === 'local' && (
              <button type="button" className="secondary-btn small" disabled={generating}
                onClick={() => void generateNow(currentDay)}>{generating ? '撰写中…' : '更新手账'}</button>
            )}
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
                <small>空闲 90 秒后暂停记录。每天最多请求一次模型，使用活动统计、脱敏的简报标题和来源。</small>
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

      <section className="journal-interests" aria-label="兴趣动态">
        <div>
          <h2>{isViewingToday ? '今日兴趣动态' : '当日兴趣动态'}</h2>
          <button type="button" className="quiet-link" onClick={showInterests}>
            {watchItems.length ? '管理关注' : '+ 添加关注'}<Icon name="chevron-right" size={14} />
          </button>
        </div>
        {feedCards.length ? feedCards.slice(0, 3).map(card => (
          <button key={card.id} type="button" className="journal-headline" disabled={watchBusy}
            onClick={() => card.url ? void feedback(card, 'open') : showInterests()}>
            <span>{card.title}</span><small>{card.source_label || card.watch_title}</small>
          </button>
        )) : <p>{watchItems.length ? '这一天还没有收录新动态。' : '订阅关键词、博客或 GitHub 项目，新动态会和电脑足迹一起写进手账。'}</p>}
      </section>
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
              {!snapshot ? '正在读取手账…' : !isViewingToday ? '这一天还没有日报' : snapshot.config.enabled ? `今日日报将在 ${snapshot.config.reportTime} 自动生成` : '自动记录已暂停'}
            </p>
            {isViewingToday && <button type="button" className="primary small" disabled={generating} onClick={() => { void generateNow(currentDay); }}>
              <Icon name="sparkles" size={14} />
              <span>{generating ? '撰写中…' : '生成今日日报'}</span>
            </button>}
            {isViewingToday && <small>每天最多调用一次模型。手动生成后，定时任务会沿用这份总结。</small>}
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
      <section className="hairline-section" ref={watchlistSection}>
        <div className="editorial-subtabs">
          <div className="editorial-subtab-list" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={bottomTab === 'footprint'}
              className={bottomTab === 'footprint' ? 'quiet-tab active' : 'quiet-tab'}
              onClick={() => setBottomTab('footprint')}
            >
              {isViewingToday ? '今日' : '当日'}足迹（{footprintRows.length}）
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
            <p className="quiet-inline">{!isViewingToday ? '这一天没有足迹记录。' : snapshot?.config.enabled
              ? '在其他应用或浏览器中活动后，足迹会显示在这里。' : '自动记录已暂停。'}</p>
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
                    <input required maxLength={80} value={watchTitle} onChange={e => setWatchTitle(e.target.value)} placeholder="例如：OpenAI 动态 / GitHub 发布" />
                  </label>
                  <label>
                    <span>信息源类型</span>
                    <select value={watchKind} onChange={e => setWatchKind(e.target.value as WatchSourceKind)}>
                      <option value="rss_atom">RSS / Atom</option>
                      <option value="web_search">公开检索</option>
                      <option value="github_releases">GitHub 发布</option>
                      <option value="media_lens_profile">媒体透镜</option>
                    </select>
                  </label>
                  <label className="field-wide">
                    <span>订阅链接 / 关键词 / 仓库名</span>
                    <input required maxLength={512} value={watchTarget} onChange={e => setWatchTarget(e.target.value)} placeholder="https://... 或 owner/repo" />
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
                        void request('watchlist.delete', { watch_id: w.id }).then(reloadFeed).catch(e => setError(errorText(e)));
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="feed-filters">
              {(['day', 'all', 'saved'] as const).map(mode => <button type="button" key={mode} aria-pressed={feedScope === mode}
                onClick={() => { if (mode !== feedScope) { setOtherCards([]); setFeedScope(mode); } }}>
                {{ day: '当日收录', all: '近期动态', saved: '已收藏' }[mode]}
              </button>)}
            </div>
            {feedPrefs.sources.length > 0 && (
              <details className="feed-preferences">
                <summary>来源偏好</summary>
                {feedPrefs.sources.map(source => (
                  <div key={source.key}>
                    <span>{source.label} · 收藏 {source.saves} · 减少推荐 {source.dismissals}
                      {(source.muted_until ?? 0) > Date.now() / 1000 && ' · 暂停推荐'}</span>
                    <button type="button" onClick={() => {
                      void request('briefing.preferences.reset', { key: source.key }).then(reloadFeed).catch(e => setError(errorText(e)));
                    }}>恢复默认</button>
                  </div>
                ))}
              </details>
            )}
            {feedPager.total > 0 ? (
              <>
                <div className="hairline-list">
                  {feedPager.pageItems.map(card => (
                    <article key={card.id} className="feed-hairline-row">
                      <div className="feed-hairline-main">
                        <button
                          type="button"
                          className="feed-title-link"
                          disabled={watchBusy || !card.url}
                          onClick={() => void feedback(card, 'open')}
                        >
                          {card.title}
                        </button>
                        <span className="footprint-sub">
                          {card.watch_title || card.source_label || '关注速报'}
                          {card.summary ? ` · ${card.summary}` : ''}
                        </span>
                      </div>
                      <div className="feed-actions">
                        <button type="button" className="quiet-link" disabled={watchBusy}
                          onClick={() => void feedback(card, card.status === 'saved' ? 'unread' : 'save')}>
                          {card.status === 'saved' ? '取消收藏' : '收藏'}
                        </button>
                        <button type="button" className="quiet-link" disabled={watchBusy}
                          onClick={() => void feedback(card, 'dismiss')}>减少推荐</button>
                        <button type="button" className="quiet-link" disabled={watchBusy}
                          onClick={() => void archiveFeedCard(card)}>存知识库</button>
                      </div>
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
              <p className="quiet-inline">{feedScope === 'saved' ? '还没有收藏。' : '暂无动态。可添加关注或刷新动态。'}</p>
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
