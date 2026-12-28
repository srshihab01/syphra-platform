import { appState } from '../app/state';
import { closeBottomSheet, getTopBottomSheetId, isAnyBottomSheetOpen } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { SETTINGS_SUBPAGE_IDS } from '../settings/settings';
import type { MainTab, SubPage } from '../types/models';
import { buildAvatarFallback, getVerifiedBadgeMarkup, sanitizeUrl } from '../utils/sanitize';
import { triggerHaptic } from '../utils/haptics';
import { getElementCenter, toggleAppTheme } from '../styles/theme';

function hideVisibleDropdowns(): void {
  document.getElementById('chats-tab-dropdown-menu')?.classList.add('hidden');
  document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
}

export interface NavigationHooks {
  onLoadChats?: () => void;
  onLoadReels?: () => void;
  onLoadProfile?: () => void;
  onLoadSettings?: () => void;
  onPauseVideos?: () => void;
  onResumeReel?: () => void;
  onCloseChat?: () => void;
  onCloseStory?: () => void;
  onCloseCreatePost?: () => void;
  onCloseStoryCreator?: () => void;
  onOpenNotifications?: () => void;
  onOpenSecurityCenter?: () => void;
  onOpenSupport?: () => void;
  onOpenReport?: () => void;
  onOpenCollections?: () => void;
  onOpenMyGroups?: () => void;
  onShareApp?: () => void;
  onOpenInfoPage?: (page: Exclude<SubPage, 'notifications' | 'support' | 'report'>) => void;
  onRequireChatUnlock?: (onSuccess: () => void) => Promise<void> | void;
}

let navHooks: NavigationHooks = {};

export function configureNavigationHooks(hooks: NavigationHooks): void {
  navHooks = { ...navHooks, ...hooks };
}

export function openDrawer(): void {
  const backdrop = document.getElementById('syphra-drawer-backdrop');
  const panel = document.getElementById('syphra-drawer-panel');
  if (!backdrop || !panel) return;

  navHooks.onPauseVideos?.();
  syncDrawerProfileCard();
  backdrop.classList.remove('hidden');
  requestAnimationFrame(() => {
    panel.classList.add('is-open');
  });
  appState.isDrawerOpen = true;
  document.body.classList.add('overflow-hidden');
}

export function closeDrawer(): void {
  const backdrop = document.getElementById('syphra-drawer-backdrop');
  const panel = document.getElementById('syphra-drawer-panel');
  if (!backdrop || !panel) return;

  panel.classList.remove('is-open');
  appState.isDrawerOpen = false;
  setTimeout(() => {
    if (!appState.isDrawerOpen) {
      backdrop.classList.add('hidden');
      if (!isAnyBottomSheetOpen()) {
        document.body.classList.remove('overflow-hidden');
      }
    }
  }, 240);
}

export function toggleDrawer(): void {
  if (appState.isDrawerOpen) closeDrawer();
  else openDrawer();
}

export function syncDrawerProfileCard(): void {
  const user = appState.myData;
  if (!user) return;

  const avatarEl = document.getElementById('drawer-profile-img') as HTMLImageElement | null;
  const nameEl = document.getElementById('drawer-profile-name');
  const usernameEl = document.getElementById('drawer-profile-username');
  const onlineDot = document.getElementById('drawer-profile-online');

  if (avatarEl) {
    avatarEl.src = sanitizeUrl(user.pfp, buildAvatarFallback(user.name));
  }
  if (nameEl) {
    nameEl.innerHTML = '';
    nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
    const textSpan = document.createElement('span');
    textSpan.className = 'truncate leading-tight';
    textSpan.textContent = user.name || '';
    nameEl.appendChild(textSpan);
    if (user.isVerified) {
      const badgeWrap = document.createElement('span');
      badgeWrap.className = 'inline-flex items-center shrink-0';
      badgeWrap.innerHTML = getVerifiedBadgeMarkup(15);
      nameEl.appendChild(badgeWrap);
    }
  }
  if (usernameEl) {
    usernameEl.textContent = `@${user.username || user.uid.slice(0, 6)}`;
  }
  if (onlineDot) {
    const isInvis = localStorage.getItem('statusInvisible') === 'true';
    onlineDot.className = isInvis
      ? 'absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[var(--sy-surface)] bg-zinc-500'
      : 'absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[var(--sy-surface)] bg-emerald-500';
  }
}

