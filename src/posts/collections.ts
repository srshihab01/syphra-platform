import { get, ref, set } from 'firebase/database';
import { appState } from '../app/state';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { rtdb } from '../firebase/client';
import type { PostRecord, SavedCollection, SavedCollectionItem } from '../types/models';
import { buildAvatarFallback, escapeHtml, getRelativeTimeString, sanitizeUrl } from '../utils/sanitize';

const MAX_ITEMS_PER_COLLECTION = 10;
const LEGACY_SAVED_KEY = 'syphra_saved_posts';

let activeSaveTarget: { postId: string; authorUid: string } | null = null;
let activeViewingCollectionId: string | null = null;
let collectionsHooks: {
  onOpenPostDetail?: (postId: string, authorUid: string) => void;
} = {};

export function configureCollectionsHooks(hooks: {
  onOpenPostDetail?: (postId: string, authorUid: string) => void;
}): void {
  collectionsHooks = { ...collectionsHooks, ...hooks };
}

function getStorageKey(uid?: string): string {
  return `syphra_saved_collections_${uid || appState.myData?.uid || 'guest'}`;
}

export function readSavedCollections(uid?: string): SavedCollection[] {
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter((c): c is SavedCollection => Boolean(c && typeof c === 'object' && 'id' in c && 'name' in c))
          .map((c) => ({
            ...c,
            items: c.items && typeof c.items === 'object' ? c.items : {},
          }));
      }
    }
  } catch {
    // ignore storage parse failure
  }
  return [];
}

function writeSavedCollections(collections: SavedCollection[], uid?: string): void {
  try {
    localStorage.setItem(getStorageKey(uid), JSON.stringify(collections));
  } catch {
    // ignore storage quota errors
  }

  // Keep legacy saved ID set synced for backwards compatibility
  try {
    const savedIds = new Set<string>();
    collections.forEach((col) => {
      Object.values(col.items || {}).forEach((item) => {
        if (item.postId) savedIds.add(item.postId);
      });
    });
    localStorage.setItem(LEGACY_SAVED_KEY, JSON.stringify(Array.from(savedIds)));
  } catch {
    // ignore
  }
}

async function persistCollectionsToServer(collections: SavedCollection[], uid?: string): Promise<void> {
  const targetUid = uid || appState.myData?.uid;
  if (!targetUid || !rtdb) return;
  try {
    const map: Record<string, SavedCollection> = {};
    collections.forEach((col) => {
      map[col.id] = col;
    });
    await set(ref(rtdb, `users/${targetUid}/savedCollections`), map);
  } catch {
    // non-fatal offline/local fallback
  }
}

