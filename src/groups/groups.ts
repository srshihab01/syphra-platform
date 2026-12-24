import { get, onValue, push, ref, remove, set, update } from 'firebase/database';
import { appState, BRAND_FALLBACK_ICON } from '../app/state';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { showToast } from '../components/toast';
import { buildShareUrl } from '../utils/shareLinks';
import { rtdb } from '../firebase/client';
import { pushAppNotification } from '../notifications/notifications';
import { extractModerationFrames, scheduleThreePassSafetyCheck } from '../moderation/safetyGuard';
import { getCachedUserProfile } from '../posts/posts';
import type { ChatMessage, GroupRecord, UserProfile } from '../types/models';
import { openSafeFilePicker, uploadMediaFile } from '../utils/media';
import { requireOnline, runLockedAction } from '../utils/network';
import {
  buildAvatarFallback,
  escapeHtml,
  formatFriendlyError,
  getVerifiedBadgeMarkup,
  linkifyText,
  sanitizeUrl,
} from '../utils/sanitize';

let groupProfileToken = 0;
let groupListToken = 0;
let groupAdminListToken = 0;

export interface GroupsHooks {
  onOpenChat?: (groupId: string, name: string, pfp: string) => void;
  onOpenUserProfile?: (uid: string) => void;
  onCropGroupAvatar?: (file: File, groupId: string) => void;
}

let groupsHooks: GroupsHooks = {};

export function configureGroupsHooks(hooks: GroupsHooks): void {
  groupsHooks = { ...groupsHooks, ...hooks };
}

export function hasGroupPermission(
  grp: Partial<GroupRecord> | null | undefined,
  uid: string,
  requiredRole: 'admin' | 'owner',
): boolean {
  if (!grp || !uid) return false;
  if (grp.owner === uid) return true;
  if (requiredRole === 'owner') return false;
  return Boolean(grp.admins?.[uid]);
}

export async function verifyGroupAuthority(
  groupId: string,
  requiredRole: 'admin' | 'owner',
): Promise<GroupRecord | null> {
  const myUid = appState.myData?.uid;
  if (!myUid || !groupId) return null;
  if (!rtdb) {
    showToast('Server problem. Please try again later.', 'error');
    return null;
  }
  const snap = await get(ref(rtdb, `groups/${groupId}`));
  if (!snap.exists()) {
    showToast('Group not found.', 'error');
    return null;
  }
  const grp = { id: groupId, ...(snap.val() as Omit<GroupRecord, 'id'>) };
  if (!hasGroupPermission(grp, myUid, requiredRole)) {
    showToast(
      requiredRole === 'owner'
        ? 'Only the group owner can perform this action.'
        : 'Permission denied: Group admins only.',
      'error',
    );
    return null;
  }
  return grp;
}

export function openCreateGroupModal(event?: Event): void {
  event?.stopPropagation();
  document.getElementById('chats-tab-dropdown-menu')?.classList.add('hidden');
  const input = document.getElementById('create-group-name-input') as HTMLInputElement | null;
  if (input) input.value = '';
  openBottomSheet('sheet-create-group');
}

export async function submitCreateGroup(): Promise<void> {
  const myData = appState.myData;
  const input = document.getElementById('create-group-name-input') as HTMLInputElement | null;
  const name = input?.value.trim() ?? '';
  if (!myData || !name) {
    showToast('Please enter a group name.', 'warning');
    return;
  }

  await runLockedAction('group:create', async () => {
    const grpRef = push(ref(rtdb, 'groups'));
    const groupId = grpRef.key;
    if (!groupId) return;

    const pfp = buildAvatarFallback(name);
    const groupData: Omit<GroupRecord, 'id'> = {
      name,
      description: 'Syphra group chat',
      pfp,
      owner: myData.uid,
      createdAt: Date.now(),
      lastMsg: 'Group created',
      time: Date.now(),
      secure: false,
      isVerified: false,
      members: { [myData.uid]: true },
      admins: { [myData.uid]: true },
    };

    await set(grpRef, groupData);
    await set(ref(rtdb, `user_chats/${myData.uid}/${groupId}`), {
      name,
      pfp,
      lastMsg: 'Group created',
      time: Date.now(),
      unread: false,
    });

    closeBottomSheet('sheet-create-group');
    showToast('Group created!', 'success');
    void pushAppNotification({
      recipientUid: myData.uid,
      type: 'system',
      title: 'Group Created',
      body: `You created the group "${name}".`,
      targetId: groupId,
    });
    groupsHooks.onOpenChat?.(groupId, name, pfp);
  });
}

export function applyGroupProfileRoleVisibility(grp: Partial<GroupRecord>, myUid: string): void {
  const isOwner = hasGroupPermission(grp, myUid, 'owner');
  const isAdmin = hasGroupPermission(grp, myUid, 'admin');

  document.getElementById('gp-pfp-edit-btn')?.classList.toggle('hidden', !isAdmin);
  document.getElementById('gp-buttons-container')?.classList.toggle('hidden', !isAdmin);
  // Strict RBAC: regular non-admin members NEVER see add-member or admin controls
  document.getElementById('gp-add-member-btn')?.classList.toggle('hidden', !isAdmin);
  document.getElementById('group-admin-manage-admins-btn')?.classList.toggle('hidden', !isOwner);
  document.getElementById('group-owner-bluetick-btn')?.classList.toggle('hidden', !isOwner);
}

