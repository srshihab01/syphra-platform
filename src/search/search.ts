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
      resEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-6">Enter a name, username, or phone number to search.</p>`;
    }
  }
}

function collectCachedProfiles(): UserProfile[] {
  const results: UserProfile[] = [];
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('syphra_users_cache_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { users?: Record<string, UserProfile> };
        if (parsed?.users && typeof parsed.users === 'object') {
          Object.values(parsed.users).forEach((u) => {
            if (u?.uid) results.push(u);
          });
        }
      }
    }
  } catch {
    // ignore corrupt cache
  }
  return results;
}

function matchesUserQuery(u: Partial<UserProfile> | null | undefined, q: string, rawQuery: string): boolean {
  if (!u?.uid) return false;
  const cleanQ = q.replace(/^@+/, '');
  const nameMatch = Boolean(u.name?.toLowerCase().includes(cleanQ));
  const userMatch = Boolean(u.username?.toLowerCase().includes(cleanQ));
  const digits = rawQuery.replace(/\D+/g, '');
  const phoneMatch = Boolean(u.phone && (u.phone.includes(rawQuery) || (digits.length >= 4 && u.phone.replace(/\D+/g, '').includes(digits))));
  const emailMatch = Boolean(u.email && u.email.toLowerCase() === q);
  return nameMatch || userMatch || phoneMatch || emailMatch;
}

async function fetchCandidateUserIds(myUid: string, rawQuery: string, q: string): Promise<Set<string>> {
  const uids = new Set<string>();
  const cleanHandle = q.replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  const cleanDigits = rawQuery.replace(/\D+/g, '');

  const tasks: Array<Promise<void>> = [];

  if (cleanHandle.length >= 2) {
    tasks.push(
      get(ref(rtdb, `username_index/${cleanHandle}`))
        .then((snap) => {
          const val = snap.exists() ? String(snap.val() || '') : '';
          if (val && val !== myUid) uids.add(val);
        })
        .catch(() => undefined),
    );
  }

  if (cleanDigits.length >= 6) {
    tasks.push(
      get(ref(rtdb, `phone_index/${cleanDigits}`))
        .then((snap) => {
          const val = snap.exists() ? String(snap.val() || '') : '';
          if (val && val !== myUid) uids.add(val);
        })
        .catch(() => undefined),
    );
    if (!rawQuery.startsWith('+')) {
      tasks.push(
        get(ref(rtdb, `phone_index/+${cleanDigits}`))
          .then((snap) => {
            const val = snap.exists() ? String(snap.val() || '') : '';
            if (val && val !== myUid) uids.add(val);
          })
          .catch(() => undefined),
      );
    }
  }

  // Contacts, following, followers, recent post authors, and story owners (all readable under hardened rules)
  const keySources = [`user_chats/${myUid}`, `follows/${myUid}`, `followers/${myUid}`, 'posts', 'stories'];
  keySources.forEach((path) => {
    tasks.push(
      get(ref(rtdb, path))
        .then((snap) => {
          if (!snap.exists()) return;
          const val = snap.val() as Record<string, unknown>;
          Object.keys(val).forEach((key) => {
            if (key && key !== myUid && !key.startsWith('-') && key !== 'nexgen_broadcast') {
              uids.add(key);
            }
          });
        })
        .catch(() => undefined),
    );
  });

  await Promise.all(tasks);
  return uids;
}