export function syncNavActiveIndicator(tab: MainTab = appState.currentTab): void {
  const indicator = document.getElementById('nav-active-indicator');
  const activeBtn = document.getElementById(`nav-${tab === 'chats' ? 'chats' : tab}`);
  if (!indicator) return;
  indicator.dataset.activeTab = tab;

  const position = () => {
    const btn = document.getElementById(`nav-${tab === 'chats' ? 'chats' : tab}`);
    const nav = document.getElementById('main-global-footer');
    if (!btn || !nav) return;
    const width = btn.offsetWidth;
    if (width > 0) {
      indicator.style.width = `${width}px`;
      indicator.style.transform = `translate3d(${btn.offsetLeft}px, 0, 0)`;
      indicator.style.opacity = '1';
    }
  };

  if (activeBtn) {
    position();
    if (activeBtn.offsetWidth <= 0 && typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(position);
    }
  }
}

export function updateFloatingNavActiveState(tab: MainTab): void {
  const items: Array<{ id: string; key: MainTab }> = [
    { id: 'nav-home', key: 'home' },
    { id: 'nav-chats', key: 'chats' },
    { id: 'nav-reels', key: 'reels' },
    { id: 'nav-settings', key: 'settings' },
    { id: 'nav-profile', key: 'profile' },
  ];

  items.forEach(({ id, key }) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    const isActive = tab === key;
    btn.classList.toggle('is-nav-active', isActive);
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
  });

  syncNavActiveIndicator(tab);

  document.querySelectorAll<HTMLElement>('[data-drawer-nav]').forEach((el) => {
    const target = el.dataset.drawerNav;
    const isActive = !appState.activeSubPage && target === tab;
    el.classList.toggle('is-drawer-active', isActive);
  });
}

export function closeAllSubPages(): void {
  appState.activeSubPage = null;
  document.getElementById('screen-search')?.classList.add('hidden');
  document.getElementById('screen-notifications')?.classList.add('hidden');
  document.getElementById('screen-support')?.classList.add('hidden');
  document.getElementById('screen-report')?.classList.add('hidden');
  document.getElementById('screen-info-page')?.classList.add('hidden');
  document.getElementById('screen-security-center')?.classList.add('hidden');
  SETTINGS_SUBPAGE_IDS.forEach((id) => {
    document.getElementById(id)?.classList.add('hidden');
  });
}

export async function switchTab(tab: MainTab): Promise<void> {
  // Immediately halt active media before any async unlock dialog or animation
  const prevTabForMedia = appState.currentTab;
  if (tab !== prevTabForMedia) {
    triggerHaptic('selection');
  }
  if (tab !== prevTabForMedia || (tab !== 'home' && tab !== 'reels')) {
    navHooks.onPauseVideos?.();
  }

  if (tab === 'chats' && navHooks.onRequireChatUnlock) {
    let unlocked = false;
    try {
      await navHooks.onRequireChatUnlock(() => {
        unlocked = true;
      });
    } catch (err) {
      console.warn('onRequireChatUnlock failed, opening Inbox safely:', err);
      unlocked = true;
    }
    if (!unlocked) return;
  }

  closeDrawer();
  closeAllSubPages();
  hideVisibleDropdowns();

  const tabOrder: MainTab[] = ['home', 'chats', 'reels', 'settings', 'profile'];
  const prevTab = appState.currentTab;
  const prevIdx = tabOrder.indexOf(prevTab);
  const nextIdx = tabOrder.indexOf(tab);
  const dirClass =
    prevTab === tab ? '' : nextIdx > prevIdx ? 'sy-tab-enter-right' : 'sy-tab-enter-left';

  document.querySelectorAll<HTMLElement>('.tab-content').forEach((el) => {
    el.classList.add('hidden');
    el.classList.remove('sy-tab-enter-right', 'sy-tab-enter-left');
  });

  const target = document.getElementById(`tab-${tab}`);
  if (target) {
    target.classList.remove('hidden');
    if (dirClass) {
      // Force GPU slide-in from direction without blocking interaction
      void target.offsetWidth;
      target.classList.add(dirClass);
      const onDone = () => {
        target.classList.remove('sy-tab-enter-right', 'sy-tab-enter-left');
      };
      target.addEventListener('animationend', onDone, { once: true });
      setTimeout(onDone, 280);
    }
  }

  appState.currentTab = tab;
  document.body.classList.toggle('is-reels-active', tab === 'reels');
  setBottomNavScrollHidden(false);
  updateFloatingNavActiveState(tab);

  const mainHeader = document.getElementById('main-global-header');
  if (mainHeader) {
    mainHeader.classList.toggle(
      'hidden',
      tab === 'chats' || tab === 'reels' || tab === 'profile' || tab === 'settings',
    );
  }

  const footerWrap = document.getElementById('main-global-footer-wrap');
  if (footerWrap) {
    footerWrap.classList.remove('hidden');
  }

  if (tab === 'chats') {
    navHooks.onLoadChats?.();
  } else if (tab === 'reels') {
    navHooks.onLoadReels?.();
    navHooks.onResumeReel?.();
  } else if (tab === 'profile') {
    navHooks.onLoadProfile?.();
  } else if (tab === 'settings') {
    navHooks.onLoadSettings?.();
  }
}