export function closeGroupProfileModal(): void {
  groupProfileToken += 1;
  appState.listeners.unregister('group:profile');
  appState.activeGroupId = null;
  document.getElementById('modal-group-profile')?.classList.add('hidden');
  const photosGrid = document.getElementById('gp-posts-grid');
  const videosGrid = document.getElementById('gp-videos-grid');
  if (photosGrid) photosGrid.innerHTML = '';
  if (videosGrid) videosGrid.innerHTML = '';
}

export async function shareActiveGroupLink(): Promise<void> {
  const groupId = appState.activeGroupId;
  if (!groupId) return;
  const url = buildShareUrl('group', groupId);
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      showToast('Group link copied!', 'success');
      return;
    }
    if (navigator.share) {
      await navigator.share({ title: 'Join this group on Syphra', url });
      return;
    }
    showToast(url, 'info');
  } catch {
    showToast('Unable to copy link automatically.', 'info');
  }
}

export function openGroupProfile(groupId: string): void {
  const myUid = appState.myData?.uid;
  const modal = document.getElementById('modal-group-profile');
  if (!modal || !myUid) return;

  const token = ++groupProfileToken;
  appState.listeners.unregister('group:profile');
  appState.activeGroupId = groupId;

  const headerName = document.getElementById('gp-header-name');
  const nameEl = document.getElementById('gp-name');
  const ownerEl = document.getElementById('gp-owner-name');
  const descEl = document.getElementById('gp-description');
  const imgEl = document.getElementById('gp-img') as HTMLImageElement | null;
  const membersEl = document.getElementById('gp-members-count');
  const adminsEl = document.getElementById('gp-admins-count');
  const photosGrid = document.getElementById('gp-posts-grid');
  const videosGrid = document.getElementById('gp-videos-grid');

  if (headerName) headerName.textContent = 'Loading...';
  if (nameEl) nameEl.textContent = 'Loading...';
  if (ownerEl) ownerEl.textContent = 'Owner: ...';
  if (descEl) descEl.textContent = 'Loading group details...';
  if (imgEl) imgEl.src = BRAND_FALLBACK_ICON;
  if (membersEl) membersEl.textContent = '0';
  if (adminsEl) adminsEl.textContent = '0';
  if (photosGrid) photosGrid.innerHTML = `<p class="col-span-3 text-center text-xs text-slate-400 py-8">Loading photos...</p>`;
  if (videosGrid) videosGrid.innerHTML = `<p class="col-span-3 text-center text-xs text-slate-400 py-8">Loading videos...</p>`;
  applyGroupProfileRoleVisibility({ owner: '', admins: {} }, '');
  switchGpProfileSubTab('photos');

  modal.classList.remove('hidden');

  if (!rtdb) return;

  let mediaRequestedForToken = false;
  const unsub = onValue(ref(rtdb, `groups/${groupId}`), async (snap) => {
    if (token !== groupProfileToken || !snap.exists()) return;
    const grp = { id: groupId, ...(snap.val() as Omit<GroupRecord, 'id'>) };

    if (headerName) {
      headerName.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
      headerName.innerHTML = `<span class="truncate leading-tight">${escapeHtml(grp.name)}</span>${grp.isVerified ? getVerifiedBadgeMarkup(14) : ''}`;
    }
    if (nameEl) {
      nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
      nameEl.innerHTML = `<span class="truncate leading-tight">${escapeHtml(grp.name)}</span>${grp.isVerified ? getVerifiedBadgeMarkup(18) : ''}`;
    }
    if (descEl) descEl.innerHTML = grp.description ? linkifyText(grp.description) : 'No group description yet.';
    if (imgEl) imgEl.src = sanitizeUrl(grp.pfp, BRAND_FALLBACK_ICON);
    if (membersEl) membersEl.textContent = String(grp.members ? Object.keys(grp.members).length : 0);
    if (adminsEl) adminsEl.textContent = String(grp.admins ? Object.keys(grp.admins).length : 0);
    applyGroupProfileRoleVisibility(grp, myUid);

    if (!mediaRequestedForToken) {
      mediaRequestedForToken = true;
      const isMember = Boolean(grp.owner === myUid || grp.members?.[myUid] || grp.admins?.[myUid]);
      if (isMember) {
        void loadGroupMediaGrids(groupId, token);
      } else {
        if (photosGrid) {
          photosGrid.innerHTML = `<p class="col-span-3 text-center text-xs text-slate-400 py-8">Only group members can view shared photos.</p>`;
        }
        if (videosGrid) {
          videosGrid.innerHTML = `<p class="col-span-3 text-center text-xs text-slate-400 py-8">Only group members can view shared videos.</p>`;
        }
      }
    }

    const owner = await getCachedUserProfile(grp.owner);
    if (token !== groupProfileToken) return;
    if (ownerEl) ownerEl.textContent = `Owner: ${owner?.name || 'Group Creator'}`;
  });

  appState.listeners.register('group:profile', unsub);
}

