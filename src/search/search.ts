import { get, ref } from 'firebase/database';
import { appState } from '../app/state';
import { rtdb } from '../firebase/client';
import type { GroupRecord, UserProfile } from '../types/models';
import { buildAvatarFallback, debounce, escapeHtml, getVerifiedBadgeMarkup, sanitizeUrl } from '../utils/sanitize';

export interface SearchHooks {
  onOpenUserProfile?: (uid: string) => void;
  onStartChat?: (partnerUid: string, partnerName: string, partnerPfp: string) => void;
  onOpenGroupProfile?: (groupId: string) => void;
}

let searchHooks: SearchHooks = {};
let searchRequestToken = 0;

export function configureSearchHooks(hooks: SearchHooks): void {
  searchHooks = { ...searchHooks, ...hooks };
}

export function toggleSearch(): void {
  const screen = document.getElementById('screen-search');
  if (!screen) return;
  const hidden = screen.classList.toggle('hidden');
  if (!hidden) {
    const activeInputId = appState.currentSearchMode === 'global' ? 'search-input-global' : 'search-input-newchat';
    setTimeout(() => (document.getElementById(activeInputId) as HTMLInputElement | null)?.focus(), 60);
  }
}

export function setSearchMode(mode: 'global' | 'newchat'): void {
  appState.currentSearchMode = mode;
  searchRequestToken += 1;
  const tabGlobal = document.getElementById('search-tab-global');
  const tabNew = document.getElementById('search-tab-newchat');
  const contGlobal = document.getElementById('search-container-global');
  const contNew = document.getElementById('search-container-newchat');

  if (mode === 'global') {
    tabGlobal?.classList.add('bg-blue-600', 'text-white');
    tabGlobal?.classList.remove('text-slate-400');
    tabNew?.classList.remove('bg-blue-600', 'text-white');
    tabNew?.classList.add('text-slate-400');
    contGlobal?.classList.remove('hidden');
    contNew?.classList.add('hidden');
  } else {
    tabNew?.classList.add('bg-blue-600', 'text-white');
    tabNew?.classList.remove('text-slate-400');
    tabGlobal?.classList.remove('bg-blue-600', 'text-white');
    tabGlobal?.classList.add('text-slate-400');
    contNew?.classList.remove('hidden');
    contGlobal?.classList.add('hidden');
  }

  const activeInputId = mode === 'global' ? 'search-input-global' : 'search-input-newchat';
  const activeInput = document.getElementById(activeInputId) as HTMLInputElement | null;
  if (activeInput?.value.trim()) {
    void performSearch();
  } else {
    const resEl = document.getElementById('search-result');
    if (resEl) {
      resEl.innerHTML = `<p class="text-xs text-slate-400 text-center py-6">Enter a name, username, or phone number to search.</p>`;
    }
  }
}