export function navigateFromDrawer(action: string): void {
  closeDrawer();
  if (action === 'home' || action === 'chats' || action === 'reels' || action === 'profile' || action === 'settings') {
    void switchTab(action);
    return;
  }
  if (action === 'notifications') {
    navHooks.onPauseVideos?.();
    appState.activeSubPage = 'notifications';
    navHooks.onOpenNotifications?.();
    return;
  }
  if (action === 'security') {
    navHooks.onPauseVideos?.();
    navHooks.onOpenSecurityCenter?.();
    return;
  }
  if (action === 'collections') {
    navHooks.onPauseVideos?.();
    navHooks.onOpenCollections?.();
    return;
  }
  if (action === 'groups') {
    navHooks.onPauseVideos?.();
    navHooks.onOpenMyGroups?.();
    return;
  }
  if (action === 'share-app') {
    navHooks.onPauseVideos?.();
    navHooks.onShareApp?.();
    return;
  }
  if (action === 'install-app') {
    void triggerPwaInstallPrompt();
    return;
  }
  if (action === 'support') {
    navHooks.onPauseVideos?.();
    appState.activeSubPage = 'support';
    navHooks.onOpenSupport?.();
    return;
  }
  if (action === 'report') {
    navHooks.onPauseVideos?.();
    appState.activeSubPage = 'report';
    navHooks.onOpenReport?.();
    return;
  }
  if (
    action === 'about' ||
    action === 'contact' ||
    action === 'disclaimer' ||
    action === 'privacy' ||
    action === 'terms'
  ) {
    navHooks.onPauseVideos?.();
    appState.activeSubPage = action;
    navHooks.onOpenInfoPage?.(action);
  }
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

export function bindPwaInstallPromptListener(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    document.getElementById('drawer-install-app-btn')?.classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    document.getElementById('drawer-install-app-btn')?.classList.add('hidden');
  });
}

async function triggerPwaInstallPrompt(): Promise<void> {
  if (!deferredInstallPrompt) return;
  try {
    await deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
  } catch {
    // ignore cancelled prompt
  } finally {
    deferredInstallPrompt = null;
    document.getElementById('drawer-install-app-btn')?.classList.add('hidden');
  }
}

export function setBottomNavScrollHidden(hidden: boolean): void {
  if (typeof document === 'undefined' || !document.body) return;
  document.body.classList.toggle('scroll-hide-nav', hidden);
}