async function loadGroupMediaGrids(groupId: string, expectedToken: number): Promise<void> {
  const photosGrid = document.getElementById('gp-posts-grid');
  const videosGrid = document.getElementById('gp-videos-grid');
  if (!photosGrid || !videosGrid || !rtdb) return;

  let snap;
  try {
    snap = await get(ref(rtdb, `group_messages/${groupId}`));
  } catch (err) {
    if (expectedToken !== groupProfileToken) return;
    const raw = String((err as { code?: string; message?: string })?.code || (err instanceof Error ? err.message : '')).toLowerCase();
    const isPermDenied = raw.includes('permission') || raw.includes('denied');
    const msg = isPermDenied
      ? 'Only group members can view shared media.'
      : 'Shared media is unavailable right now.';
    photosGrid.innerHTML = `<p class="col-span-3 text-center text-xs text-slate-400 py-8">${escapeHtml(msg)}</p>`;
    videosGrid.innerHTML = `<p class="col-span-3 text-center text-xs text-slate-400 py-8">${escapeHtml(msg)}</p>`;
    return;
  }

  if (expectedToken !== groupProfileToken) return;
  if (!snap.exists()) {
    photosGrid.innerHTML = `<p class="col-span-3 text-center text-xs text-slate-400 py-8">No shared photos yet.</p>`;
    videosGrid.innerHTML = `<p class="col-span-3 text-center text-xs text-slate-400 py-8">No shared videos yet.</p>`;
    return;
  }

  const msgs = Object.values(snap.val() as Record<string, ChatMessage>).filter((m) => !m.isDeleted && m.mediaUrl);
  const photos = msgs.filter((m) => m.mediaType === 'image');
  const videos = msgs.filter((m) => m.mediaType === 'video');

  photosGrid.innerHTML = photos.length
    ? photos
        .map(
          (m) => `
          <div onclick="openChatMediaFullview('image','${escapeHtml(sanitizeUrl(m.mediaUrl))}')" class="aspect-square bg-zinc-950 rounded-lg overflow-hidden cursor-pointer">
            <img src="${escapeHtml(sanitizeUrl(m.mediaUrl))}" alt="" class="w-full h-full object-cover" loading="lazy">
          </div>`,
        )
        .join('')
    : `<p class="col-span-3 text-center text-xs text-slate-400 py-8">No shared photos yet.</p>`;

  videosGrid.innerHTML = videos.length
    ? videos
        .map(
          (m) => `
          <div onclick="openChatMediaFullview('video','${escapeHtml(sanitizeUrl(m.mediaUrl))}')" class="aspect-square bg-zinc-950 rounded-lg overflow-hidden cursor-pointer relative flex items-center justify-center">
            <video src="${escapeHtml(sanitizeUrl(m.mediaUrl))}" class="w-full h-full object-cover" muted preload="metadata"></video>
            <span class="absolute text-white"><i class="fas fa-play"></i></span>
          </div>`,
        )
        .join('')
    : `<p class="col-span-3 text-center text-xs text-slate-400 py-8">No shared videos yet.</p>`;
}

export function switchGpProfileSubTab(tab: 'photos' | 'videos'): void {
  const photosBtn = document.getElementById('gp-tab-photos-btn');
  const videosBtn = document.getElementById('gp-tab-videos-btn');
  photosBtn?.classList.toggle('border-b-2', tab === 'photos');
  photosBtn?.classList.toggle('border-blue-500', tab === 'photos');
  photosBtn?.classList.toggle('text-slate-400', tab !== 'photos');
  videosBtn?.classList.toggle('border-b-2', tab === 'videos');
  videosBtn?.classList.toggle('border-blue-500', tab === 'videos');
  videosBtn?.classList.toggle('text-slate-400', tab !== 'videos');
  document.getElementById('gp-photos-section')?.classList.toggle('hidden', tab !== 'photos');
  document.getElementById('gp-videos-section')?.classList.toggle('hidden', tab !== 'videos');
}

export async function openGroupMemberListModal(mode: 'members' | 'admins'): Promise<void> {
  const groupId = appState.activeGroupId;
  const titleEl = document.getElementById('group-member-list-title');
  const listEl = document.getElementById('group-member-list-content');
  if (!groupId || !titleEl || !listEl) return;

  const token = ++groupListToken;
  titleEl.textContent = mode === 'admins' ? 'Group Admins' : 'Group Members';
  listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-6">Loading...</p>`;
  openBottomSheet('sheet-group-member-list');

  const snap = await get(ref(rtdb, `groups/${groupId}`));
  if (token !== groupListToken || !snap.exists()) return;
  const grp = snap.val() as GroupRecord;
  const uids = Object.keys((mode === 'admins' ? grp.admins : grp.members) || {});
  const profiles = await Promise.all(uids.map((id) => getCachedUserProfile(id)));
  if (token !== groupListToken) return;

  listEl.innerHTML = uids.length
    ? uids
        .map((id, i) => {
          const u = profiles[i];
          const name = (u?.name || '').trim();
          if (!name || ['syphra user', 'user', 'none', 'null', 'undefined'].includes(name.toLowerCase())) return '';
          const avatar = sanitizeUrl(u?.pfp, buildAvatarFallback(name));
          return `
            <button type="button" onclick="closeBottomSheet('sheet-group-member-list'); viewUserProfile('${escapeHtml(id)}')" class="w-full p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2 text-left">
              <div class="flex items-center gap-2.5 min-w-0">
                <img src="${escapeHtml(avatar)}" alt="" class="w-9 h-9 rounded-full object-cover">
                <span class="text-xs font-bold truncate">${escapeHtml(name)}</span>
              </div>
              ${grp.owner === id ? '<span class="text-[10px] font-black text-blue-500 uppercase">Owner</span>' : ''}
            </button>`;
        })
        .filter(Boolean)
        .join('')
    : `<p class="text-xs text-[var(--sy-text-muted)] text-center py-6">No entries yet.</p>`;
}

