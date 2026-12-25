import { get, ref } from 'firebase/database';
import { appState } from '../app/state';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { rtdb } from '../firebase/client';
import { openPostDetail, toggleArchivePostRecord } from '../posts/posts';
import { closeSelfProfileMenu } from './profileMenus';
import type { PostRecord, StoryRecord } from '../types/models';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize';

export type InsightsRange = '7d' | '30d' | 'all';

interface EnrichedInsightPost {
  postId: string;
  authorUid: string;
  type: 'text' | 'image' | 'video' | 'reel';
  isReel: boolean;
  archived: boolean;
  caption: string;
  thumbnail: string;
  time: number;
  views: number;
  reactions: number;
  comments: number;
  engagementRate: number;
}

interface DayBucket {
  label: string;
  startMs: number;
  endMs: number;
  views: number;
  reactions: number;
  comments: number;
  posts: number;
  stories: number;
}

interface InsightsSnapshot {
  range: InsightsRange;
  followers: number;
  following: number;
  posts: EnrichedInsightPost[];
  activePostsCount: number;
  archivedCount: number;
  storiesCount: number;
  storyViewsTotal: number;
  storyReactionsTotal: number;
  totalPostViews: number;
  totalPostReactions: number;
  totalPostComments: number;
  avgViewsPerPost: number;
  engagementRate: number;
  dayBuckets: DayBucket[];
  hourlyActivity: number[];
  peakHour: number;
  contentMix: {
    photos: number;
    reels: number;
    videos: number;
    text: number;
    stories: number;
  };
}

let currentRange: InsightsRange = '30d';
let lastSnapshot: InsightsSnapshot | null = null;
let activeSeries = { views: true, reactions: true, comments: true };
let selectedDayIndex: number | null = null;
let insightsLoadToken = 0;

function formatCompact(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return Math.round(num).toLocaleString();
}

function formatHourLabel(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour === 12) return '12 PM';
  return hour > 12 ? `${hour - 12} PM` : `${hour} AM`;
}

function buildDayBuckets(range: InsightsRange, now: number): DayBucket[] {
  const numDays = range === '7d' ? 7 : range === '30d' ? 10 : 8;
  const spanDays = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  const stepMs = (spanDays * 24 * 60 * 60 * 1000) / numDays;
  const startBase = now - spanDays * 24 * 60 * 60 * 1000;
  const buckets: DayBucket[] = [];
  for (let i = 0; i < numDays; i++) {
    const startMs = startBase + i * stepMs;
    const endMs = startMs + stepMs;
    const d = new Date(endMs);
    const label =
      range === '7d'
        ? d.toLocaleDateString(undefined, { weekday: 'short' })
        : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    buckets.push({ label, startMs, endMs, views: 0, reactions: 0, comments: 0, posts: 0, stories: 0 });
  }
  return buckets;
}

