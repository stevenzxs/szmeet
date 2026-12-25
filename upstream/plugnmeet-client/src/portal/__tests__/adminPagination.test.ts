import { readFileSync } from 'node:fs';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import AdminPagination, { clampPage, getPaginationPages } from '../components/admin/AdminPagination';

const paginationSrc = readFileSync(
  new URL('../components/admin/AdminPagination.tsx', import.meta.url),
  'utf8',
);

const renderPagination = (props: { total: number; page: number; pageSize?: number }) =>
  renderToStaticMarkup(
    React.createElement(AdminPagination, { ...props, onPageChange: () => {} }),
  );

describe('getPaginationPages window contract', () => {
  it('returns null when total is within one page (no pagination bar)', () => {
    expect(getPaginationPages(0, 1)).toBeNull();
    expect(getPaginationPages(1, 1)).toBeNull();
    expect(getPaginationPages(9, 1)).toBeNull();
    expect(getPaginationPages(10, 1)).toBeNull();
    expect(getPaginationPages(10, 5)).toBeNull();
  });

  it('returns all pages when totalPages is below the window size', () => {
    expect(getPaginationPages(11, 1)).toEqual([1, 2]);
    expect(getPaginationPages(30, 2)).toEqual([1, 2, 3]);
  });

  it('centers a 5-page window around the current page', () => {
    // total=120, pageSize=10 -> 12 pages; page 6 must be reachable and centered.
    expect(getPaginationPages(120, 6, 10)).toEqual([4, 5, 6, 7, 8]);
    expect(getPaginationPages(120, 1, 10)).toEqual([1, 2, 3, 4, 5]);
    expect(getPaginationPages(120, 12, 10)).toEqual([8, 9, 10, 11, 12]);
    // clamps a past-end current page to the last window
    expect(getPaginationPages(120, 99, 10)).toEqual([8, 9, 10, 11, 12]);
  });

  it('keeps the 6th page inside the window for a 6-page total', () => {
    // 56 items / 10 per page = 6 pages; page 6 must exist in the window (regression: old code only rendered 1..5).
    expect(getPaginationPages(56, 6, 10)).toEqual([2, 3, 4, 5, 6]);
  });
});

describe('clampPage contract', () => {
  it('pulls an out-of-range page back to the last page with data', () => {
    // 筛选后只剩 9 条（1 页）时，停留在第 3 页会得到空切片——必须夹回第 1 页。
    expect(clampPage(3, 9, 10)).toBe(1);
    expect(clampPage(2, 9, 10)).toBe(1);
    expect(clampPage(1, 0, 10)).toBe(1);
  });

  it('keeps in-range pages untouched', () => {
    expect(clampPage(1, 30, 10)).toBe(1);
    expect(clampPage(3, 30, 10)).toBe(3);
    expect(clampPage(12, 120, 10)).toBe(12);
  });

  it('clamps pages beyond the last page', () => {
    expect(clampPage(99, 120, 10)).toBe(12);
    expect(clampPage(7, 56, 10)).toBe(6);
  });
});

describe('AdminPagination rendering contract', () => {
  it('renders nothing when total <= pageSize', () => {
    for (const total of [0, 3, 10]) {
      const html = renderPagination({ total, page: 1, pageSize: 10 });
      expect(html).not.toContain('aria-label="上一页"');
      expect(html).not.toContain('aria-label="下一页"');
      expect(html).not.toContain('第 1 页');
      expect(html).toBe('');
    }
  });

  it('renders prev/next and numbered buttons when total > pageSize', () => {
    const html = renderPagination({ total: 120, page: 6, pageSize: 10 });
    expect(html).toContain('aria-label="上一页"');
    expect(html).toContain('aria-label="下一页"');
    expect(html).toContain('第 6 页');
    // current page button carries aria-current="page"
    expect(html).toMatch(/<button[^>]*aria-current="page"[^>]*>6<\/button>/);
    // page buttons are never disabled (React SSR marks disabled as disabled=""; the
    // Tailwind disabled:opacity-40 class text must not be mistaken for the attribute).
    expect(html).not.toMatch(/aria-label="第 [0-9]+ 页"[^>]*disabled="/);
    const prevTag = html.match(/<button[^>]*aria-label="上一页"[^>]*>/)?.[0] ?? '';
    const nextTag = html.match(/<button[^>]*aria-label="下一页"[^>]*>/)?.[0] ?? '';
    expect(prevTag).not.toContain('disabled=""');
    expect(nextTag).not.toContain('disabled=""');
  });

  it('disables prev on the first page and next on the last page', () => {
    const first = renderPagination({ total: 30, page: 1, pageSize: 10 });
    expect(first).toMatch(/aria-label="上一页"[^>]*disabled="/);
    expect(first.match(/<button[^>]*aria-label="下一页"[^>]*>/)?.[0] ?? '').not.toContain(
      'disabled=""',
    );
    const last = renderPagination({ total: 30, page: 3, pageSize: 10 });
    expect(last).toMatch(/aria-label="下一页"[^>]*disabled="/);
    expect(last.match(/<button[^>]*aria-label="上一页"[^>]*>/)?.[0] ?? '').not.toContain(
      'disabled=""',
    );
  });

  it('keeps the sliding window centered instead of a hardcoded 1..5 range', () => {
    const html = renderPagination({ total: 120, page: 6, pageSize: 10 });
    expect(html).toContain('aria-label="第 6 页"');
    expect(html).not.toContain('aria-label="第 1 页"');
  });
});

describe('AdminPagination source contract (PM-frontend)', () => {
  it('hides the bar at or below one page and pages through onPageChange', () => {
    expect(paginationSrc).toContain('getPaginationPages');
    expect(paginationSrc).toContain('if (!pages) return null');
    expect(paginationSrc).toContain('onClick={() => onPageChange?.(p)}');
    expect(paginationSrc).not.toContain('|| !onPageChange');
  });
});