export async function openGroupEditInfoModal(): Promise<void> {
  const groupId = appState.activeGroupId;
  if (!groupId) return;
  const grp = await verifyGroupAuthority(groupId, 'admin');
  if (!grp) return;
  (document.getElementById('edit-group-name-input-field') as HTMLInputElement).value = grp.name || '';
  (document.getElementById('edit-group-description-input') as HTMLTextAreaElement).value = grp.description || '';
  openBottomSheet('sheet-group-edit-info');
}

export async function saveEditedGroupInfo(): Promise<void> {
  const groupId = appState.activeGroupId;
  if (!groupId) return;
  const name = (document.getElementById('edit-group-name-input-field') as HTMLInputElement).value.trim();
  const description = (document.getElementById('edit-group-description-input') as HTMLTextAreaElement).value.trim();
  if (!name) {
    showToast('Group name cannot be empty.', 'warning');
    return;
  }

  await runLockedAction(`group:edit:${groupId}`, async () => {
    const grp = await verifyGroupAuthority(groupId, 'admin');
    if (!grp) return;
    await update(ref(rtdb, `groups/${groupId}`), { name, description });
    closeBottomSheet('sheet-group-edit-info');
    showToast('Group info updated!', 'success');
  });
}

export async function openGroupSettingsPage(): Promise<void> {
  const groupId = appState.activeGroupId;
  if (!groupId) return;
  const grp = await verifyGroupAuthority(groupId, 'admin');
  if (!grp) return;

  const isOwner = hasGroupPermission(grp, appState.myData?.uid || '', 'owner');
  document.getElementById('group-admin-manage-admins-btn')?.classList.toggle('hidden', !isOwner);
  document.getElementById('group-owner-bluetick-btn')?.classList.toggle('hidden', !isOwner);
  document.getElementById('screen-group-settings')?.classList.remove('hidden');
}

export function closeGroupSettingsPage(): void {
  document.getElementById('screen-group-settings')?.classList.add('hidden');
}

export async function openGroupOwnerBlueTickModal(): Promise<void> {
  const groupId = appState.activeGroupId;
  if (!groupId) return;
  const grp = await verifyGroupAuthority(groupId, 'owner');
  if (!grp) return;
  const input = document.getElementById('group-blue-tick-details-input') as HTMLTextAreaElement | null;
  if (input) input.value = '';
  openBottomSheet('sheet-group-bluetick');
}

export async function submitGroupBlueTickRequest(): Promise<void> {
  const groupId = appState.activeGroupId;
  const myUid = appState.myData?.uid;
  const details = (document.getElementById('group-blue-tick-details-input') as HTMLTextAreaElement | null)?.value.trim() ?? '';
  if (!groupId || !myUid || details.length < 8) {
    showToast('Please provide group verification details.', 'warning');
    return;
  }

  await runLockedAction(`group:bluetick:${groupId}`, async () => {
    const grp = await verifyGroupAuthority(groupId, 'owner');
    if (!grp) return;
    await set(ref(rtdb, `blue_tick_requests/group_${groupId}`), {
      groupId,
      uid: myUid,
      details,
      status: 'pending',
      time: Date.now(),
    });
    closeBottomSheet('sheet-group-bluetick');
    showToast('Group verification request submitted!', 'success');
  });
}