export async function syncSavedCollectionsFromServer(uid?: string): Promise<void> {
  const targetUid = uid || appState.myData?.uid;
  if (!targetUid || !rtdb) return;
  try {
    const snap = await get(ref(rtdb, `users/${targetUid}/savedCollections`));
    if (snap.exists()) {
      const val = snap.val() as Record<string, Partial<SavedCollection>>;
      const list: SavedCollection[] = Object.entries(val)
        .filter(([, c]) => Boolean(c && c.name))
        .map(([id, c]) => ({
          id: c.id || id,
          name: String(c.name || 'Saved'),
          createdAt: Number(c.createdAt || Date.now()),
          updatedAt: Number(c.updatedAt || Date.now()),
          items: c.items && typeof c.items === 'object' ? (c.items as Record<string, SavedCollectionItem>) : {},
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      writeSavedCollections(list, targetUid);
      syncFeedBookmarkIcons();
    }
  } catch {
    // ignore network failure
  }
}

export function isPostSavedInAnyCollection(postId: string): boolean {
  if (!postId) return false;
  const cols = readSavedCollections();
  return cols.some((col) =>
    Object.values(col.items || {}).some((item) => item.postId === postId),
  );
}

export function syncFeedBookmarkIcons(postId?: string): void {
  document.querySelectorAll<HTMLButtonElement>('[data-feed-bookmark]').forEach((btn) => {
    const id = btn.dataset.feedBookmark || '';
    if (postId && id !== postId) return;
    const saved = isPostSavedInAnyCollection(id);
    btn.classList.toggle('text-blue-500', saved);
    btn.innerHTML = `<i class="${saved ? 'fas' : 'far'} fa-bookmark text-xs"></i>`;
  });
  document.querySelectorAll<HTMLButtonElement>('[data-reel-bookmark]').forEach((btn) => {
    const id = btn.dataset.reelBookmark || '';
    if (postId && id !== postId) return;
    const saved = isPostSavedInAnyCollection(id);
    const iconWrap = btn.querySelector<HTMLElement>(`#reel-save-icon-${id}`) || btn;
    iconWrap.innerHTML = saved
      ? '<i class="fas fa-bookmark text-blue-400"></i>'
      : '<i class="far fa-bookmark"></i>';
  });
}

function buildCollectionItemSnapshot(postId: string, authorUid: string): SavedCollectionItem {
  const key = `${authorUid}_${postId}`;
  const post: PostRecord | undefined = appState.postsRegistry[key];
  const cachedAuthor = appState.usersCache.get(authorUid);
  return {
    postId,
    authorUid,
    savedAt: Date.now(),
    caption: post?.caption || '',
    type: post?.type || 'text',
    url: post?.url || '',
    thumbnail: post?.thumbnail || '',
    authorName: cachedAuthor?.name || (authorUid === appState.myData?.uid ? appState.myData.name : ''),
    authorPfp: cachedAuthor?.pfp || (authorUid === appState.myData?.uid ? appState.myData.pfp : ''),
  };
}

function renderSaveCollectionSheetList(): void {
  const listEl = document.getElementById('save-collection-list');
  if (!listEl || !activeSaveTarget) return;

  const { postId, authorUid } = activeSaveTarget;
  const key = `${authorUid}_${postId}`;
  const collections = readSavedCollections();

  if (collections.length === 0) {
    listEl.innerHTML = `
      <div class="py-5 px-3 text-center rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
        <p class="text-xs font-bold text-[var(--sy-text-secondary)]">No collections yet</p>
        <p class="text-[11px] text-[var(--sy-text-muted)] mt-1">Create your first collection below to save this post.</p>
      </div>`;
    return;
  }

  listEl.innerHTML = collections
    .map((col) => {
      const itemsObj = col.items || {};
      const itemCount = Object.keys(itemsObj).length;
      const isInCol = Boolean(itemsObj[key]);
      return `
        <button
          type="button"
          data-select-collection="${escapeHtml(col.id)}"
          class="w-full p-3 rounded-2xl bg-[var(--sy-bg)] border ${isInCol ? 'border-blue-500 bg-blue-600/10' : 'border-[var(--sy-border)]'} flex items-center justify-between gap-3 hover:bg-[var(--sy-surface-muted)] transition text-left"
        >
          <div class="flex items-center gap-3 min-w-0">
            <span class="w-9 h-9 rounded-xl ${isInCol ? 'bg-blue-600 text-white' : 'bg-[var(--sy-surface-muted)] text-blue-500'} flex items-center justify-center shrink-0">
              <i class="fas ${isInCol ? 'fa-bookmark' : 'fa-folder'} text-xs"></i>
            </span>
            <div class="min-w-0">
              <p class="text-xs font-extrabold truncate">${escapeHtml(col.name)}</p>
              <p class="text-[10px] text-[var(--sy-text-muted)] font-semibold">${itemCount} ${itemCount === 1 ? 'post' : 'posts'}</p>
            </div>
          </div>
          <span class="text-xs font-extrabold ${isInCol ? 'text-blue-500' : 'text-[var(--sy-text-muted)]'} shrink-0">
            ${isInCol ? 'Saved' : 'Save'}
          </span>
        </button>`;
    })
    .join('');

  listEl.querySelectorAll<HTMLButtonElement>('[data-select-collection]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colId = btn.dataset.selectCollection;
      if (colId) void togglePostInCollection(colId, postId, authorUid);
    });
  });
}