function buildSvgLineChart(
  buckets: DayBucket[],
  series: Array<{ key: keyof DayBucket; color: string; fill?: string; label: string }>,
  height = 148,
): string {
  const width = 340;
  const padL = 32;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  let maxVal = 1;
  for (const s of series) {
    for (const b of buckets) {
      const v = Number(b[s.key] || 0);
      if (v > maxVal) maxVal = v;
    }
  }
  // Round maxVal up nicely
  const ceilMax = maxVal <= 4 ? 4 : Math.ceil(maxVal / 4) * 4;
  const xFor = (i: number) =>
    buckets.length <= 1 ? padL + plotW / 2 : padL + (i / (buckets.length - 1)) * plotW;
  const yFor = (val: number) => padT + plotH - (val / ceilMax) * plotH;

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const y = padT + plotH * (1 - ratio);
      const val = Math.round(ceilMax * ratio);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-opacity="0.10" stroke-dasharray="3 3" stroke-width="1"/>
        <text x="${padL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="currentColor" fill-opacity="0.48" font-size="8.5" font-weight="600">${formatCompact(val)}</text>`;
    })
    .join('');

  const paths = series
    .map((s) => {
      const pts = buckets.map((b, i) => ({ x: xFor(i), y: yFor(Number(b[s.key] || 0)) }));
      const dLine = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const area = s.fill
        ? `<path d="${dLine} L${pts[pts.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${pts[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z" fill="${s.fill}" fill-opacity="0.16"/>`
        : '';
      const dots = pts
        .map(
          (p, i) =>
            `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${selectedDayIndex === i ? 4.2 : 2.3}" fill="${s.color}" stroke="var(--sy-surface)" stroke-width="1.4"/>`,
        )
        .join('');
      return `${area}<path d="${dLine}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>${dots}`;
    })
    .join('');

  const xLabels = buckets
    .map((b, i) => {
      if (buckets.length > 7 && i % 2 === 1 && i !== buckets.length - 1) return '';
      return `<text x="${xFor(i).toFixed(1)}" y="${height - 6}" text-anchor="middle" fill="currentColor" fill-opacity="0.52" font-size="8.5" font-weight="600">${escapeHtml(b.label)}</text>`;
    })
    .join('');

  const hitTargets = buckets
    .map((_, i) => {
      const x = xFor(i);
      const colW = plotW / Math.max(buckets.length - 1, 1);
      return `<rect x="${(x - colW / 2).toFixed(1)}" y="${padT}" width="${colW.toFixed(1)}" height="${plotH + padB}" fill="transparent" style="cursor:pointer" onclick="selectInsightsDay(${i})"/>`;
    })
    .join('');

  const selectedLine =
    selectedDayIndex !== null && selectedDayIndex < buckets.length
      ? `<line x1="${xFor(selectedDayIndex).toFixed(1)}" y1="${padT}" x2="${xFor(selectedDayIndex).toFixed(1)}" y2="${(padT + plotH).toFixed(1)}" stroke="#3b82f6" stroke-opacity="0.45" stroke-width="1.2"/>`
      : '';

  return `<svg viewBox="0 0 ${width} ${height}" class="w-full h-auto block text-[var(--sy-text)] select-none" role="img" aria-label="Statistics chart">${gridLines}${selectedLine}${paths}${xLabels}${hitTargets}</svg>`;
}