export async function openAdminPopup(
  action: 'add-member' | 'remove-member' | 'add-admin' | 'restrict-member' | 'unrestrict-member' | 'secure-group',
): Promise<void> {
  const groupId = appState.activeGroupId;
  if (!groupId) return;

  const token = ++groupAdminListToken;
  const requiredRole = action === 'add-admin' ? 'owner' : 'admin';

  if (action === 'remove-member') {
    const el = document.getElementById('group-remove-members-list');
    if (el) el.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading...</p>`;
  } else if (action === 'add-admin') {
    const el = document.getElementById('group-promote-members-list');
    if (el) el.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading...</p>`;
  } else if (action === 'restrict-member') {
    const el = document.getElementById('group-restrict-members-list');
    if (el) el.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading...</p>`;
  } else if (action === 'unrestrict-member') {
    const el = document.getElementById('group-unrestrict-members-list');
    if (el) el.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading...</p>`;
  }

  const grp = await verifyGroupAuthority(groupId, requiredRole);
  if (token !== groupAdminListToken || !grp) return;

  if (action === 'add-member') {
    const searchInput = document.getElementById('group-search-user-input') as HTMLInputElement | null;
    if (searchInput) searchInput.value = '';
    const resEl = document.getElementById('group-search-results');
    if (resEl) resEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading your chat contacts...</p>`;
    openBottomSheet('sheet-admin-add-member');
    void performGroupUserSearch();
    return;
  }

  const memberUids = Object.keys(grp.members || {}).filter((id) => id !== grp.owner);

  if (action === 'secure-group') {
    const toggle = document.getElementById('secure-group-toggle') as HTMLInputElement | null;
    if (toggle) toggle.checked = Boolean(grp.secure);
    openBottomSheet('sheet-admin-secure-group');
    return;
  }

  const profiles = await Promise.all(memberUids.map((id) => getCachedUserProfile(id)));
  if (token !== groupAdminListToken) return;

  if (action === 'remove-member') {
    const list = document.getElementById('group-remove-members-list');
    if (list) {
      list.innerHTML = memberUids.length
        ? memberUids
            .map((id, i) => {
              const name = profiles[i]?.name || 'User';
              return `
                <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between">
                  <span class="text-xs font-bold">${escapeHtml(name)}</span>
                  <button type="button" onclick="removeGroupMember('${escapeHtml(id)}')" class="px-3 py-1 rounded-lg bg-red-600 text-white text-[10px] font-bold">Remove</button>
                </div>`;
            })
            .join('')
        : `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">No removable members.</p>`;
    }
    openBottomSheet('sheet-admin-remove-member');
    return;
  }

  if (action === 'add-admin') {
    const list = document.getElementById('group-promote-members-list');
    if (list) {
      list.innerHTML = memberUids.length
        ? memberUids
            .map((id, i) => {
              const name = profiles[i]?.name || 'User';
              const isAdm = Boolean(grp.admins?.[id]);
              return `
                <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between">
                  <span class="text-xs font-bold">${escapeHtml(name)}</span>
                  <button type="button" onclick="toggleGroupAdminRole('${escapeHtml(id)}')" class="px-3 py-1 rounded-lg ${isAdm ? 'bg-amber-600' : 'bg-blue-600'} text-white text-[10px] font-bold">${isAdm ? 'Demote' : 'Make Admin'}</button>
                </div>`;
            })
            .join('')
        : `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">No members to promote.</p>`;
    }
    openBottomSheet('sheet-admin-add-admin');
    return;
  }

  if (action === 'restrict-member') {
    const list = document.getElementById('group-restrict-members-list');
    if (list) {
      list.innerHTML = memberUids.length
        ? memberUids
            .map((id, i) => {
              const name = profiles[i]?.name || 'User';
              return `
                <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between">
                  <span class="text-xs font-bold">${escapeHtml(name)}</span>
                  <button type="button" onclick="selectRestrictMember('${escapeHtml(id)}','${escapeHtml(name)}')" class="px-3 py-1 rounded-lg bg-amber-600 text-white text-[10px] font-bold">Restrict</button>
                </div>`;
            })
            .join('')
        : `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">No members to restrict.</p>`;
    }
    openBottomSheet('sheet-admin-restrict-member');
    return;
  }

  if (action === 'unrestrict-member') {
    const list = document.getElementById('group-unrestrict-members-list');
    const restrictedIds = Object.keys(grp.restrictions || {});
    if (list) {
      if (restrictedIds.length === 0) {
        list.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">No restricted members.</p>`;
      } else {
        const resProfiles = await Promise.all(restrictedIds.map((id) => getCachedUserProfile(id)));
        if (token !== groupAdminListToken) return;
        list.innerHTML = restrictedIds
          .map((id, i) => {
            const name = resProfiles[i]?.name || 'User';
            return `
              <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between">
                <span class="text-xs font-bold">${escapeHtml(name)}</span>
                <button type="button" onclick="unrestrictGroupMember('${escapeHtml(id)}')" class="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">Unrestrict</button>
              </div>`;
          })
          .join('');
      }
    }
    openBottomSheet('sheet-admin-unrestrict-member');
  }
}

function isDirectChatContactId(partnerId: string, myUid: string): boolean {
  return Boolean(partnerId) && partnerId !== myUid && !partnerId.startsWith('-') && partnerId !== 'nexgen_broadcast';
}