export async function performSearch(): Promise<void> {
  const myUid = appState.myData?.uid;
  const resEl = document.getElementById('search-result');
  if (!myUid || !resEl) return;

  const requestToken = ++searchRequestToken;
  const searchMode = appState.currentSearchMode;
  const inputId = searchMode === 'global' ? 'search-input-global' : 'search-input-newchat';
  const rawQuery = (document.getElementById(inputId) as HTMLInputElement | null)?.value.trim() ?? '';
  const q = rawQuery.toLowerCase();

  if (!q) {
    resEl.innerHTML = `<p class="text-xs text-slate-400 text-center py-6">Enter a name, username, or phone number to search.</p>`;
    return;
  }

  resEl.innerHTML = `<p class="text-xs text-slate-400 text-center py-6"><i class="fas fa-spinner fa-spin mr-1.5"></i> Searching...</p>`;

  try {
    const [usersSnap, groupsSnap] = await Promise.all([
      get(ref(rtdb, 'users')),
      searchMode === 'global' ? get(ref(rtdb, 'groups')) : Promise.resolve(null),
    ]);
    if (requestToken !== searchRequestToken) return;

    const matchedUsers: UserProfile[] = [];
    if (usersSnap.exists()) {
      const allUsers = Object.values(usersSnap.val() as Record<string, UserProfile>);
      allUsers.forEach((u) => {
        if (!u?.uid || u.uid === myUid) return;
        const nameMatch = u.name?.toLowerCase().includes(q);
        const userMatch = u.username?.toLowerCase().includes(q);
        const phoneMatch = u.phone?.includes(rawQuery);
        const emailMatch = u.email?.toLowerCase() === q;
        if (nameMatch || userMatch || phoneMatch || emailMatch) {
          matchedUsers.push(u);
          appState.usersCache.set(u.uid, u);
        }
      });
    }

    const matchedGroups: GroupRecord[] = [];
    if (groupsSnap && groupsSnap.exists()) {
      const rawGroups = groupsSnap.val() as Record<string, Omit<GroupRecord, 'id'>>;
      Object.entries(rawGroups).forEach(([id, g]) => {
        if (g?.name?.toLowerCase().includes(q)) {
          matchedGroups.push({ id, ...g });
        }
      });
    }

    if (matchedUsers.length === 0 && matchedGroups.length === 0) {
      resEl.innerHTML = `<p class="text-xs text-slate-400 text-center py-6">No results found for "${escapeHtml(rawQuery)}".</p>`;
      return;
    }

    const userCards = matchedUsers
      .slice(0, 20)
      .map((u) => {
        const avatar = sanitizeUrl(u.pfp, buildAvatarFallback(u.name));
        const badge = u.isVerified ? getVerifiedBadgeMarkup(14) : '';
        const actionLabel = appState.currentSearchMode === 'newchat' ? 'Chat' : 'Profile';
        return `
          <div class="sy-preserved-card p-3 rounded-2xl bg-[#18181b] border border-zinc-800 flex items-center justify-between gap-3">
            <button type="button" data-search-user="${escapeHtml(u.uid)}" class="flex items-center gap-3 min-w-0 text-left flex-1">
              <img src="${escapeHtml(avatar)}" alt="" class="w-10 h-10 rounded-full object-cover border border-zinc-700 shrink-0">
              <div class="min-w-0">
                <p class="text-xs font-black truncate flex items-center">${escapeHtml(u.name)}${badge}</p>
                <p class="text-[10px] text-slate-400 truncate">@${escapeHtml(u.username)}</p>
              </div>
            </button>
            <button type="button" data-search-action-uid="${escapeHtml(u.uid)}" class="px-3.5 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-bold shrink-0">${actionLabel}</button>
          </div>`;
      })
      .join('');

    const groupCards = matchedGroups
      .slice(0, 10)
      .map((g) => {
        const avatar = sanitizeUrl(g.pfp, buildAvatarFallback(g.name));
        return `
          <button type="button" data-search-group="${escapeHtml(g.id)}" class="sy-preserved-card w-full p-3 rounded-2xl bg-[#18181b] border border-zinc-800 flex items-center gap-3 text-left">
            <img src="${escapeHtml(avatar)}" alt="" class="w-10 h-10 rounded-full object-cover border border-zinc-700 shrink-0">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-black truncate flex items-center">${escapeHtml(g.name)}${g.isVerified ? getVerifiedBadgeMarkup(14) : ''}</p>
              <p class="text-[10px] text-slate-400">Group</p>
            </div>
          </button>`;
      })
      .join('');

    resEl.innerHTML = userCards + groupCards;

    resEl.querySelectorAll<HTMLButtonElement>('[data-search-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.searchUser;
        if (uid) {
          toggleSearch();
          searchHooks.onOpenUserProfile?.(uid);
        }
      });
    });

    resEl.querySelectorAll<HTMLButtonElement>('[data-search-action-uid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.searchActionUid;
        const user = matchedUsers.find((u) => u.uid === uid);
        if (!user) return;
        toggleSearch();
        if (appState.currentSearchMode === 'newchat') {
          searchHooks.onStartChat?.(user.uid, user.name, user.pfp);
        } else {
          searchHooks.onOpenUserProfile?.(user.uid);
        }
      });
    });

    resEl.querySelectorAll<HTMLButtonElement>('[data-search-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gid = btn.dataset.searchGroup;
        if (gid) {
          toggleSearch();
          searchHooks.onOpenGroupProfile?.(gid);
        }
      });
    });
  } catch (err) {
    if (requestToken !== searchRequestToken) return;
    console.error('Search error:', err);
    resEl.innerHTML = `<p class="text-xs text-red-500 text-center py-6">Search failed. Please try again.</p>`;
  }
}

export function setupSearchHandlers(): void {
  const debounced = debounce(() => {
    void performSearch();
  }, 260);

  ['search-input-global', 'search-input-newchat'].forEach((id) => {
    const input = document.getElementById(id) as HTMLInputElement | null;
    input?.addEventListener('input', debounced);
    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void performSearch();
    });
  });
}
