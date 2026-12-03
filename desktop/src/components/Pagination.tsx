import { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon';

export const DEFAULT_PAGE_SIZE = 10;

export function usePagination<T>(items: readonly T[], pageSize = DEFAULT_PAGE_SIZE, resetKey?: string | number) {
  const [page, setPage] = useState(1);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  const safePage = Math.min(Math.max(1, page), totalPages);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  return {
    page: safePage,
    setPage,
    total,
    totalPages,
    pageSize,
    pageItems,
  };
}

export function PaginationBar({
  page,
  totalPages,
  total,
  pageSize = DEFAULT_PAGE_SIZE,
  compact = false,
  onChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize?: number;
  compact?: boolean;
  onChange: (next: number) => void;
}) {
  if (total <= pageSize || totalPages <= 1) return null;

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  const pageNumbers = useMemo(() => {
    const nums: Array<number | 'ellipsis'> = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) nums.push(i);
      return nums;
    }
    nums.push(1);
    if (page > 3) nums.push('ellipsis');
    const from = Math.max(2, page - 1);
    const to = Math.min(totalPages - 1, page + 1);
    for (let i = from; i <= to; i++) nums.push(i);
    if (page < totalPages - 2) nums.push('ellipsis');
    nums.push(totalPages);
    return nums;
  }, [page, totalPages]);

  if (compact) {
    return (
      <div className="pager-bar is-compact" role="navigation" aria-label="分页导航">
        <button
          type="button"
          className="pager-btn"
          disabled={page <= 1}
          aria-label="上一页"
          onClick={() => onChange(page - 1)}
        >
          <Icon name="chevron-left" size={13} />
        </button>
        <span className="pager-compact-label">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          className="pager-btn"
          disabled={page >= totalPages}
          aria-label="下一页"
          onClick={() => onChange(page + 1)}
        >
          <Icon name="chevron-right" size={13} />
        </button>
      </div>
    );
  }

  return (
    <nav className="pager-bar" aria-label="分页导航">
      <span className="pager-meta">
        显示 {start}–{end} · 共 {total} 条
      </span>
      <div className="pager-controls">
        <button
          type="button"
          className="pager-btn"
          disabled={page <= 1}
          aria-label="上一页"
          onClick={() => onChange(page - 1)}
        >
          <Icon name="chevron-left" size={14} />
          <span>上一页</span>
        </button>
        <div className="pager-numbers">
          {pageNumbers.map((entry, idx) =>
            entry === 'ellipsis' ? (
              <span key={`e-${idx}`} className="pager-ellipsis">…</span>
            ) : (
              <button
                key={entry}
                type="button"
                className={entry === page ? 'pager-num active' : 'pager-num'}
                aria-current={entry === page ? 'page' : undefined}
                onClick={() => onChange(entry)}
              >
                {entry}
              </button>
            ),
          )}
        </div>
        <button
          type="button"
          className="pager-btn"
          disabled={page >= totalPages}
          aria-label="下一页"
          onClick={() => onChange(page + 1)}
        >
          <span>下一页</span>
          <Icon name="chevron-right" size={14} />
        </button>
      </div>
    </nav>
  );
}