export async function performGroupUserSearch(): Promise<void> {
  const inputEl = document.getElementById('group-search-user-input') as HTMLInputElement | null;
  const q = (inputEl?.value || '').trim().toLowerCase();
  const resEl = document.getElementById('group-search-results');
  const groupId = appState.activeGroupId;
  const myUid = appState.myData?.uid;
  if (!resEl || !groupId || !myUid) return;
  if (!requireOnline()) return;

  const grp = await verifyGroupAuthority(groupId, 'admin');
  if (!grp) return;

  // High-security scope: ONLY load direct contacts from the caller's own chat list (never scan global /users)
  const chatsSnap = await get(ref(rtdb, `user_chats/${myUid}`));
  const rawChats = (chatsSnap.exists() ? chatsSnap.val() : {}) as Record<string, { name?: string; pfp?: string } | null>;
  const contactIds = Object.keys(rawChats).filter((id) => rawChats[id] && isDirectChatContactId(id, myUid));

  if (contactIds.length === 0) {
    resEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-6">No contacts in your chat list yet.</p>`;
    return;
  }

  const profiles = await Promise.all(contactIds.map((uid) => getCachedUserProfile(uid)));
  const contacts: UserProfile[] = contactIds
    .map((uid, idx) => {
      const p = profiles[idx];
      const chatEntry = rawChats[uid];
      if (p) return p;
      const fallbackName = (chatEntry?.name || '').trim();
      if (!fallbackName) return null;
      return {
        uid,
        name: fallbackName,
        username: uid.slice(0, 6),
        phone: '',
        email: '',
        bio: '',
        pfp: chatEntry?.pfp || '',
        joined: Date.now(),
      } as UserProfile;
    })
    .filter((u): u is UserProfile => Boolean(u?.uid));

  const filtered = q
    ? contacts.filter(
        (u) =>
          u.name?.toLowerCase().includes(q) ||
          u.username?.toLowerCase().includes(q) ||
          u.phone?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q),
      )
    : contacts;

  const existingMembers = grp.members || {};

  resEl.innerHTML = filtered.slice(0, 25).length
    ? filtered
        .slice(0, 25)
        .map((u) => {
          const isAlreadyAdded = Boolean(existingMembers[u.uid]);
          const avatar = sanitizeUrl(u.pfp, buildAvatarFallback(u.name));
          const safeBtn = isAlreadyAdded
            ? `<button type="button" data-group-add-uid="${escapeHtml(u.uid)}" disabled aria-disabled="true" class="px-3 py-1 rounded-lg bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] text-[10px] font-bold cursor-not-allowed">Added</button>`
            : `<button type="button" data-group-add-uid="${escapeHtml(u.uid)}" onclick="addMemberToActiveGroup('${escapeHtml(u.uid)}')" class="px-3 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-bold">Add</button>`;
          return `
            <div class="p-2 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <img src="${escapeHtml(avatar)}" alt="" class="w-8 h-8 rounded-full object-cover shrink-0">
                <div class="min-w-0">
                  <p class="text-xs font-bold truncate">${escapeHtml(u.name)}</p>
                  <p class="text-[10px] text-[var(--sy-text-muted)] truncate">@${escapeHtml(u.username || u.uid.slice(0, 6))}</p>
                </div>
              </div>
              ${safeBtn}
            </div>`;
        })
        .join('')
    : `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">No matching contacts in your chat list.</p>`;
}

export async function addMemberToActiveGroup(targetUid: string): Promise<void> {
  const groupId = appState.activeGroupId;
  const myUid = appState.myData?.uid;
  if (!groupId || !targetUid || !myUid) return;

  if (!isDirectChatContactId(targetUid, myUid)) {
    showToast('Only contacts from your chat list can be added.', 'error');
    return;
  }

  await runLockedAction(`group:add:${groupId}:${targetUid}`, async () => {
    const grp = await verifyGroupAuthority(groupId, 'admin');
    if (!grp) return;

    // Prevent adding duplicate / already-added members
    if (grp.members?.[targetUid]) {
      showToast('This user is already in the group.', 'info');
      document.querySelectorAll<HTMLButtonElement>('[data-group-add-uid]').forEach((btn) => {
        if (btn.dataset.groupAddUid === targetUid) {
          btn.disabled = true;
          btn.setAttribute('aria-disabled', 'true');
          btn.textContent = 'Added';
          btn.className = 'px-3 py-1 rounded-lg bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] text-[10px] font-bold cursor-not-allowed';
        }
      });
      return;
    }

    // Strict security check: target MUST exist inside caller's active chat list
    const contactSnap = await get(ref(rtdb, `user_chats/${myUid}/${targetUid}`));
    if (!contactSnap.exists()) {
      showToast('You can only add users who are in your chat list.', 'error');
      return;
    }

    await update(ref(rtdb), {
      [`groups/${groupId}/members/${targetUid}`]: true,
      [`user_chats/${targetUid}/${groupId}`]: {
        name: grp.name,
        pfp: grp.pfp,
        lastMsg: 'Added to group',
        time: Date.now(),
        unread: true,
      },
    });

    document.querySelectorAll<HTMLButtonElement>('[data-group-add-uid]').forEach((btn) => {
      if (btn.dataset.groupAddUid === targetUid) {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
        btn.textContent = 'Added';
        btn.className = 'px-3 py-1 rounded-lg bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] text-[10px] font-bold cursor-not-allowed';
      }
    });
    showToast('Member added to group', 'success');
  });
}

export async function removeGroupMember(targetUid: string): Promise<void> {
  const groupId = appState.activeGroupId;
  if (!groupId || !targetUid) return;

  await runLockedAction(`group:remove:${groupId}:${targetUid}`, async () => {
    const grp = await verifyGroupAuthority(groupId, 'admin');
    if (!grp) return;
    if (targetUid === grp.owner) {
      showToast('Cannot remove the group owner.', 'error');
      return;
    }
    await update(ref(rtdb), {
      [`groups/${groupId}/members/${targetUid}`]: null,
      [`groups/${groupId}/admins/${targetUid}`]: null,
      [`user_chats/${targetUid}/${groupId}`]: null,
    });
    showToast('Member removed', 'info');
    void openAdminPopup('remove-member');
  });
}

export async function toggleGroupAdminRole(targetUid: string): Promise<void> {
  const groupId = appState.activeGroupId;
  if (!groupId || !targetUid) return;

  await runLockedAction(`group:admin:${groupId}:${targetUid}`, async () => {
    const grp = await verifyGroupAuthority(groupId, 'owner');
    if (!grp) return;
    if (targetUid === grp.owner) return;

    const admRef = ref(rtdb, `groups/${groupId}/admins/${targetUid}`);
    const snap = await get(admRef);
    if (snap.exists()) await remove(admRef);
    else await set(admRef, true);
    showToast(snap.exists() ? 'Admin demoted' : 'Promoted to admin', 'success');
    void openAdminPopup('add-admin');
  });
}

