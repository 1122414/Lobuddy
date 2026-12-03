import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CompanionPreferences } from '../../../shared/desktop-protocol';
import type {
  DailyActivityCategory,
  DailyJournalConfig,
  DailyJournalDayStats,
  DailyJournalSnapshot,
  DailyReportDocument,
  DailyReportEntry,
} from '../../../shared/desktop-api';
import { CompanionAvatar } from './CompanionAvatar';
import { Icon } from './Icon';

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
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分`;
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDayLabel(day: string): string {
  const parts = day.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return day;
  const date = new Date(parts[0]!, parts[1]! - 1, parts[2]!);
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const md = `${parts[1]}月${parts[2]}日`;
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()] ?? '';
  return day === todayStr ? `今天 · ${md}` : `${md} ${weekday}`;
}

function peakHourLabel(hourlySeconds: number[], hourlyKeystrokes: number[]): string {
  let bestIdx = -1;
  let bestScore = 0;
  for (let h = 0; h < 24; h++) {
    const score = (hourlySeconds[h] ?? 0) + (hourlyKeystrokes[h] ?? 0) * 0.4;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = h;
    }
  }
  if (bestIdx < 0) return '等待记录';
  const next = (bestIdx + 1) % 24;
  return `${String(bestIdx).padStart(2, '0')}:00–${String(next).padStart(2, '0')}:00`;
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

/**
 * Zero-dependency editorial GFM Markdown renderer tailored for personal butler daily reports.
 * Supports headings, callout blockquotes, GFM tables, checklists, bullet lists, dividers,
 * sub-footers, inline bold/italic/code, and safe external links.
 */
function DailyMarkdownView({ markdown }: { markdown: string }) {
  const blocks = useMemo(() => {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const out: ReactNode[] = [];
    let i = 0;
    let key = 0;

    while (i < lines.length) {
      const raw = lines[i] ?? '';
      const trimmed = raw.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      if (/^---+$/.test(trimmed)) {
        out.push(<hr key={key++} className="daily-md-hr" />);
        i++;
        continue;
      }

      const subMatch = trimmed.match(/^<sub>([\s\S]+?)<\/sub>$/i);
      if (subMatch) {
        out.push(<p key={key++} className="daily-md-footer-note">{renderInlineMarkdown(subMatch[1]!)}</p>);
        i++;
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1]!.length;
        const content = renderInlineMarkdown(headingMatch[2]!);
        if (level === 1) {
          out.push(<h1 key={key++} className="daily-md-h1">{content}</h1>);
        } else if (level === 2) {
          out.push(<h2 key={key++} className="daily-md-h2">{content}</h2>);
        } else {
          out.push(<h3 key={key++} className="daily-md-h3">{content}</h3>);
        }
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
            {quoteLines.map((ql, idx) => (
              <p key={idx}>{renderInlineMarkdown(ql)}</p>
            ))}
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
              <thead>
                <tr>
                  {headers.map((head, hIdx) => (
                    <th key={hIdx}>{renderInlineMarkdown(head)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {headers.map((_, cIdx) => (
                      <td key={cIdx}>{renderInlineMarkdown(row[cIdx] ?? '')}</td>
                    ))}
                  </tr>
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
                <span className="daily-md-checkbox" aria-hidden="true">
                  {item.checked ? <Icon name="check" size={12} /> : null}
                </span>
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
            {items.map((item, idx) => (
              <li key={idx}>{renderInlineMarkdown(item)}</li>
            ))}
          </ul>,
        );
        continue;
      }

      // Paragraph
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
        ) {
          break;
        }
        paraLines.push(lineTrim);
        i++;
      }
      if (paraLines.length > 0) {
        out.push(<p key={key++} className="daily-md-p">{renderInlineMarkdown(paraLines.join(' '))}</p>);
      }
    }

    return out;
  }, [markdown]);

  return <article className="daily-md-article">{blocks}</article>;
}

export function DailyReportPanel({
  companionName,
  companionPreferences,
}: {
  companionName: string;
  companionPreferences: CompanionPreferences;
}) {
  const [snapshot, setSnapshot] = useState<DailyJournalSnapshot | null>(null);
  const [reports, setReports] = useState<DailyReportEntry[]>([]);
  const [selectedDay, setSelectedDay] = useState<string>('');
  const [doc, setDoc] = useState<DailyReportDocument | null>(null);
  const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');
  const [showSettings, setShowSettings] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadListAndStatus = async (preferDay?: string) => {
    const api = window.lobuddy;
    if (!api?.dailyJournalStatus || !api?.dailyReportList) return;
    const [status, list] = await Promise.all([
      api.dailyJournalStatus(),
      api.dailyReportList(),
    ]);
    setSnapshot(status);
    setReports(list);
    const targetDay = preferDay || selectedDay || list[0]?.day || status.today.day;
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
    void loadListAndStatus().catch(err => {
      if (alive) setError(err instanceof Error ? err.message : '加载每日报告失败');
    });

    const stopReady = window.lobuddy?.onDailyReportReady?.(entry => {
      if (!alive) return;
      setNotice(`已生成 ${entry.day} 个人管家日报：${entry.headline}`);
      void loadListAndStatus(entry.day).catch(() => undefined);
    });

    const timer = setInterval(() => {
      void window.lobuddy?.dailyJournalStatus?.()
        .then(status => { if (alive && status) setSnapshot(status); })
        .catch(() => undefined);
    }, 10_000);

    return () => {
      alive = false;
      clearInterval(timer);
      stopReady?.();
    };
  }, []);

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
      setNotice(`已生成并保存 ${generated.entry.day} 的 Markdown 日报（${generated.narrativeSource === 'ai' ? 'AI 管家深度总结' : '本地智能整理'}）。`);
      const [status, list] = await Promise.all([
        window.lobuddy.dailyJournalStatus(),
        window.lobuddy.dailyReportList(),
      ]);
      setSnapshot(status);
      setReports(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成每日报告失败');
    } finally {
      setGenerating(false);
    }
  };

  const updateConfig = async (patch: Partial<DailyJournalConfig>) => {
    if (!window.lobuddy?.dailyJournalConfigure) return;
    setSavingConfig(true);
    setError('');
    try {
      const updated = await window.lobuddy.dailyJournalConfigure(patch);
      setSnapshot(prev => (prev ? { ...prev, config: updated } : prev));
      setNotice(`个人管家记录设置已保存（每日 ${updated.reportTime} 自动生成日报）。`);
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
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('无法写入剪贴板，请切换到源码视图手动复制。');
    }
  };

  const activeStats: DailyJournalDayStats | null = doc?.stats ?? snapshot?.today ?? null;
  const isViewingToday = Boolean(snapshot && (!selectedDay || selectedDay === snapshot.today.day));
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

  const maxHourlyScore = useMemo(() => {
    if (!activeStats) return 1;
    let max = 1;
    for (let h = 0; h < 24; h++) {
      const score = (activeStats.hourlySeconds[h] ?? 0) + (activeStats.hourlyKeystrokes[h] ?? 0) * 0.25;
      if (score > max) max = score;
    }
    return max;
  }, [activeStats]);

  const topApps = (activeStats?.apps ?? []).slice(0, 6);
  const topAppSeconds = Math.max(1, topApps[0]?.seconds ?? 1);
  const topSites = (activeStats?.websites ?? []).slice(0, 6);
  const topSiteSeconds = Math.max(1, topSites[0]?.seconds ?? 1);

  return (
    <section className="management-panel page page-wide daily-report-page" aria-label="个人管家每日报告">
      {/* Editorial Hero Header */}
      <header className="card daily-hero-card">
        <div className="daily-hero-main">
          <div className="daily-hero-identity">
            <CompanionAvatar preferences={companionPreferences} name={companionName} size="md" />
            <div>
              <div className="daily-hero-eyebrow-row">
                <span className={`daily-live-pill ${snapshot?.config.enabled ? 'is-live' : 'is-paused'}`}>
                  <span className="daily-live-dot" aria-hidden="true" />
                  {snapshot?.config.enabled
                    ? `自动记录中 · 每晚 ${snapshot.config.reportTime} 生成日报`
                    : '自动记录已暂停'}
                </span>
                {snapshot?.currentApp && snapshot.config.enabled && (
                  <span className="daily-context-pill">
                    <Icon name="monitor" size={12} />
                    当前：{snapshot.currentApp}
                    {snapshot.currentWebsite ? ` · ${snapshot.currentWebsite}` : ''}
                  </span>
                )}
              </div>
              <h2 className="daily-hero-title">
                {doc ? doc.entry.title : `${companionName} 的个人管家日报`}
              </h2>
              <p className="daily-hero-subtitle">
                {doc
                  ? doc.entry.headline
                  : `后台静默记录每日应用时长、打字节奏与浏览网页（敏感域名自动脱敏），每天 ${snapshot?.config.reportTime ?? '20:00'} 为你生成精美 Markdown 总结。`}
              </p>
            </div>
          </div>

          <div className="daily-hero-actions">
            <button
              type="button"
              className="primary"
              disabled={generating}
              onClick={() => { void generateNow(snapshot?.today.day); }}
            >
              <Icon name="sparkles" size={15} />
              <span>{generating ? '管家撰写中…' : (doc && isViewingToday ? '刷新今日报告' : '立即生成今日报告')}</span>
            </button>
            <button
              type="button"
              className={showSettings ? 'ghost active' : 'ghost'}
              onClick={() => setShowSettings(v => !v)}
            >
              <Icon name="sliders" size={15} />
              <span>记录设置</span>
            </button>
          </div>
        </div>

        {/* Collapsible Settings Drawer */}
        {showSettings && snapshot && (
          <div className="daily-settings-panel">
            <div className="daily-settings-grid">
              <label className="daily-setting-toggle">
                <input
                  type="checkbox"
                  checked={snapshot.config.enabled}
                  disabled={savingConfig}
                  onChange={e => { void updateConfig({ enabled: e.target.checked }); }}
                />
                <span>
                  <strong>启用全天自动记录与定时生成</strong>
                  <small>空闲超 90 秒自动暂停计时，保护隐私仅存于本地</small>
                </span>
              </label>

              <label className="daily-setting-time">
                <span>每日自动生成时间</span>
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
                <input
                  type="checkbox"
                  checked={snapshot.config.trackApps}
                  disabled={savingConfig || !snapshot.config.enabled}
                  onChange={e => { void updateConfig({ trackApps: e.target.checked }); }}
                />
                <span>前台应用与时长</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={snapshot.config.trackTyping}
                  disabled={savingConfig || !snapshot.config.enabled}
                  onChange={e => { void updateConfig({ trackTyping: e.target.checked }); }}
                />
                <span>打字按键数与峰值手速（不记录明文密码）</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={snapshot.config.trackWebsites}
                  disabled={savingConfig || !snapshot.config.enabled}
                  onChange={e => { void updateConfig({ trackWebsites: e.target.checked }); }}
                />
                <span>浏览器网页域名与标题（银行/登录页自动脱敏）</span>
              </label>
            </div>

            <div className="daily-settings-foot">
              <span className="quiet">Markdown 报告目录：<code>{snapshot.reportsDir}</code></span>
              <button
                type="button"
                className="ghost small"
                onClick={() => { void window.lobuddy?.dailyReportOpenFolder?.().catch(() => undefined); }}
              >
                在访达中打开目录
              </button>
            </div>
            {snapshot.browserAutomationNote && (
              <p className="daily-settings-hint">{snapshot.browserAutomationNote}</p>
            )}
          </div>
        )}
      </header>

      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice-banner" role="status">{notice}</p>}

      {/* Date Switcher Bar */}
      <div className="daily-date-strip" role="tablist" aria-label="日报历史日期">
        {snapshot && !reports.some(r => r.day === snapshot.today.day) && (
          <button
            type="button"
            role="tab"
            aria-selected={selectedDay === snapshot.today.day}
            className={selectedDay === snapshot.today.day ? 'daily-date-pill active' : 'daily-date-pill'}
            onClick={() => { void selectDay(snapshot.today.day); }}
          >
            <span>{formatDayLabel(snapshot.today.day)}</span>
            <small>实时统计中</small>
          </button>
        )}
        {reports.map(entry => (
          <button
            key={entry.day}
            type="button"
            role="tab"
            aria-selected={selectedDay === entry.day}
            className={selectedDay === entry.day ? 'daily-date-pill active' : 'daily-date-pill'}
            onClick={() => { void selectDay(entry.day); }}
          >
            <span>{formatDayLabel(entry.day)}</span>
            <small>{entry.activeMinutes} 分 · {entry.totalKeystrokes.toLocaleString()} 键</small>
          </button>
        ))}
      </div>

      {/* KPI Metrics Dashboard */}
      {activeStats && (
        <div className="daily-kpi-grid">
          <div className="daily-kpi-card">
            <span className="daily-kpi-label"><Icon name="clock" size={14} /> 桌面活跃时长</span>
            <strong className="daily-kpi-value">{formatDuration(activeStats.activeSeconds)}</strong>
            <small>已识别 {activeStats.apps.length} 个应用</small>
          </div>
          <div className="daily-kpi-card">
            <span className="daily-kpi-label"><Icon name="progress" size={14} /> 今日敲击按键</span>
            <strong className="daily-kpi-value">{activeStats.totalKeystrokes.toLocaleString()}</strong>
            <small>{activeStats.peakKpm > 0 ? `峰值手速 ${activeStats.peakKpm} 次/分` : '随时开始记录节奏'}</small>
          </div>
          <div className="daily-kpi-card">
            <span className="daily-kpi-label"><Icon name="focus" size={14} /> 管家协作与专注</span>
            <strong className="daily-kpi-value">
              {doc ? `${doc.focusMinutes} 分钟` : `${activeStats.websites.length} 个站点`}
            </strong>
            <small>
              {doc
                ? `对话 ${doc.chatSessions} 段 · 完成托付 ${doc.completedDelegations} 项`
                : '生成日报时自动汇总对话与专注'}
            </small>
          </div>
          <div className="daily-kpi-card">
            <span className="daily-kpi-label"><Icon name="moon" size={14} /> 最高产黄金时段</span>
            <strong className="daily-kpi-value">
              {peakHourLabel(activeStats.hourlySeconds, activeStats.hourlyKeystrokes)}
            </strong>
            <small>
              {doc ? `生成于 ${formatShortTime(doc.entry.generatedAt)}` : `自动汇报 ${snapshot?.config.reportTime ?? '20:00'}`}
            </small>
          </div>
        </div>
      )}

      {/* Visual Infographics: 24-Hour Rhythm + Category Bar + Top Apps/Websites */}
      {activeStats && (
        <div className="daily-visuals-grid">
          <section className="card daily-rhythm-card" aria-label="24小时活跃节律">
            <div className="daily-card-head">
              <h3>24 小时专注与输入节律</h3>
              <span className="quiet">每根柱子代表该小时的桌面活跃度</span>
            </div>

            <div className="daily-hourly-chart" role="img" aria-label="24小时活跃分布柱状图">
              {Array.from({ length: 24 }, (_, hour) => {
                const sec = activeStats.hourlySeconds[hour] ?? 0;
                const keys = activeStats.hourlyKeystrokes[hour] ?? 0;
                const score = sec + keys * 0.25;
                const pct = score > 0 ? Math.max(8, Math.round((score / maxHourlyScore) * 100)) : 3;
                const mins = Math.round(sec / 60);
                return (
                  <div
                    key={hour}
                    className={`daily-hour-col ${score > 0 ? 'has-activity' : ''}`}
                    title={`${String(hour).padStart(2, '0')}:00–${String((hour + 1) % 24).padStart(2, '0')}:00 · 活跃 ${mins} 分钟 · 敲击 ${keys.toLocaleString()} 次`}
                  >
                    <div className="daily-hour-track">
                      <div className="daily-hour-bar" style={{ height: `${pct}%` }} />
                    </div>
                    <span className="daily-hour-label">
                      {hour % 3 === 0 ? `${String(hour).padStart(2, '0')}` : ''}
                    </span>
                  </div>
                );
              })}
            </div>

            {categoryTotals.length > 0 && (
              <div className="daily-category-wrap">
                <div className="daily-category-bar">
                  {categoryTotals.map(item => (
                    <div
                      key={item.category}
                      className="daily-category-seg"
                      style={{
                        width: `${item.percent}%`,
                        backgroundColor: CATEGORY_COLORS[item.category],
                      }}
                      title={`${item.category}：${formatDuration(item.seconds)} (${item.percent}%)`}
                    />
                  ))}
                </div>
                <div className="daily-category-legend">
                  {categoryTotals.map(item => (
                    <span key={item.category} className="daily-legend-item">
                      <i style={{ backgroundColor: CATEGORY_COLORS[item.category] }} />
                      {item.category} <strong>{item.percent}%</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          <div className="daily-rankings-grid">
            <section className="card daily-rank-card">
              <div className="daily-card-head">
                <h3>高频应用分布</h3>
                <span className="quiet">时长 + 按键归属</span>
              </div>
              {topApps.length === 0 ? (
                <p className="quiet">正在后台静默采集中，切换常用软件后会自动展示。</p>
              ) : (
                <div className="daily-rank-list">
                  {topApps.map(app => {
                    const pct = Math.max(6, Math.round((app.seconds / topAppSeconds) * 100));
                    return (
                      <div key={app.name} className="daily-rank-item">
                        <div className="daily-rank-row">
                          <span className="daily-rank-name">
                            <strong>{app.name}</strong>
                            <em
                              className="daily-cat-tag"
                              style={{ borderColor: CATEGORY_COLORS[app.category], color: CATEGORY_COLORS[app.category] }}
                            >
                              {app.category}
                            </em>
                          </span>
                          <span className="daily-rank-meta">
                            {formatDuration(app.seconds)}
                            {app.keystrokes > 0 ? ` · ${app.keystrokes.toLocaleString()} 键` : ''}
                          </span>
                        </div>
                        <div className="daily-rank-bar-bg">
                          <div
                            className="daily-rank-bar-fill"
                            style={{ width: `${pct}%`, backgroundColor: CATEGORY_COLORS[app.category] }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="card daily-rank-card">
              <div className="daily-card-head">
                <h3>浏览网页轨迹</h3>
                <span className="quiet">自动脱敏隐私域名</span>
              </div>
              {topSites.length === 0 ? (
                <p className="quiet">
                  {snapshot?.browserAutomationNote || '今日暂未记录到公开网页浏览（打开 Safari / Chrome / Arc / Edge / Brave 后自动统计）。'}
                </p>
              ) : (
                <div className="daily-rank-list">
                  {topSites.map(site => {
                    const pct = Math.max(6, Math.round((site.seconds / topSiteSeconds) * 100));
                    return (
                      <div key={site.host} className="daily-rank-item">
                        <div className="daily-rank-row">
                          <span className="daily-rank-name">
                            <strong>{site.host}</strong>
                            {site.title && site.title !== site.host && (
                              <span className="daily-site-title">{site.title}</span>
                            )}
                          </span>
                          <span className="daily-rank-meta">{formatDuration(site.seconds)}</span>
                        </div>
                        <div className="daily-rank-bar-bg">
                          <div
                            className="daily-rank-bar-fill"
                            style={{ width: `${pct}%`, backgroundColor: '#34d399' }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Gorgeous Rendered Markdown Paper */}
      <section className="card daily-paper-card" aria-label="Markdown 日报正文">
        <div className="daily-paper-toolbar">
          <div className="daily-paper-meta">
            <Icon name="journal" size={16} />
            <strong>{doc ? `${doc.entry.day}.md` : `${selectedDay || snapshot?.today.day || '今日'}.md`}</strong>
            {doc && (
              <span className="daily-source-badge">
                {doc.narrativeSource === 'ai' ? 'AI 管家深度撰写' : '本地智能排版'}
              </span>
            )}
          </div>
          <div className="daily-paper-actions">
            {doc && (
              <>
                <div className="segmented-tabs" role="group" aria-label="报告查看模式">
                  <button
                    type="button"
                    className={viewMode === 'rendered' ? 'pill-btn active' : 'pill-btn'}
                    onClick={() => setViewMode('rendered')}
                  >
                    精美排版
                  </button>
                  <button
                    type="button"
                    className={viewMode === 'raw' ? 'pill-btn active' : 'pill-btn'}
                    onClick={() => setViewMode('raw')}
                  >
                    Markdown 源码
                  </button>
                </div>
                <button type="button" className="ghost small" onClick={() => { void copyMarkdown(); }}>
                  {copied ? '已复制 .md' : '复制 Markdown'}
                </button>
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => { void window.lobuddy?.dailyReportOpenFolder?.(doc.entry.day).catch(() => undefined); }}
                >
                  打开本地文件
                </button>
              </>
            )}
          </div>
        </div>

        {doc ? (
          viewMode === 'rendered' ? (
            <DailyMarkdownView markdown={doc.markdown} />
          ) : (
            <pre className="daily-md-raw"><code>{doc.markdown}</code></pre>
          )
        ) : (
          <div className="daily-empty-paper">
            <Icon name="journal" size={32} />
            <h3>今日日报还没到 {snapshot?.config.reportTime ?? '20:00'} 生成时间</h3>
            <p>
              {companionName} 正在后台默默替你统计应用、打字和网页轨迹。你可以等到今晚 {snapshot?.config.reportTime ?? '20:00'} 自动推送，也可以现在先预览生成一份！
            </p>
            <button
              type="button"
              className="primary"
              disabled={generating}
              onClick={() => { void generateNow(snapshot?.today.day); }}
            >
              <Icon name="sparkles" size={15} />
              <span>{generating ? '正在生成中…' : '立即生成一份今日报告'}</span>
            </button>
          </div>
        )}
      </section>
    </section>
  );
}