export function openSaveToCollectionSheet(postId: string, authorUid: string): void {
  activeSaveTarget = { postId, authorUid };
  const nameInput = document.getElementById('save-collection-new-name') as HTMLInputElement | null;
  if (nameInput) nameInput.value = '';
  renderSaveCollectionSheetList();
  openBottomSheet('sheet-save-collection');
}

export async function togglePostInCollection(
  collectionId: string,
  postId: string,
  authorUid: string,
): Promise<boolean> {
  const collections = readSavedCollections();
  const idx = collections.findIndex((c) => c.id === collectionId);
  if (idx === -1) return false;

  const col = collections[idx];
  const items = { ...(col.items || {}) };
  const itemKey = `${authorUid}_${postId}`;

  if (items[itemKey]) {
    delete items[itemKey];
    collections[idx] = { ...col, items, updatedAt: Date.now() };
    writeSavedCollections(collections);
    syncFeedBookmarkIcons(postId);
    renderSaveCollectionSheetList();
    showToast(`Removed from "${col.name}"`, 'info');
    void persistCollectionsToServer(collections);
    return true;
  }

  // Enforce max 10 saved items per collection silently (only notify when limit is reached)
  if (Object.keys(items).length >= MAX_ITEMS_PER_COLLECTION) {
    showToast(
      `"${col.name}" has reached its limit (10 posts max). Create a new collection to save more.`,
      'warning',
    );
    return false;
  }

  items[itemKey] = buildCollectionItemSnapshot(postId, authorUid);
  collections[idx] = { ...col, items, updatedAt: Date.now() };
  writeSavedCollections(collections);
  syncFeedBookmarkIcons(postId);
  renderSaveCollectionSheetList();
  showToast(`Saved to "${col.name}"`, 'success');
  void persistCollectionsToServer(collections);
  return true;
}

export async function createCollectionAndSaveActivePost(): Promise<void> {
  const input = document.getElementById('save-collection-new-name') as HTMLInputElement | null;
  const rawName = input?.value.trim() ?? '';
  if (!rawName) {
    showToast('Enter a collection name.', 'warning');
    input?.focus();
    return;
  }

  const name = rawName.slice(0, 40);
  const collections = readSavedCollections();
  const existing = collections.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    if (activeSaveTarget) {
      await togglePostInCollection(existing.id, activeSaveTarget.postId, activeSaveTarget.authorUid);
    }
    if (input) input.value = '';
    return;
  }

  const newId = `col_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  const items: Record<string, SavedCollectionItem> = {};
  if (activeSaveTarget) {
    const itemKey = `${activeSaveTarget.authorUid}_${activeSaveTarget.postId}`;
    items[itemKey] = buildCollectionItemSnapshot(activeSaveTarget.postId, activeSaveTarget.authorUid);
  }

  const nextCollections: SavedCollection[] = [{ id: newId, name, createdAt: now, updatedAt: now, items }, ...collections];
  writeSavedCollections(nextCollections);
  if (input) input.value = '';
  if (activeSaveTarget) {
    syncFeedBookmarkIcons(activeSaveTarget.postId);
    showToast(`Saved to "${name}"`, 'success');
  } else {
    showToast(`Collection "${name}" created`, 'success');
  }
  renderSaveCollectionSheetList();
  void persistCollectionsToServer(nextCollections);
  closeBottomSheet('sheet-save-collection');
}

export function openSavedCollectionsSubPage(): void {
  activeViewingCollectionId = null;
  renderSavedCollectionsSubPage();
  document.getElementById('screen-settings-collections')?.classList.remove('hidden');
}

export function handleCollectionsBackClick(): void {
  if (activeViewingCollectionId) {
    activeViewingCollectionId = null;
    renderSavedCollectionsSubPage();
    return;
  }
  document.getElementById('screen-settings-collections')?.classList.add('hidden');
}

export async function createCollectionFromSettings(): Promise<void> {
  const input = document.getElementById('settings-new-collection-name') as HTMLInputElement | null;
  const rawName = input?.value.trim() ?? '';
  if (!rawName) {
    showToast('Enter a collection name.', 'warning');
    input?.focus();
    return;
  }

  const name = rawName.slice(0, 40);
  const collections = readSavedCollections();
  if (collections.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
    showToast('A collection with this name already exists.', 'info');
    return;
  }

  const newId = `col_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  const next: SavedCollection[] = [{ id: newId, name, createdAt: now, updatedAt: now, items: {} }, ...collections];
  writeSavedCollections(next);
  if (input) input.value = '';
  renderSavedCollectionsSubPage();
  showToast(`Collection "${name}" created`, 'success');
  void persistCollectionsToServer(next);
}