export function selectRestrictMember(targetUid: string, name: string): void {
  appState.currentlyRestrictingUid = targetUid;
  const label = document.getElementById('restrict-choices-username');
  if (label) label.textContent = `Restrict ${name} from sending messages`;
  closeBottomSheet('sheet-admin-restrict-member');
  openBottomSheet('sheet-admin-restrict-choices');
}

export async function applyMemberRestriction(minutes: number): Promise<void> {
  const groupId = appState.activeGroupId;
  const targetUid = appState.currentlyRestrictingUid;
  if (!groupId || !targetUid) return;

  await runLockedAction(`group:restrict:${groupId}:${targetUid}`, async () => {
    const grp = await verifyGroupAuthority(groupId, 'admin');
    if (!grp) return;
    if (targetUid === grp.owner) {
      showToast('Cannot restrict the group owner.', 'error');
      return;
    }

    const always = minutes === -1;
    const until = always ? 0 : Date.now() + minutes * 60 * 1000;
    await set(ref(rtdb, `groups/${groupId}/restrictions/${targetUid}`), { always, until });
    closeBottomSheet('sheet-admin-restrict-choices');
    showToast('Member restricted', 'warning');
  });
}

export async function unrestrictGroupMember(targetUid: string): Promise<void> {
  const groupId = appState.activeGroupId;
  if (!groupId || !targetUid) return;

  await runLockedAction(`group:unrestrict:${groupId}:${targetUid}`, async () => {
    const grp = await verifyGroupAuthority(groupId, 'admin');
    if (!grp) return;
    await remove(ref(rtdb, `groups/${groupId}/restrictions/${targetUid}`));
    showToast('Restriction lifted', 'success');
    void openAdminPopup('unrestrict-member');
  });
}

export async function toggleGroupSecureOnServer(): Promise<void> {
  const groupId = appState.activeGroupId;
  const toggle = document.getElementById('secure-group-toggle') as HTMLInputElement | null;
  if (!groupId || !toggle) return;

  if (!requireOnline()) {
    toggle.checked = !toggle.checked;
    return;
  }

  await runLockedAction(`group:secure:${groupId}`, async () => {
    const grp = await verifyGroupAuthority(groupId, 'admin');
    if (!grp) {
      toggle.checked = !toggle.checked;
      return;
    }
    await set(ref(rtdb, `groups/${groupId}/secure`), toggle.checked);
    showToast(toggle.checked ? 'Secure Mode enabled (Admins only)' : 'Secure Mode disabled', 'info');
  });
}

export function triggerGroupPfpUpload(): void {
  const groupId = appState.activeGroupId;
  if (!groupId || !requireOnline()) return;
  const input = document.getElementById('group-pfp-file-input') as HTMLInputElement | null;
  openSafeFilePicker(input);
}

export async function syncGroupAvatarEverywhere(
  groupId: string,
  newPfp: string,
  knownMembers?: Record<string, boolean>,
): Promise<void> {
  if (!groupId || !newPfp || !rtdb) return;
  let members = knownMembers;
  if (!members) {
    try {
      const snap = await get(ref(rtdb, `groups/${groupId}/members`));
      if (snap.exists()) members = snap.val() as Record<string, boolean>;
    } catch {
      members = undefined;
    }
  }

  const updates: Record<string, unknown> = {
    [`groups/${groupId}/pfp`]: newPfp,
  };
  Object.keys(members || {}).forEach((memberUid) => {
    if (memberUid) {
      updates[`user_chats/${memberUid}/${groupId}/pfp`] = newPfp;
    }
  });
  try {
    await update(ref(rtdb), updates);
  } catch (err) {
    console.warn('[RTDB denied] syncGroupAvatarEverywhere:', err);
    await update(ref(rtdb, `groups/${groupId}`), { pfp: newPfp }).catch(() => undefined);
  }

  const safePfp = sanitizeUrl(newPfp, BRAND_FALLBACK_ICON);
  if (appState.activeGroupId === groupId) {
    const gpImg = document.getElementById('gp-img') as HTMLImageElement | null;
    if (gpImg) gpImg.src = safePfp;
  }
  if (appState.currentChatWithId === groupId) {
    appState.currentChatWithPfp = safePfp;
    const headerImg = document.getElementById('chat-with-img') as HTMLImageElement | null;
    if (headerImg) headerImg.src = safePfp;
  }
  document.querySelectorAll<HTMLElement>('[data-chat-partner-id]').forEach((row) => {
    if (row.dataset.chatPartnerId === groupId) {
      const img = row.querySelector<HTMLImageElement>('[data-chat-row-img]');
      if (img) img.src = safePfp;
    }
  });
}