async function resolveUsersForSearch(myUid: string, rawQuery: string, q: string): Promise<UserProfile[]> {
  // Fast path: try direct root read (works only if RTDB rules allow it)
  try {
    const usersSnap = await get(ref(rtdb, 'users'));
    if (usersSnap.exists()) {
      const matched: UserProfile[] = [];
      const allUsers = Object.values(usersSnap.val() as Record<string, UserProfile>);
      allUsers.forEach((u) => {
        if (!u?.uid || u.uid === myUid) return;
        if (matchesUserQuery(u, q, rawQuery)) {
          matched.push(u);
          appState.usersCache.set(u.uid, u);
        }
      });
      return matched;
    }
  } catch {
    // Hardened RTDB rules deny reading /users root so private fields like two_factor_pass stay protected.
    // Fall back to exact indexes + known social/feed/story UIDs.
  }

  const matchedMap = new Map<string, UserProfile>();

  // 1. Seed from local persistent display cache immediately
  collectCachedProfiles().forEach((u) => {
    if (u.uid !== myUid && matchesUserQuery(u, q, rawQuery)) {
      matchedMap.set(u.uid, u);
    }
  });

  // 2. Discover candidate UIDs from exact username/phone indexes & readable collections
  const candidateUids = await fetchCandidateUserIds(myUid, rawQuery, q);
  const uidList = Array.from(candidateUids).slice(0, 60);

  const hydrated = await Promise.all(
    uidList.map(async (uid) => {
      const cached = appState.usersCache.get(uid);
      if (cached && cached.name) return cached;
      try {
        const snap = await get(ref(rtdb, `users/${uid}`));
        if (!snap.exists()) return null;
        const val = snap.val() as Partial<UserProfile>;
        const profile: UserProfile = {
          uid: val.uid || uid,
          name: (val.name || val.username || '').trim(),
          username: (val.username || uid.slice(0, 6)).trim(),
          phone: typeof val.phone === 'string' ? val.phone : '',
          email: typeof val.email === 'string' ? val.email : '',
          bio: typeof val.bio === 'string' ? val.bio : '',
          pfp: typeof val.pfp === 'string' ? val.pfp : '',
          joined: Number(val.joined) || Date.now(),
          isVerified: Boolean(val.isVerified),
        };
        if (profile.name) {
          appState.usersCache.set(uid, profile);
          return profile;
        }
      } catch {
        // ignore unreadable profile
      }
      return null;
    }),
  );

  hydrated.forEach((u) => {
    if (u && u.uid !== myUid && matchesUserQuery(u, q, rawQuery)) {
      matchedMap.set(u.uid, u);
    }
  });

  return Array.from(matchedMap.values());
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
    resEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-6">Enter a name, username, or phone number to search.</p>`;
    return;
  }

  resEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-6"><i class="fas fa-spinner fa-spin mr-1.5"></i> Searching...</p>`;

  try {
    const searchJoinedGroups = async (): Promise<GroupRecord[]> => {
      if (searchMode !== 'global') return [];
      const chatsSnap = await get(ref(rtdb, `user_chats/${myUid}`)).catch(() => null);
      if (!chatsSnap || !chatsSnap.exists()) return [];
      const groupIds = Object.keys(chatsSnap.val() as Record<string, unknown>).filter((id) => id.startsWith('-')).slice(0, 40);
      if (groupIds.length === 0) return [];
      const cleanQ = q.replace(/^@+/, '');
      const snaps = await Promise.all(
        groupIds.map((gid) => get(ref(rtdb, `groups/${gid}`)).catch(() => null)),
      );
      const out: GroupRecord[] = [];
      snaps.forEach((snap, idx) => {
        if (!snap || !snap.exists()) return;
        const g = snap.val() as Omit<GroupRecord, 'id'>;
        if (g?.name?.toLowerCase().includes(cleanQ)) {
          out.push({ id: groupIds[idx], ...g });
        }
      });
      return out;
    };

    const [matchedUsers, matchedGroups] = await Promise.all([
      resolveUsersForSearch(myUid, rawQuery, q),
      searchJoinedGroups(),
    ]);
    if (requestToken !== searchRequestToken) return;

    if (matchedUsers.length === 0 && matchedGroups.length === 0) {
      resEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-6">No results found for "${escapeHtml(rawQuery)}".</p>`;
      return;
    }

    const userCards = matchedUsers
      .slice(0, 20)
      .map((u) => {
        const displayName = u.name || u.username;
        const avatar = sanitizeUrl(u.pfp, buildAvatarFallback(displayName));
        const badge = u.isVerified ? getVerifiedBadgeMarkup(14) : '';
        const actionLabel = appState.currentSearchMode === 'newchat' ? 'Chat' : 'Profile';
        return `
          <div class="p-3 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] flex items-center justify-between gap-3">
            <button type="button" data-search-user="${escapeHtml(u.uid)}" class="flex items-center gap-3 min-w-0 text-left flex-1">
              <img src="${escapeHtml(avatar)}" alt="" class="w-10 h-10 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
              <div class="min-w-0">
                <p class="text-xs font-black inline-flex items-center min-w-0 max-w-full text-[var(--sy-text)]"><span class="truncate leading-tight">${escapeHtml(displayName)}</span>${badge}</p>
                <p class="text-[10px] text-[var(--sy-text-muted)] truncate">@${escapeHtml(u.username)}</p>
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
          <button type="button" data-search-group="${escapeHtml(g.id)}" class="w-full p-3 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] flex items-center gap-3 text-left">
            <img src="${escapeHtml(avatar)}" alt="" class="w-10 h-10 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-black inline-flex items-center min-w-0 max-w-full text-[var(--sy-text)]"><span class="truncate leading-tight">${escapeHtml(g.name)}</span>${g.isVerified ? getVerifiedBadgeMarkup(14) : ''}</p>
              <p class="text-[10px] text-[var(--sy-text-muted)]">Group</p>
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
          searchHooks.onStartChat?.(user.uid, user.name || user.username, user.pfp);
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