export function renderSavedCollectionsSubPage(): void {
  const titleEl = document.getElementById('collections-page-title');
  const createRow = document.getElementById('collections-create-bar');
  const bodyEl = document.getElementById('collections-page-body');
  if (!bodyEl) return;

  const collections = readSavedCollections();

  if (!activeViewingCollectionId) {
    if (titleEl) titleEl.textContent = 'Saved Collections';
    createRow?.classList.remove('hidden');

    if (collections.length === 0) {
      bodyEl.innerHTML = `
        <div class="py-16 px-6 text-center space-y-2">
          <div class="w-14 h-14 mx-auto rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] flex items-center justify-center text-blue-500 text-xl">
            <i class="far fa-bookmark"></i>
          </div>
          <p class="text-sm font-black">No Saved Collections</p>
          <p class="text-xs text-[var(--sy-text-muted)]">Tap the bookmark button on any post to create a collection and save posts here.</p>
        </div>`;
      return;
    }

    bodyEl.innerHTML = `
      <div class="grid grid-cols-1 gap-2.5">
        ${collections
          .map((col) => {
            const entries = Object.values(col.items || {}).sort((a, b) => b.savedAt - a.savedAt);
            const coverUrl = sanitizeUrl(entries.find((e) => e.thumbnail || e.url)?.thumbnail || entries.find((e) => e.url)?.url || '');
            return `
              <div class="p-3.5 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] flex items-center justify-between gap-3">
                <button type="button" data-open-col="${escapeHtml(col.id)}" class="flex items-center gap-3 min-w-0 flex-1 text-left">
                  ${
                    coverUrl
                      ? `<img src="${escapeHtml(coverUrl)}" alt="" class="w-12 h-12 rounded-xl object-cover border border-[var(--sy-border)] shrink-0 bg-[var(--sy-surface-muted)]">`
                      : `<span class="w-12 h-12 rounded-xl bg-blue-600/10 text-blue-500 flex items-center justify-center shrink-0"><i class="fas fa-folder text-base"></i></span>`
                  }
                  <div class="min-w-0">
                    <p class="text-sm font-extrabold truncate">${escapeHtml(col.name)}</p>
                    <p class="text-[11px] text-[var(--sy-text-muted)] font-semibold">${entries.length} saved ${entries.length === 1 ? 'post' : 'posts'}</p>
                  </div>
                </button>
                <button type="button" data-delete-col="${escapeHtml(col.id)}" aria-label="Delete collection" class="w-9 h-9 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500/20 flex items-center justify-center shrink-0">
                  <i class="fas fa-trash-alt text-xs"></i>
                </button>
              </div>`;
          })
          .join('')}
      </div>`;

    bodyEl.querySelectorAll<HTMLButtonElement>('[data-open-col]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeViewingCollectionId = btn.dataset.openCol || null;
        renderSavedCollectionsSubPage();
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>('[data-delete-col]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const colId = btn.dataset.deleteCol;
        if (!colId) return;
        const ok = await openConfirmSheet({
          title: 'Delete Collection?',
          message: 'This removes the collection and all saved bookmarks inside it.',
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        const next = readSavedCollections().filter((c) => c.id !== colId);
        writeSavedCollections(next);
        syncFeedBookmarkIcons();
        renderSavedCollectionsSubPage();
        showToast('Collection deleted', 'info');
        void persistCollectionsToServer(next);
      });
    });
    return;
  }

  const activeCol = collections.find((c) => c.id === activeViewingCollectionId);
  if (!activeCol) {
    activeViewingCollectionId = null;
    renderSavedCollectionsSubPage();
    return;
  }

  if (titleEl) titleEl.textContent = activeCol.name;
  createRow?.classList.add('hidden');

  const items = Object.entries(activeCol.items || {}).sort((a, b) => b[1].savedAt - a[1].savedAt);
  if (items.length === 0) {
    bodyEl.innerHTML = `
      <div class="py-16 px-6 text-center space-y-2">
        <p class="text-sm font-black">Empty Collection</p>
        <p class="text-xs text-[var(--sy-text-muted)]">Save posts from your feed into "${escapeHtml(activeCol.name)}".</p>
      </div>`;
    return;
  }

  bodyEl.innerHTML = `
    <div class="space-y-2.5">
      ${items
        .map(([itemKey, item]) => {
          const thumb = sanitizeUrl(item.thumbnail || (item.type === 'image' ? item.url : '') || '');
          const pfp = sanitizeUrl(item.authorPfp, buildAvatarFallback(item.authorName || 'User'));
          return `
            <div class="p-3 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] flex items-center justify-between gap-3">
              <button type="button" data-open-saved-post="${escapeHtml(item.postId)}" data-open-saved-author="${escapeHtml(item.authorUid)}" class="flex items-center gap-3 min-w-0 flex-1 text-left">
                ${
                  thumb
                    ? `<img src="${escapeHtml(thumb)}" alt="" class="w-12 h-12 rounded-xl object-cover shrink-0 bg-[var(--sy-surface-muted)]">`
                    : `<img src="${escapeHtml(pfp)}" alt="" class="w-12 h-12 rounded-xl object-cover shrink-0 bg-[var(--sy-surface-muted)]">`
                }
                <div class="min-w-0 flex-1">
                  <p class="text-xs font-extrabold truncate">${escapeHtml(item.authorName && !['syphra user', 'none', 'null', 'undefined'].includes(item.authorName.trim().toLowerCase()) ? item.authorName : 'Saved Post')}</p>
                  <p class="text-[11px] text-[var(--sy-text-secondary)] truncate mt-0.5">${escapeHtml(item.caption || (item.type === 'video' || item.type === 'reel' ? 'Video post' : item.type === 'image' ? 'Photo post' : 'Text post'))}</p>
                  <p class="text-[10px] text-[var(--sy-text-muted)] mt-0.5">Saved ${escapeHtml(getRelativeTimeString(item.savedAt))}</p>
                </div>
              </button>
              <button type="button" data-remove-saved-key="${escapeHtml(itemKey)}" aria-label="Remove from collection" class="w-8 h-8 rounded-xl bg-[var(--sy-surface-muted)] hover:bg-red-500/15 text-[var(--sy-text-muted)] hover:text-red-500 flex items-center justify-center shrink-0">
                <i class="fas fa-times text-xs"></i>
              </button>
            </div>`;
        })
        .join('')}
    </div>`;

  bodyEl.querySelectorAll<HTMLButtonElement>('[data-open-saved-post]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pId = btn.dataset.openSavedPost;
      const aUid = btn.dataset.openSavedAuthor;
      if (pId && aUid) {
        collectionsHooks.onOpenPostDetail?.(pId, aUid);
      }
    });
  });

  bodyEl.querySelectorAll<HTMLButtonElement>('[data-remove-saved-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const itemKey = btn.dataset.removeSavedKey;
      if (!itemKey) return;
      const cols = readSavedCollections();
      const idx = cols.findIndex((c) => c.id === activeCol.id);
      if (idx === -1) return;
      const nextItems = { ...(cols[idx].items || {}) };
      const removed = nextItems[itemKey];
      delete nextItems[itemKey];
      cols[idx] = { ...cols[idx], items: nextItems, updatedAt: Date.now() };
      writeSavedCollections(cols);
      syncFeedBookmarkIcons(removed?.postId);
      renderSavedCollectionsSubPage();
      showToast(`Removed from "${activeCol.name}"`, 'info');
      void persistCollectionsToServer(cols);
    });
  });
}