export function setupGroupPfpHandler(): void {
  document.getElementById('group-pfp-file-input')?.addEventListener('change', async (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    const groupId = appState.activeGroupId;
    if (!file || !groupId || !requireOnline()) return;

    const grp = await verifyGroupAuthority(groupId, 'admin');
    if (!grp) return;

    if (groupsHooks.onCropGroupAvatar) {
      groupsHooks.onCropGroupAvatar(file, groupId);
      return;
    }

    await runLockedAction(`group:pfp:${groupId}`, async () => {
      try {
        const framesPromise = extractModerationFrames(file, 'image').catch(() => [] as string[]);
        const uploaded = await uploadMediaFile(file, 'image', { folder: 'syphra/groups' });
        await syncGroupAvatarEverywhere(groupId, uploaded.url, grp.members);
        showToast('Group avatar updated!', 'success');
        const frames = await framesPromise;
        void scheduleThreePassSafetyCheck({
          kind: 'group',
          uid: appState.myData?.uid || '',
          itemId: groupId,
          mediaType: 'image',
          mediaUrl: uploaded.url,
          sampledFrames: frames,
          onFlagged: async () => {
            const fallback = buildAvatarFallback(grp.name || 'Group');
            await syncGroupAvatarEverywhere(groupId, fallback, grp.members).catch(() => undefined);
          },
        });
      } catch (err) {
        showToast(formatFriendlyError(err, 'Group upload failed. Please try again.'), 'error');
      }
    });
  });
}

export function closeMyGroupsSheet(): void {
  closeBottomSheet('sheet-my-groups');
}

export async function openMyGroupsSheet(): Promise<void> {
  const myUid = appState.myData?.uid;
  const listEl = document.getElementById('my-groups-sheet-list');
  if (!myUid || !listEl) return;

  listEl.innerHTML = `<div class="py-10 text-center text-xs font-bold text-[var(--sy-text-muted)]"><i class="fas fa-spinner fa-spin mr-1.5"></i> Loading your groups...</div>`;
  openBottomSheet('sheet-my-groups');

  if (!rtdb) {
    listEl.innerHTML = `<p class="py-8 px-4 text-center text-xs font-semibold text-[var(--sy-text-muted)]">Unable to load groups right now.</p>`;
    return;
  }

  try {
    const chatsSnap = await get(ref(rtdb, `user_chats/${myUid}`));
    const chatIds = chatsSnap.exists()
      ? Object.keys(chatsSnap.val() || {}).filter((id) => id.startsWith('-'))
      : [];

    if (chatIds.length === 0) {
      listEl.innerHTML = `<div class="py-10 px-6 text-center space-y-1.5"><i class="fas fa-users text-2xl text-[var(--sy-text-muted)]"></i><p class="text-sm font-bold">No groups yet</p><p class="text-xs text-[var(--sy-text-muted)]">Groups you create will appear here.</p></div>`;
      return;
    }

    const groupEntries = await Promise.all(
      chatIds.map(async (groupId) => {
        try {
          const gSnap = await get(ref(rtdb, `groups/${groupId}`));
          if (!gSnap.exists()) return null;
          const grp = gSnap.val() as Partial<GroupRecord>;
          // Strictly show ONLY groups owned by the current user
          if (grp.owner !== myUid) return null;
          return { groupId, grp };
        } catch {
          return null;
        }
      }),
    );

    const owned = groupEntries.filter((e): e is { groupId: string; grp: Partial<GroupRecord> } => e !== null);
    if (owned.length === 0) {
      listEl.innerHTML = `<div class="py-10 px-6 text-center space-y-1.5"><i class="fas fa-users text-2xl text-[var(--sy-text-muted)]"></i><p class="text-sm font-bold">No owned groups</p><p class="text-xs text-[var(--sy-text-muted)]">Groups created by you will appear here.</p></div>`;
      return;
    }

    listEl.innerHTML = owned
      .map(({ groupId, grp }) => {
        const name = (grp.name || 'Group').trim();
        const avatar = sanitizeUrl(grp.pfp, buildAvatarFallback(name));
        const memberCount = grp.members ? Object.keys(grp.members).length : 0;
        const badge = grp.isVerified ? getVerifiedBadgeMarkup(13) : '';
        return `
          <button type="button" data-my-group-id="${escapeHtml(groupId)}" data-my-group-name="${escapeHtml(name)}" data-my-group-pfp="${escapeHtml(avatar)}" class="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <div class="flex items-center gap-3 min-w-0">
              <img src="${escapeHtml(avatar)}" alt="" class="w-11 h-11 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
              <div class="min-w-0">
                <p class="text-sm font-extrabold text-[var(--sy-text)] inline-flex items-center min-w-0 max-w-full"><span class="truncate leading-tight">${escapeHtml(name)}</span>${badge}</p>
                <p class="text-[11px] font-semibold text-[var(--sy-text-muted)]">${memberCount} ${memberCount === 1 ? 'member' : 'members'} · Owner</p>
              </div>
            </div>
            <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
          </button>`;
      })
      .join('');

    listEl.querySelectorAll<HTMLButtonElement>('[data-my-group-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gid = btn.dataset.myGroupId || '';
        const gName = btn.dataset.myGroupName || 'Group';
        const gPfp = btn.dataset.myGroupPfp || '';
        if (!gid) return;
        closeMyGroupsSheet();
        document.getElementById('screen-settings-account')?.classList.add('hidden');
        groupsHooks.onOpenChat?.(gid, gName, gPfp);
      });
    });
  } catch (err) {
    console.warn('Unable to load owned groups:', err);
    listEl.innerHTML = `<p class="py-8 px-4 text-center text-xs font-semibold text-red-500">Failed to load your groups.</p>`;
  }
}