export function setupBottomNavScrollHide(): void {
  const scrollContainers = ['tab-home', 'chats-list', 'tab-profile', 'tab-settings'];
  scrollContainers.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    let lastTop = el.scrollTop || 0;
    el.addEventListener(
      'scroll',
      () => {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const currentTop = Math.min(maxScroll, Math.max(0, el.scrollTop));
        if (currentTop <= 16) {
          setBottomNavScrollHidden(false);
          lastTop = currentTop;
          return;
        }
        if (maxScroll > 40 && currentTop >= maxScroll - 8) {
          lastTop = currentTop;
          return;
        }
        const delta = currentTop - lastTop;
        if (delta > 18) {
          setBottomNavScrollHidden(true);
          lastTop = currentTop;
        } else if (delta < -14) {
          setBottomNavScrollHidden(false);
          lastTop = currentTop;
        }
      },
      { passive: true },
    );
  });
}

export function setupNavigationInteractions(): void {
  setupBottomNavScrollHide();
  updateFloatingNavActiveState(appState.currentTab);
  window.addEventListener('resize', () => {
    syncNavActiveIndicator(appState.currentTab);
  });
  const navFooter = document.getElementById('main-global-footer');
  if (navFooter && typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (navFooter.clientWidth > 0) {
        syncNavActiveIndicator(appState.currentTab);
      }
    });
    ro.observe(navFooter);
  }
  document.getElementById('btn-open-drawer')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openDrawer();
  });

  document.getElementById('syphra-drawer-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      closeDrawer();
    }
  });

  const drawerPanel = document.getElementById('syphra-drawer-panel');
  if (drawerPanel) {
    let dStartX = 0;
    let dStartY = 0;
    let dTracking = false;
    drawerPanel.addEventListener(
      'touchstart',
      (ev) => {
        const t = ev.touches[0];
        if (!t || !appState.isDrawerOpen) return;
        dStartX = t.clientX;
        dStartY = t.clientY;
        dTracking = true;
      },
      { passive: true },
    );
    drawerPanel.addEventListener(
      'touchmove',
      (ev) => {
        if (!dTracking || !appState.isDrawerOpen) return;
        const t = ev.touches[0];
        if (!t) return;
        const dx = t.clientX - dStartX;
        const dy = Math.abs(t.clientY - dStartY);
        if (dx < -48 && Math.abs(dx) > dy * 1.4) {
          dTracking = false;
          closeDrawer();
        }
      },
      { passive: true },
    );
    drawerPanel.addEventListener('touchend', () => {
      dTracking = false;
    });
  }

  document.getElementById('drawer-theme-toggle')?.addEventListener('click', (ev) => {
    const btn = ev.currentTarget as HTMLElement | null;
    toggleAppTheme(getElementCenter(btn));
  });

  document.getElementById('drawer-pinned-profile')?.addEventListener('click', () => {
    void switchTab('profile');
  });

  document.querySelectorAll<HTMLElement>('[data-drawer-nav]').forEach((item) => {
    item.addEventListener('click', () => {
      const target = item.dataset.drawerNav;
      if (target) navigateFromDrawer(target);
    });
  });

  document.getElementById('btn-header-notifications')?.addEventListener('click', () => {
    navigateFromDrawer('notifications');
  });

  // Keyboard open detection for Android mobile viewport so floating nav never overlaps inputs
  if (typeof window !== 'undefined' && window.visualViewport) {
    const baseHeight = window.visualViewport.height;
    window.visualViewport.addEventListener('resize', () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const isKeyboard = vv.height < baseHeight * 0.72 && document.activeElement?.tagName.match(/INPUT|TEXTAREA/);
      document.body.classList.toggle('keyboard-open', Boolean(isKeyboard));
    });
  }

  // Android Hardware Back Button handling
  try {
    window.history.pushState({ syphraRoot: true }, '');
  } catch {
    // ignore history restriction
  }

  let lastRootBackAt = 0;

  window.addEventListener('popstate', () => {
    const popover = document.getElementById('profile-accounts-popover');
    if (popover && !popover.classList.contains('hidden')) {
      popover.classList.add('hidden');
      window.history.pushState({ syphraRoot: true }, '');
      return;
    }

    if (appState.isDrawerOpen) {
      closeDrawer();
      window.history.pushState({ syphraRoot: true }, '');
      return;
    }

    const topSheet = getTopBottomSheetId();
    if (topSheet) {
      closeBottomSheet(topSheet);
      window.history.pushState({ syphraRoot: true }, '');
      return;
    }

    const mediaModals = ['modal-chat-media-fullview', 'modal-avatar-crop', 'modal-cover-crop'];
    for (const modalId of mediaModals) {
      const m = document.getElementById(modalId);
      if (m && !m.classList.contains('hidden')) {
        m.classList.add('hidden');
        window.history.pushState({ syphraRoot: true }, '');
        return;
      }
    }

    if (!document.getElementById('modal-story-creator')?.classList.contains('hidden')) {
      const textOverlay = document.getElementById('story-text-editor-overlay');
      if (textOverlay && !textOverlay.classList.contains('hidden')) {
        textOverlay.classList.add('hidden');
      } else {
        navHooks.onCloseStoryCreator?.();
      }
      window.history.pushState({ syphraRoot: true }, '');
      return;
    }

    if (!document.getElementById('sheet-create-post')?.classList.contains('hidden')) {
      navHooks.onCloseCreatePost?.();
      window.history.pushState({ syphraRoot: true }, '');
      return;
    }

    if (!document.getElementById('modal-story-viewer')?.classList.contains('hidden')) {
      navHooks.onCloseStory?.();
      window.history.pushState({ syphraRoot: true }, '');
      return;
    }

    if (!document.getElementById('chat-room')?.classList.contains('hidden')) {
      navHooks.onCloseChat?.();
      window.history.pushState({ syphraRoot: true }, '');
      return;
    }

    const fullPages = [
      'screen-search',
      'screen-group-settings',
      'screen-notifications',
      'screen-support',
      'screen-report',
      'screen-info-page',
      'screen-security-center',
      'screen-chat-bubble-themes',
      'screen-profile-insights',
      'screen-settings-accounts',
      ...SETTINGS_SUBPAGE_IDS,
      'modal-user-profile',
      'modal-group-profile',
    ];

    for (const id of fullPages) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) {
        el.classList.add('hidden');
        appState.activeSubPage = null;
        window.history.pushState({ syphraRoot: true }, '');
        return;
      }
    }

    if (appState.currentTab !== 'home') {
      lastRootBackAt = 0;
      void switchTab('home');
      window.history.pushState({ syphraRoot: true }, '');
      return;
    }

    // Double-back exit confirmation when already on Home root
    const now = Date.now();
    if (now - lastRootBackAt < 2200) {
      lastRootBackAt = 0;
      window.history.pushState({ syphraRoot: true }, '');
      void openConfirmSheet({
        title: 'Exit Syphra?',
        message: 'Are you sure you want to close the app?',
        confirmLabel: 'Exit',
        danger: true,
      }).then((confirmed) => {
        if (!confirmed) return;
        const win = window as unknown as {
          Android?: { exitApp?: () => void };
          AndroidInterface?: { exitApp?: () => void };
          SyphraApp?: { exitApp?: () => void };
          Capacitor?: { Plugins?: { App?: { exitApp?: () => void } } };
        };
        const nav = navigator as unknown as { app?: { exitApp?: () => void } };
        if (win.Android?.exitApp) win.Android.exitApp();
        else if (win.AndroidInterface?.exitApp) win.AndroidInterface.exitApp();
        else if (win.SyphraApp?.exitApp) win.SyphraApp.exitApp();
        else if (win.Capacitor?.Plugins?.App?.exitApp) win.Capacitor.Plugins.App.exitApp();
        else if (nav.app?.exitApp) nav.app.exitApp();
        else window.close();
      });
      return;
    }

    lastRootBackAt = now;
    showToast('Press back again to exit', 'info', { durationMs: 2200 });
    window.history.pushState({ syphraRoot: true }, '');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (appState.isDrawerOpen) closeDrawer();
      if (!document.getElementById('modal-story-creator')?.classList.contains('hidden')) {
        navHooks.onCloseStoryCreator?.();
      }
      if (!document.getElementById('sheet-create-post')?.classList.contains('hidden')) {
        navHooks.onCloseCreatePost?.();
      }
      const topSheet = getTopBottomSheetId();
      if (topSheet) closeBottomSheet(topSheet);
    }
  });
}