function buildHourlyBarChart(hourly: number[]): string {
  const width = 340;
  const height = 98;
  const padL = 8;
  const padR = 8;
  const padT = 8;
  const padB = 18;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(1, ...hourly);
  const gap = 2.5;
  const barW = (plotW - gap * 23) / 24;

  const bars = hourly
    .map((val, h) => {
      const barH = val > 0 ? Math.max(5, (val / maxVal) * plotH) : 2.5;
      const x = padL + h * (barW + gap);
      const y = padT + plotH - barH;
      const isPeak = val > 0 && val === maxVal;
      const fill = val === 0 ? 'currentColor' : isPeak ? '#10b981' : '#3b82f6';
      const opacity = val === 0 ? '0.12' : isPeak ? '0.95' : '0.68';
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="2.5" fill="${fill}" fill-opacity="${opacity}"><title>${formatHourLabel(h)}: ${val} activity</title></rect>`;
    })
    .join('');

  const marks = [0, 6, 12, 18, 23]
    .map((h) => {
      const x = padL + h * (barW + gap) + barW / 2;
      const label = h === 23 ? '11p' : h === 0 ? '12a' : h === 12 ? '12p' : h === 6 ? '6a' : '6p';
      return `<text x="${x.toFixed(1)}" y="${height - 4}" text-anchor="middle" fill="currentColor" fill-opacity="0.50" font-size="8.5" font-weight="600">${label}</text>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${width} ${height}" class="w-full h-auto block text-[var(--sy-text)]" role="img" aria-label="Hourly activity chart">${bars}${marks}</svg>`;
}

function renderInsightsHtml(snap: InsightsSnapshot): string {
  const subtitleRange =
    snap.range === '7d' ? 'Last 7 days' : snap.range === '30d' ? 'Last 30 days' : 'All time';
  const totalReach = snap.totalPostViews + snap.storyViewsTotal;
  const totalInteractions = snap.totalPostReactions + snap.totalPostComments + snap.storyReactionsTotal;
  const totalPublished = snap.activePostsCount + snap.storiesCount;

  const mixTotal = Math.max(
    1,
    snap.contentMix.photos +
      snap.contentMix.reels +
      snap.contentMix.videos +
      snap.contentMix.text +
      snap.contentMix.stories,
  );
  const mixSegments = [
    { label: 'Photos', count: snap.contentMix.photos, color: '#3b82f6' },
    { label: 'Reels', count: snap.contentMix.reels, color: '#a855f7' },
    { label: 'Videos', count: snap.contentMix.videos, color: '#06b6d4' },
    { label: 'Text', count: snap.contentMix.text, color: '#f59e0b' },
    { label: 'Stories', count: snap.contentMix.stories, color: '#10b981' },
  ];

  const activeIntSeries: Array<{ key: keyof DayBucket; color: string; fill?: string; label: string }> = [];
  if (activeSeries.views) activeIntSeries.push({ key: 'views', color: '#3b82f6', fill: '#3b82f6', label: 'Views' });
  if (activeSeries.reactions) activeIntSeries.push({ key: 'reactions', color: '#f43f5e', label: 'Reactions' });
  if (activeSeries.comments) activeIntSeries.push({ key: 'comments', color: '#10b981', label: 'Comments' });
  if (activeIntSeries.length === 0) {
    activeIntSeries.push({ key: 'views', color: '#3b82f6', fill: '#3b82f6', label: 'Views' });
  }

  const selBucket =
    selectedDayIndex !== null && selectedDayIndex < snap.dayBuckets.length
      ? snap.dayBuckets[selectedDayIndex]
      : null;

  const kpiCards = [
    {
      label: 'Followers',
      value: formatCompact(snap.followers),
      meta: `${formatCompact(snap.following)} following`,
      icon: 'fa-users',
      tone: 'text-blue-500 bg-blue-500/12',
    },
    {
      label: 'Total Reach',
      value: formatCompact(totalReach),
      meta: `${formatCompact(snap.storyViewsTotal)} story views`,
      icon: 'fa-eye',
      tone: 'text-emerald-500 bg-emerald-500/12',
    },
    {
      label: 'Views per Post',
      value: formatCompact(snap.avgViewsPerPost),
      meta: `${snap.activePostsCount} active posts`,
      icon: 'fa-chart-line',
      tone: 'text-sky-500 bg-sky-500/12',
    },
    {
      label: 'Engagement',
      value: `${snap.engagementRate.toFixed(1)}%`,
      meta: `${formatCompact(totalInteractions)} interactions`,
      icon: 'fa-bolt',
      tone: 'text-amber-500 bg-amber-500/12',
    },
    {
      label: 'Reactions',
      value: formatCompact(snap.totalPostReactions + snap.storyReactionsTotal),
      meta: `${formatCompact(snap.totalPostComments)} comments`,
      icon: 'fa-heart',
      tone: 'text-rose-500 bg-rose-500/12',
    },
    {
      label: 'Published',
      value: formatCompact(totalPublished),
      meta: `${snap.archivedCount} in archive`,
      icon: 'fa-layer-group',
      tone: 'text-purple-500 bg-purple-500/12',
    },
  ];

  const recentPostsHtml =
    snap.posts.length === 0
      ? `<div class="py-8 text-center text-xs text-[var(--sy-text-muted)]">No posts yet in this period. Share a post or reel to track detailed statistics.</div>`
      : snap.posts
          .slice(0, 12)
          .map((p) => {
            const typeIcon = p.isReel ? 'fa-clapperboard text-purple-400' : p.type === 'video' ? 'fa-video text-cyan-400' : p.type === 'image' ? 'fa-image text-blue-400' : 'fa-align-left text-amber-400';
            const dateStr = new Date(p.time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
            const title = p.caption.trim() || (p.isReel ? 'Reel' : `${p.type.charAt(0).toUpperCase()}${p.type.slice(1)} post`);
            return `
              <button
                type="button"
                onclick="openInsightPostDetail('${escapeHtml(p.postId)}')"
                class="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition border-t border-[var(--sy-border)] first:border-t-0"
              >
                ${
                  p.thumbnail
                    ? `<img src="${escapeHtml(p.thumbnail)}" alt="" class="w-11 h-11 rounded-xl object-cover shrink-0 border border-[var(--sy-border)]">`
                    : `<div class="w-11 h-11 rounded-xl bg-[var(--sy-surface-muted)] flex items-center justify-center shrink-0"><i class="fas ${typeIcon} text-sm"></i></div>`
                }
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    <p class="text-[12.5px] font-bold truncate text-[var(--sy-text)]">${escapeHtml(title)}</p>
                    ${p.archived ? `<span class="px-1.5 py-0.5 rounded bg-[var(--sy-surface-muted)] text-[9px] font-bold text-[var(--sy-text-muted)] shrink-0">Archived</span>` : ''}
                  </div>
                  <p class="text-[10.5px] text-[var(--sy-text-muted)] mt-0.5 flex items-center gap-2">
                    <span>${escapeHtml(dateStr)}</span>
                    <span>•</span>
                    <span><i class="far fa-heart mr-0.5 text-rose-400"></i>${formatCompact(p.reactions)}</span>
                    <span><i class="far fa-comment mr-0.5 text-sky-400"></i>${formatCompact(p.comments)}</span>
                  </p>
                </div>
                <div class="text-right shrink-0">
                  <p class="text-[13px] font-black text-[var(--sy-text)] tabular-nums">${formatCompact(p.views)}</p>
                  <p class="text-[9.5px] font-semibold text-emerald-500 tabular-nums">${p.engagementRate.toFixed(1)}% ER</p>
                </div>
              </button>`;
          })
          .join('');

  return `
    <div class="space-y-4 pb-8">
      <!-- Telegram Overview Card -->
      <section class="sy-tg-stat-card p-4 space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <h4 class="text-[13px] font-black uppercase tracking-wider text-blue-500">Overview</h4>
            <p class="text-[11px] text-[var(--sy-text-muted)]">${escapeHtml(subtitleRange)}</p>
          </div>
          <span class="px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-500 text-[10px] font-extrabold">Live Data</span>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          ${kpiCards
            .map(
              (c) => `
              <div class="rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)] p-3 flex flex-col gap-1.5">
                <div class="flex items-center justify-between">
                  <span class="text-[11px] font-semibold text-[var(--sy-text-muted)]">${escapeHtml(c.label)}</span>
                  <span class="w-6 h-6 rounded-lg ${c.tone} flex items-center justify-center text-[10px]"><i class="fas ${c.icon}"></i></span>
                </div>
                <p class="text-[19px] font-black tracking-tight tabular-nums text-[var(--sy-text)] leading-none">${c.value}</p>
                <p class="text-[10px] font-semibold text-[var(--sy-text-muted)] truncate">${escapeHtml(c.meta)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </section>

      <!-- Interactions Multi-Series Chart -->
      <section class="sy-tg-stat-card p-4 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h4 class="text-[13px] font-black uppercase tracking-wider text-blue-500">Interactions</h4>
            <p class="text-[11px] text-[var(--sy-text-muted)]">
              ${selBucket ? `${escapeHtml(selBucket.label)}: ${selBucket.views} views • ${selBucket.reactions} likes • ${selBucket.comments} comments` : 'Tap a point to inspect daily stats'}
            </p>
          </div>
        </div>
        ${buildSvgLineChart(snap.dayBuckets, activeIntSeries, 152)}
        <div class="flex items-center gap-1.5 flex-wrap pt-1">
          <button type="button" onclick="toggleInsightsChartSeries('views')" class="px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition flex items-center gap-1.5 ${activeSeries.views ? 'border-blue-500 bg-blue-500/15 text-blue-500' : 'border-[var(--sy-border)] text-[var(--sy-text-muted)] opacity-60'}">
            <span class="w-2 h-2 rounded-full bg-blue-500"></span>Views
          </button>
          <button type="button" onclick="toggleInsightsChartSeries('reactions')" class="px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition flex items-center gap-1.5 ${activeSeries.reactions ? 'border-rose-500 bg-rose-500/15 text-rose-500' : 'border-[var(--sy-border)] text-[var(--sy-text-muted)] opacity-60'}">
            <span class="w-2 h-2 rounded-full bg-rose-500"></span>Reactions
          </button>
          <button type="button" onclick="toggleInsightsChartSeries('comments')" class="px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition flex items-center gap-1.5 ${activeSeries.comments ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500' : 'border-[var(--sy-border)] text-[var(--sy-text-muted)] opacity-60'}">
            <span class="w-2 h-2 rounded-full bg-emerald-500"></span>Comments
          </button>
        </div>
      </section>

      <!-- Publishing Growth Chart -->
      <section class="sy-tg-stat-card p-4 space-y-2">
        <div>
          <h4 class="text-[13px] font-black uppercase tracking-wider text-blue-500">Publishing Growth</h4>
          <p class="text-[11px] text-[var(--sy-text-muted)]">Posts &amp; stories published over time</p>
        </div>
        ${buildSvgLineChart(
          snap.dayBuckets,
          [
            { key: 'posts', color: '#8b5cf6', fill: '#8b5cf6', label: 'Posts' },
            { key: 'stories', color: '#06b6d4', label: 'Stories' },
          ],
          132,
        )}
        <div class="flex items-center gap-3 text-[10.5px] font-bold text-[var(--sy-text-muted)] pt-0.5">
          <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-violet-500"></span>Posts (${snap.activePostsCount})</span>
          <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-cyan-500"></span>Stories (${snap.storiesCount})</span>
        </div>
      </section>

      <!-- Activity by Hour (Telegram Bar Chart) -->
      <section class="sy-tg-stat-card p-4 space-y-2.5">
        <div class="flex items-center justify-between">
          <div>
            <h4 class="text-[13px] font-black uppercase tracking-wider text-blue-500">Activity by Hour</h4>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Peak time: <span class="font-bold text-emerald-500">${formatHourLabel(snap.peakHour)}</span></p>
          </div>
          <i class="far fa-clock text-[var(--sy-text-muted)] text-sm"></i>
        </div>
        ${buildHourlyBarChart(snap.hourlyActivity)}
      </section>

      <!-- Content Mix Stacked Bar -->
      <section class="sy-tg-stat-card p-4 space-y-3">
        <div>
          <h4 class="text-[13px] font-black uppercase tracking-wider text-blue-500">Content Mix</h4>
          <p class="text-[11px] text-[var(--sy-text-muted)]">Distribution across formats</p>
        </div>
        <div class="h-3 rounded-full overflow-hidden flex bg-[var(--sy-surface-muted)]">
          ${mixSegments
            .filter((s) => s.count > 0)
            .map(
              (s) =>
                `<div style="width:${((s.count / mixTotal) * 100).toFixed(1)}%; background:${s.color}" title="${escapeHtml(s.label)}: ${s.count}"></div>`,
            )
            .join('')}
        </div>
        <div class="grid grid-cols-2 gap-2">
          ${mixSegments
            .map((s) => {
              const pct = snap.activePostsCount + snap.storiesCount > 0 ? Math.round((s.count / mixTotal) * 100) : 0;
              return `
                <div class="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
                  <span class="flex items-center gap-1.5 font-semibold text-[var(--sy-text)]"><span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${s.color}"></span>${escapeHtml(s.label)}</span>
                  <span class="font-black tabular-nums text-[var(--sy-text-muted)]">${s.count} <span class="text-[9.5px] opacity-75">(${pct}%)</span></span>
                </div>`;
            })
            .join('')}
        </div>
      </section>

      <!-- Recent Posts Performance -->
      <section class="sy-tg-stat-card overflow-hidden">
        <div class="px-4 pt-4 pb-2 flex items-center justify-between">
          <div>
            <h4 class="text-[13px] font-black uppercase tracking-wider text-blue-500">Recent Posts</h4>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Tap any post for detailed analytics</p>
          </div>
          <span class="text-[10.5px] font-bold text-[var(--sy-text-muted)]">${snap.posts.length}</span>
        </div>
        <div>${recentPostsHtml}</div>
      </section>
    </div>`;
}

function syncRangeButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-insights-range]').forEach((btn) => {
    const active = btn.dataset.insightsRange === currentRange;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

export async function openProfileInsightsSheet(): Promise<void> {
  closeSelfProfileMenu();
  const page = document.getElementById('screen-profile-insights');
  const subtitle = document.getElementById('insights-header-subtitle');
  const name = appState.myData?.name || appState.myData?.username || 'Your Profile';
  if (subtitle) subtitle.textContent = name;
  if (!page) return;
  page.classList.remove('hidden');
  syncRangeButtons();
  await loadAndRenderProfileInsights();
}

export function closeProfileInsightsPage(): void {
  document.getElementById('screen-profile-insights')?.classList.add('hidden');
}

export async function setInsightsRange(range: InsightsRange): Promise<void> {
  if (range === currentRange && lastSnapshot) return;
  currentRange = range;
  selectedDayIndex = null;
  syncRangeButtons();
  await loadAndRenderProfileInsights();
}

export function toggleInsightsChartSeries(series: 'views' | 'reactions' | 'comments'): void {
  activeSeries[series] = !activeSeries[series];
  if (!activeSeries.views && !activeSeries.reactions && !activeSeries.comments) {
    activeSeries[series] = true;
  }
  const body = document.getElementById('profile-insights-body');
  if (body && lastSnapshot) {
    body.innerHTML = renderInsightsHtml(lastSnapshot);
  }
}

export function selectInsightsDay(index: number): void {
  selectedDayIndex = selectedDayIndex === index ? null : index;
  const body = document.getElementById('profile-insights-body');
  if (body && lastSnapshot) {
    body.innerHTML = renderInsightsHtml(lastSnapshot);
  }
}

export async function loadAndRenderProfileInsights(): Promise<void> {
  const myUid = appState.myData?.uid;
  const body = document.getElementById('profile-insights-body');
  if (!myUid || !body || !rtdb) return;

  const token = ++insightsLoadToken;
  body.innerHTML = `<div class="py-20 flex flex-col items-center gap-3 text-[var(--sy-text-muted)]"><span class="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></span><p class="text-xs font-semibold">Calculating channel insights...</p></div>`;

  try {
    const [postsSnap, storiesSnap, followersSnap, followingSnap] = await Promise.all([
      get(ref(rtdb, `posts/${myUid}`)).catch(() => null),
      get(ref(rtdb, `stories/${myUid}`)).catch(() => null),
      get(ref(rtdb, `followers/${myUid}`)).catch(() => null),
      get(ref(rtdb, `follows/${myUid}`)).catch(() => null),
    ]);
    if (token !== insightsLoadToken) return;

    const now = Date.now();
    const minTime =
      currentRange === '7d'
        ? now - 7 * 24 * 60 * 60 * 1000
        : currentRange === '30d'
          ? now - 30 * 24 * 60 * 60 * 1000
          : 0;

    const rawPosts = postsSnap?.exists() ? (postsSnap.val() as Record<string, Partial<PostRecord>>) : {};
    const allPostEntries = Object.entries(rawPosts)
      .filter(([, p]) => Boolean(p && p.time))
      .sort((a, b) => Number(b[1].time || 0) - Number(a[1].time || 0));

    const rangedPostEntries = allPostEntries.filter(([, p]) => Number(p.time || 0) >= minTime);

    // Fetch real views, reactions, comments for up to 24 recent posts in range
    const detailTargets = rangedPostEntries.slice(0, 24);
    const detailMetrics = await Promise.all(
      detailTargets.map(async ([postId]) => {
        const pKey = `${myUid}_${postId}`;
        const [vSnap, rSnap, cSnap] = await Promise.all([
          get(ref(rtdb, `post_views/${pKey}`)).catch(() => null),
          get(ref(rtdb, `post_reactions/${pKey}`)).catch(() => null),
          get(ref(rtdb, `post_comments/${pKey}`)).catch(() => null),
        ]);
        return {
          postId,
          views: vSnap?.exists() ? Object.keys(vSnap.val() as Record<string, unknown>).length : 0,
          reactions: rSnap?.exists() ? Object.keys(rSnap.val() as Record<string, unknown>).length : 0,
          comments: cSnap?.exists() ? Object.keys(cSnap.val() as Record<string, unknown>).length : 0,
        };
      }),
    );
    if (token !== insightsLoadToken) return;

    const metricMap = new Map(detailMetrics.map((m) => [m.postId, m]));
    const followers = followersSnap?.exists() ? Object.keys(followersSnap.val() as Record<string, unknown>).length : 0;
    const following = followingSnap?.exists() ? Object.keys(followingSnap.val() as Record<string, unknown>).length : 0;

    const enrichedPosts: EnrichedInsightPost[] = rangedPostEntries.map(([postId, p]) => {
      const m = metricMap.get(postId);
      const reactions = m ? m.reactions : Math.max(0, Number(p.likesCount || 0));
      const comments = m ? m.comments : Math.max(0, Number(p.commentsCount || 0));
      const views = m ? m.views : 0;
      const denom = Math.max(views, followers, 1);
      const engagementRate = ((reactions + comments) / denom) * 100;
      const isReel = Boolean(p.isReel || p.type === 'reel');
      return {
        postId,
        authorUid: myUid,
        type: isReel ? 'reel' : ((p.type as EnrichedInsightPost['type']) || 'text'),
        isReel,
        archived: p.archived === true,
        caption: p.caption || '',
        thumbnail: sanitizeUrl(p.thumbnail || p.mediaUrls?.[0] || (p.type === 'image' ? p.url : '') || ''),
        time: Number(p.time || 0),
        views,
        reactions,
        comments,
        engagementRate: Math.min(999, engagementRate),
      };
    });

    const rawStories = storiesSnap?.exists()
      ? (storiesSnap.val() as Record<string, Partial<StoryRecord> & { views?: Record<string, boolean>; reactions?: Record<string, string> }>)
      : {};
    const rangedStories = Object.values(rawStories).filter(
      (s) => s && Number(s.time || 0) >= minTime,
    );

    let storyViewsTotal = 0;
    let storyReactionsTotal = 0;
    for (const s of rangedStories) {
      if (s.views && typeof s.views === 'object') storyViewsTotal += Object.keys(s.views).length;
      if (s.reactions && typeof s.reactions === 'object') storyReactionsTotal += Object.keys(s.reactions).length;
    }

    const activePosts = enrichedPosts.filter((p) => !p.archived);
    const archivedCount = allPostEntries.filter(([, p]) => p.archived === true).length;
    const totalPostViews = enrichedPosts.reduce((sum, p) => sum + p.views, 0);
    const totalPostReactions = enrichedPosts.reduce((sum, p) => sum + p.reactions, 0);
    const totalPostComments = enrichedPosts.reduce((sum, p) => sum + p.comments, 0);
    const totalReach = totalPostViews + storyViewsTotal;
    const totalInteractions = totalPostReactions + totalPostComments + storyReactionsTotal;
    const avgViewsPerPost = activePosts.length > 0 ? totalPostViews / activePosts.length : 0;
    const engagementRate =
      totalReach > 0 || followers > 0
        ? Math.min(999, (totalInteractions / Math.max(totalReach, followers, 1)) * 100)
        : 0;

    const dayBuckets = buildDayBuckets(currentRange, now);
    const hourlyActivity = new Array<number>(24).fill(0);
    for (const p of enrichedPosts) {
      const hour = new Date(p.time).getHours();
      if (hour >= 0 && hour < 24) hourlyActivity[hour] += 1 + p.reactions + p.comments;
      const b = dayBuckets.find((d) => p.time >= d.startMs && p.time <= d.endMs) || dayBuckets[dayBuckets.length - 1];
      if (b) {
        b.posts += 1;
        b.views += p.views;
        b.reactions += p.reactions;
        b.comments += p.comments;
      }
    }
    for (const s of rangedStories) {
      const t = Number(s.time || 0);
      const hour = new Date(t).getHours();
      if (hour >= 0 && hour < 24) hourlyActivity[hour] += 1;
      const b = dayBuckets.find((d) => t >= d.startMs && t <= d.endMs) || dayBuckets[dayBuckets.length - 1];
      if (b) {
        b.stories += 1;
        if (s.views && typeof s.views === 'object') b.views += Object.keys(s.views).length;
        if (s.reactions && typeof s.reactions === 'object') b.reactions += Object.keys(s.reactions).length;
      }
    }

    let peakHour = 12;
    let peakVal = -1;
    hourlyActivity.forEach((v, h) => {
      if (v > peakVal) {
        peakVal = v;
        peakHour = h;
      }
    });

    const snap: InsightsSnapshot = {
      range: currentRange,
      followers,
      following,
      posts: enrichedPosts,
      activePostsCount: activePosts.length,
      archivedCount,
      storiesCount: rangedStories.length,
      storyViewsTotal,
      storyReactionsTotal,
      totalPostViews,
      totalPostReactions,
      totalPostComments,
      avgViewsPerPost,
      engagementRate,
      dayBuckets,
      hourlyActivity,
      peakHour,
      contentMix: {
        photos: activePosts.filter((p) => p.type === 'image').length,
        reels: activePosts.filter((p) => p.isReel).length,
        videos: activePosts.filter((p) => p.type === 'video' && !p.isReel).length,
        text: activePosts.filter((p) => p.type === 'text').length,
        stories: rangedStories.length,
      },
    };
    lastSnapshot = snap;
    body.innerHTML = renderInsightsHtml(snap);
  } catch {
    if (token !== insightsLoadToken) return;
    body.innerHTML = `<p class="text-xs text-red-400 text-center py-14">Unable to load insights right now.</p>`;
  }
}

export function openInsightPostDetail(postId: string): void {
  const post = lastSnapshot?.posts.find((p) => p.postId === postId);
  const body = document.getElementById('insight-post-detail-body');
  if (!post || !body || !lastSnapshot) return;

  const dateStr = new Date(post.time).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const totalEng = post.reactions + post.comments;
  const rxPct = totalEng > 0 ? Math.round((post.reactions / totalEng) * 100) : 0;
  const cmPct = totalEng > 0 ? 100 - rxPct : 0;
  const reachRatio =
    lastSnapshot.followers > 0 ? Math.min(100, Math.round((post.views / lastSnapshot.followers) * 100)) : 0;
  const typeLabel = post.isReel ? 'Reel' : post.type.charAt(0).toUpperCase() + post.type.slice(1);

  body.innerHTML = `
    <div class="flex items-center gap-3 p-3 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
      ${
        post.thumbnail
          ? `<img src="${escapeHtml(post.thumbnail)}" alt="" class="w-16 h-16 rounded-xl object-cover shrink-0 border border-[var(--sy-border)]">`
          : `<div class="w-16 h-16 rounded-xl bg-[var(--sy-surface-muted)] flex items-center justify-center shrink-0 text-blue-400 text-lg"><i class="fas ${post.isReel ? 'fa-clapperboard' : 'fa-file-lines'}"></i></div>`
      }
      <div class="min-w-0 flex-1 space-y-1">
        <span class="inline-block px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-500 text-[9.5px] font-extrabold uppercase">${escapeHtml(typeLabel)}${post.archived ? ' • Archived' : ''}</span>
        <p class="text-xs font-bold text-[var(--sy-text)] line-clamp-2">${escapeHtml(post.caption || 'No caption')}</p>
        <p class="text-[10px] text-[var(--sy-text-muted)]">${escapeHtml(dateStr)}</p>
      </div>
    </div>

    <div class="grid grid-cols-2 gap-2.5">
      <div class="p-3 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
        <p class="text-[10px] font-bold text-[var(--sy-text-muted)]">Views</p>
        <p class="text-xl font-black text-blue-500 tabular-nums mt-0.5">${post.views.toLocaleString()}</p>
      </div>
      <div class="p-3 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
        <p class="text-[10px] font-bold text-[var(--sy-text-muted)]">Engagement Rate</p>
        <p class="text-xl font-black text-emerald-500 tabular-nums mt-0.5">${post.engagementRate.toFixed(1)}%</p>
      </div>
      <div class="p-3 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
        <p class="text-[10px] font-bold text-[var(--sy-text-muted)]">Reactions</p>
        <p class="text-xl font-black text-rose-500 tabular-nums mt-0.5">${post.reactions.toLocaleString()}</p>
      </div>
      <div class="p-3 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
        <p class="text-[10px] font-bold text-[var(--sy-text-muted)]">Comments</p>
        <p class="text-xl font-black text-sky-500 tabular-nums mt-0.5">${post.comments.toLocaleString()}</p>
      </div>
    </div>

    <div class="p-3.5 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)] space-y-2">
      <div class="flex items-center justify-between text-[11px] font-bold">
        <span>Audience Reach</span>
        <span class="text-blue-500 tabular-nums">${reachRatio}% of followers</span>
      </div>
      <div class="h-2.5 rounded-full bg-[var(--sy-surface-muted)] overflow-hidden">
        <div class="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-400" style="width:${reachRatio}%"></div>
      </div>
    </div>

    <div class="p-3.5 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)] space-y-2">
      <p class="text-[11px] font-bold">Interactions Breakdown</p>
      <div class="h-2.5 rounded-full bg-[var(--sy-surface-muted)] overflow-hidden flex">
        <div class="h-full bg-rose-500" style="width:${rxPct}%"></div>
        <div class="h-full bg-sky-500" style="width:${cmPct}%"></div>
      </div>
      <div class="flex items-center justify-between text-[10.5px] font-semibold text-[var(--sy-text-muted)]">
        <span><i class="fas fa-circle text-rose-500 text-[8px] mr-1"></i>Reactions ${rxPct}%</span>
        <span><i class="fas fa-circle text-sky-500 text-[8px] mr-1"></i>Comments ${cmPct}%</span>
      </div>
    </div>

    <div class="grid grid-cols-2 gap-2.5 pt-1">
      <button type="button" id="insight-pd-open-btn" class="py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition">
        <i class="fas fa-arrow-up-right-from-square mr-1"></i> View Post
      </button>
      <button type="button" id="insight-pd-archive-btn" class="py-2.5 rounded-xl bg-[var(--sy-surface-muted)] text-[var(--sy-text)] text-xs font-extrabold transition">
        <i class="fas ${post.archived ? 'fa-box-open' : 'fa-box-archive'} mr-1"></i> ${post.archived ? 'Restore' : 'Archive'}
      </button>
    </div>
  `;

  document.getElementById('insight-pd-open-btn')?.addEventListener('click', () => {
    closeBottomSheet('sheet-insight-post-detail');
    closeProfileInsightsPage();
    void openPostDetail(post.postId, post.authorUid);
  });
  document.getElementById('insight-pd-archive-btn')?.addEventListener('click', async () => {
    const ok = await toggleArchivePostRecord(post.postId, post.authorUid, !post.archived);
    if (ok) {
      closeBottomSheet('sheet-insight-post-detail');
      await loadAndRenderProfileInsights();
    }
  });

  openBottomSheet('sheet-insight-post-detail');
}
