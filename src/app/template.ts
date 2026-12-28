import { BRAND_FALLBACK_ICON } from './state';
import { SOCIAL_LINKS } from '../navigation/socialConfig';

function renderSocialIcons(): string {
  const configured = SOCIAL_LINKS.filter((s) => Boolean(s.url));
  if (configured.length === 0) return '';
  return configured.map(
    (s) => `
      <a
        href="${s.url}"
        target="_blank"
        rel="noopener noreferrer"
        title="${s.label}"
        aria-label="${s.label}"
        class="h-10 rounded-xl border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-secondary)] hover:text-white hover:border-transparent transition-all active:scale-95"
        style="--hover-bg:${s.accent}"
        onmouseenter="this.style.backgroundColor='${s.accent}'"
        onmouseleave="this.style.backgroundColor=''"
      >
        ${s.svg}
      </a>`,
  ).join('');
}

export function renderAppShellHtml(): string {
  return `
  <!-- Connection Status Bar -->
  <div id="fb-connection-banner" class="fixed top-0 left-0 right-0 z-[650] text-white text-xs py-2 px-4 text-center font-bold flex items-center justify-center gap-2 -translate-y-full transition-all duration-300">
    <i class="fas fa-wifi"></i> <span id="connection-banner-text">No Internet Connection.</span>
  </div>

  <!-- Global Single Toast -->
  <div id="global-toast" role="status" aria-live="polite" class="sy-toast-card fixed inset-x-3 mx-auto max-w-[520px] z-[700] text-xs py-2.5 px-3 rounded-2xl grid grid-cols-[28px_1fr_28px] items-center gap-2 -translate-y-2.5 scale-[0.97] opacity-0 pointer-events-none transition-all duration-200">
    <span aria-hidden="true" class="w-7 h-7 shrink-0"></span>
    <div id="global-toast-content" class="min-w-0 flex items-center justify-center gap-2">
      <span id="global-toast-icon" class="w-7 h-7 flex items-center justify-center shrink-0"></span>
      <span id="global-toast-text" class="min-w-0 text-left font-bold leading-snug break-words line-clamp-2">Ready</span>
    </div>
    <button id="global-toast-dismiss" type="button" onclick="dismissGlobalToast()" aria-label="Dismiss notification" class="w-7 h-7 rounded-xl hover:bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] flex items-center justify-center transition shrink-0">
      <i class="fas fa-times text-[11px]"></i>
    </button>
  </div>

  <!-- Upload Progress Overlay -->
  <div id="upload-progress-overlay" class="fixed inset-0 z-[600] bg-black/80 flex flex-col items-center justify-center space-y-4 hidden">
    <div class="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
    <p id="upload-progress-label" class="text-xs font-semibold text-slate-200 tracking-wider">Uploading media, please wait...</p>
  </div>

  <!-- ACCOUNT DISABLED SCREEN -->
  <div id="modal-disabled-account" class="fixed inset-0 z-[500] bg-black flex flex-col items-center justify-center p-6 text-white hidden">
    <div class="bg-[#18181b] w-full max-w-sm rounded-3xl p-6 text-center space-y-4 border border-red-600/30">
      <div class="w-16 h-16 bg-red-600/10 text-red-500 rounded-full flex items-center justify-center text-3xl mx-auto border border-red-500/20">
        <i class="fas fa-user-slash"></i>
      </div>
      <h3 class="font-black text-xl text-red-500 tracking-tight">Account Permanently Disabled</h3>
      <p class="text-xs text-zinc-300 leading-relaxed text-left">
        Your account was terminated for repeated violations of Syphra safety policies and community guidelines. This decision cannot be appealed.
      </p>
      <button onclick="handleSuspensionLogout()" class="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-3.5 rounded-xl text-xs transition shadow-lg">
        <i class="fas fa-sign-out-alt mr-1.5"></i> Exit App
      </button>
    </div>
  </div>

  <!-- SUSPENSION MODAL -->
  <div id="modal-suspension" class="fixed inset-0 z-[400] bg-black flex flex-col items-center justify-center p-6 text-white hidden">
    <div class="bg-[#18181b] w-full max-w-sm rounded-3xl p-6 text-white shadow-2xl border border-red-500/30 text-center space-y-4">
      <div class="w-16 h-16 bg-red-600/10 text-red-500 rounded-full flex items-center justify-center text-3xl mx-auto border border-red-500/20 animate-pulse">
        <i class="fas fa-ban"></i>
      </div>
      <h3 class="font-black text-xl text-red-500 name-font">Account Suspended</h3>
      <div class="text-xs text-zinc-300 space-y-3 leading-relaxed text-left">
        <p class="font-semibold text-center text-red-400">Your account has been temporarily restricted.</p>
        <p><strong>Reason:</strong> Violation of community guidelines, security rules, or failure to comply with system protocols.</p>
        <p><strong>Suspension Duration:</strong> <span id="suspension-duration" class="text-white font-bold">...</span></p>
        <p><strong>Restoration Date:</strong> <span id="suspension-date" class="text-white font-bold">...</span></p>
        <p class="text-center text-zinc-400 mt-2 font-medium">Your account access will automatically restore once the suspension period ends.</p>
      </div>
      <button onclick="handleSuspensionLogout()" class="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-3.5 rounded-xl text-xs transition shadow-lg shadow-red-600/20">
        <i class="fas fa-sign-out-alt mr-1.5"></i> Logout
      </button>
    </div>
  </div>

  <!-- Hidden File Inputs (sr-only keeps click activation reliable on Android WebView) -->
  <input type="file" id="pfp-file-input" accept="image/*" class="sr-only" tabindex="-1">
  <input type="file" id="cover-file-input" accept="image/*" class="sr-only" tabindex="-1">
  <input type="file" id="post-file-input" accept="image/*,video/*" class="sr-only" tabindex="-1">
  <input type="file" id="story-file-input" accept="image/*,video/*" class="sr-only" tabindex="-1">
  <input type="file" id="story-music-input" accept="audio/*" class="sr-only" tabindex="-1">
  <input type="file" id="chat-file-input" accept="image/*,video/*" multiple class="sr-only" tabindex="-1">
  <input type="file" id="chat-generic-file-input" accept="*/*" class="sr-only" tabindex="-1">
  <input type="file" id="theme-gallery-input" accept="image/*" class="sr-only" tabindex="-1">
  <input type="file" id="thumbnail-file-input" accept="image/*" class="sr-only" tabindex="-1">
  <input type="file" id="group-pfp-file-input" accept="image/*" class="sr-only" tabindex="-1">

  <!-- LOADER SCREEN -->
  <div id="screen-loading" class="fixed inset-0 z-[100] bg-[var(--sy-bg)] flex flex-col items-center justify-center text-[var(--sy-text)] transition-opacity duration-300 px-6">
    <div id="loader-normal-container" class="flex flex-col items-center text-center">
      <img src="${BRAND_FALLBACK_ICON}" alt="Syphra" class="w-20 h-20 rounded-[22px] mb-4 shadow-xl object-cover border border-[var(--sy-border)]">
      <h2 class="text-xl font-black tracking-tight name-font mb-4">Syphra</h2>
      <div class="sy-loader-track">
        <div class="sy-loader-bar"></div>
      </div>
    </div>
    <div id="loader-error-container" class="hidden flex flex-col items-center space-y-4 px-6 text-center">
      <div class="w-16 h-16 bg-red-600/10 text-red-500 rounded-full flex items-center justify-center text-3xl border border-red-500/20">
        <i class="fas fa-exclamation-triangle animate-pulse"></i>
      </div>
      <h3 class="font-extrabold text-lg">Something went wrong</h3>
      <p id="loader-error-message" class="text-xs text-[var(--sy-text-secondary)] max-w-xs leading-relaxed">Initialization took longer than 10 seconds. Check your connection and retry.</p>
      <button id="btn-loader-retry" onclick="retryAppLoading()" class="bg-blue-600 hover:bg-blue-700 text-white font-extrabold px-6 py-3 rounded-2xl text-xs transition active:scale-95 shadow-lg">
        <i class="fas fa-sync-alt mr-1.5"></i> Retry Connection
      </button>
    </div>
  </div>

  <!-- WELCOME SCREEN -->
  <div id="screen-welcome" class="fixed inset-0 z-50 bg-gradient-to-b from-[#07122c] via-[#030712] to-[#000000] flex flex-col justify-between p-8 text-center text-white">
    <div class="my-auto flex flex-col items-center">
      <img src="${BRAND_FALLBACK_ICON}" alt="Syphra Brand" class="w-24 h-24 rounded-[28px] mb-6 shadow-2xl border border-white/15 object-cover">
      <h1 class="text-4xl font-extrabold tracking-tight name-font">Syphra</h1>
      <p class="text-blue-200/80 mt-2 text-sm max-w-xs font-medium">Fast messaging, reels, stories, calls, and communities — all in one place.</p>
    </div>
    <div class="w-full max-w-sm mx-auto pb-6">
      <button onclick="showAuthScreen()" class="w-full py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm shadow-xl shadow-blue-600/25 flex items-center justify-center gap-2 transition active:scale-95">
        <span>Get Started</span> <i class="fas fa-arrow-right"></i>
      </button>
    </div>
  </div>

  <!-- AUTH SCREEN -->
  <div id="screen-auth" class="fixed inset-0 z-50 bg-[var(--sy-bg)] text-[var(--sy-text)] flex flex-col justify-between p-8 hidden overflow-y-auto">
    <div class="max-w-md w-full mx-auto">
      <div class="flex items-center gap-3 mt-4 mb-6">
        <img src="${BRAND_FALLBACK_ICON}" alt="Syphra" class="w-11 h-11 rounded-2xl shadow-lg object-cover border border-[var(--sy-border)]">
        <div>
          <h1 class="text-2xl font-black tracking-tight name-font">Syphra</h1>
        </div>
      </div>
      <h2 id="auth-title" class="text-2xl font-black tracking-tight">Welcome to Syphra</h2>
      <p id="auth-subtitle" class="text-[var(--sy-text-secondary)] text-xs mt-1 font-medium">Sign in with email, username, or phone number</p>

      <div class="space-y-3 my-6">
        <div id="auth-signup-fields" class="space-y-3 hidden">
          <div class="grid grid-cols-2 gap-2">
            <input id="auth-fname" type="text" placeholder="First Name" class="w-full p-3.5 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl outline-none text-sm focus:border-blue-500 font-semibold">
            <input id="auth-lname" type="text" placeholder="Last Name" class="w-full p-3.5 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl outline-none text-sm focus:border-blue-500 font-semibold">
          </div>
          <div id="auth-phone-row" class="flex items-center bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl overflow-hidden focus-within:border-blue-500 transition-colors">
            <input id="auth-country-code" type="hidden" value="+880" data-country-code="BD">
            <button id="auth-country-picker-btn" type="button" onclick="openCountryPickerSheet()" aria-label="Select country code" class="py-3.5 pl-3 pr-2.5 flex items-center gap-1.5 font-bold cursor-pointer text-xs hover:bg-[var(--sy-surface-muted)] transition shrink-0">
              <span id="auth-country-flag" class="text-base leading-none">🇧🇩</span>
              <span id="auth-country-dial">+880</span>
              <i class="fas fa-chevron-down text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <div class="h-5 w-[1px] bg-[var(--sy-border)]"></div>
            <input id="auth-phone" type="tel" inputmode="tel" autocomplete="tel-national" oninput="handleSignupPhoneInput()" placeholder="01712345678" class="flex-1 bg-transparent p-3.5 outline-none text-sm font-semibold">
          </div>
          <p id="auth-error-signup" class="text-red-500 text-[11px] hidden font-semibold pl-1">Invalid signup details.</p>
        </div>

        <div id="auth-email-group">
          <input id="auth-email" type="text" placeholder="Email, Username or Phone" class="w-full p-3.5 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl outline-none text-sm focus:border-blue-500 font-semibold">
          <p id="auth-error-email" class="text-red-500 text-[11px] mt-1 hidden font-semibold pl-1">Incorrect username, email format, or unregistered number.</p>
        </div>

        <div>
          <div class="relative">
            <input id="auth-pass" type="password" placeholder="Password" class="w-full p-3.5 pr-11 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl outline-none text-sm focus:border-blue-500 font-semibold">
            <button type="button" data-toggle-pass="auth-pass" onclick="togglePasswordVisibility('auth-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
              <i class="far fa-eye text-xs"></i>
            </button>
          </div>
          <p id="auth-error-pass" class="text-red-500 text-[11px] mt-1 hidden font-semibold pl-1">Please enter a valid password.</p>
          <div id="auth-forgot-row" class="flex justify-end mt-1.5 px-0.5">
            <button type="button" onclick="openForgotPasswordSheet()" class="text-[11px] font-bold text-blue-500 hover:underline">Forgot Password?</button>
          </div>
        </div>

        <div id="auth-conf-pass-group" class="hidden">
          <div class="relative">
            <input id="auth-conf-pass" type="password" placeholder="Confirm Password" class="w-full p-3.5 pr-11 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl outline-none text-sm focus:border-blue-500 font-semibold">
            <button type="button" data-toggle-pass="auth-conf-pass" onclick="togglePasswordVisibility('auth-conf-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
              <i class="far fa-eye text-xs"></i>
            </button>
          </div>
        </div>

        <button id="auth-btn" onclick="handleAuthAction()" class="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm shadow-lg shadow-blue-600/20 transition active:scale-95">Sign In</button>
      </div>
    </div>

    <div class="text-center pb-4">
      <p id="auth-toggle-text" class="text-xs text-[var(--sy-text-secondary)] font-semibold">Don't have an account? <span onclick="toggleAuthMode()" class="text-blue-500 font-extrabold cursor-pointer hover:underline">Sign Up</span></p>
    </div>
  </div>

  <!-- MAIN APP INTERFACE -->
  <div id="screen-main" class="hidden flex flex-col h-screen overflow-hidden bg-[var(--sy-bg)] text-[var(--sy-text)]">
    <!-- Text-Only Brand Header (No brand.png image in main header) -->
    <header id="main-global-header" class="glass border-b border-[var(--sy-border)] flex justify-between items-center px-4 py-3 z-30 shrink-0 sticky top-0">
      <div class="flex items-center gap-1.5">
        <button id="btn-open-drawer" type="button" aria-label="Open menu" class="w-10 h-10 -ml-1 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text)] transition active:scale-90">
          <i class="fas fa-bars text-lg"></i>
        </button>
        <h1 id="header-title" class="text-[22px] font-extrabold leading-none sy-brand-wordmark select-none">Syphra</h1>
      </div>
      <div class="flex items-center gap-1.5">
        <button id="btn-header-create" type="button" onclick="openPostSelectorModal()" aria-label="Create post or reel" class="w-10 h-10 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-secondary)] hover:text-blue-500 transition active:scale-90">
          <i class="fas fa-plus text-base"></i>
        </button>
        <button id="btn-header-search" type="button" onclick="toggleSearch()" aria-label="Search" class="w-10 h-10 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-secondary)] hover:text-[var(--sy-text)] transition active:scale-90">
          <i class="fas fa-search text-base"></i>
        </button>
        <button id="btn-header-notifications" type="button" aria-label="Notifications" class="relative w-10 h-10 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-secondary)] hover:text-[var(--sy-text)] transition active:scale-90">
          <i class="far fa-bell text-lg"></i>
          <span id="header-notif-badge" class="hidden absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold leading-[16px] text-center ring-2 ring-[var(--sy-bg)] tabular-nums"></span>
        </button>
      </div>
    </header>

    <!-- Main Viewport -->
    <main class="flex-1 overflow-hidden relative">
      <!-- HOME TAB -->
      <section id="tab-home" class="tab-content h-full overflow-y-auto pb-28 relative" style="touch-action: pan-y;">
        <div id="pull-spinner" class="absolute top-0 left-0 right-0 flex items-center justify-center py-3 z-20 pointer-events-none opacity-0 transition-[opacity,transform]">
          <div class="bg-blue-600 text-white rounded-full p-2.5 shadow-lg flex items-center justify-center w-9 h-9">
            <i class="fas fa-sync-alt fa-spin text-sm"></i>
          </div>
        </div>

        <!-- Full-Bleed Home Create Post Composer Card -->
        <div id="home-create-post-card" class="bg-[var(--sy-surface)] border-b border-[var(--sy-border)] px-4 pt-3.5 pb-3.5 space-y-3">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="relative shrink-0">
                <img id="home-small-pfp" src="" alt="" class="w-11 h-11 rounded-full object-cover bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] cursor-pointer" onclick="openMyUserProfile()">
                <span class="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[var(--sy-surface)] pointer-events-none"></span>
                <div id="home-warning-pfp-badge" class="absolute -top-1 -right-1 w-4 h-4 bg-amber-500 text-white text-[9px] rounded-full hidden flex items-center justify-center shadow font-bold cursor-pointer" onclick="openWarningDetailsModal()">
                  <i class="fas fa-exclamation"></i>
                </div>
              </div>
              <div class="min-w-0">
                <p id="home-user-name" class="text-sm font-black text-[var(--sy-text)] truncate leading-tight"></p>
                <p id="home-user-subtitle" class="text-[11px] font-bold text-blue-500 truncate leading-tight mt-0.5">Syphra Creator</p>
              </div>
            </div>
            <input id="post-visibility-select" type="hidden" value="public">
            <button id="home-composer-visibility-btn" type="button" data-custom-select="post-visibility-select" onclick="openCustomSelectSheet('post-visibility-select')" class="px-3 py-1.5 rounded-full bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] text-[11px] font-bold text-[var(--sy-text-secondary)] flex items-center gap-1.5 shrink-0 hover:border-blue-500 transition">
              <i id="home-composer-visibility-icon" class="fas fa-globe-americas text-sky-400"></i>
              <span id="post-visibility-select-label">Public</span>
              <i class="fas fa-chevron-down text-[9px] opacity-70"></i>
            </button>
          </div>

          <button type="button" onclick="openPostSelectorModal('text')" class="w-full text-left px-4 py-2.5 rounded-2xl bg-[var(--sy-bg)] hover:opacity-95 border border-[var(--sy-border)] flex items-center justify-between gap-2 transition">
            <span id="home-composer-prompt" class="text-xs font-semibold text-[var(--sy-text-secondary)] truncate">What's on your mind?</span>
            <span class="flex items-center gap-2.5 text-[var(--sy-text-muted)] text-sm shrink-0">
              <i class="far fa-smile"></i>
              <i class="fas fa-pen-nib text-xs"></i>
            </span>
          </button>

          <div class="grid grid-cols-4 gap-1.5 text-[11px] font-bold">
            <button type="button" onclick="openPostSelectorModal('image')" class="py-2 px-1.5 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-500 flex items-center justify-center gap-1.5 transition">
              <i class="fas fa-image"></i><span>Photo</span>
            </button>
            <button type="button" onclick="openPostSelectorModal('video')" class="py-2 px-1.5 rounded-xl bg-blue-500/12 hover:bg-blue-500/20 text-blue-500 flex items-center justify-center gap-1.5 transition">
              <i class="fas fa-video"></i><span>Video</span>
            </button>
            <button type="button" onclick="openPostSelectorModal('reel')" class="py-2 px-1.5 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 text-rose-500 flex items-center justify-center gap-1.5 transition">
              <i class="fas fa-clapperboard"></i><span>Reel</span>
            </button>
            <button type="button" onclick="promptStoragePermission('story')" class="py-2 px-1.5 rounded-xl bg-amber-500/12 hover:bg-amber-500/20 text-amber-500 flex items-center justify-center gap-1.5 transition">
              <i class="fas fa-plus-circle"></i><span>Story</span>
            </button>
          </div>
        </div>

        <div id="home-feed-container" class="flex flex-col pb-10 divide-y divide-[var(--sy-border)]"></div>
      </section>

      <!-- CHATS TAB (Dedicated Tab Header, No 3-line Menu, Smooth Official Telegram Swipe Stories) -->
      <section id="tab-chats" class="tab-content hidden h-full flex flex-col overflow-hidden bg-[var(--sy-bg)]">
        <div id="chats-stories-container" class="bg-[var(--sy-bg)] border-b border-[var(--sy-border)] flex flex-col justify-center px-4 select-none relative shrink-0" style="touch-action: pan-y;">
          <div id="compact-story-header" class="sy-compact-bar flex items-center justify-between w-full shrink-0">
            <div id="compact-stories-trigger" class="flex items-center min-w-0 cursor-pointer py-1" onclick="toggleStoriesExpand(!document.getElementById('chats-stories-container')?.classList.contains('is-stories-open'))">
              <div id="compact-stories-circles" class="sy-compact-circles is-empty -space-x-2.5 py-1 pl-0.5 pr-1.5 mr-2 shrink-0"></div>
              <div class="min-w-0">
                <h2 id="chats-title-text" class="text-base font-black tracking-tight name-font leading-tight truncate">Chats</h2>
              </div>
            </div>
            <div class="flex items-center gap-1 relative shrink-0">
              <button type="button" class="w-9 h-9 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-secondary)] hover:text-[var(--sy-text)]" onclick="toggleLocalChatsSearch(event)" aria-label="Filter chats">
                <i class="fas fa-search text-sm"></i>
              </button>
              <button id="btn-chats-tab-menu" type="button" class="w-9 h-9 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-secondary)] hover:text-[var(--sy-text)]" onclick="toggleChatsDropdownMenu(event)" aria-label="Chat options">
                <i class="fas fa-ellipsis-v text-sm"></i>
              </button>
              <div id="chats-tab-dropdown-menu" class="absolute right-0 top-10 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl shadow-xl w-48 py-2 hidden z-50 font-semibold">
                <button onclick="openCreateGroupModal(event)" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5">
                  <i class="fas fa-users text-blue-500 w-4 text-center"></i> Create Group
                </button>
                <button id="btn-chats-unread-filter" onclick="toggleUnreadChatsFilter(event)" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center justify-between gap-2">
                  <span class="flex items-center gap-2.5"><i class="fas fa-envelope-open-text text-blue-500 w-4 text-center"></i> Unread Only</span>
                  <span id="chats-unread-filter-dot" class="hidden w-2 h-2 rounded-full bg-blue-500"></span>
                </button>
                <button onclick="markAllChatsAsRead(event)" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5">
                  <i class="fas fa-check-double text-blue-500 w-4 text-center"></i> Mark all read
                </button>
                <button onclick="openBlockedUsersFromMenu(event)" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5">
                  <i class="fas fa-user-slash text-amber-500 w-4 text-center"></i> Blocked Users
                </button>
                <div class="my-1 border-t border-[var(--sy-border)]"></div>
                <button onclick="clearAllConversations(event)" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5 text-red-500 font-bold">
                  <i class="fas fa-trash-alt w-4 text-center"></i> Clear All Chats
                </button>
              </div>
            </div>
          </div>

          <div id="expanded-story-header" class="sy-stories-drawer is-collapsed w-full flex flex-col gap-2">
            <div id="chats-stories-expanded-list" class="flex gap-3.5 overflow-x-auto hide-scrollbar pt-1 pb-1.5 w-full"></div>
            <button type="button" onclick="toggleStoriesExpand(false)" aria-label="Collapse stories" class="w-12 py-0.5 mx-auto mb-1 flex items-center justify-center"><span class="w-9 h-1 rounded-full bg-[var(--sy-border)] block"></span></button>
          </div>
        </div>

        <div id="chats-local-search-container" class="px-4 py-2 bg-[var(--sy-bg)] hidden border-b border-[var(--sy-border)]">
          <form action="javascript:void(0)" onsubmit="filterLocalChats(); return false;" class="relative">
            <input id="chats-local-search-input" type="search" enterkeyhint="search" inputmode="search" placeholder="Search chats by name..." oninput="filterLocalChats()" class="w-full p-2.5 pl-9 pr-4 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl text-xs outline-none focus:border-blue-500 font-semibold">
            <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-[var(--sy-text-muted)] text-xs"></i>
          </form>
        </div>

        <div id="chats-list" class="flex-1 overflow-y-auto divide-y divide-[var(--sy-border)] bg-[var(--sy-bg)] pb-32" style="touch-action: pan-y;"></div>
      </section>

      <!-- REELS TAB (Always Dark Theme, Edge-to-Edge Full-Width Vertical Snap Player, Sound ON by Default) -->
      <section id="tab-reels" data-reels-dark="true" class="tab-content hidden h-full overflow-hidden bg-black text-white relative">
        <div id="reels-top-bar" class="absolute top-0 left-0 right-0 z-30 flex items-center justify-between px-3.5 pt-3 pb-4 pointer-events-none">
          <button type="button" onclick="switchTab('home')" aria-label="Back to Home" class="pointer-events-auto w-9 h-9 rounded-full bg-black/55 hover:bg-black/70 border border-white/15 flex items-center justify-center text-white transition active:scale-90">
            <i class="fas fa-arrow-left text-sm"></i>
          </button>
          <div class="flex items-center gap-2 pointer-events-auto">
            <button type="button" onclick="openPostSelectorModal('reel')" class="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3.5 py-2 rounded-full shadow-lg flex items-center gap-1.5 transition active:scale-95">
              <i class="fas fa-plus text-[11px]"></i> Create
            </button>
          </div>
        </div>
        <button id="reels-clear-mode-exit" type="button" onclick="toggleReelClearMode(false)" aria-label="Exit clear mode" class="hidden absolute bottom-[80px] right-4 z-30 px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/80 border border-white/20 text-white text-[11px] font-bold flex items-center gap-1.5 transition active:scale-95">
          <i class="fas fa-compress-alt text-[10px]"></i> Exit
        </button>
        <div id="reels-feed-container" class="h-full w-full overflow-y-auto overscroll-y-contain snap-y snap-mandatory hide-scrollbar bg-black text-white" style="touch-action: pan-y; -webkit-overflow-scrolling: touch;"></div>
      </section>

      <!-- TIKTOK-STYLE PROFILE TAB (Pic 1 with Blurred Cover Fade / Pic 2 Clean Compact Without Cover, No 3-line Menu) -->
      <section id="tab-profile" class="tab-content sy-preserved-page hidden h-full overflow-y-auto pb-28 bg-[#000000] text-white">
        <!-- Cover Banner (expands to h-40 when cover exists, collapses cleanly to h-14 when absent) -->
        <div id="prof-cover-wrap" class="relative w-full h-14 overflow-hidden">
          <img id="prof-cover-img" src="" alt="Cover photo" loading="eager" decoding="sync" onclick="handleProfileCoverTap('self')" class="w-full h-full object-cover hidden cursor-pointer">
          <div id="prof-cover-blur" class="hidden absolute inset-x-0 bottom-0 h-20 sy-cover-blur-fade pointer-events-none"></div>
          <div id="prof-cover-grad" class="hidden absolute inset-0 sy-cover-grad-fade pointer-events-none"></div>
          <button id="prof-cover-edit-btn" type="button" onclick="promptStoragePermission('cover')" aria-label="Edit cover photo" class="absolute top-3 left-3 w-9 h-9 rounded-full bg-[var(--sy-surface)]/85 hover:bg-[var(--sy-surface)] backdrop-blur-md border border-[var(--sy-border)] text-[var(--sy-text)] flex items-center justify-center shadow-sm active:scale-95 transition z-20">
            <i class="fas fa-pen text-xs"></i>
          </button>
          <button id="prof-btn-menu" type="button" onclick="openSelfProfileMenu()" aria-label="Profile menu" class="absolute top-3 right-3 w-9 h-9 rounded-full bg-[var(--sy-surface)]/85 hover:bg-[var(--sy-surface)] backdrop-blur-md border border-[var(--sy-border)] text-[var(--sy-text)] flex items-center justify-center shadow-sm active:scale-95 transition z-20">
            <i class="fas fa-bars text-sm"></i>
          </button>
        </div>

        <div id="prof-header-inner" class="px-5 pb-4 mt-0 relative z-10">
          <div id="warning-profile-banner" class="hidden bg-amber-500/20 border border-amber-500/40 rounded-2xl p-3 mb-4 flex items-center justify-between cursor-pointer" onclick="openWarningDetailsModal()">
            <div class="flex items-center gap-2.5">
              <i class="fas fa-exclamation-triangle text-amber-500"></i>
              <div>
                <p id="profile-warning-banner-title" class="text-[11px] font-bold text-amber-500">Profile Warning Active</p>
                <p id="profile-warning-banner-desc" class="text-[9px] text-zinc-400 font-medium">Violated community guidelines. Tap to see details.</p>
              </div>
            </div>
            <i class="fas fa-chevron-right text-slate-400 text-xs"></i>
          </div>

          <div class="flex items-end justify-between gap-4 mb-4">
            <div id="prof-info-col" class="flex-1 min-w-0 pt-1">
              <h2 id="prof-name" class="text-xl font-black text-white break-words name-font leading-normal flex items-center">...</h2>
              <p id="prof-username" class="text-xs text-slate-400 mt-0.5 font-bold tracking-wide name-font">@...</p>
              <div class="flex items-center gap-4 mt-3.5 text-xs font-semibold text-slate-300">
                <div class="flex flex-col items-center text-center font-semibold cursor-pointer hover:opacity-80 transition-opacity" onclick="openMyFollowsModal('following')">
                  <span id="prof-following-count" class="text-sm font-black text-white block">0</span>
                  <span class="text-[10px] text-slate-400 font-medium">Following</span>
                </div>
                <div class="h-6 w-[1px] bg-zinc-800"></div>
                <div class="flex flex-col items-center text-center font-semibold cursor-pointer hover:opacity-80 transition-opacity" onclick="openMyFollowsModal('followers')">
                  <span id="prof-followers-count" class="text-sm font-black text-white block">0</span>
                  <span class="text-[10px] text-slate-400 font-medium">Followers</span>
                </div>
                <div class="h-6 w-[1px] bg-zinc-800"></div>
                <div class="flex flex-col items-center text-center font-semibold">
                  <span id="prof-posts-count" class="text-sm font-black text-white block">0</span>
                  <span class="text-[10px] text-slate-400 font-medium">Posts</span>
                </div>
              </div>
            </div>

            <div class="relative shrink-0">
              <div id="prof-img-ring" data-story-ring-uid="" data-story-ring-variant="profile" class="w-24 h-24 rounded-full p-0 bg-transparent shadow-2xl relative cursor-pointer" onclick="handleProfileAvatarTap('self')">
                <img id="prof-img" src="" alt="" class="w-full h-full rounded-full object-cover bg-zinc-950 border border-zinc-800">
              </div>
              <button type="button" onclick="event.stopPropagation(); promptStoragePermission('pfp')" aria-label="Change profile photo" class="absolute -bottom-0.5 -right-0.5 w-8 h-8 bg-blue-500 text-white hover:bg-blue-400 rounded-full flex items-center justify-center shadow-lg active:scale-95 transition z-10 border-2 border-[#000000]">
                <i class="fas fa-plus text-xs"></i>
              </button>
            </div>
          </div>

          <div class="mb-5">
            <p id="prof-bio" class="text-xs text-slate-300 whitespace-pre-wrap break-words leading-relaxed font-medium"></p>
          </div>

          <div class="grid grid-cols-2 gap-2.5 mb-5">
            <button type="button" onclick="openSettingsSubPage('screen-settings-account')" class="sy-preserved-card bg-[#18181b] hover:bg-zinc-800 border border-zinc-800 py-3 px-3 rounded-2xl flex items-center justify-center gap-2 transition text-xs font-bold text-slate-200 active:scale-[0.98]">
              <i class="fas fa-pen text-blue-400"></i> Edit
            </button>
            <button type="button" onclick="shareMyProfileLink()" class="sy-preserved-card bg-[#18181b] hover:bg-zinc-800 border border-zinc-800 py-3 px-3 rounded-2xl flex items-center justify-center gap-2 transition text-xs font-bold text-slate-200 active:scale-[0.98]">
              <i class="fas fa-share-nodes text-emerald-400"></i> Share Profile
            </button>
          </div>
        </div>

        <div class="flex items-center gap-2 overflow-x-auto no-scrollbar px-4 mb-4 font-bold text-xs">
          <button id="prof-tab-all-btn" type="button" onclick="switchProfileSubTab('all')" class="shrink-0 px-4 py-2 rounded-full bg-blue-600 text-white flex items-center gap-1.5 transition"><i class="fas fa-stream text-[11px]"></i><span>All</span></button>
          <button id="prof-tab-photos-btn" type="button" onclick="switchProfileSubTab('photos')" class="shrink-0 px-4 py-2 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center gap-1.5 transition"><i class="far fa-image text-[11px]"></i><span>Photos</span></button>
          <button id="prof-tab-reels-btn" type="button" onclick="switchProfileSubTab('reels')" class="shrink-0 px-4 py-2 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center gap-1.5 transition"><i class="fas fa-clapperboard text-[11px]"></i><span>Reels</span></button>
          <button id="prof-tab-videos-btn" type="button" onclick="switchProfileSubTab('videos')" class="shrink-0 px-4 py-2 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center gap-1.5 transition"><i class="far fa-play-circle text-[11px]"></i><span>Videos</span></button>
          <button id="prof-tab-details-btn" type="button" onclick="switchProfileSubTab('details')" class="shrink-0 px-4 py-2 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center gap-1.5 transition"><i class="fas fa-info-circle text-[11px]"></i><span>Details</span></button>
        </div>

        <div id="prof-all-section" class="mb-20 min-h-[150px]">
          <div id="my-all-posts-feed" class="divide-y divide-[var(--sy-border)]">
            <p class="text-center text-slate-400 text-xs py-8 font-semibold">No posts yet.</p>
          </div>
        </div>

        <div id="prof-photos-section" class="px-4 mb-20 hidden min-h-[150px]">
          <div id="my-posts-grid" class="sy-bento-photos-grid">
            <p class="col-span-3 text-center text-slate-400 text-xs py-8 font-semibold">No photos yet.</p>
          </div>
        </div>

        <div id="prof-reels-section" class="px-4 mb-20 hidden min-h-[150px] space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-extrabold">Short Reels</h3>
            <span id="my-reels-count-label" class="text-xs font-semibold text-[var(--sy-text-muted)]">0 reels</span>
          </div>
          <div id="my-reels-grid" class="grid grid-cols-3 gap-2">
            <p class="col-span-3 text-center text-slate-400 text-xs py-8 font-semibold">No reels yet.</p>
          </div>
        </div>

        <div id="prof-videos-section" class="px-4 mb-20 hidden min-h-[150px] space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-extrabold">Videos</h3>
            <span id="my-videos-count-label" class="text-xs font-semibold text-[var(--sy-text-muted)]">0 videos</span>
          </div>
          <div id="my-videos-grid" class="space-y-4">
            <p class="text-center text-slate-400 text-xs py-8 font-semibold">No videos yet.</p>
          </div>
        </div>

        <div id="prof-details-section" class="px-4 mb-20 hidden space-y-3 font-semibold">
          <div class="sy-preserved-card bg-[var(--sy-surface)] rounded-2xl p-4 space-y-3 border border-[var(--sy-border)]">
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0"><i class="fas fa-phone-alt text-xs"></i></div>
              <div class="min-w-0">
                <p class="text-[11px] text-[var(--sy-text-muted)]">Mobile</p>
                <p id="prof-phone" class="text-sm truncate">...</p>
              </div>
            </div>
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0"><i class="fas fa-envelope text-xs"></i></div>
                <div class="min-w-0">
                  <p class="text-[11px] text-[var(--sy-text-muted)]">Email Address</p>
                  <p id="prof-email" class="text-sm truncate">Not set</p>
                </div>
              </div>
              <button id="btn-prof-verify-email" type="button" onclick="verifyMyAccountEmail()" class="hidden px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-500 hover:bg-amber-400/30 border border-amber-400/40 text-[10.5px] font-black uppercase tracking-wide shrink-0 transition active:scale-95">Verify</button>
              <span id="prof-email-verified-badge" class="hidden px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-extrabold shrink-0"><i class="fas fa-check-circle mr-1"></i>Verified</span>
            </div>
          </div>
        </div>
      </section>

      <!-- TELEGRAM-STYLE SETTINGS TAB (No Profile Info Hero) -->
      <section id="tab-settings" class="tab-content hidden h-full overflow-y-auto pb-28 bg-[var(--sy-bg)] text-[var(--sy-text)]">
        <div class="sticky top-0 z-20 glass border-b border-[var(--sy-border)] px-4 py-3 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <button type="button" onclick="switchTab('home')" aria-label="Back to Home" class="w-10 h-10 -ml-2 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-blue-500 transition">
              <i class="fas fa-arrow-left text-base"></i>
            </button>
            <h1 class="text-base font-black name-font">Settings</h1>
          </div>
          <button type="button" onclick="logout()" aria-label="Log out" class="w-10 h-10 rounded-full hover:bg-red-500/10 flex items-center justify-center text-red-500 transition">
            <i class="fas fa-sign-out-alt text-sm"></i>
          </button>
        </div>

        <div class="max-w-xl mx-auto pb-24">

          <!-- Single-Account Profile Card (Clean Modern Settings Header) -->
          <div id="settings-profile-card" class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] px-4 py-4 flex items-center gap-3.5">
            <button type="button" onclick="openSettingsSubPage('screen-settings-account')" class="relative shrink-0 rounded-full focus:outline-none">
              <img id="settings-card-pfp" src="${BRAND_FALLBACK_ICON}" alt="Profile" class="w-14 h-14 rounded-full object-cover border border-[var(--sy-border)] bg-[var(--sy-surface-muted)]">
              <span class="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-[var(--sy-surface)]"></span>
            </button>
            <div class="flex-1 min-w-0">
              <button type="button" onclick="openSettingsSubPage('screen-settings-account')" class="w-full text-left min-w-0">
                <p id="settings-card-name" class="text-[15px] font-black text-[var(--sy-text)] inline-flex items-center min-w-0 max-w-full"><span class="truncate leading-tight">Syphra Member</span></p>
                <p id="settings-card-sub" class="text-xs font-semibold text-[var(--sy-text-muted)] truncate mt-0.5">@user</p>
              </button>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="openSettingsSubPage('screen-settings-account')" class="px-3 py-1.5 rounded-full bg-[var(--sy-surface-muted)] hover:opacity-85 text-xs font-bold text-[var(--sy-text)] transition">Edit</button>
              <button type="button" onclick="openSettingsSubPage('screen-settings-account')" aria-label="View account details" class="w-8 h-8 rounded-full bg-blue-500/10 text-blue-500 hover:bg-blue-500/20 flex items-center justify-center transition">
                <i class="fas fa-user text-xs"></i>
              </button>
            </div>
          </div>

          <!-- Group 1: Account -->
          <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
            <button type="button" onclick="openSettingsSubPage('screen-settings-account')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-blue-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-user text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Account</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Number, username, bio, password</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>

            <button type="button" onclick="openSettingsSubPage('screen-settings-verification')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-sky-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-certificate text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Blue Tick Verification</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Official profile badge request</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>
          </div>

          <!-- Group 2: Telegram Core Settings -->
          <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
            <button type="button" onclick="openSettingsSubPage('screen-settings-notifications')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-rose-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-bell text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Notifications and Sounds</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Message alerts, sounds & activity</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>

            <button type="button" onclick="openSettingsSubPage('screen-settings-privacy')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-lock text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Privacy and Security</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Chat Lock, 2FA, online status & blocks</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>

            <button type="button" onclick="openSecurityCenter()" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-laptop text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Devices</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Active sessions & security logs</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>

            <button type="button" onclick="openSettingsSubPage('screen-settings-appearance')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-indigo-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-palette text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Chat Settings</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Themes, dark OLED mode & composer</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>

            <button type="button" onclick="openLanguageSettingsPage()" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-sky-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-globe text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Language</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">App language & region</p>
                </div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <span id="settings-language-label" data-i18n-skip class="text-[11.5px] font-bold text-blue-500 max-w-[120px] truncate">English</span>
                <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
              </div>
            </button>

            <button type="button" onclick="openSettingsSubPage('screen-settings-storage')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-cyan-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-database text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Data and Storage</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Media optimization & cache controls</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>

            <button type="button" onclick="openSavedCollectionsSubPage()" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-bookmark text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Saved Collections</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Your bookmarked posts &amp; custom folders</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>
          </div>

          <!-- Group 3: Help & Support -->
          <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
            <button type="button" onclick="openSupportFromSettings()" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-headset text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Ask a Question</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Contact Syphra Support Center</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>

            <button type="button" onclick="openReportFromSettings()" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-pink-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-flag text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Report a Problem</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Report abuse, accounts, or bugs</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>

            <button type="button" onclick="openSettingsSubPage('screen-settings-faq')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-book-open text-sm"></i></span>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate">Syphra FAQ & Guidelines</p>
                  <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Rules, privacy policy & platform info</p>
                </div>
              </div>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </button>
          </div>

          <!-- Group 4: Log Out -->
          <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
            <button type="button" onclick="logout()" class="w-full min-h-[54px] px-4 py-3 flex items-center gap-3.5 text-left text-red-500 hover:bg-red-500/10 transition">
              <span class="w-9 h-9 rounded-xl bg-red-500/15 text-red-500 flex items-center justify-center shrink-0"><i class="fas fa-sign-out-alt text-sm"></i></span>
              <span class="text-sm font-extrabold">Log Out</span>
            </button>
          </div>
          <p class="text-center text-[11px] font-semibold text-[var(--sy-text-muted)] py-5">Syphra Web <span data-syphra-version>v1.0.0</span></p>
        </div>
      </section>
    </main>

    <!-- FLOATING 5-TAB BOTTOM NAVIGATION BAR (Home, Inbox, Reels, Settings, Profile) -->
    <div id="main-global-footer-wrap" class="fixed bottom-nav-offset left-1/2 -translate-x-1/2 z-40 flex items-center w-[94%] max-w-[440px] justify-center transition-all duration-200">
      <nav id="main-global-footer" aria-label="Primary Navigation" class="relative flex-1 bg-[var(--sy-nav-bg)] backdrop-blur-md border border-[var(--sy-border)] rounded-full p-1 shadow-[0_4px_18px_rgba(0,0,0,0.14)] flex items-center">
        <span id="nav-active-indicator" aria-hidden="true"></span>
        <button type="button" onclick="switchTab('home')" id="nav-home" aria-current="page" class="sy-nav-pill-item is-nav-active flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-full">
          <span class="relative inline-flex items-center justify-center w-[20px] h-[20px] shrink-0">
            <svg class="sy-nav-icon-outline w-[20px] h-[20px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v9.5a1.5 1.5 0 0 0 1.5 1.5H10v-5.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V21h3.5a1.5 1.5 0 0 0 1.5-1.5V10"/></svg>
            <svg class="sy-nav-icon-active w-[20px] h-[20px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M11.36 2.75a1 1 0 0 1 1.28 0l8.5 7.08A1 1 0 0 1 21 11.4v8.1A2.5 2.5 0 0 1 18.5 22h-3.75a.75.75 0 0 1-.75-.75V16a1.5 1.5 0 0 0-1.5-1.5h-1A1.5 1.5 0 0 0 10 16v5.25a.75.75 0 0 1-.75.75H5.5A2.5 2.5 0 0 1 3 19.5v-8.1a1 1 0 0 1-.14-1.57l8.5-7.08z"/></svg>
          </span><span data-nav-label>Home</span>
        </button>
        <button type="button" onclick="switchTab('chats')" id="nav-chats" aria-current="false" class="sy-nav-pill-item relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-full">
          <span class="relative inline-flex items-center justify-center w-[20px] h-[20px] shrink-0">
            <svg class="sy-nav-icon-outline w-[20px] h-[20px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
            <svg class="sy-nav-icon-active w-[20px] h-[20px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M12.5 3h-.5A9.5 9.5 0 0 0 3.7 16.9L2 21.8a.6.6 0 0 0 .76.76l4.9-1.66A9.5 9.5 0 0 0 22 12.5V12A9 9 0 0 0 12.5 3zm-3.5 8.25a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm3.5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm3.5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/></svg>
            <span id="chats-global-badge" class="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-[3px] rounded-full bg-rose-500 text-white text-[8.5px] font-extrabold leading-none flex items-center justify-center tabular-nums ring-[1.5px] ring-[var(--sy-nav-bg)] pointer-events-none hidden">0</span>
          </span><span data-nav-label>Inbox</span>
        </button>
        <button type="button" onclick="switchTab('reels')" id="nav-reels" aria-current="false" class="sy-nav-pill-item flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-full">
          <span class="relative inline-flex items-center justify-center w-[20px] h-[20px] shrink-0">
            <svg class="sy-nav-icon-outline w-[20px] h-[20px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><polygon points="10 8.5 16 12 10 15.5 10 8.5"/></svg>
            <svg class="sy-nav-icon-active w-[20px] h-[20px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M8 2.25A5.75 5.75 0 0 0 2.25 8v8A5.75 5.75 0 0 0 8 21.75h8A5.75 5.75 0 0 0 21.75 16V8A5.75 5.75 0 0 0 16 2.25H8zm2.62 6.08a.75.75 0 0 0-1.12.65v6.04a.75.75 0 0 0 1.12.65l5.26-3.02a.75.75 0 0 0 0-1.3l-5.26-3.02z"/></svg>
          </span><span data-nav-label>Reels</span>
        </button>
        <button type="button" onclick="switchTab('settings')" id="nav-settings" aria-current="false" class="sy-nav-pill-item flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-full">
          <span class="relative inline-flex items-center justify-center w-[20px] h-[20px] shrink-0">
            <svg class="sy-nav-icon-outline w-[20px] h-[20px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            <svg class="sy-nav-icon-active w-[20px] h-[20px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M11.078 2.25c-.917 0-1.699.663-1.85 1.567L9.05 4.889c-.02.12-.115.26-.297.348a7.493 7.493 0 0 0-.986.57c-.166.115-.334.126-.45.083L6.3 5.508a1.875 1.875 0 0 0-2.282.819l-.922 1.597a1.875 1.875 0 0 0 .432 2.385l.84.692c.095.078.17.229.154.43a7.598 7.598 0 0 0 0 1.139c.015.2-.059.352-.153.43l-.841.692a1.875 1.875 0 0 0-.432 2.385l.922 1.597a1.875 1.875 0 0 0 2.282.818l1.019-.382c.115-.043.283-.031.45.082.312.214.641.405.985.57.182.088.277.228.297.35l.178 1.071c.151.904.933 1.567 1.85 1.567h1.844c.916 0 1.699-.663 1.85-1.567l.178-1.072c.02-.12.114-.26.297-.349.344-.165.673-.356.985-.57.167-.114.335-.125.45-.082l1.02.382a1.875 1.875 0 0 0 2.28-.819l.923-1.597a1.875 1.875 0 0 0-.432-2.385l-.84-.692c-.095-.078-.17-.229-.154-.43a7.614 7.614 0 0 0 0-1.139c-.016-.2.059-.352.153-.43l.84-.692c.708-.582.891-1.59.433-2.385l-.922-1.597a1.875 1.875 0 0 0-2.282-.818l-1.02.382c-.114.043-.282.031-.449-.083a7.49 7.49 0 0 0-.985-.57c-.183-.087-.277-.227-.297-.348l-.179-1.072a1.875 1.875 0 0 0-1.85-1.567h-1.843ZM12 15.75a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5Z"/></svg>
          </span><span data-nav-label>Settings</span>
        </button>
        <button type="button" onclick="switchTab('profile')" id="nav-profile" aria-current="false" class="sy-nav-pill-item flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-full select-none">
          <img id="nav-profile-img" src="${BRAND_FALLBACK_ICON}" alt="Profile" class="w-5 h-5 rounded-full object-cover border border-[var(--sy-border)] shrink-0 pointer-events-none"><span data-nav-label>Profile</span>
        </button>
      </nav>
    </div>
  </div>

  <!-- LONG-PRESS PROFILE ACCOUNT SWITCHER POPOVER (Telegram Style) -->
  <div id="profile-accounts-popover" class="fixed inset-0 z-[88] bg-black/35 backdrop-blur-[3px] hidden" onclick="if(event.target===this) closeProfileAccountPopover()">
    <div id="profile-accounts-popover-card" class="absolute right-4 bottom-24 w-[240px] rounded-2xl bg-[var(--sy-surface-elevated)] border border-[var(--sy-border)] shadow-2xl overflow-hidden text-[var(--sy-text)]">
      <button type="button" onclick="closeProfileAccountPopover(); openAccountsSubPage(); showAddAccountForm();" class="w-full px-4 py-3 flex items-center gap-3 text-left text-sm font-bold text-blue-500 hover:bg-[var(--sy-surface-muted)] transition">
        <span class="w-8 h-8 rounded-full bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0"><i class="fas fa-plus text-xs"></i></span>
        <span>Add Account</span>
      </button>
      <div class="h-px bg-[var(--sy-border)]"></div>
      <div id="profile-accounts-popover-list" class="divide-y divide-[var(--sy-border)] max-h-60 overflow-y-auto"></div>
    </div>
  </div>

  <!-- LEFT SLIDE-OUT NAVIGATION DRAWER (60% Width) -->
  <div id="syphra-drawer-backdrop" class="fixed inset-0 z-[95] bg-black/60 backdrop-blur-[2px] hidden">
    <aside id="syphra-drawer-panel" class="sy-drawer-panel h-full w-[60%] max-w-[270px] bg-[var(--sy-surface-elevated)] border-r border-[var(--sy-border)] flex flex-col justify-between text-[var(--sy-text)] shadow-2xl">
      <div class="px-3.5 py-2.5 border-b border-[var(--sy-border)] flex items-center justify-between gap-2 shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          <img src="${BRAND_FALLBACK_ICON}" alt="Syphra" class="w-8 h-8 rounded-xl object-cover border border-[var(--sy-border)] shrink-0">
          <div class="min-w-0">
            <p class="text-sm font-black leading-none name-font truncate">Syphra</p>
          </div>
        </div>
        <button id="drawer-theme-toggle" type="button" aria-label="Toggle theme" class="w-8 h-8 rounded-full border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] hover:opacity-90 flex items-center justify-center transition active:scale-90 shrink-0">
          <i id="drawer-theme-icon" class="fas fa-sun text-amber-400 text-xs"></i>
        </button>
      </div>

      <div class="flex-1 overflow-y-auto px-2.5 py-2 space-y-2.5 hide-scrollbar">
        <div class="space-y-0.5">
          <p class="px-2.5 text-[9.5px] font-black uppercase tracking-widest text-[var(--sy-text-muted)]">Platform</p>
          <button data-drawer-nav="home" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v9.5a1.5 1.5 0 0 0 1.5 1.5H10v-5.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V21h3.5a1.5 1.5 0 0 0 1.5-1.5V10"/></svg>
            <span class="truncate">Home Feed</span>
          </button>
          <button data-drawer-nav="chats" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
            <span class="truncate">Chats &amp; Groups</span>
          </button>
          <button data-drawer-nav="reels" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><polygon points="10 8.5 16 12 10 15.5 10 8.5"/></svg>
            <span class="truncate">Reels</span>
          </button>
          <button data-drawer-nav="profile" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>
            <span class="truncate">Profile</span>
          </button>
        </div>

        <div class="space-y-0.5">
          <p class="px-2.5 text-[9.5px] font-black uppercase tracking-widest text-[var(--sy-text-muted)]">Shortcuts</p>
          <button data-drawer-nav="notifications" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center justify-between gap-1.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span class="flex items-center gap-2.5 min-w-0">
              <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
              <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
              <span class="truncate">Notifications</span>
            </span>
            <span id="drawer-notif-badge" class="hidden px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[9px] font-extrabold shrink-0">0</span>
          </button>
          <button data-drawer-nav="collections" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            <span class="truncate">Saved Collections</span>
          </button>
          <button data-drawer-nav="groups" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            <span class="truncate">My Groups</span>
          </button>
          <button data-drawer-nav="security" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0 text-blue-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9.5 12l2 2 3.5-3.5"/></svg>
            <span class="truncate">Security &amp; Devices</span>
          </button>
          <button data-drawer-nav="settings" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.79 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            <span class="truncate">Settings</span>
          </button>
        </div>

        <div class="space-y-0.5">
          <p class="px-2.5 text-[9.5px] font-black uppercase tracking-widest text-[var(--sy-text-muted)]">Help &amp; App</p>
          <button data-drawer-nav="support" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 5 .5c0 1.5-2.5 2-2.5 3.5"/><circle cx="12" cy="17" r=".75" fill="currentColor" stroke="none"/></svg>
            <span class="truncate">Support</span>
          </button>
          <button data-drawer-nav="report" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3v18"/><path d="M5 4h11l-2 4 2 4H5"/></svg>
            <span class="truncate">Report Issue</span>
          </button>
          <button data-drawer-nav="share-app" class="sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0 text-emerald-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
            <span class="truncate">Share Syphra</span>
          </button>
          <button id="drawer-install-app-btn" data-drawer-nav="install-app" class="hidden sy-drawer-item w-full px-2 py-2 rounded-xl flex items-center gap-2.5 text-[12px] font-bold text-blue-500 hover:bg-blue-500/10 transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            <span class="truncate">Install App</span>
          </button>
        </div>

        <div class="space-y-0.5">
          <p class="px-2.5 text-[9.5px] font-black uppercase tracking-widest text-[var(--sy-text-muted)]">About &amp; Legal</p>
          <button data-drawer-nav="about" class="sy-drawer-item w-full px-2 py-1.5 rounded-xl flex items-center gap-2.5 text-[12px] font-semibold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><circle cx="12" cy="8.5" r=".75" fill="currentColor" stroke="none"/></svg>
            <span class="truncate">About</span>
          </button>
          <button data-drawer-nav="contact" class="sy-drawer-item w-full px-2 py-1.5 rounded-xl flex items-center gap-2.5 text-[12px] font-semibold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>
            <span class="truncate">Contact Us</span>
          </button>
          <button data-drawer-nav="disclaimer" class="sy-drawer-item w-full px-2 py-1.5 rounded-xl flex items-center gap-2.5 text-[12px] font-semibold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 16H3L12 3z"/><path d="M12 10v4"/><circle cx="12" cy="17" r=".75" fill="currentColor" stroke="none"/></svg>
            <span class="truncate">Disclaimer</span>
          </button>
          <button data-drawer-nav="privacy" class="sy-drawer-item w-full px-2 py-1.5 rounded-xl flex items-center gap-2.5 text-[12px] font-semibold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
            <span class="truncate">Privacy Policy</span>
          </button>
          <button data-drawer-nav="terms" class="sy-drawer-item w-full px-2 py-1.5 rounded-xl flex items-center gap-2.5 text-[12px] font-semibold hover:bg-[var(--sy-surface-muted)] transition">
            <span data-drawer-indicator class="w-1 h-4 rounded-full bg-transparent transition-colors shrink-0"></span>
            <svg class="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/></svg>
            <span class="truncate">Terms &amp; Conditions</span>
          </button>
        </div>

        <div id="drawer-telegram-section" class="space-y-1.5 pt-1 border-t border-[var(--sy-border)]/70">
          <p class="px-2 pt-1.5 text-[9.5px] font-black uppercase tracking-widest text-[var(--sy-text-muted)]">Official Telegram</p>
          <div id="drawer-telegram-channels-grid" class="px-2 grid grid-cols-3 gap-2">
            <a href="https://t.me/synva_bot" target="_blank" rel="noopener noreferrer" aria-label="Telegram Support" title="Telegram Support" class="sy-social-btn flex items-center justify-center h-9 rounded-xl border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] hover:scale-[1.03] active:scale-95 transition" style="color:#229ED9"><i class="fab fa-telegram-plane text-[15px]"></i></a>
            <a href="https://t.me/synva_bot" target="_blank" rel="noopener noreferrer" aria-label="Telegram Help Center" title="Telegram Help Center" class="sy-social-btn flex items-center justify-center h-9 rounded-xl border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] hover:scale-[1.03] active:scale-95 transition" style="color:#2563eb"><i class="fas fa-headset text-[14px]"></i></a>
            <a href="https://t.me/synva_bot" target="_blank" rel="noopener noreferrer" aria-label="Telegram Community" title="Telegram Community" class="sy-social-btn flex items-center justify-center h-9 rounded-xl border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] hover:scale-[1.03] active:scale-95 transition" style="color:#10b981"><i class="fas fa-users text-[13px]"></i></a>
          </div>
        </div>

        <div id="drawer-social-section" class="hidden space-y-1.5 pt-0.5">
          <p class="px-2 text-[9.5px] font-black uppercase tracking-widest text-[var(--sy-text-muted)]">Follow Us</p>
          <div id="drawer-social-links-grid" class="px-2 grid grid-cols-3 gap-2">${renderSocialIcons()}</div>
        </div>
        <p class="px-2.5 pt-0.5 pb-1 text-[10px] font-semibold text-[var(--sy-text-muted)]">Syphra <span data-syphra-version>v1.0.0</span></p>
      </div>

      <!-- Pinned User Profile Card -->
      <div class="p-2.5 pb-safe border-t border-[var(--sy-border)] bg-[var(--sy-surface)] flex items-center justify-between gap-2">
        <button id="drawer-pinned-profile" type="button" class="flex items-center gap-2 min-w-0 flex-1 text-left">
          <div class="relative shrink-0">
            <img id="drawer-profile-img" src="${BRAND_FALLBACK_ICON}" alt="" class="w-9 h-9 rounded-full object-cover border border-[var(--sy-border)]">
            <span id="drawer-profile-online" class="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[var(--sy-surface)] bg-emerald-500"></span>
          </div>
          <div class="min-w-0">
            <p id="drawer-profile-name" class="text-xs font-black inline-flex items-center min-w-0 max-w-full"></p>
            <p id="drawer-profile-username" class="text-[10px] text-[var(--sy-text-muted)] truncate"></p>
          </div>
        </button>
        <button id="btn-drawer-logout" type="button" onclick="logout()" aria-label="Logout" class="w-8 h-8 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500/20 flex items-center justify-center shrink-0">
          <i class="fas fa-sign-out-alt text-xs"></i>
        </button>
      </div>
    </aside>
  </div>

  <!-- PRESERVED SEARCH PAGE -->
  <div id="screen-search" class="sy-preserved-page fixed inset-0 z-[60] bg-[#000000] hidden flex flex-col text-white">
    <header class="glass sticky top-0 p-4 border-b border-zinc-800 flex items-center justify-between z-30">
      <div class="flex items-center gap-3">
        <i class="fas fa-arrow-left text-blue-500 cursor-pointer text-lg" onclick="toggleSearch()"></i>
        <h1 id="search-header-title" class="text-lg font-black name-font">Search</h1>
      </div>
    </header>
    <div class="p-4 flex-1 overflow-y-auto space-y-4">
      <div class="sy-preserved-card flex bg-[#18181b] p-1 rounded-xl border border-zinc-800">
        <button id="search-tab-global" onclick="setSearchMode('global')" class="flex-1 py-2 text-xs font-bold bg-blue-600 text-white rounded-lg shadow-sm transition">Global Search</button>
        <button id="search-tab-newchat" onclick="setSearchMode('newchat')" class="flex-1 py-2 text-xs font-bold text-slate-400 rounded-lg transition">New Chat</button>
      </div>
      <form id="search-container-global" action="javascript:void(0)" onsubmit="performSearch(); return false;" class="relative">
        <input id="search-input-global" type="search" enterkeyhint="search" inputmode="search" placeholder="Search users or groups..." class="w-full p-4 pr-12 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl outline-none text-sm font-semibold focus:border-blue-500">
        <button type="submit" aria-label="Search" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-blue-500">
          <i class="fas fa-search"></i>
        </button>
      </form>
      <form id="search-container-newchat" action="javascript:void(0)" onsubmit="performSearch(); return false;" class="relative hidden">
        <input id="search-input-newchat" type="search" enterkeyhint="search" inputmode="search" placeholder="Search phone, email or username" class="w-full p-4 pr-12 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl outline-none text-sm font-semibold focus:border-blue-500">
        <button type="submit" aria-label="Search" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-blue-500">
          <i class="fas fa-search"></i>
        </button>
      </form>
      <div id="search-result" class="mt-4 mb-2 max-h-[68vh] overflow-y-auto space-y-2"></div>
    </div>
  </div>

  <!-- FULL-PAGE SUBPAGES (Notifications, Support, Report, Info, Security Center — layered above z-[65] settings subpages) -->
  <div id="screen-notifications" class="fixed inset-0 z-[75] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center justify-between">
      <div class="flex items-center gap-3">
        <button type="button" onclick="closeNotificationsPage()" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
        <h1 class="text-base font-black name-font">Notifications</h1>
      </div>
      <button type="button" onclick="markAllNotificationsRead()" class="text-xs font-bold text-blue-500 hover:underline">Mark all read</button>
    </header>
    <div id="notifications-list-container" class="flex-1 overflow-y-auto p-4 space-y-2.5 max-w-xl w-full mx-auto"></div>
  </div>

  <div id="screen-support" class="fixed inset-0 z-[75] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center gap-3">
      <button type="button" onclick="closeSubPage('screen-support')" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <h1 class="text-base font-black name-font">Support & Help Center</h1>
    </header>
    <div class="flex-1 overflow-y-auto w-full pb-12">
      <div class="mt-3 px-4 py-4 border-y border-[var(--sy-border)] bg-[var(--sy-surface)] space-y-3">
        <h2 class="text-xs font-black uppercase tracking-wider text-blue-500">Create Support Ticket</h2>
        <input id="support-subject-input" type="text" placeholder="Subject (e.g., Verification or Account Help)" class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold outline-none focus:border-blue-500">
        <input id="support-category-select" type="hidden" value="general">
        <button id="support-category-select-btn" type="button" data-custom-select="support-category-select" onclick="openCustomSelectSheet('support-category-select')" class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold flex items-center justify-between text-left hover:border-blue-500 transition">
          <span id="support-category-select-label">General Assistance</span>
          <i class="fas fa-chevron-down text-[10px] text-[var(--sy-text-muted)]"></i>
        </button>
        <textarea id="support-message-input" rows="4" enterkeyhint="enter" placeholder="Describe your request clearly..." class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold outline-none focus:border-blue-500 resize-none"></textarea>
        <button id="btn-submit-support" type="button" onclick="submitSupportTicket()" class="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition">Submit Support Ticket</button>
      </div>
      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <h3 class="px-4 pt-3.5 pb-2 text-xs font-black uppercase tracking-wider text-[var(--sy-text-muted)]">My Recent Requests</h3>
        <div id="support-tickets-list" class="divide-y divide-[var(--sy-border)]"></div>
      </div>
    </div>
  </div>

  <div id="screen-report" class="fixed inset-0 z-[75] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center gap-3">
      <button type="button" onclick="closeSubPage('screen-report')" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <h1 class="text-base font-black name-font">Report User, Content, or Bug</h1>
    </header>
    <div class="flex-1 overflow-y-auto w-full pb-12">
      <div class="mt-3 px-4 py-4 border-y border-[var(--sy-border)] bg-[var(--sy-surface)] space-y-3">
        <label class="block text-[10px] font-bold uppercase text-[var(--sy-text-muted)]">Target Type</label>
        <input id="report-target-type" type="hidden" value="user">
        <button id="report-target-type-btn" type="button" data-custom-select="report-target-type" onclick="openCustomSelectSheet('report-target-type')" class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold flex items-center justify-between text-left hover:border-blue-500 transition">
          <span id="report-target-type-label">User Profile</span>
          <i class="fas fa-chevron-down text-[10px] text-[var(--sy-text-muted)]"></i>
        </button>
        <label class="block text-[10px] font-bold uppercase text-[var(--sy-text-muted)]">Target Username / ID</label>
        <input id="report-target-id" type="text" placeholder="@username or ID" class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold outline-none focus:border-blue-500">
        <label class="block text-[10px] font-bold uppercase text-[var(--sy-text-muted)]">Reason</label>
        <input id="report-reason-select" type="hidden" value="harassment">
        <button id="report-reason-select-btn" type="button" data-custom-select="report-reason-select" onclick="openCustomSelectSheet('report-reason-select')" class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold flex items-center justify-between text-left hover:border-blue-500 transition">
          <span id="report-reason-select-label">Harassment or Bullying</span>
          <i class="fas fa-chevron-down text-[10px] text-[var(--sy-text-muted)]"></i>
        </button>
        <label class="block text-[10px] font-bold uppercase text-[var(--sy-text-muted)]">Details</label>
        <textarea id="report-details-input" rows="4" enterkeyhint="enter" placeholder="Provide details so our safety team can review..." class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold outline-none focus:border-blue-500 resize-none"></textarea>
        <button id="btn-submit-report" type="button" onclick="submitUserReport()" class="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold transition">Submit Report</button>
      </div>
    </div>
  </div>

  <div id="screen-info-page" class="fixed inset-0 z-[75] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center gap-3">
      <button type="button" onclick="closeSubPage('screen-info-page')" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <div>
        <h1 id="info-page-title" class="text-base font-black name-font">Info</h1>
        <p id="info-page-subtitle" class="text-[10px] text-[var(--sy-text-muted)] font-semibold">Syphra</p>
      </div>
    </header>
    <div id="info-page-body" class="flex-1 overflow-y-auto p-4 space-y-3 max-w-xl w-full mx-auto"></div>
  </div>

  <!-- SECURITY & SESSIONS CENTER (Redesigned to Match Pic 3, z-[75] above Settings subpages) -->
  <div id="screen-security-center" class="fixed inset-0 z-[75] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="bg-[var(--sy-surface)] sticky top-0 px-4 py-3.5 border-b border-[var(--sy-border)] flex items-center justify-between gap-3">
      <div class="flex items-center gap-3 min-w-0">
        <button type="button" onclick="closeSubPage('screen-security-center')" class="p-1.5 text-blue-600"><i class="fas fa-chevron-left text-base"></i></button>
        <h1 class="text-base font-black name-font truncate">Devices & Active Sessions</h1>
      </div>
      <span id="security-center-status-badge" class="px-3 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-[11px] font-bold shrink-0">Standard</span>
    </header>
    <div id="security-center-scroll" class="flex-1 overflow-y-auto w-full pb-12">
      <div class="mt-3 border-y border-[var(--sy-border)] bg-[var(--sy-surface)]">
        <div class="px-4 py-3.5 border-b border-[var(--sy-border)] flex items-start justify-between gap-2">
          <div>
            <h2 class="text-xs font-black uppercase tracking-wider text-blue-600">Active Sessions</h2>
            <p id="security-sessions-count" class="text-[11px] text-[var(--sy-text-muted)] font-medium mt-0.5">1 device logged in</p>
          </div>
          <button type="button" onclick="revokeOtherSessions()" class="px-3.5 py-1.5 rounded-full bg-rose-500/10 text-rose-500 text-[11px] font-bold hover:bg-rose-500/20 transition shrink-0">Logout Others</button>
        </div>
        <div id="security-sessions-list" class="divide-y divide-[var(--sy-border)] text-xs"></div>
      </div>

      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <button type="button" onclick="openChatLockSetup()" class="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center shrink-0">
              <i class="fas fa-lock text-base"></i>
            </div>
            <div class="min-w-0">
              <p class="text-sm font-extrabold">Chat Lock</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] font-medium">Passcode, recovery email & auto-lock</p>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span id="security-chatlock-pill" class="px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-[11px] font-bold">Off</span>
            <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
          </div>
        </button>

        <button type="button" onclick="open2FASetupModal()" class="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
              <i class="fas fa-shield-alt text-base"></i>
            </div>
            <div class="min-w-0">
              <p class="text-sm font-extrabold">2FA Protection</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] font-medium">Server-hashed passcode & recovery</p>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span id="security-2fa-pill" class="px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-[11px] font-bold">Off</span>
            <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
          </div>
        </button>
      </div>

      <div class="mt-3 border-y border-[var(--sy-border)] bg-[var(--sy-surface)]">
        <div class="px-4 py-3 border-b border-[var(--sy-border)] flex items-center justify-between gap-2">
          <h2 class="text-xs font-black uppercase tracking-wider text-[var(--sy-text-muted)]">Recent Security Events</h2>
          <span class="px-2.5 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">All Clear</span>
        </div>
        <div id="security-events-list" class="divide-y divide-[var(--sy-border)] text-xs"></div>
      </div>

      <div class="mt-3 border-y border-[var(--sy-border)] bg-[var(--sy-surface)]">
        <div class="px-4 py-3 border-b border-[var(--sy-border)]">
          <h2 class="text-xs font-black uppercase tracking-wider text-[var(--sy-text-muted)]">Blocked Users</h2>
        </div>
        <div id="security-blocked-users-list" class="divide-y divide-[var(--sy-border)] text-xs"></div>
      </div>
    </div>
  </div>

  <!-- DEDICATED FULL TELEGRAM SETTINGS SUB-PAGES -->

  <!-- 1. Account Sub-Page (Edge-to-Edge Full Width, Telegram Style) -->
  <div id="screen-settings-account" class="fixed inset-0 z-[65] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center justify-between">
      <div class="flex items-center gap-3">
        <button type="button" onclick="closeSettingsSubPage('screen-settings-account')" aria-label="Back" class="w-9 h-9 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text)] hover:opacity-85 transition"><i class="fas fa-arrow-left text-sm"></i></button>
        <h1 class="text-base font-black name-font">Account</h1>
      </div>
      <span class="text-[11px] font-bold text-[var(--sy-text-muted)] px-1">Tap to edit</span>
    </header>
    <div class="flex-1 overflow-y-auto pb-12 w-full">
      <!-- Your name -->
      <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <p class="px-4 pt-3 pb-1 text-xs font-extrabold text-blue-500">Your name</p>
        <button type="button" onclick="openAccountFieldSheet('name')" class="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <p id="set-acc-name" class="text-[15px] font-bold truncate">...</p>
          <i class="fas fa-chevron-right text-[11px] text-[var(--sy-text-muted)] shrink-0"></i>
        </button>
      </section>

      <!-- Bio -->
      <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <p class="px-4 pt-3 pb-1 text-xs font-extrabold text-blue-500">Bio</p>
        <button type="button" onclick="openAccountFieldSheet('bio')" class="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <p id="set-acc-bio" class="text-sm font-medium leading-relaxed whitespace-pre-wrap break-words flex-1">No bio added yet.</p>
          <i class="fas fa-chevron-right text-[11px] text-[var(--sy-text-muted)] shrink-0"></i>
        </button>
      </section>

      <!-- Your Info -->
      <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <p class="px-4 pt-3 pb-1.5 text-xs font-extrabold text-blue-500">Your Info</p>
        <div class="divide-y divide-[var(--sy-border)]">
          <button type="button" onclick="openAccountFieldSheet('phone')" class="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <div class="flex items-center gap-3.5 min-w-0">
              <span class="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-phone-alt text-xs"></i></span>
              <div class="min-w-0">
                <p id="set-acc-phone" class="text-sm font-bold truncate">Not set</p>
                <p class="text-[11px] text-[var(--sy-text-muted)]">Mobile number</p>
              </div>
            </div>
            <i class="fas fa-chevron-right text-[11px] text-[var(--sy-text-muted)] shrink-0"></i>
          </button>
          <button type="button" onclick="openAccountFieldSheet('username')" class="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <div class="flex items-center gap-3.5 min-w-0">
              <span class="w-8 h-8 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-at text-xs"></i></span>
              <div class="min-w-0">
                <p id="set-acc-username" class="text-sm font-bold truncate">@...</p>
                <p class="text-[11px] text-[var(--sy-text-muted)]">Username</p>
              </div>
            </div>
            <i class="fas fa-chevron-right text-[11px] text-[var(--sy-text-muted)] shrink-0"></i>
          </button>
          <div class="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-[var(--sy-surface-muted)] transition">
            <button type="button" onclick="openAccountEmailSheet()" class="flex items-center gap-3.5 min-w-0 flex-1 text-left">
              <span class="w-8 h-8 rounded-full bg-blue-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-envelope text-xs"></i></span>
              <div class="min-w-0">
                <p id="set-acc-email" class="text-sm font-bold truncate">Not set</p>
                <p class="text-[11px] text-[var(--sy-text-muted)]">Email Address</p>
              </div>
            </button>
            <div class="flex items-center gap-2 shrink-0">
              <button id="set-acc-email-verify-btn" type="button" onclick="verifyMyAccountEmail()" class="hidden px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-500 hover:bg-amber-400/30 border border-amber-400/40 text-[10px] font-black uppercase tracking-wide transition active:scale-95">Verify</button>
              <span id="set-acc-email-verified-badge" class="hidden px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-extrabold"><i class="fas fa-check-circle mr-1"></i>Verified</span>
              <button type="button" onclick="openAccountEmailSheet()" aria-label="Edit email" class="text-[var(--sy-text-muted)] p-1"><i class="fas fa-chevron-right text-[11px]"></i></button>
            </div>
          </div>
        </div>
      </section>

      <!-- My Groups (opens Bottom Sheet with owned groups only) -->
      <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <button type="button" id="btn-account-my-groups" onclick="openMyGroupsSheet()" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-8 h-8 rounded-full bg-violet-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-users text-xs"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Groups</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">View and manage groups you own</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>
      </section>

      <!-- Devices & Active Sessions (Single-Account Security Replacement) -->
      <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <button type="button" onclick="openSecurityCenter()" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-laptop-medical text-xs"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Devices & Active Sessions</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Review logged-in devices & security events</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>
      </section>

      <!-- Export Data & Danger Zone -->
      <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <button type="button" onclick="exportMyAccountData()" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-8 h-8 rounded-full bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0"><i class="fas fa-download text-xs"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Export My Data</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Download profile and settings as JSON</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>
        <button type="button" onclick="requestDeleteMyAccount()" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-red-500/10 transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-8 h-8 rounded-full bg-red-500/15 text-red-500 flex items-center justify-center shrink-0"><i class="fas fa-user-slash text-xs"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold text-red-500 truncate">Delete Account</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Permanently remove account access</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-red-500/70 shrink-0"></i>
        </button>
      </section>

      <!-- Log Out -->
      <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <button type="button" onclick="logout()" class="w-full min-h-[52px] px-4 py-3 text-center text-sm font-extrabold text-red-500 hover:bg-red-500/10 transition">
          Log Out
        </button>
      </section>
    </div>
  </div>

  <!-- My Groups Bottom Sheet (Owned Groups Only) -->
  <div id="sheet-my-groups" data-bottom-sheet class="fixed inset-0 z-[96] bg-black/55 backdrop-blur-[2px] hidden flex items-end justify-center" aria-hidden="true">
    <div class="sy-sheet-panel w-full max-w-xl rounded-t-3xl bg-[var(--sy-surface-elevated)] border-t border-[var(--sy-border)] text-[var(--sy-text)] shadow-2xl max-h-[75vh] flex flex-col">
      <div data-sheet-handle class="pt-3 pb-2 flex flex-col items-center cursor-grab">
        <span class="w-10 h-1 rounded-full bg-[var(--sy-border)]"></span>
      </div>
      <div class="px-4 pb-3 border-b border-[var(--sy-border)] flex items-center justify-between">
        <div>
          <h2 class="text-base font-black name-font">My Groups</h2>
          <p class="text-[11px] font-semibold text-[var(--sy-text-muted)]">Groups created and owned by you</p>
        </div>
        <button type="button" onclick="closeMyGroupsSheet()" aria-label="Close" class="w-8 h-8 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-xs"><i class="fas fa-times"></i></button>
      </div>
      <div id="my-groups-sheet-list" class="flex-1 overflow-y-auto divide-y divide-[var(--sy-border)] pb-6"></div>
    </div>
  </div>

  <!-- 2. Blue Tick Verification Sub-Page -->
  <div id="screen-settings-verification" class="fixed inset-0 z-[65] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center gap-3">
      <button type="button" onclick="closeSettingsSubPage('screen-settings-verification')" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <h1 class="text-base font-black name-font">Blue Tick Verification</h1>
    </header>
    <div class="flex-1 overflow-y-auto w-full pb-12">
      <div class="mt-3 px-4 py-4 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold text-[var(--sy-text-muted)]">Account Verification Status</span>
          <span id="verify-page-status-badge" class="text-xs font-extrabold text-[var(--sy-text-secondary)]">Standard Account</span>
        </div>
        <p id="verify-page-status-desc" class="text-xs leading-relaxed text-[var(--sy-text-secondary)]">Submit a verification request with a brief note explaining your public profile or channel.</p>
      </div>

      <div id="verify-page-form-wrap" class="mt-3 px-4 py-4 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] space-y-3">
        <label for="verify-page-reason-input" class="block text-xs font-extrabold">Why should this profile be verified?</label>
        <textarea id="verify-page-reason-input" rows="4" enterkeyhint="enter" placeholder="Share your official links, creator role, or community reason..." class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold outline-none focus:border-blue-500 resize-none"></textarea>
        <button type="button" onclick="submitVerificationFromSubPage()" class="w-full min-h-[44px] py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition">Submit Verification Request</button>
      </div>
    </div>
  </div>

  <!-- 3. Notifications & Sounds Sub-Page -->
  <div id="screen-settings-notifications" class="fixed inset-0 z-[65] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center gap-3">
      <button type="button" onclick="closeSettingsSubPage('screen-settings-notifications')" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <h1 class="text-base font-black name-font">Notifications and Sounds</h1>
    </header>
    <div class="flex-1 overflow-y-auto pb-12 max-w-xl w-full mx-auto">
      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p class="text-sm font-bold">In-App Activity Alerts</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Likes, comments, new messages & security events</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-notif-alerts" class="sr-only peer" onchange="saveNotificationPreference('syphra_notif_alerts', 'toggle-notif-alerts')" checked>
            <div class="w-10 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>

        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p class="text-sm font-bold">Sounds & Ringtone Alerts</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Play subtle audio cues for incoming calls and messages</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-notif-sounds" class="sr-only peer" onchange="saveNotificationPreference('syphra_notif_sounds', 'toggle-notif-sounds')" checked>
            <div class="w-10 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>
      </div>

      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <button type="button" onclick="openNotificationsFromSettings()" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <span class="text-sm font-bold text-blue-500">Open Notifications Feed</span>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>
        <button type="button" onclick="markAllNotificationsRead()" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <span class="text-sm font-bold">Mark All Notifications as Read</span>
          <i class="fas fa-check text-xs text-emerald-500"></i>
        </button>
      </div>
    </div>
  </div>

  <!-- 4. Privacy & Security Sub-Page -->
  <div id="screen-settings-privacy" class="fixed inset-0 z-[65] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center gap-3">
      <button type="button" onclick="closeSettingsSubPage('screen-settings-privacy')" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <h1 class="text-base font-black name-font">Privacy and Security</h1>
    </header>
    <div class="flex-1 overflow-y-auto pb-12 max-w-xl w-full mx-auto">
      <!-- Security Health Checkup -->
      <div class="mt-3 mx-3 rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-surface)] p-4 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="text-xs font-extrabold uppercase tracking-wider text-blue-500">Security Checkup</p>
            <p class="text-[11px] text-[var(--sy-text-muted)] mt-0.5">Live account protection summary</p>
          </div>
          <span id="security-health-score" class="text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-500 shrink-0">0/3 Protected</span>
        </div>
        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-xl bg-[var(--sy-surface-muted)] px-2 py-2.5">
            <p class="text-[10px] font-semibold text-[var(--sy-text-muted)]">Email</p>
            <p id="sec-check-email" class="text-[11px] font-bold text-amber-500 mt-0.5">Not Verified</p>
          </div>
          <div class="rounded-xl bg-[var(--sy-surface-muted)] px-2 py-2.5">
            <p class="text-[10px] font-semibold text-[var(--sy-text-muted)]">2FA</p>
            <p id="sec-check-2fa" class="text-[11px] font-bold text-amber-500 mt-0.5">Off</p>
          </div>
          <div class="rounded-xl bg-[var(--sy-surface-muted)] px-2 py-2.5">
            <p class="text-[10px] font-semibold text-[var(--sy-text-muted)]">Chat Lock</p>
            <p id="sec-check-chatlock" class="text-[11px] font-bold text-amber-500 mt-0.5">Off</p>
          </div>
        </div>
      </div>

      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <button type="button" onclick="openPrivacyActions('chatlock')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div>
            <p class="text-sm font-bold">Chat Lock Password</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Server-hashed password lock for private chats</p>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>

        <button type="button" onclick="openPrivacyActions('convlock')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div>
            <p class="text-sm font-bold">Conversation Lock</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Lock up to 3 specific chats or groups separately</p>
          </div>
          <div class="flex items-center gap-2">
            <span id="privacy-sub-convlock-status" class="text-xs font-semibold text-blue-500">Off</span>
            <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
          </div>
        </button>

        <button type="button" onclick="openPrivacyActions('2fa')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div>
            <p class="text-sm font-bold">Two-Step Verification (2FA)</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Require extra passcode when signing in</p>
          </div>
          <div class="flex items-center gap-2">
            <span id="privacy-sub-2fa-status" class="text-xs font-semibold text-blue-500">Off</span>
            <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
          </div>
        </button>

        <button type="button" onclick="openPrivacyActions('password')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div>
            <p class="text-sm font-bold">Change Account Password</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Update your login credentials</p>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>

        <button type="button" onclick="openPrivacyActions('devices')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div>
            <p class="text-sm font-bold">Active Sessions & Blocked Users</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Review signed-in devices & unblock accounts</p>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>
      </div>

      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p class="text-sm font-bold">Online Status Visibility</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Show when you are active (<span id="settings-sub-online">Visible</span>)</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-online-status" class="sr-only peer" onchange="toggleOnlineStatusVisibility()" checked>
            <div class="w-10 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>

        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p class="text-sm font-bold">Self-Destruct Chat Messages (24h)</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Auto-clear temporary private threads after 24 hours</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-privacy-destruct" class="sr-only peer" onchange="toggleSelfDestructFromPrivacy()">
            <div class="w-10 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>

        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p class="text-sm font-bold">Read Receipts</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Send & display seen status in private chats</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-read-receipts" class="sr-only peer" onchange="savePrivacyPreference('syphra_read_receipts', 'toggle-read-receipts', 'Read receipts')" checked>
            <div class="w-10 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>

        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p class="text-sm font-bold">Data Saver (Reduce Auto-Preload)</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Lower video & media preloading on mobile data</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-data-saver" class="sr-only peer" onchange="savePrivacyPreference('syphra_data_saver', 'toggle-data-saver', 'Data Saver mode')">
            <div class="w-10 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>
      </div>

      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold">Following List Visibility</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Followers list is always public; counts stay visible</p>
          </div>
          <input id="privacy-following-visibility" type="hidden" value="public">
          <button id="privacy-following-visibility-btn" type="button" data-custom-select="privacy-following-visibility" onclick="openCustomSelectSheet('privacy-following-visibility')" class="px-3.5 py-2 rounded-xl bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] text-xs font-bold flex items-center gap-2 shrink-0 hover:border-blue-500 transition">
            <span id="privacy-following-visibility-label">Public</span>
            <i class="fas fa-chevron-down text-[10px] text-[var(--sy-text-muted)]"></i>
          </button>
        </div>

        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold">Profile Posts Visibility</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Choose who can view photos & videos on your profile</p>
          </div>
          <input id="privacy-posts-visibility" type="hidden" value="public">
          <button id="privacy-posts-visibility-btn" type="button" data-custom-select="privacy-posts-visibility" onclick="openCustomSelectSheet('privacy-posts-visibility')" class="px-3.5 py-2 rounded-xl bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] text-xs font-bold flex items-center gap-2 shrink-0 hover:border-blue-500 transition">
            <span id="privacy-posts-visibility-label">Public</span>
            <i class="fas fa-chevron-down text-[10px] text-[var(--sy-text-muted)]"></i>
          </button>
        </div>

        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold">Mobile Number Visibility</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Hidden by default — choose who can see your number</p>
          </div>
          <input id="privacy-phone-visibility" type="hidden" value="private">
          <button id="privacy-phone-visibility-btn" type="button" data-custom-select="privacy-phone-visibility" onclick="openCustomSelectSheet('privacy-phone-visibility')" class="px-3.5 py-2 rounded-xl bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] text-xs font-bold flex items-center gap-2 shrink-0 hover:border-blue-500 transition">
            <span id="privacy-phone-visibility-label">Hidden</span>
            <i class="fas fa-chevron-down text-[10px] text-[var(--sy-text-muted)]"></i>
          </button>
        </div>

        <div class="min-h-[58px] px-4 py-3 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold">Email Visibility</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Hidden by default — choose who can see your email</p>
          </div>
          <input id="privacy-email-visibility" type="hidden" value="private">
          <button id="privacy-email-visibility-btn" type="button" data-custom-select="privacy-email-visibility" onclick="openCustomSelectSheet('privacy-email-visibility')" class="px-3.5 py-2 rounded-xl bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] text-xs font-bold flex items-center gap-2 shrink-0 hover:border-blue-500 transition">
            <span id="privacy-email-visibility-label">Hidden</span>
            <i class="fas fa-chevron-down text-[10px] text-[var(--sy-text-muted)]"></i>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- Language & Region Sub-Page (35+ Countries / Languages) -->
  <div id="screen-settings-language" class="fixed inset-0 z-[70] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center gap-3">
      <button type="button" onclick="closeLanguageSettingsPage()" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <h1 class="text-base font-black name-font">Language</h1>
    </header>
    <div class="p-3 bg-[var(--sy-surface)] border-b border-[var(--sy-border)]">
      <div class="relative">
        <i class="fas fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-[var(--sy-text-muted)]"></i>
        <input id="settings-language-search" type="search" oninput="filterLanguageSettingsList(this.value)" placeholder="Search language or country..." class="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] outline-none focus:border-blue-500 text-sm font-semibold">
      </div>
    </div>
    <div id="settings-language-list" class="flex-1 overflow-y-auto divide-y divide-[var(--sy-border)] bg-[var(--sy-surface)] pb-12"></div>
  </div>

  <!-- 5. Appearance & Chat Settings Sub-Page (Edge-to-Edge Flat Design) -->
  <div id="screen-settings-appearance" class="fixed inset-0 z-[65] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center gap-3">
      <button type="button" onclick="closeSettingsSubPage('screen-settings-appearance')" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <h1 class="text-base font-black name-font">Chat Settings & Theme</h1>
    </header>
    <div class="flex-1 overflow-y-auto w-full pb-12">
      <p class="px-4 pt-4 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-[var(--sy-text-muted)]">Display Theme</p>
      <div class="bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <div id="row-theme-dark" class="min-h-[60px] px-4 py-3 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-700 text-blue-400 flex items-center justify-center shrink-0"><i class="fas fa-moon text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold">Dark Mode</p>
              <p class="text-[11px] text-[var(--sy-text-muted)]">Deep contrast for comfortable night viewing</p>
            </div>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-theme-dark" class="sr-only peer" onchange="toggleAppearanceThemeSwitch('dark', event)">
            <div class="w-10 h-5 bg-zinc-600/70 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>

        <div id="row-theme-light" class="min-h-[60px] px-4 py-3 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-blue-500/12 text-amber-500 flex items-center justify-center shrink-0"><i class="fas fa-sun text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold">Light Mode</p>
              <p class="text-[11px] text-[var(--sy-text-muted)]">Crisp daylight surface for outdoor clarity</p>
            </div>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-theme-light" class="sr-only peer" onchange="toggleAppearanceThemeSwitch('light', event)">
            <div class="w-10 h-5 bg-zinc-600/70 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>
      </div>

      <p class="px-4 pt-5 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-[var(--sy-text-muted)]">Chat Bubbles</p>
      <div class="bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <button id="row-chat-bubble-themes" type="button" onclick="openChatBubbleThemePage()" class="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3 min-w-0">
            <span id="settings-bubble-theme-swatch" class="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs" style="background:#2563eb"><i class="fas fa-comment-dots text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold">Chat Bubble Theme</p>
              <p class="text-[11px] text-[var(--sy-text-muted)]">Customize your message bubble style</p>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span id="settings-bubble-theme-label" class="text-xs font-bold text-blue-500">Default</span>
            <i class="fas fa-chevron-right text-[11px] text-[var(--sy-text-muted)]"></i>
          </div>
        </button>
      </div>

      <p class="px-4 pt-5 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-[var(--sy-text-muted)]">Preferences</p>
      <div class="bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <div class="min-h-[60px] px-4 py-3 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold">Enter Key Sends Message</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Press Enter on desktop keyboards to send immediately</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-enter-sends" class="sr-only peer" onchange="saveAppearancePreference('syphra_enter_sends', 'toggle-enter-sends')" checked>
            <div class="w-10 h-5 bg-zinc-600/70 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>

        <div class="min-h-[60px] px-4 py-3 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-bold">Follow Button on Home Posts</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Show Follow or Following beside authors in Home feed</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" id="toggle-home-follow-btn" class="sr-only peer" onchange="saveHomeFollowPreference()" checked>
            <div class="w-10 h-5 bg-zinc-600/70 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>

        <div class="px-4 py-3.5 space-y-2.5">
          <div>
            <p class="text-sm font-bold">Text Size</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Adjust reading size across feeds, chats, and settings</p>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <button type="button" data-font-size-btn="small" onclick="selectAppFontSize('small')" class="py-2 rounded-xl border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-xs font-extrabold transition">Small</button>
            <button type="button" data-font-size-btn="medium" onclick="selectAppFontSize('medium')" class="py-2 rounded-xl border border-blue-600 bg-blue-600 text-white text-xs font-extrabold transition">Medium</button>
            <button type="button" data-font-size-btn="large" onclick="selectAppFontSize('large')" class="py-2 rounded-xl border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-xs font-extrabold transition">Large</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 5b. Chat Bubble Theme Sub-Page (Cancel | Select bubble style | Save) -->
  <div id="screen-chat-bubble-themes" class="fixed inset-0 z-[72] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="bg-[var(--sy-surface)] sticky top-0 px-4 py-3.5 border-b border-[var(--sy-border)] flex items-center justify-between shrink-0">
      <button type="button" onclick="closeChatBubbleThemePage()" class="text-sm font-semibold text-[var(--sy-text)] hover:opacity-75 transition px-1 py-0.5">Cancel</button>
      <h1 class="text-[15px] font-black name-font">Select bubble style</h1>
      <button id="btn-save-bubble-theme" type="button" onclick="saveSelectedChatBubbleTheme()" class="text-sm font-extrabold text-[var(--sy-text-muted)] transition px-1 py-0.5">Save</button>
    </header>

    <!-- Live Chat Preview Stage -->
    <div id="bubble-theme-preview-stage" data-bubble-theme="default" class="px-4 py-7 bg-[var(--sy-surface)] border-b border-[var(--sy-border)] space-y-5 shrink-0">
      <div class="flex flex-col items-start">
        <div class="relative sy-chat-bubble-in sy-preview-in-bubble max-w-[78%] px-3.5 py-2.5 rounded-2xl rounded-bl-sm text-[13px] leading-snug shadow-xs">
          <span data-preview-mascot-in class="pointer-events-none"></span>
          Hey! How does this new look feel?
        </div>
      </div>
      <div class="flex flex-col items-end">
        <div class="relative sy-chat-bubble-out sy-preview-out-bubble max-w-[82%] px-3.5 py-2.5 rounded-2xl rounded-br-sm text-[13px] leading-snug shadow-sm">
          <span data-preview-mascot-out class="pointer-events-none"></span>
          Love it! Every chat gets this fresh bubble style instantly.
        </div>
      </div>
      <p class="text-center text-[11px] font-bold text-[var(--sy-text-muted)] pt-1">Active style: <span id="bubble-theme-preview-name" class="text-[var(--sy-text)]">Default</span></p>
    </div>

    <!-- Scrollable Bubble Style Grid -->
    <div class="flex-1 overflow-y-auto px-3 py-4 bg-[var(--sy-bg)]">
      <p class="px-1 pb-3 text-xs text-[var(--sy-text-muted)] font-semibold">Tap any design below to preview it live above, then tap Save.</p>
      <div id="bubble-theme-grid" class="grid grid-cols-3 gap-2.5 pb-10"></div>
    </div>
  </div>

  <!-- 5c. Multi-Account Switcher Sub-Page (Edge-to-Edge, Max 3 Accounts) -->
  <div id="screen-settings-accounts" class="fixed inset-0 z-[72] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="bg-[var(--sy-surface)] sticky top-0 px-4 py-3.5 border-b border-[var(--sy-border)] flex items-center justify-between gap-3 shrink-0">
      <div class="flex items-center gap-3">
        <button type="button" onclick="closeAccountsSubPage()" aria-label="Back" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
        <h1 class="text-base font-black name-font">Accounts &amp; Switch</h1>
      </div>
      <span id="accounts-page-count" class="text-[11px] font-bold text-[var(--sy-text-muted)] tabular-nums">1 of 3 accounts saved</span>
    </header>
    <div class="flex-1 overflow-y-auto w-full pb-12">
      <p class="px-4 pt-4 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-[var(--sy-text-muted)]">Saved Accounts</p>
      <div id="saved-accounts-list" class="bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]"></div>

      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <button id="btn-add-account-toggle" type="button" onclick="showAddAccountForm()" class="w-full min-h-[56px] px-4 py-3 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <span class="w-9 h-9 rounded-xl bg-blue-600/15 text-blue-500 flex items-center justify-center shrink-0"><i class="fas fa-plus text-sm"></i></span>
          <div class="min-w-0">
            <p class="text-sm font-extrabold text-blue-500">Add Account</p>
            <p class="text-[11px] text-[var(--sy-text-muted)]">Sign in with another Syphra account</p>
          </div>
        </button>
      </div>

      <div id="add-account-form-wrap" class="hidden mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] px-4 py-4 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 id="add-account-form-title" class="text-sm font-black">Add Account</h2>
          <button type="button" onclick="hideAddAccountForm()" class="text-xs font-bold text-[var(--sy-text-muted)] hover:text-[var(--sy-text)]">Cancel</button>
        </div>
        <div class="space-y-2.5">
          <input id="add-account-email" type="text" autocomplete="username" placeholder="Email, username, or phone number" class="w-full px-3.5 py-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-sm font-semibold focus:outline-none focus:border-blue-500">
          <input id="add-account-password" type="password" autocomplete="current-password" placeholder="Password" onkeydown="if(event.key==='Enter')submitAddOrSwitchAccount()" class="w-full px-3.5 py-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-sm font-semibold focus:outline-none focus:border-blue-500">
        </div>
        <p id="add-account-error" class="hidden text-xs font-bold text-red-500"></p>
        <button id="btn-submit-add-account" type="button" onclick="submitAddOrSwitchAccount()" class="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold active:scale-[0.98] transition">Continue</button>
      </div>
    </div>
  </div>

  <!-- 6. Data & Storage Sub-Page (Redesigned to Match Pic 1) -->
  <div id="screen-settings-storage" class="fixed inset-0 z-[65] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="bg-[var(--sy-surface)] sticky top-0 px-4 py-3.5 border-b border-[var(--sy-border)] flex items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <button type="button" onclick="closeSettingsSubPage('screen-settings-storage')" class="p-1.5 text-blue-600"><i class="fas fa-chevron-left text-base"></i></button>
        <h1 class="text-base font-black name-font">Data and Storage</h1>
      </div>
      <span class="px-3 py-1 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">Optimized</span>
    </header>
    <div class="flex-1 overflow-y-auto w-full pb-12">
      <div class="mt-3 px-4 py-4 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-[11px] font-black uppercase tracking-wider text-blue-600">Local Cache Usage</p>
            <div class="flex items-baseline gap-2 mt-1">
              <span id="storage-total-kb" class="text-3xl font-black tracking-tight tabular-nums">-- KB</span>
              <span id="storage-profile-entries" class="text-xs font-medium text-[var(--sy-text-muted)]">(0 profile entries)</span>
            </div>
          </div>
          <div class="w-11 h-11 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center shrink-0">
            <i class="fas fa-database text-lg"></i>
          </div>
        </div>
        <div class="h-2.5 w-full rounded-full bg-[var(--sy-surface-muted)] overflow-hidden flex gap-0.5">
          <div id="storage-bar-photos" class="h-full bg-blue-600 rounded-l-full transition-all duration-300" style="width:68%"></div>
          <div id="storage-bar-chat" class="h-full bg-emerald-500 rounded-r-full transition-all duration-300" style="width:32%"></div>
        </div>
        <div class="flex items-center flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-[var(--sy-text-secondary)]">
          <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-blue-600"></span>Photos (<span id="storage-photos-kb">-- KB</span>)</span>
          <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>Chat Media (<span id="storage-chat-kb">-- KB</span>)</span>
        </div>
        <p class="text-xs text-[var(--sy-text-muted)] leading-relaxed">Photos and chat media are automatically compressed to save data and stay fast on mobile networks.</p>
        <p id="storage-cache-summary" class="sr-only">Checking local cache...</p>
        <button type="button" onclick="clearLocalAppCache()" class="w-full min-h-[46px] py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition active:scale-[0.98]">
          <i class="far fa-trash-alt"></i>
          <span>Clear Local Cache</span>
        </button>
      </div>

      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
        <div class="px-4 pt-3.5 pb-2">
          <p class="text-[11px] font-black uppercase tracking-wider text-[var(--sy-text-muted)]">Network & Media</p>
        </div>
        <div class="divide-y divide-[var(--sy-border)]">
          <div class="px-4 py-3.5 flex items-center justify-between gap-3">
            <div class="flex items-center gap-3.5 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-emerald-500/12 text-amber-500 flex items-center justify-center shrink-0">
                <i class="fas fa-bolt text-sm"></i>
              </div>
              <div class="min-w-0">
                <p class="text-sm font-extrabold">Data Saver Mode</p>
                <p class="text-[11px] text-[var(--sy-text-muted)] font-medium">Compress media on mobile data</p>
              </div>
            </div>
            <label class="relative inline-flex items-center cursor-pointer shrink-0">
              <input id="storage-data-saver-toggle" type="checkbox" onchange="toggleDataSaverMode()" class="sr-only sy-switch-input">
              <span class="sy-switch-track w-12 h-7 rounded-full bg-[var(--sy-border)] transition-colors flex items-center px-1">
                <span class="sy-switch-knob w-5 h-5 rounded-full bg-white shadow transition-transform"></span>
              </span>
            </label>
          </div>
          <button type="button" onclick="cycleStorageAutoDownload()" class="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <div class="flex items-center gap-3.5 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-purple-500/12 text-purple-500 flex items-center justify-center shrink-0">
                <i class="fas fa-inbox text-sm"></i>
              </div>
              <div class="min-w-0">
                <p class="text-sm font-extrabold">Auto-Download Media</p>
                <p class="text-[11px] text-[var(--sy-text-muted)] font-medium">Tap to switch rule</p>
              </div>
            </div>
            <span id="storage-auto-download-label" class="px-3 py-1 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[11px] font-bold shrink-0">Wi-Fi Only</span>
          </button>
          <button type="button" onclick="cycleStorageUploadQuality()" class="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <div class="flex items-center gap-3.5 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-amber-500/12 text-amber-600 flex items-center justify-center shrink-0">
                <i class="fas fa-film text-sm"></i>
              </div>
              <div class="min-w-0">
                <p class="text-sm font-extrabold">Media Upload Quality</p>
                <p class="text-[11px] text-[var(--sy-text-muted)] font-medium">For photos & Reels</p>
              </div>
            </div>
            <span id="storage-upload-quality-label" class="px-3 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-[11px] font-bold shrink-0">HD Quality</span>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- 7. FAQ & Legal Guidelines Sub-Page -->
  <div id="screen-settings-faq" class="fixed inset-0 z-[65] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center gap-3">
      <button type="button" onclick="closeSettingsSubPage('screen-settings-faq')" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <h1 class="text-base font-black name-font">Syphra FAQ & Guidelines</h1>
    </header>
    <div class="flex-1 overflow-y-auto pb-12 max-w-xl w-full mx-auto">
      <div class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <button type="button" onclick="openCommunityGuidelines()" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <span class="text-sm font-bold">Community Guidelines & Strike Policy</span>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>
        <button type="button" onclick="openFaqDoc('about')" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <span class="text-sm font-bold">About Syphra</span>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>
        <button type="button" onclick="openFaqDoc('privacy')" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <span class="text-sm font-bold">Privacy Policy</span>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>
        <button type="button" onclick="openFaqDoc('terms')" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <span class="text-sm font-bold">Terms & Conditions</span>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>
        <button type="button" onclick="openFaqDoc('disclaimer')" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <span class="text-sm font-bold">Disclaimer</span>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>
        <button type="button" onclick="openFaqDoc('contact')" class="w-full min-h-[54px] px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--sy-surface-muted)] transition">
          <span class="text-sm font-bold">Contact Us</span>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
        </button>
      </div>
    </div>
  </div>

  <!-- CHAT ROOM (Redesigned Messenger-Style Bubbles & Reply Composer) -->
  <div id="chat-room" class="fixed inset-0 z-[70] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <div id="chat-room-viewport" class="relative flex-1 min-h-0 flex flex-col">
      <header id="chat-room-header" class="relative z-40 bg-[var(--sy-surface)] border-b border-[var(--sy-border)] px-4 py-3 flex items-center justify-between shrink-0 transition-colors">
        <div class="flex items-center gap-3 min-w-0">
          <button type="button" onclick="closeChat()" class="p-1 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
          <img id="chat-with-img" src="" alt="" class="w-9 h-9 rounded-full object-cover cursor-pointer border border-[var(--sy-border)]" onclick="handleChatHeaderClick()">
          <div class="cursor-pointer min-w-0" onclick="handleChatHeaderClick()">
            <h4 id="chat-with-name" class="font-black text-sm name-font inline-flex items-center min-w-0 max-w-full">...</h4>
            <p id="chat-status" class="text-[10px] text-[var(--sy-text-muted)] font-semibold truncate">offline</p>
          </div>
        </div>
        <div class="flex items-center gap-3 relative shrink-0">
          <button type="button" onclick="initiateCall('audio')" id="chat-phone-btn" class="p-1.5 text-blue-500"><i class="fas fa-phone-alt text-base"></i></button>
          <button type="button" onclick="initiateCall('video')" id="chat-video-btn" class="p-1.5 text-blue-500"><i class="fas fa-video text-base"></i></button>
          <button id="btn-chat-room-menu" type="button" onclick="toggleChatMenu(event)" class="p-1.5 text-blue-500"><i class="fas fa-ellipsis-v text-base"></i></button>

          <div id="chat-dropdown-menu" class="absolute right-0 top-10 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl shadow-2xl w-48 py-1.5 hidden z-[70] font-bold">
            <button onclick="handleChatHeaderClick()" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5">
              <i class="fas fa-user-circle text-blue-500 w-4 text-center"></i> View Profile
            </button>
            <button onclick="toggleInChatSearch()" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5">
              <i class="fas fa-search text-blue-500 w-4 text-center"></i> Search in Chat
            </button>
            <button onclick="openChatThemeModal()" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5" id="chat-theme-btn">
              <i class="fas fa-palette text-blue-500 w-4 text-center"></i> Chat Theme
            </button>
            <button onclick="openSingleChatClearSheet()" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5 text-amber-500" id="btn-chat-clear-single">
              <i class="fas fa-broom w-4 text-center"></i> Clear Chat
            </button>
            <button id="btn-chat-block" onclick="toggleBlockUser()" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5 text-red-500">
              <i class="fas fa-ban w-4 text-center"></i> Block
            </button>
            <button onclick="openBlueTickRequestModal()" class="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5 hidden text-blue-400" id="chat-blue-tick-btn">
              <i class="fas fa-certificate w-4 text-center"></i> Request Blue Tick
            </button>
          </div>
        </div>
      </header>

      <div id="chat-room-search-bar" class="hidden relative z-30 px-3 py-2 bg-[var(--sy-surface)] border-b border-[var(--sy-border)] flex items-center gap-2 shrink-0">
        <form action="javascript:void(0)" onsubmit="filterActiveChatMessages(); return false;" class="relative flex-1">
          <input id="chat-room-search-input" type="search" enterkeyhint="search" inputmode="search" placeholder="Search messages in this chat..." oninput="filterActiveChatMessages()" class="w-full p-2 pl-8 pr-3 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl text-xs font-semibold outline-none focus:border-blue-500">
          <i class="fas fa-search absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--sy-text-muted)] text-[11px]"></i>
        </form>
        <button type="button" onclick="toggleInChatSearch(false)" class="px-2.5 py-1.5 rounded-lg bg-[var(--sy-surface-muted)] text-xs font-bold">Done</button>
      </div>

      <div id="messages-container" class="relative z-[1] flex-1 px-3 py-5 overflow-y-auto flex flex-col gap-3 bg-[var(--sy-bg)]"></div>

      <div id="chat-bottom-stack" class="relative z-30 shrink-0 flex flex-col">
        <!-- Live Typing Indicator -->
        <div id="chat-typing-indicator" class="hidden px-4 py-1.5 bg-[var(--sy-bg)] shrink-0">
          <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-2xl rounded-bl-sm bg-[var(--sy-surface)] border border-[var(--sy-border)] shadow-xs">
            <span class="flex items-center gap-1" aria-hidden="true">
              <span class="sy-typing-dot"></span>
              <span class="sy-typing-dot" style="animation-delay:0.15s"></span>
              <span class="sy-typing-dot" style="animation-delay:0.3s"></span>
            </span>
            <span id="chat-typing-text" class="text-[11px] font-bold text-[var(--sy-text-muted)]">typing...</span>
          </div>
        </div>

        <div id="chat-blocked-notice" class="bg-red-950/40 p-3 text-center text-xs text-red-400 font-bold hidden border-t border-red-900/40">
          <i class="fas fa-lock mr-1"></i> Chat locked. You have blocked or been blocked by this user.
        </div>

        <!-- Reply Preview Chip -->
        <div id="chat-reply-preview" class="hidden px-4 py-2 bg-[var(--sy-surface)] border-t border-[var(--sy-border)] flex items-center justify-between gap-3">
          <div class="border-l-2 border-blue-500 pl-2.5 min-w-0">
            <p id="chat-reply-sender" class="text-[11px] font-black text-blue-500 truncate">Replying to...</p>
            <p id="chat-reply-text" class="text-xs text-[var(--sy-text-secondary)] truncate">...</p>
          </div>
          <button type="button" onclick="clearReplyPreview()" class="text-[var(--sy-text-muted)] hover:text-red-500 p-1"><i class="fas fa-times"></i></button>
        </div>

        <div id="chat-input-row" class="px-2.5 py-2 pb-safe bg-[var(--sy-surface)] border-t border-[var(--sy-border)] flex gap-2 items-end relative font-semibold shrink-0">
          <div id="voice-recording-overlay" class="absolute inset-y-0 left-3 right-14 bg-[var(--sy-surface)] rounded-full flex items-center justify-between px-4 hidden z-20 border border-[var(--sy-border)]">
            <div class="flex items-center gap-2 text-red-500 font-semibold text-xs">
              <span class="w-2.5 h-2.5 bg-red-600 rounded-full animate-ping"></span>
              <span>Recording: <span id="voice-recording-timer">0:00</span></span>
            </div>
            <div id="voice-slide-to-cancel-text" class="text-[10px] text-[var(--sy-text-muted)] flex items-center gap-1 animate-pulse">
              <i class="fas fa-chevron-left"></i> Slide left to cancel
            </div>
          </div>

          <!-- Messenger-style rounded pill input container -->
          <div id="chat-input-pill" class="flex-1 min-w-0 flex items-end gap-1 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-[24px] px-1.5 py-1 focus-within:border-blue-500/70 transition">
            <button id="btn-chat-emoji" type="button" onclick="toggleChatEmojiDrawer()" aria-label="Emoji, GIFs and Stickers" class="w-9 h-9 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] shrink-0 active:scale-90 transition">
              <i id="chat-emoji-toggle-icon" class="far fa-smile text-[22px]"></i>
            </button>
            <textarea id="msg-input" rows="1" enterkeyhint="enter" placeholder="Message" class="flex-1 min-w-0 bg-transparent py-2 px-1 outline-none text-[15px] font-medium text-[var(--sy-text)] placeholder:text-[var(--sy-text-muted)] resize-none max-h-[110px] leading-snug hide-scrollbar overflow-y-hidden"></textarea>
            <button id="btn-chat-attach" type="button" onclick="openChatAttachSheet()" aria-label="Attach media or file" class="w-9 h-9 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] shrink-0 active:scale-90 transition -rotate-45">
              <i class="fas fa-paperclip text-[19px]"></i>
            </button>
          </div>

          <button id="btn-send-message" type="button" onclick="sendMessage()" aria-label="Send message" class="bg-[#4b7bec] hover:bg-blue-600 text-white w-11 h-11 rounded-full hidden flex items-center justify-center shadow shrink-0 active:scale-95 transition">
            <i class="fas fa-paper-plane text-[15px]"></i>
          </button>
          <button id="btn-record-voice" type="button" aria-label="Record voice message" class="bg-[#4b7bec] hover:bg-blue-600 text-white w-11 h-11 rounded-full flex items-center justify-center shadow shrink-0 select-none touch-none active:scale-110 transition">
            <i class="fas fa-microphone text-[17px]"></i>
          </button>
          <div id="voice-trash-visual-target" class="absolute bottom-16 left-6 w-12 h-12 bg-zinc-900 border border-red-800/50 text-red-500 rounded-full hidden flex items-center justify-center shadow-lg z-30">
            <i class="fas fa-trash-alt"></i>
          </div>
        </div>
      </div>
    </div>

    <!-- Telegram-style Emoji / GIFs / Stickers drawer (NO locks or premium icons) -->
    <div id="chat-emoji-drawer" class="hidden shrink-0 h-[270px] bg-[#14171c] text-white border-t border-white/10 flex flex-col relative select-none">
      <div id="chat-emoji-category-bar" class="flex items-center gap-1.5 px-3 py-2 border-b border-white/10 overflow-x-auto no-scrollbar shrink-0"></div>
      <div id="chat-emoji-drawer-body" class="flex-1 overflow-y-auto no-scrollbar pb-14"></div>
      <div class="pointer-events-none absolute inset-x-0 bottom-3 flex items-center justify-center px-3">
        <div class="pointer-events-auto flex items-center gap-1 bg-[#22262e]/95 backdrop-blur-md border border-white/10 rounded-full p-1 shadow-xl">
          <button type="button" data-emoji-drawer-tab="emoji" onclick="switchEmojiDrawerTab('emoji')" class="px-4 py-1.5 rounded-full text-[12.5px] font-bold bg-white/15 text-white transition">Emoji</button>
          <button type="button" data-emoji-drawer-tab="gifs" onclick="switchEmojiDrawerTab('gifs')" class="px-4 py-1.5 rounded-full text-[12.5px] font-bold text-zinc-400 hover:text-white transition">GIFs</button>
          <button type="button" data-emoji-drawer-tab="stickers" onclick="switchEmojiDrawerTab('stickers')" class="px-4 py-1.5 rounded-full text-[12.5px] font-bold text-zinc-400 hover:text-white transition">Stickers</button>
        </div>
        <button type="button" onclick="backspaceChatInput()" aria-label="Backspace" class="pointer-events-auto absolute right-3 w-10 h-10 rounded-full bg-[#22262e]/95 border border-white/10 text-zinc-200 hover:text-white flex items-center justify-center shadow-lg active:scale-90 transition">
          <i class="fas fa-backspace text-sm"></i>
        </button>
      </div>
    </div>
  </div>

  <!-- TIKTOK-STYLE USER PROFILE MODAL WITH CONDITIONAL BLURRED COVER PHOTO -->
  <div id="modal-user-profile" class="sy-preserved-page fixed inset-0 z-[80] bg-[#000000] hidden flex flex-col overflow-y-auto text-white">
    <div id="up-cover-wrap" class="relative w-full h-14 overflow-hidden shrink-0">
      <img id="up-cover-img" src="" alt="Cover photo" loading="eager" decoding="sync" onclick="handleProfileCoverTap('other')" class="w-full h-full object-cover hidden cursor-pointer">
      <div id="up-cover-blur" class="hidden absolute inset-x-0 bottom-0 h-20 sy-cover-blur-fade pointer-events-none"></div>
      <div id="up-cover-grad" class="hidden absolute inset-0 sy-cover-grad-fade pointer-events-none"></div>
      <div class="absolute top-3 left-3 flex items-center z-20">
        <button id="up-btn-back" type="button" onclick="closeUserProfileModal()" aria-label="Back" class="w-9 h-9 rounded-full bg-[var(--sy-surface)]/85 hover:bg-[var(--sy-surface)] backdrop-blur-md border border-[var(--sy-border)] text-[var(--sy-text)] flex items-center justify-center shadow-sm active:scale-95 transition">
          <i class="fas fa-arrow-left text-sm"></i>
        </button>
      </div>
      <div class="absolute top-3 right-3 flex items-center z-20">
        <button id="up-btn-menu" type="button" onclick="openUserProfileMenu()" aria-label="Profile options" class="w-9 h-9 rounded-full bg-[var(--sy-surface)]/85 hover:bg-[var(--sy-surface)] backdrop-blur-md border border-[var(--sy-border)] text-[var(--sy-text)] flex items-center justify-center shadow-sm active:scale-95 transition">
          <i class="fas fa-bars text-sm"></i>
        </button>
      </div>
    </div>


    <div id="up-header-inner" class="flex-1 px-5 pb-8 mt-0 relative z-10">
      <div class="flex items-end justify-between gap-4 mb-4">
        <div id="up-info-col" class="flex-1 min-w-0 pt-1">
          <h2 id="up-name" class="text-xl font-black break-words name-font leading-none flex items-center">...</h2>
          <p id="up-username" class="text-xs text-slate-400 mt-1.5 font-bold tracking-wide name-font">@...</p>
          <div class="flex items-center gap-4 mt-3.5 text-xs font-semibold text-slate-300 font-sans">
            <div class="flex flex-col items-center text-center cursor-pointer hover:opacity-80" onclick="openMyFollowsModal('following', viewingProfileUid)">
              <span id="up-following-count" class="text-sm font-black block">0</span>
              <span class="text-[10px] text-slate-400 font-medium">Following</span>
            </div>
            <div class="h-6 w-[1px] bg-zinc-800"></div>
            <div class="flex flex-col items-center text-center cursor-pointer hover:opacity-80" onclick="openMyFollowsModal('followers', viewingProfileUid)">
              <span id="up-followers-count" class="text-sm font-black block">0</span>
              <span class="text-[10px] text-slate-400 font-medium">Followers</span>
            </div>
            <div class="h-6 w-[1px] bg-zinc-800"></div>
            <div class="flex flex-col items-center text-center">
              <span id="up-posts-count" class="text-sm font-black block">0</span>
              <span class="text-[10px] text-slate-400 font-medium">Posts</span>
            </div>
          </div>
        </div>
        <div class="relative shrink-0">
          <div id="up-img-ring" data-story-ring-uid="" data-story-ring-variant="profile" class="w-24 h-24 rounded-full p-0 bg-transparent shadow-2xl relative cursor-pointer" onclick="handleProfileAvatarTap('other')">
            <img id="up-img" src="" alt="" class="w-full h-full rounded-full object-cover bg-zinc-950 border border-zinc-800">
          </div>
        </div>
      </div>

      <div class="mb-5 font-medium">
        <p id="up-bio" class="text-xs text-slate-300 whitespace-pre-wrap break-words leading-relaxed"></p>
      </div>

      <div class="grid grid-cols-2 gap-2.5 mb-6 font-bold" id="up-buttons-container">
        <button id="up-follow-btn" onclick="toggleFollowUser()" class="bg-blue-600 hover:bg-blue-700 py-3 px-3 rounded-2xl flex items-center justify-center gap-2 transition text-xs text-white font-bold active:scale-[0.98]">
          <i class="fas fa-user-plus"></i> Follow
        </button>
        <button onclick="profileStartChat()" class="sy-preserved-card bg-[#18181b] hover:bg-zinc-800 border border-zinc-800 py-3 px-3 rounded-2xl flex items-center justify-center gap-2 transition text-xs text-slate-200 font-bold active:scale-[0.98]" id="up-message-btn">
          <i class="fas fa-comment text-blue-500"></i> Message
        </button>
        <a id="up-channel-btn" href="#" target="_blank" rel="noopener noreferrer" class="hidden bg-[#24A1DE] hover:bg-[#208ebb] py-3 px-3 rounded-2xl flex items-center justify-center gap-1.5 transition text-xs text-white text-center col-span-2">
          <i class="fab fa-telegram-plane"></i> Channel
        </a>
      </div>

      <div id="up-not-found-state" class="hidden py-14 px-6 text-center space-y-3">
        <div class="w-16 h-16 mx-auto rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500 text-2xl">
          <i class="fas fa-user-slash"></i>
        </div>
        <h3 class="text-lg font-black text-white">Account Not Found</h3>
        <p class="text-xs text-slate-400 leading-relaxed max-w-xs mx-auto">This account has been deleted or no longer exists on Syphra.</p>
        <button type="button" onclick="closeUserProfileModal()" class="mt-2 px-6 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition">Go Back</button>
      </div>

      <div id="up-tabs-bar" class="flex items-center gap-2 overflow-x-auto no-scrollbar mb-4 font-bold text-xs">
        <button id="up-tab-all-btn" type="button" onclick="switchUpProfileSubTab('all')" class="shrink-0 px-4 py-2 rounded-full bg-blue-600 text-white flex items-center gap-1.5 transition"><i class="fas fa-stream text-[11px]"></i><span>All</span></button>
        <button id="up-tab-photos-btn" type="button" onclick="switchUpProfileSubTab('photos')" class="shrink-0 px-4 py-2 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center gap-1.5 transition"><i class="far fa-image text-[11px]"></i><span>Photos</span></button>
        <button id="up-tab-reels-btn" type="button" onclick="switchUpProfileSubTab('reels')" class="shrink-0 px-4 py-2 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center gap-1.5 transition"><i class="fas fa-clapperboard text-[11px]"></i><span>Reels</span></button>
        <button id="up-tab-videos-btn" type="button" onclick="switchUpProfileSubTab('videos')" class="shrink-0 px-4 py-2 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center gap-1.5 transition"><i class="far fa-play-circle text-[11px]"></i><span>Videos</span></button>
        <button id="up-tab-details-btn" type="button" onclick="switchUpProfileSubTab('details')" class="shrink-0 px-4 py-2 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center gap-1.5 transition"><i class="fas fa-info-circle text-[11px]"></i><span>Details</span></button>
      </div>

      <div id="up-all-section" class="min-h-[150px] -mx-4"><div id="up-all-posts-feed" class="divide-y divide-[var(--sy-border)]"></div></div>
      <div id="up-photos-section" class="hidden min-h-[150px]"><div id="up-posts-grid" class="sy-bento-photos-grid"></div></div>
      <div id="up-reels-section" class="hidden min-h-[150px] space-y-3">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-extrabold">Short Reels</h3>
          <span id="up-reels-count-label" class="text-xs font-semibold text-[var(--sy-text-muted)]">0 reels</span>
        </div>
        <div id="up-reels-grid" class="grid grid-cols-3 gap-2"></div>
      </div>
      <div id="up-videos-section" class="hidden min-h-[150px] space-y-3">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-extrabold">Videos</h3>
          <span id="up-videos-count-label" class="text-xs font-semibold text-[var(--sy-text-muted)]">0 videos</span>
        </div>
        <div id="up-videos-grid" class="space-y-4"></div>
      </div>
      <div id="up-details-section" class="hidden space-y-3 font-semibold">
        <div class="sy-preserved-card bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl p-4 space-y-3">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0"><i class="fas fa-phone-alt text-xs"></i></div>
            <div class="min-w-0">
              <p class="text-[11px] text-[var(--sy-text-muted)]">Mobile</p>
              <p id="up-phone" class="text-sm truncate">...</p>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0"><i class="fas fa-envelope text-xs"></i></div>
            <div class="min-w-0">
              <p class="text-[11px] text-[var(--sy-text-muted)]">Email Address</p>
              <p id="up-email" class="text-sm truncate">Not set</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- PRESERVED STORY VIEWER CHAIN MODAL (Official Telegram Story Layout + Pro Owner Insights) -->
  <div id="modal-story-viewer" class="fixed inset-0 z-[100] bg-black flex flex-col justify-between hidden select-none transition-all duration-300">
    <div id="story-progress-container" class="absolute top-3 left-0 right-0 px-3 flex gap-1.5 z-20"></div>
    <div class="p-4 pt-6 flex items-center justify-between text-white z-20 relative bg-gradient-to-b from-black/65 via-black/25 to-transparent">
      <div class="flex items-center gap-2.5 cursor-pointer min-w-0" id="story-viewer-profile-trigger">
        <img id="story-viewer-pfp" src="" alt="" class="w-9 h-9 rounded-full object-cover border border-white/80 shrink-0">
        <div class="min-w-0">
          <h4 id="story-viewer-name" class="font-black text-xs text-white name-font inline-flex items-center min-w-0 max-w-full">...</h4>
          <span id="story-viewer-time" class="text-[10px] text-zinc-300 font-semibold font-sans block">...</span>
        </div>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <button id="story-viewer-mute-btn" type="button" onclick="event.stopPropagation(); toggleStoryMute()" class="w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-sm border border-white/15 text-white text-sm flex items-center justify-center transition active:scale-90" aria-label="Mute story" aria-pressed="false">
          <i id="story-viewer-mute-icon" class="fas fa-volume-up"></i>
        </button>
        <button type="button" onclick="event.stopPropagation(); closeStoryView()" class="w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-sm border border-white/15 text-white text-lg flex items-center justify-center transition active:scale-90" aria-label="Close story">
          <i class="fas fa-times"></i>
        </button>
      </div>
    </div>

    <div onclick="handleStoryTap(event)" id="story-media-render-container" class="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_center,rgba(30,41,59,0.55)_0%,#09090b_100%)] overflow-hidden cursor-pointer"></div>
    <div id="story-viewer-overlays" class="pointer-events-none fixed inset-0 z-[15] overflow-hidden"></div>
    <div id="story-reaction-burst-layer" class="pointer-events-none fixed inset-0 z-[150] overflow-hidden"></div>

    <div class="px-4 pb-6 pt-12 z-20 relative bg-gradient-to-t from-black/85 via-black/45 to-transparent text-white space-y-3">
      <p id="story-viewer-caption" class="text-xs text-center text-white/95 break-words font-semibold max-w-md mx-auto drop-shadow"></p>

      <!-- Professional Owner Story Controls Bar (Replaces legacy list modal) -->
      <div id="story-owner-controls-bar" class="hidden max-w-md mx-auto w-full flex items-center justify-between gap-2 font-sans">
        <button id="story-insights-trigger" type="button" onclick="openStoryInsightsSheet()" class="flex-1 min-w-0 px-3.5 py-2.5 rounded-2xl bg-white/12 hover:bg-white/20 backdrop-blur-md border border-white/15 flex items-center justify-between gap-2 transition active:scale-[0.98]">
          <span class="flex items-center gap-2 min-w-0">
            <span class="flex items-center gap-1.5 text-xs font-extrabold text-white">
              <i class="far fa-eye text-sky-400"></i>
              <span id="story-views-count">0</span>
            </span>
            <span class="text-white/35">•</span>
            <span class="flex items-center gap-1 text-xs font-extrabold text-white">
              <i class="fas fa-heart text-rose-400 text-[11px]"></i>
              <span id="story-like-count">0</span>
            </span>
            <span id="story-private-reactions-container" class="hidden flex items-center gap-1 text-xs truncate"></span>
          </span>
          <span class="text-[10px] font-bold text-white/75 flex items-center gap-1 shrink-0">Activity <i class="fas fa-chevron-up text-[9px]"></i></span>
        </button>
        <button type="button" onclick="addAnotherStoryFromViewer()" aria-label="Add story" class="w-11 h-11 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center text-sm shadow-lg active:scale-95 transition shrink-0">
          <i class="fas fa-plus"></i>
        </button>
        <button type="button" onclick="deleteActiveOwnStory()" aria-label="Delete active story" class="w-11 h-11 rounded-2xl bg-red-600/85 hover:bg-red-600 text-white flex items-center justify-center text-sm shadow-lg active:scale-95 transition shrink-0">
          <i class="fas fa-trash-alt"></i>
        </button>
      </div>

      <div id="story-viewer-composer-row" class="relative max-w-md mx-auto w-full">
        <div id="story-reaction-tray" class="hidden absolute bottom-full right-0 mb-2.5 bg-zinc-900/95 backdrop-blur-md border border-white/15 rounded-full px-2.5 py-1.5 shadow-2xl flex items-center gap-1 z-30 sy-story-reaction-tray">
          <button type="button" onclick="reactToStory('❤️')" class="w-9 h-9 rounded-full hover:bg-white/10 active:scale-125 transition text-xl flex items-center justify-center">❤️</button>
          <button type="button" onclick="reactToStory('👍')" class="w-9 h-9 rounded-full hover:bg-white/10 active:scale-125 transition text-xl flex items-center justify-center">👍</button>
          <button type="button" onclick="reactToStory('👎')" class="w-9 h-9 rounded-full hover:bg-white/10 active:scale-125 transition text-xl flex items-center justify-center">👎</button>
          <button type="button" onclick="reactToStory('🔥')" class="w-9 h-9 rounded-full hover:bg-white/10 active:scale-125 transition text-xl flex items-center justify-center">🔥</button>
          <button type="button" onclick="reactToStory('🥰')" class="w-9 h-9 rounded-full hover:bg-white/10 active:scale-125 transition text-xl flex items-center justify-center">🥰</button>
          <button type="button" onclick="reactToStory('👏')" class="w-9 h-9 rounded-full hover:bg-white/10 active:scale-125 transition text-xl flex items-center justify-center">👏</button>
          <button type="button" onclick="reactToStory('😁')" class="w-9 h-9 rounded-full hover:bg-white/10 active:scale-125 transition text-xl flex items-center justify-center">😁</button>
          <button type="button" onclick="toggleStoryReactionTray(false)" aria-label="Close reactions" class="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white/80 text-[11px] flex items-center justify-center ml-0.5"><i class="fas fa-chevron-down"></i></button>
        </div>

        <div class="flex items-center gap-2">
          <div class="flex-1 flex items-end gap-2 bg-black/55 backdrop-blur-md border border-white/20 rounded-3xl px-3.5 py-2">
            <textarea id="story-reply-input" rows="1" enterkeyhint="enter" placeholder="Reply privately..." class="flex-1 bg-transparent text-xs text-white placeholder-white/65 outline-none font-medium min-w-0 resize-none max-h-[88px] leading-snug py-0.5 hide-scrollbar overflow-y-hidden"></textarea>
            <button id="story-reply-send-btn" type="button" onclick="sendStoryPrivateReply()" aria-label="Send private reply" class="hidden w-7 h-7 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center text-[11px] shrink-0 transition">
              <i class="fas fa-paper-plane"></i>
            </button>
          </div>
          <button id="story-share-btn" type="button" onclick="openStoryShareSheet()" aria-label="Share story" class="w-10 h-10 rounded-full flex items-center justify-center text-white/95 hover:bg-white/10 active:scale-90 transition shrink-0 text-base">
            <i class="fas fa-share"></i>
          </button>
          <button id="story-love-btn" type="button" aria-label="React to story" class="w-10 h-10 rounded-full flex items-center justify-center text-white/95 hover:bg-white/10 active:scale-90 transition shrink-0 text-xl select-none touch-manipulation">
            <i class="far fa-heart"></i>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- PRESERVED GROUP PROFILE & GROUP SETTINGS -->
  <div id="modal-group-profile" class="sy-preserved-page fixed inset-0 z-[80] bg-[#000000] hidden flex flex-col overflow-y-auto text-white">
    <header class="sy-preserved-card bg-[#18181b] p-4 border-b border-zinc-900 flex items-center justify-between sticky top-0 z-10">
      <div class="flex items-center gap-3 min-w-0">
        <i onclick="closeGroupProfileModal()" class="fas fa-arrow-left text-blue-500 cursor-pointer text-lg shrink-0"></i>
        <h1 id="gp-header-name" class="text-sm font-black tracking-tight name-font truncate">Group Profile</h1>
      </div>
      <button type="button" onclick="shareActiveGroupLink()" aria-label="Share Group" class="w-9 h-9 rounded-full bg-zinc-800 hover:bg-zinc-700 text-emerald-400 flex items-center justify-center transition shrink-0">
        <i class="fas fa-share-nodes text-sm"></i>
      </button>
    </header>
    <div class="flex-1 p-6">
      <div class="flex items-start justify-between gap-6 mb-4">
        <div class="flex-1 min-w-0">
          <h2 id="gp-name" class="text-xl font-black break-words name-font leading-none flex items-center">...</h2>
          <p id="gp-owner-name" class="text-xs text-slate-400 mt-1.5 font-bold tracking-wide name-font flex items-center">Owner: ...</p>
          <div class="flex items-center gap-4 mt-4 text-xs font-semibold text-slate-300 font-sans">
            <div class="text-center cursor-pointer" onclick="openGroupMemberListModal('members')">
              <span id="gp-members-count" class="text-sm font-black block">0</span>
              <span class="text-[9px] text-slate-400">Members</span>
            </div>
            <div class="h-6 w-[1px] bg-zinc-800"></div>
            <div class="text-center cursor-pointer" onclick="openGroupMemberListModal('admins')">
              <span id="gp-admins-count" class="text-sm font-black block">0</span>
              <span class="text-[9px] text-slate-400">Admins</span>
            </div>
          </div>
        </div>
        <div class="relative shrink-0">
          <div class="w-24 h-24 rounded-full p-[2px] bg-gradient-to-tr from-zinc-800 to-zinc-700 shadow-2xl relative">
            <img id="gp-img" src="" alt="" class="w-full h-full rounded-full object-cover bg-zinc-950 border border-zinc-800">
            <button id="gp-pfp-edit-btn" onclick="triggerGroupPfpUpload()" class="absolute -bottom-1 -right-1 w-8 h-8 bg-blue-500 text-white hover:bg-blue-400 rounded-full flex items-center justify-center shadow-lg active:scale-95 transition z-10 border-2 border-[#000000] hidden">
              <i class="fas fa-camera text-xs"></i>
            </button>
          </div>
        </div>
      </div>
      <div class="mb-6 font-medium"><p id="gp-description" class="text-xs text-slate-300 whitespace-pre-wrap break-words leading-relaxed mt-2"></p></div>
      <div class="space-y-2 mb-4" id="gp-member-actions-container">
        <button id="gp-add-member-btn" onclick="openAdminPopup('add-member')" class="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold py-3 rounded-2xl text-xs transition flex items-center justify-center gap-2 shadow-md hidden">
          <i class="fas fa-user-plus"></i> Add Member
        </button>
      </div>
      <div class="grid grid-cols-2 gap-2 mb-6 font-bold" id="gp-buttons-container">
        <button id="gp-edit-btn" onclick="openGroupEditInfoModal()" class="sy-preserved-card bg-[#18181b] hover:bg-zinc-800 border border-zinc-800 py-3 px-3 rounded-2xl flex items-center justify-center gap-1.5 transition text-xs font-bold text-slate-200">
          <i class="fas fa-pen text-blue-400"></i> Edit Info
        </button>
        <button id="gp-settings-btn" onclick="openGroupSettingsPage('main')" class="sy-preserved-card bg-[#18181b] hover:bg-zinc-800 border border-zinc-800 py-3 px-3 rounded-2xl flex items-center justify-center gap-1.5 transition text-xs font-bold text-slate-200">
          <i class="fas fa-cog text-blue-400"></i> Group Settings
        </button>
      </div>
      <div class="flex border-b border-zinc-800 mb-4 font-black text-xs">
        <button id="gp-tab-photos-btn" onclick="switchGpProfileSubTab('photos')" class="flex-1 pb-3 border-b-2 border-blue-500 text-center">Photos</button>
        <button id="gp-tab-videos-btn" onclick="switchGpProfileSubTab('videos')" class="flex-1 pb-3 text-slate-400 text-center">Videos</button>
      </div>
      <div id="gp-photos-section" class="min-h-[150px]"><div id="gp-posts-grid" class="grid grid-cols-3 gap-1"></div></div>
      <div id="gp-videos-section" class="hidden min-h-[150px]"><div id="gp-videos-grid" class="grid grid-cols-3 gap-1"></div></div>
    </div>
  </div>

  <div id="screen-group-settings" class="fixed inset-0 z-[90] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center justify-between z-30">
      <div class="flex items-center gap-3">
        <button type="button" onclick="closeGroupSettingsPage()" aria-label="Back" class="w-9 h-9 -ml-1 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-blue-500 transition">
          <i class="fas fa-arrow-left text-base"></i>
        </button>
        <h1 id="group-settings-title" class="text-base font-black name-font">Group Administration</h1>
      </div>
    </header>
    <div class="flex-1 overflow-y-auto pb-12 max-w-xl w-full mx-auto">
      <p class="px-4 pt-4 pb-2 text-[11px] font-black uppercase tracking-wider text-[var(--sy-text-muted)]">Member Management</p>
      <div class="bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <button id="group-admin-add-member-btn" type="button" onclick="openAdminPopup('add-member')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-user-plus text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Invite / Add Member</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Search users and add to this group</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>

        <button id="group-admin-remove-member-btn" type="button" onclick="openAdminPopup('remove-member')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-user-minus text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Remove Member</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Remove existing participants from group</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>

        <button id="group-admin-restrict-btn" type="button" onclick="openAdminPopup('restrict-member')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-user-lock text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Restrict Member</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Mute member messaging temporarily or permanently</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>

        <button id="group-admin-unrestrict-btn" type="button" onclick="openAdminPopup('unrestrict-member')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-user-check text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Restrictions List</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Review or lift active member mutes</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>
      </div>

      <p class="px-4 pt-5 pb-2 text-[11px] font-black uppercase tracking-wider text-[var(--sy-text-muted)]">Permissions & Verification</p>
      <div class="bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
        <button id="group-admin-manage-admins-btn" type="button" onclick="openAdminPopup('add-admin')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition hidden">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-user-shield text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Manage Admins</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Owner Only • Promote or demote group admins</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>

        <button id="group-admin-secure-btn" type="button" onclick="openAdminPopup('secure-group')" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-shield-alt text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Secure Group Mode</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Allow only admins & owner to post messages</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>

        <button id="group-owner-bluetick-btn" type="button" onclick="openGroupOwnerBlueTickModal()" class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition hidden">
          <div class="flex items-center gap-3.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-sky-500 text-white flex items-center justify-center shrink-0"><i class="fas fa-certificate text-sm"></i></span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate">Group Blue Tick Verification</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">Owner Only • Request official badge</p>
            </div>
          </div>
          <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
        </button>
      </div>
    </div>
  </div>

  <!-- CALL OVERLAY SCREEN (Classic Edge-to-Edge Design) -->
  <div id="modal-call-screen" class="hidden text-white flex flex-col justify-between select-none overflow-hidden" onclick="handleCallScreenTap(event)">
    <audio id="remote-audio" class="hidden" autoplay playsinline></audio>

    <div id="call-video-container" class="hidden relative">
      <div id="call-layer-remote" class="sy-call-layer sy-call-slot-full hidden overflow-hidden bg-[#050810]">
        <video id="remote-video" autoplay playsinline muted class="non-mirrored"></video>
        <div id="remote-camera-off-overlay" class="absolute inset-0 bg-[#070b23] flex flex-col items-center justify-center space-y-4 z-20 hidden">
          <img id="remote-camera-off-pfp" src="" alt="" class="w-24 h-24 rounded-full object-cover border-4 border-blue-500 shadow-2xl">
          <p class="text-xs font-black uppercase tracking-wider text-slate-200 bg-black/60 px-4 py-1.5 rounded-full"><i class="fas fa-video-slash mr-1.5 text-red-500"></i> Partner turned camera off</p>
        </div>
      </div>
      <div id="call-layer-local" class="sy-call-layer sy-call-slot-full hidden overflow-hidden bg-zinc-950">
        <video id="local-video" class="mirrored" autoplay playsinline muted></video>
        <div id="local-camera-off-overlay" class="absolute inset-0 bg-zinc-950 flex flex-col items-center justify-center p-2 z-20 hidden">
          <img id="local-camera-off-pfp" src="" alt="" class="w-12 h-12 rounded-full object-cover border border-zinc-700">
          <span class="text-[9px] text-center text-slate-400 font-extrabold uppercase mt-1.5 leading-none">Camera Off</span>
        </div>
      </div>
    </div>

    <!-- Clean classic overlay -->
    <div id="call-ui-overlay" class="absolute inset-0 z-30 flex flex-col justify-between p-8 pt-safe pb-safe pointer-events-none transition-all duration-500 ease-in-out opacity-100">
      <div id="call-top-bar" class="text-center mt-10 pointer-events-auto flex flex-col items-center gap-2">
        <p id="call-type-label" class="text-xs uppercase tracking-widest text-blue-400 font-bold drop-shadow">Audio Call</p>
        <div class="flex items-center justify-center gap-2 drop-shadow">
          <span id="call-live-dot" class="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
          <h3 id="call-status-label" class="text-lg font-bold">Calling...</h3>
          <span id="call-timer-duration" class="text-xs bg-black/60 px-2 py-0.5 rounded-full font-mono hidden">00:00</span>
        </div>
        <button
          id="call-audio-unlock-btn"
          type="button"
          onclick="unlockCallAudio(); event.stopPropagation();"
          class="hidden inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-extrabold shadow-xl border border-white/20 active:scale-95 transition"
        >
          <i class="fas fa-volume-up"></i> Tap to enable audio
        </button>
      </div>

      <div id="call-avatar-container" class="flex flex-col items-center space-y-4 pointer-events-auto my-auto z-20">
        <div class="relative flex items-center justify-center">
          <div id="call-avatar-rings" class="pointer-events-none absolute -inset-2 rounded-full bg-blue-500/20 animate-ping"></div>
          <img id="call-user-pfp" src="" alt="" class="w-28 h-28 rounded-full object-cover border-4 border-blue-500 shadow-2xl relative z-10 bg-zinc-900">
        </div>
        <h2 id="call-user-name" class="text-xl font-extrabold tracking-tight name-font drop-shadow"></h2>
        <p id="call-incoming-label" class="text-sm font-semibold text-slate-300 animate-pulse hidden">Incoming Call</p>
      </div>

      <div id="call-controls-bar" class="mb-8 flex flex-col items-center gap-6 pointer-events-auto z-40">
        <!-- Incoming call: Left red Decline button, Right green animated Receive button (no swipe label or arrows) -->
        <div id="call-pre-accept-controls" class="flex items-center justify-center gap-16 w-full max-w-xs mx-auto hidden">
          <button type="button" onclick="declineCall(); event.stopPropagation();" aria-label="Decline call" class="w-16 h-16 bg-red-600 hover:bg-red-700 text-white rounded-full flex items-center justify-center text-xl shadow-lg transition-transform active:scale-90 border-2 border-red-400/40 shrink-0">
            <i class="fas fa-phone-slash"></i>
          </button>

          <div id="swipe-track" class="relative flex items-center justify-center w-16 h-20">
            <div id="swipe-accept-btn" role="button" tabindex="0" aria-label="Accept call" class="sy-call-receive-float w-16 h-16 bg-green-500 hover:bg-green-600 text-white rounded-full flex items-center justify-center text-xl shadow-lg cursor-pointer transition-transform z-20 touch-none border-2 border-green-300/40 shrink-0">
              <i class="fas fa-phone"></i>
            </div>
          </div>
        </div>

        <div id="call-active-controls" class="flex items-center justify-center gap-4 hidden">
          <button id="btn-call-mute" type="button" onclick="toggleCallMute(); event.stopPropagation();" aria-label="Mute microphone" title="Mute" class="call-btn"><i class="fas fa-microphone"></i></button>
          <button id="btn-call-camera-toggle" type="button" onclick="toggleCallCamera(); event.stopPropagation();" aria-label="Toggle camera" title="Camera" class="call-btn hidden"><i class="fas fa-video"></i></button>
          <button id="btn-call-switch" type="button" onclick="switchCamera(); event.stopPropagation();" aria-label="Switch camera" title="Flip camera" class="call-btn hidden"><i class="fas fa-camera-rotate"></i></button>
          <button id="btn-call-screenshare" type="button" onclick="toggleScreenShare(); event.stopPropagation();" aria-label="Share screen" title="Share screen" class="call-btn hidden"><i class="fas fa-desktop"></i></button>
          <button id="btn-call-speaker" type="button" onclick="toggleCallSpeaker(); event.stopPropagation();" aria-label="Toggle speaker" title="Speaker" class="call-btn"><i class="fas fa-volume-up"></i></button>
          <button id="btn-call-end" type="button" onclick="endCall(); event.stopPropagation();" aria-label="End call" title="End call" class="w-16 h-16 bg-red-600 hover:bg-red-700 text-white rounded-full flex items-center justify-center text-xl shadow-lg border-2 border-red-400/40 transition-transform hover:scale-105 active:scale-90 shrink-0">
            <i class="fas fa-phone-slash"></i>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- ================= UNIVERSAL BOTTOM SHEETS ================= -->

  <!-- FULL-SCREEN CREATE POST / REEL SUB-PAGE -->
  <div id="sheet-create-post" class="fixed inset-0 z-[120] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col overflow-hidden">
    <!-- Top Bar: Close, Dynamic Title, Post CTA -->
    <header class="shrink-0 pt-safe px-4 py-3 border-b border-[var(--sy-border)] bg-[var(--sy-surface)] flex items-center justify-between gap-2 z-20">
      <button type="button" onclick="closeCreatePostPage()" aria-label="Close create post" class="w-9 h-9 -ml-1 rounded-full hover:bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] hover:text-[var(--sy-text)] flex items-center justify-center transition">
        <i class="fas fa-times text-base"></i>
      </button>
      <h3 id="create-post-title" class="text-sm font-black tracking-tight truncate">Create Text Post</h3>
      <button id="btn-publish-post" type="button" disabled onclick="submitUnifiedPost()" class="px-4 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed text-white font-extrabold text-xs transition shadow-sm">
        Post
      </button>
    </header>

    <div id="post-upload-progress-wrap" class="hidden shrink-0 px-4 py-2 bg-[var(--sy-surface)] border-b border-[var(--sy-border)] space-y-1">
      <div class="flex justify-between text-[10px] font-bold text-blue-500"><span>Uploading...</span><span id="post-upload-progress-pct">0%</span></div>
      <div class="w-full h-1.5 bg-[var(--sy-surface-muted)] rounded-full overflow-hidden"><div id="post-upload-progress-bar" class="h-full bg-blue-600 transition-all" style="width:0%"></div></div>
    </div>

    <!-- Scrollable Sub-Page Content -->
    <div id="create-post-scroll-body" class="flex-1 min-h-0 overflow-y-auto px-4 pt-3.5 pb-4 space-y-3.5 max-w-lg w-full mx-auto">
      <!-- Author & Compact Privacy Selector Row -->
      <div class="flex items-start gap-3 relative">
        <img id="create-post-author-pfp" src="${BRAND_FALLBACK_ICON}" alt="" class="w-11 h-11 rounded-full object-cover border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] shrink-0">
        <div class="min-w-0 flex-1 space-y-1.5">
          <p id="create-post-author-name" class="text-sm font-black truncate leading-tight"></p>
          <div class="relative inline-block">
            <button id="create-post-visibility-btn" type="button" onclick="toggleCreatePostPrivacyMenu()" class="px-2.5 py-1 rounded-full bg-[var(--sy-surface)] border border-[var(--sy-border)] text-[11px] font-bold text-[var(--sy-text-secondary)] inline-flex items-center gap-1.5 hover:border-blue-500 transition">
              <i id="create-post-visibility-icon" class="fas fa-globe-americas text-sky-500 text-[10px]"></i>
              <span id="create-post-visibility-label">Public</span>
              <i class="fas fa-chevron-down text-[8px] opacity-70"></i>
            </button>
            <div id="create-post-privacy-menu" class="hidden absolute left-0 top-full mt-1.5 w-48 rounded-2xl bg-[var(--sy-surface-elevated)] border border-[var(--sy-border)] shadow-2xl p-1.5 z-40 space-y-0.5">
              <button type="button" data-create-privacy-opt="public" onclick="selectCreatePostPrivacy('public')" class="w-full px-3 py-2 rounded-xl text-left text-xs font-bold hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5 transition">
                <i class="fas fa-globe-americas text-sky-500 w-4 text-center"></i>
                <span>Public</span>
              </button>
              <button type="button" data-create-privacy-opt="contacts" onclick="selectCreatePostPrivacy('contacts')" class="w-full px-3 py-2 rounded-xl text-left text-xs font-bold hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5 transition">
                <i class="fas fa-user-friends text-emerald-500 w-4 text-center"></i>
                <span>Contacts</span>
              </button>
              <button type="button" data-create-privacy-opt="private" onclick="selectCreatePostPrivacy('private')" class="w-full px-3 py-2 rounded-xl text-left text-xs font-bold hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5 transition">
                <i class="fas fa-lock text-amber-500 w-4 text-center"></i>
                <span>Only Me</span>
              </button>
            </div>
          </div>
          <div id="create-post-active-badges" class="hidden flex items-center flex-wrap gap-1.5 pt-0.5"></div>
        </div>
      </div>

      <!-- 4 Mode Switcher Tabs (Icons + Text, Zero Emojis) -->
      <div class="grid grid-cols-4 gap-1.5 bg-[var(--sy-surface)] border border-[var(--sy-border)] p-1 rounded-2xl text-[11px] font-bold">
        <button type="button" data-create-mode="text" class="py-2 rounded-xl bg-blue-600 text-white flex items-center justify-center gap-1.5 transition"><i class="fas fa-pen text-[10px]"></i><span>Text</span></button>
        <button type="button" data-create-mode="image" class="py-2 rounded-xl text-[var(--sy-text-secondary)] flex items-center justify-center gap-1.5 transition"><i class="fas fa-image text-[10px]"></i><span>Photo</span></button>
        <button type="button" data-create-mode="video" class="py-2 rounded-xl text-[var(--sy-text-secondary)] flex items-center justify-center gap-1.5 transition"><i class="fas fa-video text-[10px]"></i><span>Video</span></button>
        <button type="button" data-create-mode="reel" class="py-2 rounded-xl text-[var(--sy-text-secondary)] flex items-center justify-center gap-1.5 transition"><i class="fas fa-clapperboard text-[10px]"></i><span>Reel</span></button>
      </div>

      <!-- Clean Caption Box with Left Vertical Accent & Character Counter -->
      <div class="space-y-1">
        <textarea id="create-post-caption" rows="5" maxlength="500" enterkeyhint="enter" placeholder="What's on your mind?" class="w-full py-2.5 pl-3.5 pr-3 bg-[var(--sy-surface)] border border-[var(--sy-border)] border-l-2 border-l-blue-500 rounded-r-2xl rounded-l-sm text-sm font-medium outline-none focus:border-blue-500 resize-none leading-relaxed hide-scrollbar"></textarea>
        <div class="flex justify-end">
          <span id="create-post-char-count" class="text-[10px] font-bold text-[var(--sy-text-muted)] tabular-nums">0/500</span>
        </div>
      </div>

      <!-- Media Panels (Photo Grid / Video / 9:16 Reel) -->
      <div id="create-post-media-box" class="hidden space-y-2.5">
        <div id="create-post-media-preview" class="hidden w-full max-w-full mx-auto rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] p-1.5 overflow-hidden"></div>
        <div id="create-post-layout-picker" class="hidden space-y-1.5"></div>
        <div class="flex items-center gap-2">
          <button type="button" onclick="triggerPostMediaPicker(false)" class="flex-1 py-3 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] text-xs font-extrabold hover:border-blue-500 transition flex items-center justify-center gap-2">
            <i id="create-post-choose-icon" class="fas fa-images text-blue-500"></i><span id="create-post-choose-label">Select Photos</span>
          </button>
          <button id="btn-add-more-photos" type="button" onclick="triggerPostMediaPicker(true)" class="hidden px-3.5 py-3 rounded-2xl bg-blue-600/12 text-blue-500 text-xs font-bold shrink-0">
            <i class="fas fa-plus mr-1"></i>Add More
          </button>
          <button type="button" id="btn-clear-post-media" onclick="clearCreatePostMedia()" class="hidden px-3.5 py-3 rounded-2xl bg-red-600/15 text-red-500 text-xs font-bold shrink-0">
            Remove All
          </button>
        </div>

        <div id="video-thumbnail-section" class="hidden space-y-2 border border-dashed border-[var(--sy-border)] bg-[var(--sy-surface)] p-3 rounded-2xl">
          <p class="text-[10px] font-bold uppercase text-[var(--sy-text-muted)]">Video Poster / Thumbnail</p>
          <div class="flex items-center gap-3">
            <div id="thumbnail-preview-container" class="w-14 h-14 bg-[var(--sy-surface-muted)] rounded-xl overflow-hidden flex items-center justify-center text-[9px] text-[var(--sy-text-muted)] border border-[var(--sy-border)] shrink-0"></div>
            <div class="flex flex-col gap-1.5 flex-1">
              <button type="button" id="btn-auto-thumbnail" class="bg-blue-600/15 text-blue-500 font-bold py-1.5 px-3 rounded-lg text-[10px] text-left"><i class="fas fa-camera mr-1"></i> Auto Snapshot</button>
              <button type="button" id="btn-custom-thumbnail" class="bg-[var(--sy-surface-muted)] font-bold py-1.5 px-3 rounded-lg text-[10px] text-left"><i class="fas fa-image mr-1"></i> Custom Image</button>
            </div>
          </div>
        </div>

        <div id="create-post-reel-audio-box" class="hidden space-y-1.5 pt-1">
          <p class="text-[10px] font-extrabold uppercase tracking-wider text-[var(--sy-text-muted)]">Reel Audio Track</p>
          <div id="create-post-reel-audio-list" class="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1"></div>
        </div>
      </div>

      <div id="create-post-tool-panel" class="hidden"></div>
    </div>

    <!-- Keyboard-Aware Sticky Bottom Toolbar (Icon-Only Chrome, Zero Emojis) -->
    <div id="create-post-bottom-toolbar" class="shrink-0 px-3 py-2.5 pb-safe border-t border-[var(--sy-border)] bg-[var(--sy-surface)]">
      <div class="max-w-lg mx-auto grid grid-cols-3 gap-1.5">
        <button type="button" data-post-tool="emoji" onclick="toggleCreatePostTool('emoji')" aria-label="Add emoji" class="py-2 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] hover:border-blue-500/50 flex items-center justify-center gap-1.5 text-[11px] font-bold transition">
          <i class="far fa-smile text-amber-500 text-sm"></i><span>Emoji</span>
        </button>
        <button type="button" data-post-tool="feeling" onclick="toggleCreatePostTool('feeling')" aria-label="Add feeling" class="py-2 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] hover:border-blue-500/50 flex items-center justify-center gap-1.5 text-[11px] font-bold transition">
          <i class="fas fa-heart text-rose-500 text-xs"></i><span>Feeling</span>
        </button>
        <button type="button" data-post-tool="location" onclick="toggleCreatePostTool('location')" aria-label="Add location" class="py-2 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] hover:border-blue-500/50 flex items-center justify-center gap-1.5 text-[11px] font-bold transition">
          <i class="fas fa-map-marker-alt text-rose-500 text-xs"></i><span>Location</span>
        </button>
      </div>
    </div>
  </div>

  <!-- CREATE POST TOOL BOTTOM SHEET (Emoji / Feeling / Location) -->
  <div id="sheet-create-post-tool" data-bottom-sheet class="fixed inset-0 z-[130] bg-black/65 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-4 pb-safe max-h-[75vh] overflow-y-auto space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="flex items-center justify-between gap-2">
        <h3 id="create-post-tool-sheet-title" class="text-xs font-black uppercase tracking-wider text-[var(--sy-text)]">Add to Post</h3>
        <div id="create-post-tool-sheet-action" class="flex items-center gap-2"></div>
      </div>
      <div id="create-post-tool-sheet-body"></div>
    </div>
  </div>

  <!-- CHAT MEDIA PREVIEW SHEET (Preserved for Chat Media Uploads) -->
  <div id="sheet-captured-preview" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[90vh] overflow-y-auto space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="flex items-center justify-between gap-2">
        <h3 id="preview-modal-title" class="text-xs font-black uppercase tracking-wider">Upload Preview</h3>
        <span id="view-once-status-badge" class="hidden px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-extrabold">View once</span>
        <span id="story-duration-badge" class="hidden"></span>
      </div>
      <div id="captured-preview-media-container" class="w-fit max-w-full mx-auto flex items-center justify-center bg-transparent rounded-2xl overflow-hidden max-h-[300px]"></div>
      <div id="story-music-section" class="hidden space-y-2 border border-dashed border-[var(--sy-border)] p-3 rounded-2xl">
        <p class="text-[10px] font-bold uppercase text-[var(--sy-text-muted)]">Add Background Music</p>
        <div class="flex items-center justify-between gap-2">
          <span id="story-music-status" class="text-[11px] text-[var(--sy-text-secondary)] font-semibold truncate flex-1">No Music Selected</span>
          <button id="btn-clear-story-music" type="button" onclick="clearPendingStoryMusic()" class="hidden px-2 py-1 rounded-lg bg-red-500/15 text-red-500 text-[10px] font-bold shrink-0"><i class="fas fa-times"></i></button>
          <button id="btn-select-music" type="button" onclick="document.getElementById('story-music-input')?.click()" class="bg-blue-600/15 text-blue-500 font-bold py-1.5 px-3 rounded-lg text-[10px] shrink-0"><i class="fas fa-music mr-1"></i> Select Audio</button>
        </div>
      </div>
      <div class="flex items-end gap-2">
        <textarea id="captured-preview-caption" rows="1" enterkeyhint="enter" placeholder="Write a caption..." class="flex-1 p-3 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl text-xs font-semibold outline-none focus:border-blue-500 resize-none max-h-[96px] leading-snug hide-scrollbar overflow-y-hidden"></textarea>
        <button id="btn-toggle-view-once" type="button" onclick="togglePendingChatViewOnce()" aria-label="View once" aria-pressed="false" title="View once" class="w-10 h-10 rounded-full border-2 border-dashed border-[var(--sy-border)] text-[var(--sy-text-secondary)] font-black text-sm flex items-center justify-center shrink-0 transition active:scale-90">1</button>
      </div>
      <div class="flex gap-2">
        <button id="btn-submit-captured" type="button" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-xl text-xs transition">Send Now</button>
        <button type="button" onclick="closeBottomSheet('sheet-captured-preview')" class="flex-1 bg-[var(--sy-surface-muted)] font-bold py-3 rounded-xl text-xs transition">Cancel</button>
      </div>
    </div>
  </div>

  <!-- 2-STEP 9:16 INTERACTIVE STORY CREATOR STUDIO -->
  <div id="modal-story-creator" class="fixed inset-0 z-[130] bg-zinc-950 text-white hidden flex flex-col justify-between select-none">
    <!-- STEP 1: Clean Gallery Media Picker -->
    <div id="story-creator-step-picker" class="flex-1 flex flex-col justify-between p-5 pt-safe pb-safe max-w-md w-full mx-auto">
      <div class="flex items-center justify-between">
        <button type="button" onclick="closeStoryCreator()" aria-label="Close story creator" class="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-base transition">
          <i class="fas fa-times"></i>
        </button>
        <h3 class="text-sm font-black tracking-tight">Create Story</h3>
        <span class="w-10"></span>
      </div>

      <div class="my-auto space-y-4">
        <div class="text-center space-y-1.5">
          <div class="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-tr from-blue-600 to-cyan-400 flex items-center justify-center text-2xl shadow-xl">
            <i class="fas fa-photo-film"></i>
          </div>
          <h4 class="text-lg font-black tracking-tight">Select Media for Story</h4>
          <p class="text-xs text-zinc-400 font-medium">Choose a photo or short video up to 30 seconds.</p>
        </div>

        <div class="grid grid-cols-2 gap-3 pt-2">
          <button type="button" onclick="triggerStoryCreatorPicker('image')" class="p-5 rounded-3xl bg-white/8 hover:bg-white/12 border border-white/12 flex flex-col items-center gap-2.5 transition active:scale-95">
            <span class="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xl"><i class="fas fa-image"></i></span>
            <span class="text-xs font-extrabold">Photo Story</span>
          </button>
          <button type="button" onclick="triggerStoryCreatorPicker('video')" class="p-5 rounded-3xl bg-white/8 hover:bg-white/12 border border-white/12 flex flex-col items-center gap-2.5 transition active:scale-95">
            <span class="w-12 h-12 rounded-2xl bg-blue-500/20 text-blue-400 flex items-center justify-center text-xl"><i class="fas fa-video"></i></span>
            <span class="text-xs font-extrabold">Video Story</span>
          </button>
        </div>

        <button type="button" onclick="triggerStoryCreatorPicker('all')" class="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs transition shadow-lg">
          <i class="fas fa-folder-open mr-2"></i>Choose from Gallery
        </button>
      </div>

      <div class="h-4"></div>
    </div>

    <!-- STEP 2: Full-Body Edge-to-Edge Interactive Story Preview Canvas -->
    <div id="story-creator-step-canvas" class="hidden flex-1 relative w-full h-full overflow-hidden bg-black">
      <div id="story-creator-canvas-stage" class="relative w-full h-full overflow-hidden bg-black">
        <div id="story-canvas-media-host" class="absolute inset-0 w-full h-full"></div>
        <div id="story-canvas-overlays" class="absolute inset-0 w-full h-full"></div>

        <!-- Top-Left Close Button -->
        <button type="button" onclick="closeStoryCreator()" aria-label="Close story studio" class="absolute top-4 left-4 z-30 sy-story-tool-btn">
          <i class="fas fa-times text-sm"></i>
        </button>

        <!-- Top-Right Vertical Floating Tool Rail (Stacked Underneath Change Media) -->
        <div id="story-creator-tool-rail" class="absolute top-4 right-4 z-30 flex flex-col items-center gap-2.5">
          <button id="story-tool-change-media-btn" type="button" onclick="resetStoryMediaPicker()" aria-label="Change Media" title="Change Media" class="sy-story-tool-btn">
            <i class="fas fa-rotate-left text-xs"></i>
          </button>
          <button id="story-tool-text-btn" type="button" onclick="openStoryTextEditor()" aria-label="Text" title="Text" class="sy-story-tool-btn font-black text-xs">
            Aa
          </button>
          <button id="story-tool-audio-btn" type="button" onclick="openStoryCreatorToolSheet('audio')" aria-label="Audio" title="Audio" class="sy-story-tool-btn">
            <i class="fas fa-music text-xs"></i>
          </button>
          <button id="story-tool-effects-btn" type="button" onclick="openStoryCreatorToolSheet('effects')" aria-label="Effects" title="Effects" class="sy-story-tool-btn">
            <i class="fas fa-wand-magic-sparkles text-xs"></i>
          </button>
          <button id="story-tool-stickers-btn" type="button" onclick="openStoryCreatorToolSheet('stickers')" aria-label="Stickers" title="Stickers" class="sy-story-tool-btn">
            <i class="far fa-smile text-sm"></i>
          </button>
          <button id="story-tool-location-btn" type="button" onclick="openStoryCreatorToolSheet('location')" aria-label="Location" title="Location" class="sy-story-tool-btn">
            <i class="fas fa-map-marker-alt text-xs"></i>
          </button>
        </div>

        <!-- Tool Sub-Drawer (Audio / Effects / Stickers / Location) -->
        <div id="story-creator-tool-drawer" class="hidden absolute bottom-0 inset-x-0 z-40 bg-zinc-950/92 backdrop-blur-xl border-t border-white/15 rounded-t-3xl p-4 pb-safe"></div>

        <!-- Bottom Share Bar Overlaid Cleanly (No Caption Input Below Preview) -->
        <div class="absolute bottom-0 inset-x-0 z-30 px-4 pt-6 pb-safe bg-gradient-to-t from-black/75 via-black/35 to-transparent flex items-center justify-between gap-3 pointer-events-none">
          <div id="story-creator-active-tags" class="hidden flex items-center gap-1.5 overflow-x-auto hide-scrollbar flex-1 pointer-events-auto"></div>
          <button id="story-creator-share-btn" type="button" onclick="shareStoryFromCreator()" class="ml-auto px-6 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs shadow-xl transition active:scale-95 pointer-events-auto">
            Share Story
          </button>
        </div>
      </div>
    </div>

    <!-- Full-Width Keyboard-Safe On-Screen Story Text Editor Overlay (Outside Canvas Stage) -->
    <div id="story-text-editor-overlay" class="hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex flex-col justify-between p-4 pt-safe pb-safe">
      <div class="flex items-center justify-between gap-2.5 w-full">
        <button id="story-text-bg-btn" type="button" onclick="toggleStoryTextBg()" aria-label="Toggle text background" class="w-9 h-9 rounded-full font-black text-xs flex items-center justify-center border border-white/30 shrink-0 transition">
          A
        </button>
        <div id="story-text-color-swatches" class="flex-1 min-w-0 flex items-center gap-2 overflow-x-auto hide-scrollbar px-1 py-0.5"></div>
        <button id="story-text-done-btn" type="button" onclick="saveStoryTextEditor()" class="px-4 py-1.5 rounded-full bg-white text-zinc-950 font-extrabold text-xs shrink-0">
          Done
        </button>
      </div>

      <div class="flex-1 min-h-0 flex items-center justify-center px-3 py-2 w-full">
        <textarea id="story-text-editor-input" rows="2" enterkeyhint="enter" placeholder="Type text..." class="w-full max-w-md mx-auto text-center text-2xl font-bold outline-none resize-none leading-snug"></textarea>
      </div>

      <div id="story-font-picker" class="flex items-center gap-2 overflow-x-auto hide-scrollbar py-1 w-full shrink-0"></div>
    </div>
  </div>

  <!-- POST DETAIL & COMMENTS SHEET -->
  <div id="sheet-post-detail" data-bottom-sheet class="fixed inset-0 z-[115] bg-black/70 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-lg bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] px-5 pt-4 pb-safe flex flex-col max-h-[88dvh] overflow-hidden">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0 mb-3"></div>
      <div class="flex items-center justify-between border-b border-[var(--sy-border)] pb-3 shrink-0">
        <div class="flex items-center gap-3 min-w-0">
          <img id="pd-user-img" src="" alt="" class="w-8 h-8 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
          <div class="min-w-0">
            <h4 id="pd-user-name" class="font-black text-xs name-font inline-flex items-center min-w-0 max-w-full">...</h4>
            <span id="pd-time" class="text-[9px] text-[var(--sy-text-muted)] font-bold">...</span>
          </div>
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <button id="pd-edit-btn" type="button" onclick="editCurrentPostCaption()" class="text-blue-500 text-xs hidden font-bold"><i class="fas fa-pen"></i> Edit</button>
          <button id="pd-archive-btn" type="button" onclick="toggleArchiveCurrentPost()" class="text-indigo-400 text-xs hidden font-bold"><i class="fas fa-box-archive"></i> Archive</button>
          <button id="pd-delete-btn" type="button" onclick="deleteCurrentPost()" class="text-red-500 text-xs hidden font-bold"><i class="fas fa-trash"></i> Delete</button>
          <button type="button" onclick="closeBottomSheet('sheet-post-detail')" class="text-[var(--sy-text-muted)] text-sm"><i class="fas fa-times"></i></button>
        </div>
      </div>
      <div class="flex-1 min-h-0 overflow-y-auto py-3 space-y-3 pr-1">
        <div id="pd-media-container" class="w-fit max-w-full mx-auto flex items-center justify-center bg-transparent rounded-2xl overflow-hidden max-h-[260px]"></div>
        <div class="space-y-1.5">
          <p id="pd-caption" class="text-xs break-words leading-relaxed font-semibold whitespace-pre-wrap"></p>
          <button id="pd-like-btn-action" type="button" class="flex items-center gap-1.5 text-xs font-bold text-[var(--sy-text-secondary)] hover:text-red-500">
            <i id="pd-like-icon" class="far fa-heart"></i> <span id="pd-like-count">0</span> Reactions
          </button>
        </div>
        <div id="pd-comments-container" class="space-y-2.5 min-h-[72px]"></div>
      </div>
      <div class="flex items-end gap-2 border-t border-[var(--sy-border)] pt-2.5 pb-3 shrink-0 bg-[var(--sy-surface)]">
        <textarea id="pd-comment-input" rows="1" enterkeyhint="enter" placeholder="Write a comment..." class="flex-1 p-3 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl text-xs outline-none focus:border-blue-500 font-semibold resize-none max-h-[110px] leading-snug hide-scrollbar overflow-y-hidden"></textarea>
        <button type="button" onclick="submitPostComment()" class="bg-blue-600 hover:bg-blue-700 text-white font-black px-4 py-3 rounded-xl text-xs transition shrink-0">Post</button>
      </div>
    </div>
  </div>

  <!-- SHARE POST SHEET -->
  <div id="sheet-share-post" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/70 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[75vh] flex flex-col space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 id="share-sheet-title" class="text-xs font-black uppercase tracking-wider text-center">Share Post</h3>
      <button id="btn-copy-share-link" type="button" onclick="copyCurrentShareLink()" class="w-full py-2.5 rounded-xl bg-blue-600/15 text-blue-500 text-xs font-bold flex items-center justify-center gap-2"><i class="fas fa-link"></i> Copy Link</button>
      <div id="share-chats-list" class="flex-1 overflow-y-auto space-y-2 min-h-[140px]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-share-post')" class="w-full py-2.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold">Close</button>
    </div>
  </div>

  <!-- FORWARD MESSAGE SHEET -->
  <div id="sheet-forward-msg" data-bottom-sheet class="fixed inset-0 z-[130] bg-black/70 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[75vh] flex flex-col space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-xs font-black uppercase tracking-wider text-center">Forward Message</h3>
      <div id="forward-chats-list" class="flex-1 overflow-y-auto space-y-2 min-h-[140px]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-forward-msg')" class="w-full py-2.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold">Cancel</button>
    </div>
  </div>

  <!-- CHAT MESSAGE ACTIONS & REACTIONS SHEET -->
  <div id="sheet-msg-actions" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/65 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="flex items-center justify-around text-2xl py-2 bg-[var(--sy-bg)] rounded-2xl border border-[var(--sy-border)]">
        <button type="button" onclick="submitMessageReaction('👍')" class="hover:scale-125 transition">👍</button>
        <button type="button" onclick="submitMessageReaction('❤️')" class="hover:scale-125 transition">❤️</button>
        <button type="button" onclick="submitMessageReaction('😂')" class="hover:scale-125 transition">😂</button>
        <button type="button" onclick="submitMessageReaction('😮')" class="hover:scale-125 transition">😮</button>
        <button type="button" onclick="submitMessageReaction('😢')" class="hover:scale-125 transition">😢</button>
      </div>
      <div class="space-y-2 text-xs font-bold">
        <button type="button" onclick="replyToSelectedMessage()" class="w-full py-2.5 rounded-xl bg-[var(--sy-surface-muted)] hover:opacity-90 flex items-center justify-center gap-2"><i class="fas fa-reply text-blue-500"></i> Reply</button>
        <button type="button" onclick="openForwardMessageSheet()" class="w-full py-2.5 rounded-xl bg-[var(--sy-surface-muted)] hover:opacity-90 flex items-center justify-center gap-2"><i class="fas fa-share text-emerald-500"></i> Forward</button>
        <button type="button" onclick="deleteSelectedMessage('me')" class="w-full py-2.5 rounded-xl bg-[var(--sy-surface-muted)] hover:opacity-90 flex items-center justify-center gap-2"><i class="fas fa-trash-alt"></i> Delete for Me</button>
        <button id="btn-msg-delete-everyone" type="button" onclick="deleteSelectedMessage('everyone')" class="w-full py-2.5 rounded-xl bg-red-600/15 text-red-500 hover:bg-red-600/25 flex items-center justify-center gap-2"><i class="fas fa-trash"></i> Delete for Everyone</button>
      </div>
    </div>
  </div>

  <!-- MESSAGE REACTION DETAILS SHEET -->
  <div id="sheet-msg-react-info" data-bottom-sheet class="fixed inset-0 z-[130] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[70vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-xs font-black uppercase text-center border-b border-[var(--sy-border)] pb-2">Reactions</h3>
      <div id="msg-react-info-list" class="space-y-2.5 overflow-y-auto flex-1 min-h-[140px]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-msg-react-info')" class="w-full py-2.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold">Close</button>
    </div>
  </div>

  <!-- APP MEDIA PREVIEW / FULLSCREEN EDGE-TO-EDGE VIEWER MODAL -->
  <div id="modal-chat-media-fullview" class="fixed inset-0 z-[300] bg-black flex flex-col items-center justify-center hidden overflow-hidden">
    <div id="app-media-modal-header" class="absolute top-0 inset-x-0 px-4 pt-safe py-3 flex items-center justify-between z-50 pointer-events-none">
      <span id="app-media-modal-title" class="text-xs font-bold tracking-wide text-white/90 drop-shadow"></span>
      <div class="flex items-center gap-2 pointer-events-auto">
        <button id="app-media-modal-download-btn" type="button" onclick="downloadActivePreviewMedia()" aria-label="Download media" title="Download" class="hidden w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 text-white flex items-center justify-center text-sm transition">
          <i class="fas fa-download"></i>
        </button>
        <button type="button" onclick="closeModal('modal-chat-media-fullview')" aria-label="Close preview" class="w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 text-white flex items-center justify-center text-base transition">
          <i class="fas fa-times"></i>
        </button>
      </div>
    </div>
    <div id="chat-media-fullview-content" class="w-full h-full flex items-center justify-center bg-black"></div>
  </div>

  <!-- EDIT PROFILE INFO SHEET (No Email — email lives in Settings → Account) -->
  <div id="sheet-edit-info" data-bottom-sheet class="fixed inset-0 z-[115] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[90vh] overflow-y-auto">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="font-black text-sm uppercase tracking-wider text-center">Edit Profile Info</h3>
      <div class="space-y-2.5 text-xs font-bold">
        <div>
          <label class="block text-[10px] text-[var(--sy-text-muted)] mb-1">Full Name</label>
          <input id="edit-name-input" type="text" class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] outline-none font-semibold">
        </div>
        <div>
          <label class="block text-[10px] text-[var(--sy-text-muted)] mb-1">Username</label>
          <input id="edit-username-input" type="text" class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] outline-none font-semibold">
          <p id="edit-username-error" class="text-red-500 text-[10px] mt-1 hidden"></p>
        </div>
        <div>
          <label class="block text-[10px] text-[var(--sy-text-muted)] mb-1">Bio</label>
          <textarea id="edit-bio-input" rows="2" enterkeyhint="enter" class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] outline-none resize-none font-semibold"></textarea>
        </div>
        <div>
          <label class="block text-[10px] text-[var(--sy-text-muted)] mb-1">Phone Number</label>
          <input id="edit-phone-input" type="text" class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] outline-none font-semibold">
          <p id="edit-phone-error" class="text-red-500 text-[10px] mt-1 hidden"></p>
        </div>
      </div>
      <div class="flex gap-2 pt-1">
        <button id="btn-edit-profile-save" type="button" onclick="saveEditedInfo()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-black py-3 rounded-xl text-xs">Save</button>
        <button type="button" onclick="closeBottomSheet('sheet-edit-info')" class="flex-1 bg-[var(--sy-surface-muted)] font-bold py-3 rounded-xl text-xs">Cancel</button>
      </div>
    </div>
  </div>

  <!-- TELEGRAM-STYLE 1-BY-1 ACCOUNT EDIT SHEETS -->
  <div id="sheet-edit-name" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="font-black text-base text-center">Edit Name</h3>
      <div>
        <label class="block text-[11px] font-bold text-[var(--sy-text-muted)] mb-1.5">Full Name</label>
        <input id="single-name-input" type="text" maxlength="60" placeholder="Your full name" class="w-full p-3.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] focus:border-blue-500 outline-none text-sm font-semibold">
        <p id="single-name-error" class="hidden text-[11px] font-semibold text-rose-500 mt-1.5"></p>
      </div>
      <div class="flex gap-2 font-bold text-xs">
        <button id="btn-save-single-name" type="button" onclick="saveAccountSingleField('name')" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl">Save</button>
        <button type="button" onclick="closeBottomSheet('sheet-edit-name')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl">Cancel</button>
      </div>
    </div>
  </div>

  <div id="sheet-edit-username" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="text-center space-y-1">
        <h3 class="font-black text-base">Edit Username</h3>
        <p class="text-[11px] text-[var(--sy-text-secondary)]">Must start &amp; end with a letter or number (3–24 chars). Underscore (_) only in the middle. Changeable once every 14 days.</p>
      </div>
      <div>
        <div class="relative flex items-center">
          <span class="absolute left-3.5 text-sm font-black text-[var(--sy-text-muted)]">@</span>
          <input id="single-username-input" type="text" maxlength="24" autocomplete="off" autocapitalize="none" spellcheck="false" oninput="checkUsernameAvailabilityLive(this.value)" placeholder="username" class="w-full pl-8 pr-4 py-3.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] focus:border-blue-500 outline-none text-sm font-semibold">
        </div>
        <p id="single-username-status" class="text-[11px] font-bold mt-2 min-h-[16px]"></p>
      </div>
      <div class="flex gap-2 font-bold text-xs">
        <button id="btn-save-single-username" type="button" onclick="saveAccountSingleField('username')" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl">Save</button>
        <button type="button" onclick="closeBottomSheet('sheet-edit-username')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl">Cancel</button>
      </div>
    </div>
  </div>

  <div id="sheet-edit-bio" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="font-black text-base text-center">Edit Bio</h3>
      <div>
        <label class="block text-[11px] font-bold text-[var(--sy-text-muted)] mb-1.5">About You</label>
        <textarea id="single-bio-input" rows="3" maxlength="240" enterkeyhint="enter" placeholder="Write something about yourself..." class="w-full p-3.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] focus:border-blue-500 outline-none resize-none text-sm font-semibold"></textarea>
        <p id="single-bio-error" class="hidden text-[11px] font-semibold text-rose-500 mt-1.5"></p>
      </div>
      <div class="flex gap-2 font-bold text-xs">
        <button id="btn-save-single-bio" type="button" onclick="saveAccountSingleField('bio')" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl">Save</button>
        <button type="button" onclick="closeBottomSheet('sheet-edit-bio')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl">Cancel</button>
      </div>
    </div>
  </div>

  <div id="sheet-edit-phone" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="text-center space-y-1">
        <h3 class="font-black text-base">Edit Phone Number</h3>
        <p class="text-[11px] text-[var(--sy-text-secondary)]">Include your country code (for example +8801712345678).</p>
      </div>
      <div>
        <input id="single-phone-input" type="tel" autocomplete="tel" placeholder="+8801712345678" class="w-full p-3.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] focus:border-blue-500 outline-none text-sm font-semibold">
        <p id="single-phone-error" class="hidden text-[11px] font-semibold text-rose-500 mt-1.5"></p>
      </div>
      <div class="flex gap-2 font-bold text-xs">
        <button id="btn-save-single-phone" type="button" onclick="saveAccountSingleField('phone')" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl">Save</button>
        <button type="button" onclick="closeBottomSheet('sheet-edit-phone')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl">Cancel</button>
      </div>
    </div>
  </div>

  <!-- 2-STEP ACCOUNT EMAIL + VERIFICATION OTP SHEET -->
  <div id="sheet-account-email-verify" data-bottom-sheet class="fixed inset-0 z-[130] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>

      <!-- Step 1: Enter Email Address -->
      <div id="account-email-step-1" class="space-y-3.5">
        <div class="text-center space-y-1">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-blue-500/12 text-blue-500 flex items-center justify-center text-xl"><i class="fas fa-envelope"></i></div>
          <h3 class="font-black text-base">Email Address</h3>
          <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Used for login password reset and account deletion verification. Separate from your 2FA recovery email.</p>
        </div>
        <div>
          <div id="account-email-cooldown-banner" class="hidden mb-2.5 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
            <i class="fas fa-lock text-xs mt-0.5 shrink-0"></i>
            <span id="account-email-cooldown-text">Your email was recently verified.</span>
          </div>
          <div class="flex items-center justify-between mb-1">
            <label class="text-[11px] font-bold text-[var(--sy-text-muted)]">Email Address</label>
            <button id="btn-account-email-remove" type="button" onclick="removeVerifiedAccountEmail()" class="hidden text-[11px] font-bold text-rose-500 hover:underline">Remove</button>
          </div>
          <input id="account-email-input" type="email" autocomplete="email" placeholder="name@gmail.com" class="w-full p-3.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] focus:border-blue-500 outline-none text-sm font-semibold">
          <p id="account-email-step1-error" class="hidden text-[11px] font-semibold text-rose-500 mt-1.5"></p>
        </div>
        <div class="flex gap-2 font-bold text-xs">
          <button id="btn-account-email-next" type="button" onclick="submitAccountEmailStep1()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl disabled:opacity-50">Next</button>
          <button type="button" onclick="closeBottomSheet('sheet-account-email-verify')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl">Cancel</button>
        </div>
      </div>

      <!-- Step 2: Animated Sending -> 6-Digit Verification OTP -> Success -->
      <div id="account-email-step-2" class="hidden space-y-4">
        <!-- Animated sending state (shown until server confirms OTP sent) -->
        <div id="account-email-sending-state" class="py-4 text-center space-y-3">
          <div class="sy-otp-loader-wrap mx-auto">
            <span class="sy-otp-loader-ring"></span>
            <span class="sy-otp-loader-ring-inner"></span>
            <span class="sy-otp-loader-core">
              <i class="fas fa-envelope text-lg text-white"></i>
            </span>
          </div>
          <div class="space-y-1 px-2">
            <h3 class="font-black text-[15px] tracking-tight">Sending verification code</h3>
            <p id="account-email-sending-target" class="text-[11px] leading-relaxed text-[var(--sy-text-secondary)]">Preparing a 6-digit code for your email.</p>
          </div>
          <div class="sy-otp-progress-track mx-auto">
            <span class="sy-otp-progress-bar"></span>
          </div>
          <p class="text-[10.5px] font-semibold text-[var(--sy-text-muted)]">This usually takes 2–5 seconds...</p>
        </div>

        <!-- Send error state with Retry CTA -->
        <div id="account-email-send-failed" class="hidden py-3 text-center space-y-3">
          <div class="w-11 h-11 mx-auto rounded-2xl bg-rose-500/12 text-rose-500 flex items-center justify-center text-lg">
            <i class="fas fa-clock"></i>
          </div>
          <div class="space-y-1 px-2">
            <h3 id="account-email-send-failed-title" class="font-black text-[15px]">Could not send code</h3>
            <p id="account-email-send-failed-msg" class="text-[11px] leading-relaxed text-rose-500 font-semibold">Unable to send verification code.</p>
          </div>
          <div class="flex gap-2 font-bold text-xs pt-1">
            <button id="btn-account-email-retry" type="button" onclick="resendAccountEmailOtp()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl disabled:opacity-50">Retry</button>
            <button type="button" onclick="backToAccountEmailStep1()" class="flex-1 bg-[var(--sy-surface-muted)] py-2.5 rounded-xl">Back</button>
          </div>
        </div>

        <!-- Ready OTP input area (revealed smoothly after code is sent) -->
        <div id="account-email-otp-area" class="hidden space-y-3 sy-otp-fade-in">
          <div class="text-center space-y-1">
            <div class="w-11 h-11 mx-auto rounded-2xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center text-lg"><i class="fas fa-envelope-circle-check"></i></div>
            <h3 class="font-black text-[15px]">Enter Verification Code</h3>
            <p id="account-email-step2-status" class="text-[11px] leading-relaxed text-[var(--sy-text-secondary)]">We sent a 6-digit code to your email.</p>
          </div>
          <input id="account-email-otp-input" type="hidden" value="">
          <div id="account-email-otp-boxes" class="flex items-center justify-center gap-1.5 py-1" aria-label="6-digit verification code">
            <input type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" data-account-otp-idx="0" class="sy-otp-digit-box" aria-label="Digit 1">
            <input type="text" inputmode="numeric" maxlength="6" data-account-otp-idx="1" class="sy-otp-digit-box" aria-label="Digit 2">
            <input type="text" inputmode="numeric" maxlength="6" data-account-otp-idx="2" class="sy-otp-digit-box" aria-label="Digit 3">
            <input type="text" inputmode="numeric" maxlength="6" data-account-otp-idx="3" class="sy-otp-digit-box" aria-label="Digit 4">
            <input type="text" inputmode="numeric" maxlength="6" data-account-otp-idx="4" class="sy-otp-digit-box" aria-label="Digit 5">
            <input type="text" inputmode="numeric" maxlength="6" data-account-otp-idx="5" class="sy-otp-digit-box" aria-label="Digit 6">
          </div>
          <div class="flex items-center justify-center">
            <button type="button" onclick="pasteAccountEmailOtp()" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--sy-surface-muted)] hover:opacity-85 text-[11px] font-bold text-[var(--sy-text-secondary)] transition">
              <i class="fas fa-paste text-[10px]"></i> Paste code
            </button>
          </div>
          <p class="text-[10.5px] text-center text-[var(--sy-text-muted)]">Didn't get it? Wait a moment or check Spam/Junk.</p>
          <p id="account-email-step2-error" class="hidden text-[11px] font-semibold text-rose-500 text-center"></p>
          <div class="flex gap-2 font-bold text-xs pt-0.5">
            <button id="btn-account-email-confirm" type="button" onclick="submitAccountEmailVerifyOtp()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl">Verify</button>
            <button type="button" onclick="backToAccountEmailStep1()" class="flex-1 bg-[var(--sy-surface-muted)] py-2.5 rounded-xl">Back</button>
          </div>
          <button id="btn-resend-account-email-otp" type="button" onclick="resendAccountEmailOtp()" class="w-full text-center text-[11px] font-bold text-blue-500 hover:underline py-1">Resend 6-digit code</button>
        </div>

        <!-- Animated Success State inside the bottom sheet -->
        <div id="account-email-success-state" class="hidden py-4 text-center space-y-3 sy-otp-fade-in">
          <div class="sy-otp-success-badge mx-auto">
            <i class="fas fa-check text-2xl"></i>
          </div>
          <div class="space-y-1 px-2">
            <h3 class="font-black text-[16px]">Email Verified</h3>
            <p id="account-email-success-email" data-i18n-skip class="text-[12px] font-bold text-[var(--sy-text)] break-all"></p>
            <p class="text-[11px] leading-relaxed text-[var(--sy-text-secondary)]">Your email is now securely linked to your account. You can change it again after 72 hours.</p>
          </div>
          <button type="button" onclick="closeBottomSheet('sheet-account-email-verify')" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-bold text-xs transition">Done</button>
        </div>
      </div>
    </div>
  </div>

  <!-- FOLLOWS SHEET -->
  <div id="sheet-my-follows" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[80vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 id="my-follows-title" class="font-black text-sm uppercase tracking-wider text-center">...</h3>
      <div id="my-follows-list" class="space-y-2.5 overflow-y-auto flex-1 min-h-[160px]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-my-follows')" class="w-full bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs font-bold">Close</button>
    </div>
  </div>

  <!-- BLUE TICK REQUEST SHEET -->
  <div id="sheet-blue-tick-request" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="font-black text-sm uppercase tracking-wider text-center flex items-center justify-center gap-1.5"><i class="fas fa-certificate text-blue-500"></i> Request Verification</h3>
      <p class="text-xs text-[var(--sy-text-secondary)] text-center">Explain why your profile qualifies for verified status.</p>
      <textarea id="blue-tick-details-input" rows="4" placeholder="Enter details..." class="w-full p-3 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 resize-none text-xs font-semibold"></textarea>
      <div class="flex gap-2 text-xs font-bold">
        <button type="button" onclick="submitBlueTickRequest()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl">Submit Request</button>
        <button type="button" onclick="closeBottomSheet('sheet-blue-tick-request')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl">Cancel</button>
      </div>
    </div>
  </div>

  <!-- CHAT THEME BOTTOM SHEET (27 illustrated themes, 3-column grid, no reaction/effect tabs) -->
  <div id="sheet-chat-theme" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md max-h-[82dvh] bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-4 pb-safe flex flex-col gap-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between px-1 shrink-0">
        <h3 class="font-black text-base tracking-tight">Themes</h3>
        <button type="button" onclick="closeBottomSheet('sheet-chat-theme')" class="text-xs font-bold text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)]">Close</button>
      </div>
      <div id="chat-theme-sheet-grid" class="grid grid-cols-3 gap-2.5 overflow-y-auto no-scrollbar pb-2 flex-1"></div>
    </div>
  </div>

  <!-- SIMPLIFIED CHAT MEDIA ATTACH BOTTOM SHEET (Camera | Gallery | File only) -->
  <div id="sheet-chat-attach" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/70 hidden flex items-end justify-center">
    <div id="chat-attach-panel" class="sy-sheet-panel w-full max-w-md max-h-[82dvh] bg-[#171b22] text-white rounded-t-3xl border-t border-white/10 flex flex-col overflow-hidden relative pb-safe">
      <div id="chat-attach-drag-handle" data-sheet-handle class="w-10 h-1 rounded-full bg-white/25 mx-auto mt-2.5 mb-2 cursor-grab shrink-0"></div>

      <!-- Expanded full-screen Gallery header -->
      <div id="chat-gallery-expanded-header" class="hidden flex items-center justify-between px-3 py-2.5 pt-safe border-b border-white/10 shrink-0 bg-[#171b22]">
        <button type="button" onclick="setGalleryExpanded(false)" aria-label="Collapse gallery" class="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white active:scale-90 transition">
          <i class="fas fa-arrow-left text-sm"></i>
        </button>
        <span class="px-4 py-1.5 rounded-full bg-white/10 text-sm font-bold">Gallery</span>
        <button type="button" onclick="triggerAttachGalleryPicker('image/*,video/*')" aria-label="Open gallery" class="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white active:scale-90 transition">
          <i class="far fa-images text-xs"></i>
        </button>
      </div>

      <!-- Primary 3-button side-by-side quick actions: Camera | Gallery | File -->
      <div id="chat-attach-quick-actions" class="grid grid-cols-3 gap-2.5 px-3.5 pt-1 pb-3 shrink-0">
        <button type="button" data-attach-action="camera" onclick="triggerAttachGalleryPicker('image/*,video/*','environment')" class="flex flex-col items-center justify-center gap-2 py-4 rounded-2xl bg-[#202630] hover:bg-[#2a313e] border border-white/8 text-white transition active:scale-95">
          <span class="w-11 h-11 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center text-lg"><i class="fas fa-camera"></i></span>
          <span class="text-xs font-extrabold tracking-tight">Camera</span>
        </button>
        <button type="button" data-attach-action="gallery" onclick="triggerAttachGalleryPicker('image/*,video/*')" class="flex flex-col items-center justify-center gap-2 py-4 rounded-2xl bg-[#202630] hover:bg-[#2a313e] border border-white/8 text-white transition active:scale-95">
          <span class="w-11 h-11 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-lg"><i class="far fa-images"></i></span>
          <span class="text-xs font-extrabold tracking-tight">Gallery</span>
        </button>
        <button type="button" data-attach-action="file" onclick="triggerAttachGenericFilePicker('*/*')" class="flex flex-col items-center justify-center gap-2 py-4 rounded-2xl bg-[#202630] hover:bg-[#2a313e] border border-white/8 text-white transition active:scale-95">
          <span class="w-11 h-11 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-lg"><i class="far fa-file-alt"></i></span>
          <span class="text-xs font-extrabold tracking-tight">File</span>
        </button>
      </div>

      <!-- Recent media quick-pick grid (only shown when recent chat media exists) -->
      <div id="chat-attach-tab-gallery" class="flex-1 overflow-y-auto no-scrollbar px-3 pb-4">
        <div id="chat-attach-gallery-grid" class="grid grid-cols-3 gap-1.5"></div>
      </div>
    </div>
  </div>

  <!-- PASSWORD CHALLENGE SHEET -->
  <div id="sheet-challenge-password" data-bottom-sheet class="fixed inset-0 z-[150] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="font-black text-sm uppercase tracking-wider text-center"><i class="fas fa-lock text-red-500 mr-1"></i> Password Verification</h3>
      <p class="text-xs text-[var(--sy-text-secondary)] text-center font-semibold">Enter your account password to continue.</p>
      <div class="relative">
        <input id="challenge-password-input" type="password" placeholder="Account Password" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none text-sm font-semibold">
        <button type="button" data-toggle-pass="challenge-password-input" onclick="togglePasswordVisibility('challenge-password-input', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
          <i class="far fa-eye text-xs"></i>
        </button>
      </div>
      <p id="challenge-password-error" class="hidden text-[11px] font-semibold text-rose-500 text-center"></p>
      <div class="flex gap-2 font-bold">
        <button id="btn-challenge-verify" type="button" onclick="submitPasswordChallenge()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl text-xs">Verify</button>
        <button type="button" onclick="closeBottomSheet('sheet-challenge-password')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
      </div>
    </div>
  </div>

  <!-- CHAT SECURE & LOCK SHEET -->
  <div id="sheet-chat-secure" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="flex items-center gap-3">
        <div class="w-10 h-10 bg-blue-600/15 text-blue-500 rounded-2xl flex items-center justify-center text-lg"><i class="fas fa-shield-alt"></i></div>
        <div>
          <h3 class="font-black text-base">Chat Secure & Lock</h3>
          <p class="text-[10px] text-[var(--sy-text-muted)] font-bold">Server-hashed password protection</p>
        </div>
      </div>
      <div class="space-y-3 bg-[var(--sy-bg)] p-4 rounded-2xl border border-[var(--sy-border)] font-bold">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-xs">Self-Destruct Chats</p>
            <p class="text-[10px] text-[var(--sy-text-muted)]">Expire new messages after 24h</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer">
            <input type="checkbox" id="secure-destruct" class="sr-only peer">
            <div class="w-9 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2 font-bold">
        <button type="button" onclick="openChatLockSetup()" class="bg-[var(--sy-surface-muted)] py-3 rounded-xl text-[11px] flex items-center justify-center gap-1.5 border border-[var(--sy-border)]"><i class="fas fa-lock text-blue-500"></i> Chat Lock Password</button>
        <button type="button" onclick="openPrivacySecurityModal()" class="bg-[var(--sy-surface-muted)] py-3 rounded-xl text-[11px] flex items-center justify-center gap-1.5 border border-[var(--sy-border)]"><i class="fas fa-key text-blue-500"></i> Change Password</button>
      </div>
      <div class="flex gap-2 pt-2 border-t border-[var(--sy-border)] font-bold">
        <button type="button" onclick="saveSecureSettings()" class="flex-1 bg-blue-600 text-white py-2.5 rounded-xl text-xs">Apply</button>
        <button type="button" onclick="closeBottomSheet('sheet-chat-secure')" class="flex-1 bg-[var(--sy-surface-muted)] py-2.5 rounded-xl text-xs">Close</button>
      </div>
    </div>
  </div>

  <!-- CHAT LOCK & SECURITY FULL SUB-PAGE (Multi-Step Telegram Design) -->
  <div id="screen-settings-chatlock" class="fixed inset-0 z-[135] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center justify-between">
      <div class="flex items-center gap-3">
        <button type="button" onclick="closeSettingsSubPage('screen-settings-chatlock')" aria-label="Back" class="w-9 h-9 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text)] hover:opacity-85 transition"><i class="fas fa-arrow-left text-sm"></i></button>
        <h1 class="text-base font-black name-font">Chat Lock & Security</h1>
      </div>
      <span id="chatlock-header-pill" class="px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] text-[11px] font-bold">Off</span>
    </header>
    <div class="flex-1 overflow-y-auto pb-12 w-full">
      <!-- Step 1: Account Password Verification Gate -->
      <div id="chatlock-gate-view" class="hidden w-full">
        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] px-4 py-6 flex flex-col items-center text-center">
          <div class="w-16 h-16 rounded-2xl bg-blue-500/12 text-blue-500 flex items-center justify-center text-2xl mb-4">
            <i class="fas fa-user-shield"></i>
          </div>
          <h2 class="text-base font-black name-font text-[var(--sy-text)]">Verify Account Password</h2>
          <p class="text-xs text-[var(--sy-text-secondary)] leading-relaxed max-w-xs mt-1.5">
            For your security, please enter your Syphra account password before accessing Chat Lock settings.
          </p>
        </section>

        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
          <div class="relative px-4 py-3 flex items-center">
            <input id="chatlock-gate-pass" type="password" autocomplete="current-password" placeholder="Account Password" class="w-full py-2 pr-10 bg-transparent outline-none text-sm font-semibold text-[var(--sy-text)] placeholder:text-[var(--sy-text-muted)]">
            <button type="button" data-toggle-pass="chatlock-gate-pass" onclick="togglePasswordVisibility('chatlock-gate-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
              <i class="far fa-eye text-xs"></i>
            </button>
          </div>
        </section>
        <p id="chatlock-gate-error" class="hidden px-4 pt-2 text-[11.5px] font-semibold text-rose-500"></p>

        <div class="px-4 mt-5 space-y-2.5">
          <button id="btn-chatlock-gate-verify" type="button" onclick="verifyChatLockAccountGate()" class="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold active:scale-[0.98] transition">Continue</button>
          <button type="button" onclick="openForgotPasswordSheet()" class="w-full py-2.5 text-xs font-bold text-blue-500 hover:underline transition">Forgot Account Password?</button>
        </div>
      </div>

      <!-- OFF State View -->
      <div id="chatlock-off-view" class="w-full">
        <div class="px-6 py-10 flex flex-col items-center text-center">
          <div class="w-20 h-20 rounded-3xl bg-blue-500/12 text-blue-500 flex items-center justify-center text-3xl mb-5">
            <i class="fas fa-lock"></i>
          </div>
          <h2 class="text-lg font-black name-font text-[var(--sy-text)]">Lock Your Chats</h2>
          <p class="text-xs text-[var(--sy-text-secondary)] leading-relaxed max-w-xs mt-2">
            Require a separate passcode whenever you open your Inbox. Protects private chats even if someone unlocks your phone.
          </p>
          <button type="button" onclick="showChatLockForm('setup')" class="mt-6 w-full max-w-xs py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold active:scale-[0.98] transition shadow-sm">
            Turn On Chat Lock
          </button>
        </div>

        <section class="mt-2 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
          <div class="w-full min-h-[56px] px-4 py-3.5 flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-purple-500/12 text-purple-500 flex items-center justify-center shrink-0"><i class="fas fa-hourglass-half text-xs"></i></span>
              <div class="min-w-0">
                <p class="text-sm font-bold">Self-Destruct Chats</p>
                <p class="text-[11px] text-[var(--sy-text-muted)]">Expire new messages after 24h</p>
              </div>
            </div>
            <label class="relative inline-flex items-center cursor-pointer shrink-0">
              <input type="checkbox" id="chatlock-off-destruct-toggle" class="sr-only peer" onchange="toggleSelfDestructFromChatLock(this.checked)">
              <div class="w-10 h-5.5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-[18px] after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
            </label>
          </div>
        </section>
      </div>

      <!-- ON State View -->
      <div id="chatlock-on-view" class="hidden w-full">
        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] px-4 py-5 flex items-center gap-3.5">
          <span class="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0 text-lg"><i class="fas fa-lock"></i></span>
          <div class="min-w-0">
            <p class="text-sm font-black text-[var(--sy-text)]">Chat Lock is Active</p>
            <p class="text-xs text-[var(--sy-text-secondary)] leading-relaxed mt-0.5">Your Inbox is protected with a hashed passcode.</p>
          </div>
        </section>

        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
          <button type="button" onclick="showChatLockForm('change')" class="w-full min-h-[54px] px-4 py-3.5 text-left flex items-center justify-between hover:bg-[var(--sy-surface-muted)] transition">
            <div class="flex items-center gap-3">
              <span class="w-8 h-8 rounded-xl bg-blue-500/12 text-blue-500 flex items-center justify-center"><i class="fas fa-key text-xs"></i></span>
              <span class="text-sm font-bold">Change Passcode</span>
            </div>
            <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
          </button>
          <button type="button" onclick="cycleChatLockAutoTimer()" class="w-full min-h-[54px] px-4 py-3.5 text-left flex items-center justify-between hover:bg-[var(--sy-surface-muted)] transition">
            <div class="flex items-center gap-3">
              <span class="w-8 h-8 rounded-xl bg-amber-500/12 text-amber-500 flex items-center justify-center"><i class="fas fa-clock text-xs"></i></span>
              <span class="text-sm font-bold">Auto-Lock</span>
            </div>
            <span id="chatlock-autolock-label" class="text-xs font-bold text-blue-500">Immediately</span>
          </button>
          <div class="w-full min-h-[54px] px-4 py-3.5 flex items-center justify-between gap-2 hover:bg-[var(--sy-surface-muted)] transition">
            <button type="button" onclick="openRecoveryEmailSheet('chatlock')" class="flex items-center gap-3 min-w-0 flex-1 text-left">
              <span class="w-8 h-8 rounded-xl bg-sky-500/12 text-sky-500 flex items-center justify-center shrink-0"><i class="fas fa-envelope text-xs"></i></span>
              <div class="min-w-0">
                <p class="text-sm font-bold">Recovery Email</p>
                <p id="chatlock-recovery-label" class="text-[11px] text-[var(--sy-text-muted)] truncate">Not set</p>
              </div>
            </button>
            <div class="flex items-center gap-2 shrink-0">
              <button id="btn-chatlock-verify-recovery" type="button" onclick="verifyRecoveryEmail('chatlock')" class="hidden px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-500 hover:bg-amber-400/30 border border-amber-400/40 text-[10px] font-black uppercase tracking-wide transition active:scale-95">Verify</button>
              <span id="chatlock-recovery-verified-badge" class="hidden px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-extrabold"><i class="fas fa-check-circle mr-1"></i>Verified</span>
              <button type="button" onclick="openRecoveryEmailSheet('chatlock')" aria-label="Edit recovery email" class="text-[var(--sy-text-muted)] p-1"><i class="fas fa-chevron-right text-xs"></i></button>
            </div>
          </div>
        </section>

        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
          <div class="w-full min-h-[56px] px-4 py-3.5 flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-purple-500/12 text-purple-500 flex items-center justify-center shrink-0"><i class="fas fa-hourglass-half text-xs"></i></span>
              <div class="min-w-0">
                <p class="text-sm font-bold">Self-Destruct Chats</p>
                <p class="text-[11px] text-[var(--sy-text-muted)]">Expire new messages after 24h</p>
              </div>
            </div>
            <label class="relative inline-flex items-center cursor-pointer shrink-0">
              <input type="checkbox" id="chatlock-destruct-toggle" class="sr-only peer" onchange="toggleSelfDestructFromChatLock(this.checked)">
              <div class="w-10 h-5.5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-[18px] after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
            </label>
          </div>
        </section>

        <section class="mt-4 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
          <button id="btn-disable-chatlock" type="button" onclick="openDisableChatLockSheet()" class="w-full min-h-[54px] px-4 py-3.5 text-left text-sm font-bold text-red-500 hover:bg-red-500/10 flex items-center justify-between transition">
            <span>Turn Off Chat Lock</span>
            <i class="fas fa-unlock text-xs"></i>
          </button>
        </section>
      </div>

      <!-- Setup / Change Passcode Form View -->
      <div id="chatlock-form-view" class="hidden w-full">
        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] px-4 py-4 flex items-center gap-3.5">
          <span class="w-10 h-10 rounded-full bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0"><i class="fas fa-key text-base"></i></span>
          <div class="min-w-0">
            <p id="chatlock-form-title" class="text-sm font-bold text-[var(--sy-text)]">Set Chat Lock Passcode</p>
            <p class="text-xs text-[var(--sy-text-secondary)] leading-relaxed">At least 8 characters. Optionally add a valid recovery email.</p>
          </div>
        </section>

        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
          <div class="relative px-4 py-3 flex items-center">
            <input id="setup-chatlock-pass" type="password" autocomplete="new-password" placeholder="Enter new passcode (8+ chars)" class="w-full py-2 pr-10 bg-transparent outline-none text-sm font-semibold text-[var(--sy-text)] placeholder:text-[var(--sy-text-muted)]">
            <button type="button" data-toggle-pass="setup-chatlock-pass" onclick="togglePasswordVisibility('setup-chatlock-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
              <i class="far fa-eye text-xs"></i>
            </button>
          </div>
          <div class="relative px-4 py-3 flex items-center">
            <input id="setup-chatlock-conf" type="password" autocomplete="new-password" placeholder="Confirm new passcode" class="w-full py-2 pr-10 bg-transparent outline-none text-sm font-semibold text-[var(--sy-text)] placeholder:text-[var(--sy-text-muted)]">
            <button type="button" data-toggle-pass="setup-chatlock-conf" onclick="togglePasswordVisibility('setup-chatlock-conf', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
              <i class="far fa-eye text-xs"></i>
            </button>
          </div>
          <div class="relative px-4 py-3 flex items-center">
            <input id="setup-chatlock-recovery" type="email" autocomplete="email" placeholder="Recovery Email (optional, real email only)" class="w-full py-2 bg-transparent outline-none text-sm font-semibold text-[var(--sy-text)] placeholder:text-[var(--sy-text-muted)]">
          </div>
        </section>
        <p id="setup-chatlock-error" class="hidden px-4 pt-2 text-[11.5px] font-semibold text-rose-500"></p>

        <div class="px-4 mt-5 space-y-2.5">
          <button id="btn-save-chatlock" type="button" onclick="submitNewChatLockPassword()" class="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold active:scale-[0.98] transition">Save Passcode</button>
          <button type="button" onclick="cancelChatLockForm()" class="w-full py-3 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] text-xs font-bold text-[var(--sy-text-secondary)] hover:bg-[var(--sy-surface-muted)] transition">Cancel</button>
        </div>
      </div>
    </div>
  </div>

  <!-- CHAT LOCK VERIFICATION SCREEN -->
  <div id="modal-chat-lock-verify" class="fixed inset-0 z-[140] bg-[var(--sy-bg)] text-[var(--sy-text)] flex flex-col items-center justify-center p-6 hidden">
    <div class="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center text-2xl shadow-lg mb-4">
      <i class="fas fa-lock text-white"></i>
    </div>
    <h3 class="text-lg font-black tracking-tight name-font">Chats Locked</h3>
    <p class="text-xs text-[var(--sy-text-secondary)] mt-1 mb-5 font-semibold text-center">Enter your Chat Lock password to unlock</p>
    <div class="relative w-full max-w-xs mb-3">
      <input id="chat-lock-pass-input" type="password" autocomplete="current-password" placeholder="Enter Chat Lock password" class="w-full p-3.5 pr-11 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-sm font-semibold">
      <button type="button" data-toggle-pass="chat-lock-pass-input" onclick="togglePasswordVisibility('chat-lock-pass-input', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
        <i class="far fa-eye text-xs"></i>
      </button>
    </div>
    <p id="chat-lock-verify-error" class="hidden text-[11px] font-semibold text-rose-500 mb-3 text-center"></p>
    <div class="flex gap-2 w-full max-w-xs font-bold">
      <button type="button" onclick="submitChatUnlockVerify()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3.5 rounded-xl text-xs">Unlock</button>
      <button type="button" onclick="cancelChatUnlockVerify()" class="flex-1 bg-[var(--sy-surface)] border border-[var(--sy-border)] py-3.5 rounded-xl text-xs">Cancel</button>
    </div>
    <button type="button" onclick="openResetPasscodeSheet('chatlock')" class="mt-4 text-xs font-bold text-blue-500 hover:underline">Forgot Chat Lock Passcode?</button>
  </div>

  <!-- PRIVACY CHANGE PASSWORD SHEET -->
  <div id="sheet-privacy-security" data-bottom-sheet class="fixed inset-0 z-[135] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="font-black text-sm uppercase tracking-wider text-center">Change Account Password</h3>
      <div class="space-y-2.5 text-xs font-semibold">
        <div class="relative">
          <input id="ps-current-pass" type="password" placeholder="Current Password" class="w-full p-3 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none">
          <button type="button" data-toggle-pass="ps-current-pass" onclick="togglePasswordVisibility('ps-current-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
            <i class="far fa-eye text-xs"></i>
          </button>
        </div>
        <div class="relative">
          <input id="ps-new-pass" type="password" placeholder="New Password" class="w-full p-3 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none">
          <button type="button" data-toggle-pass="ps-new-pass" onclick="togglePasswordVisibility('ps-new-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
            <i class="far fa-eye text-xs"></i>
          </button>
        </div>
        <div class="relative">
          <input id="ps-conf-pass" type="password" placeholder="Confirm New Password" class="w-full p-3 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none">
          <button type="button" data-toggle-pass="ps-conf-pass" onclick="togglePasswordVisibility('ps-conf-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
            <i class="far fa-eye text-xs"></i>
          </button>
        </div>
        <p id="ps-pass-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
      </div>
      <div class="flex gap-2 font-bold">
        <button type="button" onclick="updatePasswordAction()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl text-xs">Update</button>
        <button type="button" onclick="closeBottomSheet('sheet-privacy-security')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
      </div>
    </div>
  </div>

  <!-- 2FA PASSWORD FULL SUB-PAGE (Multi-Step Account Password Gate + Recovery + Passcode Disable) -->
  <div id="screen-settings-2fa" class="fixed inset-0 z-[160] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 border-b border-[var(--sy-border)] flex items-center justify-between">
      <div class="flex items-center gap-3">
        <button type="button" onclick="closeSettingsSubPage('screen-settings-2fa')" aria-label="Back" class="w-9 h-9 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text)] hover:opacity-85 transition"><i class="fas fa-arrow-left text-sm"></i></button>
        <h1 class="text-base font-black name-font">Two-Factor Auth (2FA)</h1>
      </div>
      <span id="twofa-header-pill" class="px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] text-[11px] font-bold">Off</span>
    </header>
    <div class="flex-1 overflow-y-auto pb-12 w-full">
      <!-- Step 1: Account Password Gate View (Always shown first before Set Up or Manage) -->
      <div id="twofa-gate-view" class="hidden w-full">
        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] px-4 py-6 flex flex-col items-center text-center">
          <div class="w-16 h-16 rounded-2xl bg-blue-500/12 text-blue-500 flex items-center justify-center text-2xl mb-4">
            <i class="fas fa-user-shield"></i>
          </div>
          <h2 class="text-base font-black name-font text-[var(--sy-text)]">Verify Account Password</h2>
          <p class="text-xs text-[var(--sy-text-secondary)] leading-relaxed max-w-xs mt-1.5">
            Enter your Syphra account password first to set up, update, or manage Two-Factor Authentication.
          </p>
        </section>

        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
          <div class="relative px-4 py-3 flex items-center">
            <input id="setup-2fa-current-pass" type="password" autocomplete="current-password" placeholder="Current Account Password" class="w-full py-2 pr-10 bg-transparent outline-none text-sm font-semibold text-[var(--sy-text)] placeholder:text-[var(--sy-text-muted)]">
            <button type="button" data-toggle-pass="setup-2fa-current-pass" onclick="togglePasswordVisibility('setup-2fa-current-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
              <i class="far fa-eye text-xs"></i>
            </button>
          </div>
        </section>
        <p id="twofa-gate-error" class="hidden px-4 pt-2 text-[11.5px] font-semibold text-rose-500"></p>

        <div class="px-4 mt-5 space-y-2.5">
          <button id="btn-twofa-gate-verify" type="button" onclick="verify2FAAccountGate()" class="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold active:scale-[0.98] transition">Continue</button>
          <button type="button" onclick="openForgotPasswordSheet()" class="w-full py-2.5 text-xs font-bold text-blue-500 hover:underline transition">Forgot Account Password?</button>
        </div>
      </div>

      <!-- OFF State View (shown after Account Password verified) -->
      <div id="twofa-off-view" class="px-6 py-12 flex flex-col items-center text-center">
        <div class="w-20 h-20 rounded-3xl bg-blue-500/12 text-blue-500 flex items-center justify-center text-3xl mb-5">
          <i class="fas fa-shield-alt"></i>
        </div>
        <h2 class="text-lg font-black name-font text-[var(--sy-text)]">Extra Login Security</h2>
        <p class="text-xs text-[var(--sy-text-secondary)] leading-relaxed max-w-xs mt-2">
          Add an extra passcode required after sign-in. Stored securely as a cryptographic hash so even if your password leaks, your account stays protected.
        </p>
        <button type="button" onclick="show2FAForm('setup')" class="mt-7 w-full max-w-xs py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold active:scale-[0.98] transition shadow-sm">
          Set Up 2FA
        </button>
      </div>

      <!-- ON State View (shown after Account Password verified) -->
      <div id="twofa-on-view" class="hidden w-full">
        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] px-4 py-5 flex items-center gap-3.5">
          <span class="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0 text-lg"><i class="fas fa-shield-alt"></i></span>
          <div class="min-w-0">
            <p class="text-sm font-black text-[var(--sy-text)]">2FA Protection is Active</p>
            <p class="text-xs text-[var(--sy-text-secondary)] leading-relaxed mt-0.5">Your account requires your 2FA passcode after signing in.</p>
          </div>
        </section>

        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
          <button type="button" onclick="show2FAForm('change')" class="w-full min-h-[54px] px-4 py-3.5 text-left flex items-center justify-between hover:bg-[var(--sy-surface-muted)] transition">
            <div class="flex items-center gap-3">
              <span class="w-8 h-8 rounded-xl bg-blue-500/12 text-blue-500 flex items-center justify-center"><i class="fas fa-key text-xs"></i></span>
              <span class="text-sm font-bold">Change 2FA Passcode</span>
            </div>
            <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
          </button>
          <div class="w-full min-h-[54px] px-4 py-3.5 flex items-center justify-between gap-2 hover:bg-[var(--sy-surface-muted)] transition">
            <button type="button" onclick="openRecoveryEmailSheet('2fa')" class="flex items-center gap-3 min-w-0 flex-1 text-left">
              <span class="w-8 h-8 rounded-xl bg-sky-500/12 text-sky-500 flex items-center justify-center shrink-0"><i class="fas fa-envelope text-xs"></i></span>
              <div class="min-w-0">
                <p class="text-sm font-bold">Recovery Email</p>
                <p id="twofa-recovery-label" class="text-[11px] text-[var(--sy-text-muted)] truncate">Not set</p>
              </div>
            </button>
            <div class="flex items-center gap-2 shrink-0">
              <button id="btn-twofa-verify-recovery" type="button" onclick="verifyRecoveryEmail('2fa')" class="hidden px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-500 hover:bg-amber-400/30 border border-amber-400/40 text-[10px] font-black uppercase tracking-wide transition active:scale-95">Verify</button>
              <span id="twofa-recovery-verified-badge" class="hidden px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-extrabold"><i class="fas fa-check-circle mr-1"></i>Verified</span>
              <button type="button" onclick="openRecoveryEmailSheet('2fa')" aria-label="Edit recovery email" class="text-[var(--sy-text-muted)] p-1"><i class="fas fa-chevron-right text-xs"></i></button>
            </div>
          </div>
        </section>

        <section id="setup-2fa-disable-container" class="mt-4 bg-[var(--sy-surface)] border-y border-[var(--sy-border)]">
          <button type="button" onclick="openDisable2FASheet()" class="w-full min-h-[54px] px-4 py-3.5 text-left text-sm font-bold text-red-500 hover:bg-red-500/10 flex items-center justify-between transition">
            <span>Disable 2FA</span>
            <i class="fas fa-power-off text-xs"></i>
          </button>
        </section>
      </div>

      <!-- Setup / Change Form View (Step 2) -->
      <div id="twofa-form-view" class="hidden w-full">
        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] px-4 py-4 flex items-center gap-3.5">
          <span class="w-10 h-10 rounded-full bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0"><i class="fas fa-shield-alt text-base"></i></span>
          <div class="min-w-0">
            <p id="twofa-form-title" class="text-sm font-bold text-[var(--sy-text)]">Set Up 2FA Passcode</p>
            <p class="text-xs text-[var(--sy-text-secondary)] leading-relaxed">Choose a passcode of 6+ characters. You can add and verify a separate 2FA recovery email after activation.</p>
          </div>
        </section>

        <section class="mt-3 bg-[var(--sy-surface)] border-y border-[var(--sy-border)] divide-y divide-[var(--sy-border)]">
          <div class="relative px-4 py-3 flex items-center">
            <input id="setup-2fa-new-pass" type="password" autocomplete="new-password" placeholder="New 2FA Passcode (6+ chars)" class="w-full py-2 pr-10 bg-transparent outline-none text-sm font-semibold text-[var(--sy-text)] placeholder:text-[var(--sy-text-muted)]">
            <button type="button" data-toggle-pass="setup-2fa-new-pass" onclick="togglePasswordVisibility('setup-2fa-new-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
              <i class="far fa-eye text-xs"></i>
            </button>
          </div>
          <div class="relative px-4 py-3 flex items-center">
            <input id="setup-2fa-conf-pass" type="password" autocomplete="new-password" placeholder="Confirm 2FA Passcode" class="w-full py-2 pr-10 bg-transparent outline-none text-sm font-semibold text-[var(--sy-text)] placeholder:text-[var(--sy-text-muted)]">
            <button type="button" data-toggle-pass="setup-2fa-conf-pass" onclick="togglePasswordVisibility('setup-2fa-conf-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
              <i class="far fa-eye text-xs"></i>
            </button>
          </div>
        </section>
        <p id="setup-2fa-error" class="hidden px-4 pt-2 text-[11.5px] font-semibold text-rose-500"></p>

        <div class="px-4 mt-5 space-y-2.5">
          <button id="btn-save-2fa" type="button" onclick="save2FASettings()" class="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold active:scale-[0.98] transition">Activate 2FA</button>
          <button type="button" onclick="cancel2FAForm()" class="w-full py-3 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] text-xs font-bold text-[var(--sy-text-secondary)] hover:bg-[var(--sy-surface-muted)] transition">Cancel</button>
        </div>
      </div>
    </div>
  </div>

  <!-- 2FA VERIFICATION SCREEN -->
  <div id="modal-2fa-verify" class="fixed inset-0 z-[490] bg-[var(--sy-bg)] text-[var(--sy-text)] flex flex-col items-center justify-center p-6 hidden">
    <div class="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center text-2xl shadow-lg mb-4 animate-pulse">
      <i class="fas fa-shield-alt text-white"></i>
    </div>
    <h3 class="text-lg font-black tracking-tight name-font">Two-Factor Authentication</h3>
    <p class="text-xs text-[var(--sy-text-secondary)] mt-1 mb-6 font-semibold text-center">Enter your 2FA passcode to continue</p>
    <div class="relative w-full max-w-xs mb-3">
      <input id="2fa-verify-input" type="password" placeholder="Enter 2FA passcode" class="w-full text-center p-3.5 pr-11 pl-11 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-sm font-black">
      <button type="button" data-toggle-pass="2fa-verify-input" onclick="togglePasswordVisibility('2fa-verify-input', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
        <i class="far fa-eye text-xs"></i>
      </button>
    </div>
    <p id="2fa-verify-error" class="hidden text-[11px] font-semibold text-rose-500 mb-3 text-center"></p>
    <div class="flex gap-2 w-full max-w-xs font-bold">
      <button type="button" onclick="submit2FAVerification()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3.5 rounded-xl text-xs">Verify</button>
      <button type="button" onclick="logoutFrom2FA()" class="flex-1 bg-[var(--sy-surface)] border border-[var(--sy-border)] py-3.5 rounded-xl text-xs">Logout</button>
    </div>
    <button type="button" onclick="openResetPasscodeSheet('2fa')" class="mt-4 text-xs font-bold text-blue-500 hover:underline">Forgot 2FA Passcode?</button>
  </div>

  <!-- FORGOT ACCOUNT PASSWORD SHEET (3-Step Syphra Custom Email OTP Reset) -->
  <div id="sheet-forgot-password" data-bottom-sheet class="fixed inset-0 z-[520] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>

      <!-- Step 1: Enter email & verify account exists -->
      <div id="forgot-password-step-1" class="space-y-3.5">
        <div class="text-center space-y-1">
          <h3 class="font-black text-base">Reset Account Password</h3>
          <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Enter your verified Syphra email address. We will check your account and send a 6-digit reset code from Syphra.</p>
        </div>
        <input id="forgot-password-email" type="email" autocomplete="email" placeholder="example@gmail.com" class="w-full p-3.5 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-sm font-semibold">
        <p id="forgot-password-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
        <div class="flex gap-2 font-bold">
          <button id="btn-forgot-password-send" type="button" onclick="submitForgotPasswordEmail()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl text-xs">Send Code</button>
          <button type="button" onclick="closeBottomSheet('sheet-forgot-password')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
        </div>
      </div>

      <!-- Step 2: Enter 6-digit OTP only & verify -->
      <div id="forgot-password-step-2" class="hidden space-y-3">
        <div class="text-center space-y-1">
          <h3 class="font-black text-base">Verification Code</h3>
          <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Enter the 6-digit code sent to <strong id="forgot-password-email-label" data-i18n-skip class="text-[var(--sy-text)]"></strong>.</p>
        </div>
        <input id="forgot-password-otp" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6-digit code" class="w-full p-3.5 text-center tracking-[0.35em] font-mono bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-base font-black">
        <p id="forgot-password-step2-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
        <div class="flex gap-2 font-bold">
          <button id="btn-forgot-password-verify-otp" type="button" onclick="submitForgotPasswordVerifyOtp()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl text-xs">Verify &amp; Next</button>
          <button type="button" onclick="backToForgotPasswordStep1()" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Back</button>
        </div>
        <button id="btn-resend-forgot-otp" type="button" onclick="resendForgotPasswordOtp()" class="w-full text-center text-[11px] font-bold text-blue-500 hover:underline py-1">Resend 6-digit code</button>
      </div>

      <!-- Step 3: Set New Password & Confirm Password -->
      <div id="forgot-password-step-3" class="hidden space-y-3">
        <div class="text-center space-y-1">
          <div class="w-10 h-10 mx-auto rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center text-base"><i class="fas fa-check"></i></div>
          <h3 class="font-black text-base">Create New Password</h3>
          <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Code verified. Enter and confirm your new password below.</p>
        </div>
        <div class="relative">
          <input id="forgot-password-new-pass" type="password" autocomplete="new-password" placeholder="New Password" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-sm font-semibold">
          <button type="button" onclick="togglePasswordVisibility('forgot-password-new-pass', this)" aria-label="Show password" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)]"><i class="far fa-eye text-xs"></i></button>
        </div>
        <div class="relative">
          <input id="forgot-password-conf-pass" type="password" autocomplete="new-password" placeholder="Confirm Password" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-sm font-semibold">
          <button type="button" onclick="togglePasswordVisibility('forgot-password-conf-pass', this)" aria-label="Show password" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)]"><i class="far fa-eye text-xs"></i></button>
        </div>
        <p id="forgot-password-step3-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
        <div class="flex gap-2 font-bold">
          <button id="btn-forgot-password-confirm" type="button" onclick="submitForgotPasswordConfirmOtp()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl text-xs">Reset Password</button>
          <button type="button" onclick="backToForgotPasswordStep1()" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
        </div>
      </div>
    </div>
  </div>

  <!-- VERIFY EMAIL OTP SHEET (Unified animated 6-digit code for recovery & verification) -->
  <div id="sheet-verify-email-otp" data-bottom-sheet class="fixed inset-0 z-[540] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>

      <!-- Animated sending state -->
      <div id="verify-email-sending-state" class="py-4 text-center space-y-3">
        <div class="sy-otp-loader-wrap mx-auto">
          <span class="sy-otp-loader-ring"></span>
          <span class="sy-otp-loader-ring-inner"></span>
          <span class="sy-otp-loader-core">
            <i class="fas fa-envelope text-lg text-white"></i>
          </span>
        </div>
        <div class="space-y-1 px-2">
          <h3 id="verify-email-sending-title" class="font-black text-[15px] tracking-tight">Sending verification code</h3>
          <p id="verify-email-sending-target" class="text-[11px] leading-relaxed text-[var(--sy-text-secondary)]">Preparing a 6-digit code for your email.</p>
        </div>
        <div class="sy-otp-progress-track mx-auto">
          <span class="sy-otp-progress-bar"></span>
        </div>
        <p class="text-[10.5px] font-semibold text-[var(--sy-text-muted)]">This usually takes 2–5 seconds...</p>
      </div>

      <!-- Error / Limit reached state -->
      <div id="verify-email-send-failed" class="hidden py-3 text-center space-y-3">
        <div class="w-11 h-11 mx-auto rounded-2xl bg-rose-500/12 text-rose-500 flex items-center justify-center text-lg">
          <i class="fas fa-clock"></i>
        </div>
        <div class="space-y-1 px-2">
          <h3 id="verify-email-send-failed-title" class="font-black text-[15px]">Could not send code</h3>
          <p id="verify-email-send-failed-msg" class="text-[11px] leading-relaxed text-rose-500 font-semibold">Unable to send verification code.</p>
        </div>
        <div class="flex gap-2 font-bold text-xs pt-1">
          <button id="btn-verify-email-retry" type="button" onclick="resendVerifyEmailOtp()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl disabled:opacity-50">Retry</button>
          <button type="button" onclick="closeBottomSheet('sheet-verify-email-otp')" class="flex-1 bg-[var(--sy-surface-muted)] py-2.5 rounded-xl">Close</button>
        </div>
      </div>

      <!-- Ready OTP input view -->
      <div id="verify-email-otp-area" class="hidden space-y-3 sy-otp-fade-in">
        <div class="text-center space-y-1">
          <div class="w-11 h-11 mx-auto rounded-2xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center text-lg"><i class="fas fa-envelope-circle-check"></i></div>
          <h3 id="verify-email-otp-title" class="font-black text-[15px]">Verify Email</h3>
          <p id="verify-email-otp-status" class="text-[11px] leading-relaxed text-[var(--sy-text-secondary)]">We sent a 6-digit code to <strong id="verify-email-otp-target" data-i18n-skip class="text-[var(--sy-text)]"></strong>.</p>
        </div>
        <input id="verify-email-otp-code" type="hidden" value="">
        <div id="verify-email-otp-boxes" class="flex items-center justify-center gap-1.5 py-1" aria-label="6-digit verification code">
          <input type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" data-verify-otp-idx="0" class="sy-otp-digit-box" aria-label="Digit 1">
          <input type="text" inputmode="numeric" maxlength="6" data-verify-otp-idx="1" class="sy-otp-digit-box" aria-label="Digit 2">
          <input type="text" inputmode="numeric" maxlength="6" data-verify-otp-idx="2" class="sy-otp-digit-box" aria-label="Digit 3">
          <input type="text" inputmode="numeric" maxlength="6" data-verify-otp-idx="3" class="sy-otp-digit-box" aria-label="Digit 4">
          <input type="text" inputmode="numeric" maxlength="6" data-verify-otp-idx="4" class="sy-otp-digit-box" aria-label="Digit 5">
          <input type="text" inputmode="numeric" maxlength="6" data-verify-otp-idx="5" class="sy-otp-digit-box" aria-label="Digit 6">
        </div>
        <div class="flex items-center justify-center">
          <button type="button" onclick="pasteVerifyEmailOtp()" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--sy-surface-muted)] hover:opacity-85 text-[11px] font-bold text-[var(--sy-text-secondary)] transition">
            <i class="fas fa-paste text-[10px]"></i> Paste code
          </button>
        </div>
        <p class="text-[10.5px] text-center text-[var(--sy-text-muted)]">Didn't get it? Wait a moment or check Spam/Junk.</p>
        <p id="verify-email-otp-error" class="hidden text-[11px] font-semibold text-rose-500 text-center"></p>
        <div class="flex gap-2 font-bold">
          <button id="btn-verify-email-otp-confirm" type="button" onclick="submitVerifyEmailOtp()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-xs">Confirm</button>
          <button type="button" onclick="closeBottomSheet('sheet-verify-email-otp')" class="flex-1 bg-[var(--sy-surface-muted)] py-2.5 rounded-xl text-xs">Cancel</button>
        </div>
        <button id="btn-resend-verify-otp" type="button" onclick="resendVerifyEmailOtp()" class="w-full text-center text-[11px] font-bold text-blue-500 hover:underline py-1">Resend 6-digit code</button>
      </div>

      <!-- Animated Success State -->
      <div id="verify-email-success-state" class="hidden py-4 text-center space-y-3 sy-otp-fade-in">
        <div class="sy-otp-success-badge mx-auto">
          <i class="fas fa-check text-2xl"></i>
        </div>
        <div class="space-y-1 px-2">
          <h3 class="font-black text-[16px]">Email Verified</h3>
          <p id="verify-email-success-email" data-i18n-skip class="text-[12px] font-bold text-[var(--sy-text)] break-all"></p>
          <p id="verify-email-success-sub" class="text-[11px] leading-relaxed text-[var(--sy-text-secondary)]">Your email has been verified successfully.</p>
        </div>
        <button type="button" onclick="closeBottomSheet('sheet-verify-email-otp')" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-bold text-xs transition">Done</button>
      </div>
    </div>
  </div>

  <!-- DELETE ACCOUNT PASSWORD + EMAIL OTP CONFIRMATION SHEET -->
  <div id="sheet-delete-account-confirm" data-bottom-sheet class="fixed inset-0 z-[545] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>

      <!-- Step 1: Confirm Account Password -->
      <div id="delete-account-step-1" class="space-y-3.5">
        <div class="text-center space-y-1">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-rose-500/12 text-rose-500 flex items-center justify-center text-xl"><i class="fas fa-user-times"></i></div>
          <h3 class="font-black text-base text-rose-500">Delete Account</h3>
          <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Enter your account password to permanently delete your Syphra account and all associated data. This cannot be undone.</p>
        </div>
        <div class="relative">
          <input id="delete-account-pass-input" type="password" autocomplete="current-password" placeholder="Confirm Account Password" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-rose-500 text-sm font-semibold">
          <button type="button" data-toggle-pass="delete-account-pass-input" onclick="togglePasswordVisibility('delete-account-pass-input', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
            <i class="far fa-eye text-xs"></i>
          </button>
        </div>
        <p id="delete-account-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
        <div class="flex gap-2 font-bold">
          <button id="btn-confirm-delete-account" type="button" onclick="confirmDeleteMyAccountWithPassword()" class="flex-1 bg-rose-600 hover:bg-rose-700 text-white py-3 rounded-xl text-xs">Continue</button>
          <button type="button" onclick="closeBottomSheet('sheet-delete-account-confirm')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
        </div>
      </div>

      <!-- Step 2: 6-digit Email OTP Verification (for accounts with verified email) -->
      <div id="delete-account-step-2" class="hidden space-y-3.5">
        <div class="text-center space-y-1">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-rose-500/12 text-rose-500 flex items-center justify-center text-xl"><i class="fas fa-shield-alt"></i></div>
          <h3 class="font-black text-base text-rose-500">Confirm Deletion Code</h3>
          <p id="delete-account-otp-status" class="text-[11.5px] text-[var(--sy-text-secondary)]">Enter the 6-digit code sent to your verified email to permanently delete your account.</p>
        </div>
        <input id="delete-account-otp-input" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" class="w-full p-3.5 text-center tracking-[0.4em] font-mono bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-rose-500 text-lg font-black">
        <p id="delete-account-otp-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
        <div class="flex gap-2 font-bold">
          <button id="btn-confirm-delete-account-otp" type="button" onclick="confirmDeleteMyAccountWithOtp()" class="flex-1 bg-rose-600 hover:bg-rose-700 text-white py-3 rounded-xl text-xs">Delete Permanently</button>
          <button type="button" onclick="backToDeleteAccountStep1()" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Back</button>
        </div>
        <button id="btn-resend-delete-otp" type="button" onclick="resendDeleteAccountOtp()" class="w-full text-center text-[11px] font-bold text-rose-500 hover:underline py-1">Resend 6-digit code</button>
      </div>
    </div>
  </div>

  <!-- DISABLE CHAT LOCK CONFIRM SHEET (Requires Current Chat Lock Passcode) -->
  <div id="sheet-disable-chatlock" data-bottom-sheet class="fixed inset-0 z-[520] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="text-center space-y-1">
        <h3 class="font-black text-base text-red-500">Turn Off Chat Lock</h3>
        <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Enter your current Chat Lock passcode to confirm disabling Chat Lock.</p>
      </div>
      <div class="relative">
        <input id="disable-chatlock-pass-input" type="password" autocomplete="current-password" placeholder="Current Chat Lock passcode" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-red-500 text-sm font-semibold">
        <button type="button" data-toggle-pass="disable-chatlock-pass-input" onclick="togglePasswordVisibility('disable-chatlock-pass-input', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
          <i class="far fa-eye text-xs"></i>
        </button>
      </div>
      <p id="disable-chatlock-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
      <div class="flex gap-2 font-bold">
        <button id="btn-confirm-disable-chatlock" type="button" onclick="confirmDisableChatLockWithPasscode()" class="flex-1 bg-red-600 hover:bg-red-700 text-white py-3 rounded-xl text-xs">Disable Lock</button>
        <button type="button" onclick="closeBottomSheet('sheet-disable-chatlock')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
      </div>
    </div>
  </div>

  <!-- DISABLE 2FA CONFIRM SHEET (Requires Current 2FA Passcode) -->
  <div id="sheet-disable-2fa" data-bottom-sheet class="fixed inset-0 z-[520] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="text-center space-y-1">
        <h3 class="font-black text-base text-red-500">Disable Two-Factor Auth</h3>
        <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Enter your current 2FA passcode to turn off 2FA protection.</p>
      </div>
      <div class="relative">
        <input id="disable-2fa-pass-input" type="password" autocomplete="current-password" placeholder="Current 2FA passcode" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-red-500 text-sm font-semibold">
        <button type="button" data-toggle-pass="disable-2fa-pass-input" onclick="togglePasswordVisibility('disable-2fa-pass-input', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
          <i class="far fa-eye text-xs"></i>
        </button>
      </div>
      <p id="disable-2fa-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
      <div class="flex gap-2 font-bold">
        <button id="btn-confirm-disable-2fa" type="button" onclick="confirmDisable2FAWithPasscode()" class="flex-1 bg-red-600 hover:bg-red-700 text-white py-3 rounded-xl text-xs">Disable 2FA</button>
        <button type="button" onclick="closeBottomSheet('sheet-disable-2fa')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
      </div>
    </div>
  </div>

  <!-- RECOVERY EMAIL SHEET (Shared for Chat Lock & 2FA) -->
  <div id="sheet-recovery-email" data-bottom-sheet class="fixed inset-0 z-[520] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="text-center space-y-1">
        <h3 id="recovery-email-sheet-title" class="font-black text-base">Recovery Email</h3>
        <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Add a real, valid email address to protect and recover access if you forget your passcode.</p>
      </div>
      <input id="recovery-email-input" type="email" autocomplete="email" placeholder="yourname@gmail.com" class="w-full p-3.5 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-sm font-semibold">
      <p id="recovery-email-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
      <div class="flex gap-2 font-bold">
        <button id="btn-save-recovery-email" type="button" onclick="saveRecoveryEmailAction()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl text-xs">Save Email</button>
        <button type="button" onclick="closeBottomSheet('sheet-recovery-email')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
      </div>
    </div>
  </div>

  <!-- RESET FORGOTTEN CHAT LOCK / 2FA PASSCODE SHEET -->
  <div id="sheet-reset-passcode" data-bottom-sheet class="fixed inset-0 z-[530] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="text-center space-y-1">
        <h3 id="reset-passcode-title" class="font-black text-base">Reset Passcode</h3>
        <p id="reset-passcode-desc" class="text-[11.5px] text-[var(--sy-text-secondary)]">Verify your Syphra account password to reset this lock, or send an account password reset link to your email.</p>
      </div>
      <div class="relative">
        <input id="reset-passcode-account-pass" type="password" autocomplete="current-password" placeholder="Syphra Account Password" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-sm font-semibold">
        <button type="button" data-toggle-pass="reset-passcode-account-pass" onclick="togglePasswordVisibility('reset-passcode-account-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
          <i class="far fa-eye text-xs"></i>
        </button>
      </div>
      <p id="reset-passcode-error" class="hidden text-[11px] font-semibold text-rose-500 pl-1"></p>
      <div class="flex gap-2 font-bold">
        <button id="btn-confirm-reset-passcode" type="button" onclick="confirmResetPasscodeWithAccountPassword()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl text-xs">Reset Lock</button>
        <button type="button" onclick="closeBottomSheet('sheet-reset-passcode')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
      </div>
      <button type="button" onclick="sendResetEmailFromPasscodeSheet()" class="w-full py-2 text-[11.5px] font-bold text-blue-500 hover:underline">Forgot Account Password too? Send Reset Email</button>
    </div>
  </div>

  <!-- WARNING & GUIDELINES SHEETS -->
  <div id="sheet-warning-details" data-bottom-sheet class="fixed inset-0 z-[260] bg-black/80 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-amber-500/40 p-6 pb-safe space-y-4 text-center">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="w-14 h-14 bg-amber-500/10 text-amber-500 rounded-full flex items-center justify-center text-3xl mx-auto"><i class="fas fa-exclamation-triangle"></i></div>
      <h3 id="warning-details-title" class="font-black text-lg text-amber-500">Safety Guidelines Warning</h3>
      <div id="warning-details-desc" class="text-xs text-[var(--sy-text-secondary)] space-y-2 text-left"></div>
      <p class="bg-[var(--sy-bg)] p-3 rounded-xl border border-[var(--sy-border)] text-xs">
        <strong>Issued:</strong> <span id="warning-details-issue-date" class="font-bold">...</span><br>
        <strong>Auto-Restore:</strong> <span id="warning-details-expiry-date" class="font-bold">...</span>
      </p>
      <button type="button" onclick="closeBottomSheet('sheet-warning-details')" class="w-full bg-amber-500 text-black font-extrabold py-3 rounded-xl text-xs">Acknowledge</button>
    </div>
  </div>

  <div id="sheet-community-guidelines" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[85vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-base font-black uppercase text-center border-b border-[var(--sy-border)] pb-2"><i class="fas fa-book-open mr-1.5 text-blue-500"></i> Syphra Community Guidelines</h3>
      <div class="text-xs text-[var(--sy-text-secondary)] space-y-3 overflow-y-auto flex-1">
        <p class="font-bold text-red-500 border border-red-500/20 bg-red-500/10 p-3 rounded-xl">Syphra enforces a safe communication environment. Harassment, spam, or abuse triggers strikes or permanent bans.</p>
        <div class="bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-2xl p-3 space-y-1.5">
          <p>• <strong>Strike 1:</strong> Profile Warning active for 30 days.</p>
          <p>• <strong>Strike 2:</strong> Escalates to High Risk status.</p>
          <p>• <strong>Strike 3:</strong> Account is permanently disabled.</p>
        </div>
      </div>
      <button type="button" onclick="closeBottomSheet('sheet-community-guidelines')" class="w-full bg-blue-600 text-white font-bold py-3 rounded-xl text-xs">I Understand</button>
    </div>
  </div>

  <!-- GROUP SHEETS -->
  <div id="sheet-create-group" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-base font-black flex items-center gap-2"><i class="fas fa-users text-blue-500"></i> Create New Group</h3>
      <input id="create-group-name-input" type="text" placeholder="Group Name" class="w-full p-3.5 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none text-sm font-semibold focus:border-blue-500">
      <div class="flex gap-2 font-bold">
        <button id="btn-create-group-confirm" type="button" onclick="submitCreateGroup()" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl text-xs">Create</button>
        <button type="button" onclick="closeBottomSheet('sheet-create-group')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
      </div>
    </div>
  </div>

  <div id="sheet-group-member-list" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[80vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 id="group-member-list-title" class="font-black text-sm uppercase text-center">...</h3>
      <div id="group-member-list-content" class="space-y-2.5 overflow-y-auto flex-1 min-h-[150px]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-group-member-list')" class="w-full bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs font-bold">Close</button>
    </div>
  </div>

  <div id="sheet-group-edit-info" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="font-black text-sm uppercase text-center">Edit Group Info</h3>
      <input id="edit-group-name-input-field" type="text" placeholder="Group Name" class="w-full p-3 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none text-xs font-semibold">
      <textarea id="edit-group-description-input" rows="3" placeholder="Group Description" class="w-full p-3 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none resize-none text-xs font-semibold"></textarea>
      <div class="flex gap-2 font-bold">
        <button id="btn-edit-group-save" type="button" onclick="saveEditedGroupInfo()" class="flex-1 bg-blue-600 text-white py-3 rounded-xl text-xs">Save</button>
        <button type="button" onclick="closeBottomSheet('sheet-group-edit-info')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
      </div>
    </div>
  </div>

  <div id="sheet-group-bluetick" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="font-black text-sm uppercase text-center"><i class="fas fa-certificate text-blue-500 mr-1"></i> Group Verification</h3>
      <textarea id="group-blue-tick-details-input" rows="4" placeholder="Official community or organization details..." class="w-full p-3 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none resize-none text-xs font-semibold"></textarea>
      <div class="flex gap-2 font-bold text-xs">
        <button type="button" onclick="submitGroupBlueTickRequest()" class="flex-1 bg-blue-600 text-white py-3 rounded-xl">Submit</button>
        <button type="button" onclick="closeBottomSheet('sheet-group-bluetick')" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl">Cancel</button>
      </div>
    </div>
  </div>

  <div id="sheet-admin-add-member" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[80vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-sm font-black uppercase text-center">Add Member</h3>
      <form action="javascript:void(0)" onsubmit="performGroupUserSearch(); return false;" class="relative shrink-0">
        <input id="group-search-user-input" type="search" enterkeyhint="search" inputmode="search" oninput="performGroupUserSearch()" placeholder="Search your chat contacts" class="w-full p-3 pr-20 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none text-xs font-semibold">
        <button id="btn-group-search-go" type="submit" class="absolute right-2 top-1/2 -translate-y-1/2 bg-blue-600 text-white rounded-lg px-3 py-1.5 text-[10px] font-bold">Search</button>
      </form>
      <div id="group-search-results" class="overflow-y-auto flex-1 space-y-2 max-h-[40vh]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-admin-add-member')" class="w-full bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs font-bold">Close</button>
    </div>
  </div>

  <div id="sheet-admin-remove-member" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[80vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-sm font-black uppercase text-center">Remove Members</h3>
      <div id="group-remove-members-list" class="overflow-y-auto flex-1 space-y-2.5 max-h-[50vh]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-admin-remove-member')" class="w-full bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs font-bold">Close</button>
    </div>
  </div>

  <div id="sheet-admin-add-admin" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[80vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-sm font-black uppercase text-center">Manage Admins (Owner Only)</h3>
      <div id="group-promote-members-list" class="overflow-y-auto flex-1 space-y-2.5 max-h-[50vh]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-admin-add-admin')" class="w-full bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs font-bold">Close</button>
    </div>
  </div>

  <div id="sheet-admin-restrict-member" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[80vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-sm font-black uppercase text-center">Restrict Member</h3>
      <div id="group-restrict-members-list" class="overflow-y-auto flex-1 space-y-2.5 max-h-[50vh]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-admin-restrict-member')" class="w-full bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs font-bold">Close</button>
    </div>
  </div>

  <div id="sheet-admin-restrict-choices" data-bottom-sheet class="fixed inset-0 z-[130] bg-black/80 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-xs bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 text-center">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-xs font-black uppercase">Select Duration</h3>
      <p id="restrict-choices-username" class="text-[11px] text-[var(--sy-text-secondary)] font-bold">Restrict member from sending messages</p>
      <div class="space-y-2">
        <button type="button" onclick="applyMemberRestriction(1)" class="w-full bg-[var(--sy-bg)] border border-[var(--sy-border)] py-2.5 rounded-xl text-xs font-bold">1 Minute</button>
        <button type="button" onclick="applyMemberRestriction(60)" class="w-full bg-[var(--sy-bg)] border border-[var(--sy-border)] py-2.5 rounded-xl text-xs font-bold">1 Hour</button>
        <button type="button" onclick="applyMemberRestriction(1440)" class="w-full bg-[var(--sy-bg)] border border-[var(--sy-border)] py-2.5 rounded-xl text-xs font-bold">24 Hours</button>
        <button type="button" onclick="applyMemberRestriction(-1)" class="w-full bg-red-600/15 border border-red-500/30 text-red-500 py-2.5 rounded-xl text-xs font-bold">Always / Indefinitely</button>
      </div>
      <button type="button" onclick="closeBottomSheet('sheet-admin-restrict-choices')" class="w-full bg-[var(--sy-surface-muted)] py-2.5 rounded-xl text-xs font-bold">Cancel</button>
    </div>
  </div>

  <div id="sheet-admin-unrestrict-member" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[80vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-sm font-black uppercase text-center">Restrictions List</h3>
      <div id="group-unrestrict-members-list" class="overflow-y-auto flex-1 space-y-2.5 max-h-[50vh]"></div>
      <button type="button" onclick="closeBottomSheet('sheet-admin-unrestrict-member')" class="w-full bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs font-bold">Close</button>
    </div>
  </div>

  <div id="sheet-admin-secure-group" data-bottom-sheet class="fixed inset-0 z-[120] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4 text-center">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <h3 class="text-sm font-black uppercase flex items-center justify-center gap-1.5"><i class="fas fa-shield-alt text-teal-500"></i> Secure Group</h3>
      <p class="text-xs text-[var(--sy-text-secondary)] leading-relaxed text-left">
        Enabling Secure Mode restricts regular members from sending messages. Only admins and the group owner can post.
      </p>
      <div class="bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-2xl p-4 flex items-center justify-between font-bold">
        <div class="text-left">
          <p class="text-xs">Admins-Only Messaging</p>
          <p class="text-[10px] text-[var(--sy-text-muted)]">Restrict regular members</p>
        </div>
        <label class="relative inline-flex items-center cursor-pointer">
          <input type="checkbox" id="secure-group-toggle" class="sr-only peer" onchange="toggleGroupSecureOnServer()">
          <div class="w-9 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-teal-600"></div>
        </label>
      </div>
      <button type="button" onclick="closeBottomSheet('sheet-admin-secure-group')" class="w-full bg-[var(--sy-surface-muted)] font-bold py-3 rounded-xl text-xs">Close</button>
    </div>
  </div>

  <!-- COUNTRY DIAL CODE PICKER BOTTOM SHEET -->
  <div id="sheet-country-picker" data-bottom-sheet class="fixed inset-0 z-[230] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[82vh] flex flex-col space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between shrink-0">
        <h3 class="text-sm font-black uppercase tracking-wider">Select Country</h3>
        <button type="button" onclick="closeBottomSheet('sheet-country-picker')" aria-label="Close country picker" class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <form action="javascript:void(0)" onsubmit="filterCountryPicker(); return false;" class="relative shrink-0">
        <input id="country-picker-search" type="search" enterkeyhint="search" inputmode="search" placeholder="Search country or code (e.g. +880, India)..." oninput="filterCountryPicker()" class="w-full p-3 pl-9 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl text-xs font-semibold outline-none focus:border-blue-500">
        <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-[var(--sy-text-muted)] text-xs"></i>
      </form>
      <div id="country-picker-list" class="flex-1 overflow-y-auto divide-y divide-[var(--sy-border)] min-h-[220px] pr-1"></div>
    </div>
  </div>

  <!-- TIKTOK-STYLE COVER PHOTO CROP MODAL -->
  <div id="modal-cover-crop" class="fixed inset-0 z-[250] bg-black text-white flex flex-col justify-between hidden select-none">
    <div class="pt-safe px-5 pt-4 pb-2 text-center shrink-0">
      <h3 class="text-base font-black tracking-tight name-font">Crop</h3>
      <p class="text-[11px] text-zinc-400 font-medium mt-0.5">Drag and zoom to position your cover banner</p>
    </div>

    <div class="flex-1 flex items-center justify-center px-4 overflow-hidden">
      <div id="cover-crop-stage" class="relative w-full max-w-md aspect-square overflow-hidden flex items-center justify-center bg-zinc-950 rounded-xl touch-none cursor-grab">
        <img id="cover-crop-img" src="" alt="Cover crop preview" class="absolute pointer-events-none select-none max-w-none will-change-transform">
        <div id="cover-crop-frame" class="pointer-events-none relative w-full aspect-[10/3] border-y border-white/85 sy-cover-crop-mask z-10"></div>
      </div>
    </div>

    <div class="pb-safe px-5 pb-6 pt-3 space-y-4 max-w-md w-full mx-auto shrink-0">
      <div class="flex items-center gap-3 px-2">
        <i class="fas fa-search-minus text-xs text-zinc-400"></i>
        <input id="cover-crop-zoom" type="range" min="1" max="3" step="0.02" value="1" oninput="onCoverCropZoomChange(this.value)" class="flex-1 accent-blue-500 h-1.5 bg-zinc-800 rounded-full cursor-pointer">
        <i class="fas fa-search-plus text-xs text-zinc-400"></i>
      </div>
      <div class="flex items-center gap-3 font-bold text-xs">
        <button id="btn-cover-crop-cancel" type="button" onclick="closeCoverCropModal()" class="flex-1 py-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-white transition active:scale-95">Cancel</button>
        <button id="btn-cover-crop-save" type="button" onclick="saveCroppedCoverPhoto()" class="flex-1 py-3.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white transition active:scale-95 shadow-lg shadow-blue-600/25">Save</button>
      </div>
    </div>
  </div>

  <!-- TIKTOK-STYLE CIRCULAR AVATAR CROP MODAL (Profile Pic & Group Pic) -->
  <div id="modal-avatar-crop" class="fixed inset-0 z-[255] bg-[var(--sy-bg)] text-[var(--sy-text)] flex flex-col justify-between hidden select-none">
    <div class="pt-safe px-5 pt-4 pb-2 text-center shrink-0">
      <h3 id="avatar-crop-title" class="text-base font-black tracking-tight name-font">Crop</h3>
      <p id="avatar-crop-subtitle" class="text-[11px] text-[var(--sy-text-muted)] font-medium mt-0.5">Drag and zoom inside the circle</p>
    </div>

    <div class="flex-1 flex items-center justify-center px-4 overflow-hidden">
      <div id="avatar-crop-stage" class="relative w-full max-w-md aspect-square overflow-hidden flex items-center justify-center bg-black rounded-2xl touch-none cursor-grab">
        <img id="avatar-crop-img" src="" alt="Avatar crop preview" class="absolute pointer-events-none select-none max-w-none will-change-transform">
        <div id="avatar-crop-frame" class="pointer-events-none relative w-[76%] aspect-square rounded-full border-2 border-white/85 sy-avatar-crop-mask z-10"></div>
      </div>
    </div>

    <div class="pb-safe px-5 pb-6 pt-3 space-y-3.5 max-w-md w-full mx-auto shrink-0">
      <div class="flex items-center gap-3 px-2">
        <i class="fas fa-search-minus text-xs text-[var(--sy-text-muted)]"></i>
        <input id="avatar-crop-zoom" type="range" min="1" max="3.5" step="0.02" value="1" oninput="onAvatarCropZoomChange(this.value)" class="flex-1 accent-blue-500 h-1.5 bg-[var(--sy-surface-muted)] rounded-full cursor-pointer">
        <i class="fas fa-search-plus text-xs text-[var(--sy-text-muted)]"></i>
      </div>
      <label id="avatar-crop-story-row" class="flex items-center gap-2.5 px-2 py-1 cursor-pointer select-none">
        <input id="avatar-crop-post-story" type="checkbox" class="w-4 h-4 rounded-full accent-blue-600 cursor-pointer">
        <span class="text-xs font-bold text-[var(--sy-text-secondary)]">Post this photo to Story</span>
      </label>
      <div class="flex items-center gap-3 font-bold text-xs">
        <button id="btn-avatar-crop-cancel" type="button" onclick="closeAvatarCropModal()" class="flex-1 py-3.5 rounded-full bg-[var(--sy-surface-muted)] hover:opacity-90 border border-[var(--sy-border)] transition active:scale-95">Cancel</button>
        <button id="btn-avatar-crop-save" type="button" onclick="saveCroppedAvatarPhoto()" class="flex-1 py-3.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white transition active:scale-95 shadow-lg shadow-rose-600/25">Save</button>
      </div>
    </div>
  </div>

  <!-- PROFESSIONAL OWN-STORY INSIGHTS (Views & Reactions List) SHEET -->
  <div id="sheet-story-insights" data-bottom-sheet class="fixed inset-0 z-[225] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[75vh] flex flex-col space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between px-1 shrink-0">
        <h3 class="text-sm font-black uppercase tracking-wider">Story Activity</h3>
        <button type="button" onclick="closeBottomSheet('sheet-story-insights')" aria-label="Close story insights" class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div class="grid grid-cols-2 gap-1.5 bg-[var(--sy-surface-muted)] p-1 rounded-xl text-xs font-bold shrink-0">
        <button id="story-insights-tab-views" type="button" onclick="switchStoryInsightsTab('views')" class="py-2 rounded-lg bg-blue-600 text-white">Views (0)</button>
        <button id="story-insights-tab-reactions" type="button" onclick="switchStoryInsightsTab('reactions')" class="py-2 rounded-lg text-[var(--sy-text-secondary)]">Reactions (0)</button>
      </div>
      <div id="story-insights-list" class="flex-1 overflow-y-auto space-y-2 min-h-[160px] pr-1"></div>
    </div>
  </div>

  <!-- SINGLE CHAT CLEAR OPTIONS SHEET -->
  <div id="sheet-single-chat-clear" data-bottom-sheet class="fixed inset-0 z-[225] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 font-bold">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="space-y-1">
        <h3 id="single-chat-clear-title" class="text-sm font-black">Clear Chat</h3>
        <p class="text-[11px] text-[var(--sy-text-muted)] font-medium">Choose how you want to clear this conversation.</p>
      </div>
      <button type="button" onclick="executeSingleChatClear('messages')" class="w-full py-3.5 px-4 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-left flex items-center gap-3 hover:bg-[var(--sy-surface-muted)] transition">
        <span class="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0"><i class="fas fa-eraser text-sm"></i></span>
        <div>
          <p class="text-xs font-extrabold">Clear Messages Only</p>
          <p class="text-[10px] text-[var(--sy-text-muted)] font-medium">Removes messages for you while keeping chat in list</p>
        </div>
      </button>
      <button type="button" onclick="executeSingleChatClear('conversation')" class="w-full py-3.5 px-4 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-left flex items-center gap-3 hover:bg-[var(--sy-surface-muted)] transition">
        <span class="w-9 h-9 rounded-xl bg-red-500/15 text-red-500 flex items-center justify-center shrink-0"><i class="fas fa-trash-alt text-sm"></i></span>
        <div>
          <p class="text-xs font-extrabold text-red-500">Delete Chat from List</p>
          <p class="text-[10px] text-[var(--sy-text-muted)] font-medium">Clears history and removes chat from Chats tab</p>
        </div>
      </button>
      <button type="button" onclick="closeBottomSheet('sheet-single-chat-clear')" class="w-full py-3 rounded-xl bg-[var(--sy-surface-muted)] text-xs">Cancel</button>
    </div>
  </div>

  <!-- SAVED COLLECTIONS SUB-PAGE (SETTINGS) -->
  <div id="screen-settings-collections" class="fixed inset-0 z-[65] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 px-4 py-3 pt-safe border-b border-[var(--sy-border)] flex items-center gap-3 shrink-0">
      <button type="button" onclick="handleCollectionsBackClick()" aria-label="Back" class="p-1.5 text-blue-500"><i class="fas fa-arrow-left text-lg"></i></button>
      <h1 id="collections-page-title" class="text-base font-black name-font truncate">Saved Collections</h1>
    </header>
    <div id="collections-create-bar" class="px-4 pt-3 pb-1 max-w-xl w-full mx-auto shrink-0">
      <div class="flex items-center gap-2">
        <input id="settings-new-collection-name" type="text" maxlength="40" placeholder="New collection name..." class="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--sy-surface)] border border-[var(--sy-border)] text-xs font-semibold outline-none focus:border-blue-500">
        <button type="button" onclick="createCollectionFromSettings()" class="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shrink-0 transition">Create</button>
      </div>
    </div>
    <div id="collections-page-body" class="flex-1 overflow-y-auto p-4 space-y-3 max-w-xl w-full mx-auto pb-12"></div>
  </div>

  <!-- FEED POST 3-DOT OPTIONS SHEET -->
  <div id="sheet-post-options" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[82vh] flex flex-col space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between px-1 shrink-0">
        <div>
          <h3 class="text-sm font-black uppercase tracking-wider">Post Options</h3>
          <p id="post-options-subtitle" class="text-[11px] text-[var(--sy-text-muted)] font-semibold">Post actions</p>
        </div>
        <button type="button" onclick="closeBottomSheet('sheet-post-options')" aria-label="Close post options" class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div id="post-options-list" class="overflow-y-auto space-y-2 pr-0.5"></div>
      <button type="button" onclick="closeBottomSheet('sheet-post-options')" class="w-full py-3 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold shrink-0">Cancel</button>
    </div>
  </div>

  <!-- FEED POST REPORT SHEET -->
  <div id="sheet-post-report" data-bottom-sheet class="fixed inset-0 z-[130] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[86vh] flex flex-col space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between px-1 shrink-0">
        <h3 class="text-sm font-black uppercase tracking-wider flex items-center gap-2"><i class="fas fa-flag text-red-500"></i> Report Post</h3>
        <button type="button" onclick="closeBottomSheet('sheet-post-report')" aria-label="Close report sheet" class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <p class="text-[11px] text-[var(--sy-text-secondary)] font-medium">Why are you reporting this post? Your report stays confidential.</p>
      <div class="grid grid-cols-2 gap-2 text-xs font-bold shrink-0">
        <button type="button" data-post-report-reason="nudity" onclick="selectPostReportReason('nudity')" class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-left transition">18+ / Nudity</button>
        <button type="button" data-post-report-reason="harassment" onclick="selectPostReportReason('harassment')" class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-left transition">Harassment</button>
        <button type="button" data-post-report-reason="spam" onclick="selectPostReportReason('spam')" class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-left transition">Spam / Scam</button>
        <button type="button" data-post-report-reason="violence" onclick="selectPostReportReason('violence')" class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-left transition">Violence</button>
        <button type="button" data-post-report-reason="misinfo" onclick="selectPostReportReason('misinfo')" class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-left transition">Misinformation</button>
        <button type="button" data-post-report-reason="other" onclick="selectPostReportReason('other')" class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-left transition">Other Issue</button>
      </div>
      <textarea id="post-report-details" rows="3" enterkeyhint="enter" placeholder="Add optional context for our safety team..." class="w-full p-3 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold outline-none focus:border-blue-500 resize-none"></textarea>
      <div class="flex gap-2 font-bold shrink-0">
        <button type="button" onclick="submitPostReport()" class="flex-1 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs transition">Submit Report</button>
        <button type="button" onclick="closeBottomSheet('sheet-post-report')" class="flex-1 py-3 rounded-xl bg-[var(--sy-surface-muted)] text-xs transition">Cancel</button>
      </div>
    </div>
  </div>

  <!-- SAVE TO COLLECTION SHEET -->
  <div id="sheet-save-collection" data-bottom-sheet class="fixed inset-0 z-[125] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[82vh] flex flex-col space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between px-1 shrink-0">
        <h3 class="text-sm font-black uppercase tracking-wider flex items-center gap-2"><i class="fas fa-bookmark text-blue-500"></i> Save to Collection</h3>
        <button type="button" onclick="closeBottomSheet('sheet-save-collection')" aria-label="Close save sheet" class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div id="save-collection-list" class="flex-1 overflow-y-auto space-y-2 min-h-[120px] pr-0.5"></div>
      <div class="pt-2 border-t border-[var(--sy-border)] space-y-2 shrink-0">
        <p class="text-[10px] font-extrabold uppercase tracking-wider text-[var(--sy-text-muted)]">Create New Collection</p>
        <div class="flex items-center gap-2">
          <input id="save-collection-new-name" type="text" maxlength="40" placeholder="Collection name (e.g. Favorites)..." class="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold outline-none focus:border-blue-500">
          <button type="button" onclick="createCollectionAndSaveActivePost()" class="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shrink-0 transition">Create &amp; Save</button>
        </div>
      </div>
    </div>
  </div>

  <!-- CUSTOM APP RADIO PICKER BOTTOM SHEET (Replaces native Android/browser select popups) -->
  <div id="sheet-custom-select" data-bottom-sheet class="fixed inset-0 z-[235] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[75vh] flex flex-col space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between px-1 shrink-0">
        <h3 id="custom-select-sheet-title" class="text-sm font-black uppercase tracking-wider">Choose Option</h3>
        <button type="button" onclick="closeBottomSheet('sheet-custom-select')" aria-label="Close selector" class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div id="custom-select-sheet-options" class="overflow-y-auto space-y-1.5 pb-1"></div>
    </div>
  </div>

  <!-- CHAT / GROUP CONVERSATION LONG-PRESS OPTIONS SHEET -->
  <div id="sheet-chat-conv-options" data-bottom-sheet class="fixed inset-0 z-[128] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe max-h-[82vh] flex flex-col space-y-3">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between gap-3 px-1 pb-2 border-b border-[var(--sy-border)] shrink-0">
        <div class="flex items-center gap-3 min-w-0">
          <img id="chat-conv-opt-pfp" src="${BRAND_FALLBACK_ICON}" alt="" class="w-10 h-10 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
          <div class="min-w-0">
            <h3 id="chat-conv-opt-name" class="text-sm font-black truncate">Conversation</h3>
            <p id="chat-conv-opt-sub" class="text-[11px] text-[var(--sy-text-muted)] font-semibold truncate">Chat options</p>
          </div>
        </div>
        <button type="button" onclick="closeBottomSheet('sheet-chat-conv-options')" aria-label="Close conversation options" class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)] shrink-0">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div id="chat-conv-options-list" class="overflow-y-auto space-y-2 pr-0.5"></div>
      <button type="button" onclick="closeBottomSheet('sheet-chat-conv-options')" class="w-full py-3 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold shrink-0">Cancel</button>
    </div>
  </div>

  <!-- REELS OPTIONS BOTTOM SHEET (Light & Dark Theme Aware) -->
  <div id="sheet-reel-options" data-bottom-sheet class="fixed inset-0 z-[130] bg-black/60 backdrop-blur-[2px] hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface-elevated)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] px-3.5 pt-2.5 pb-6 max-h-[86vh] flex flex-col">
      <div data-sheet-handle class="w-10 h-1 rounded-full bg-[var(--sy-border)] mx-auto mb-3 cursor-grab shrink-0"></div>
      <div class="overflow-y-auto hide-scrollbar space-y-3 pb-2">
        <!-- Card Group 1: Interested / Not interested -->
        <div class="bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl overflow-hidden divide-y divide-[var(--sy-border)]">
          <button type="button" onclick="handleReelOptionAction('interested')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] text-[19px] shrink-0"><i class="far fa-plus-square"></i></span>
            <div class="min-w-0 flex-1">
              <p class="text-[14px] font-semibold text-[var(--sy-text)] leading-tight">Interested</p>
              <p class="text-[12px] text-[var(--sy-text-muted)] leading-snug mt-0.5">More of your reels will be like this.</p>
            </div>
          </button>
          <button type="button" onclick="handleReelOptionAction('not-interested')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] text-[19px] shrink-0"><i class="far fa-minus-square"></i></span>
            <div class="min-w-0 flex-1">
              <p class="text-[14px] font-semibold text-[var(--sy-text)] leading-tight">Not interested</p>
              <p class="text-[12px] text-[var(--sy-text-muted)] leading-snug mt-0.5">Fewer of your reels will be like this.</p>
            </div>
          </button>
        </div>

        <!-- Card Group 2: Playback, Quality, Captions, Clear mode, Transcript, Audio & language -->
        <div class="bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl overflow-hidden divide-y divide-[var(--sy-border)]">
          <div>
            <button type="button" onclick="toggleReelOptionsSubPanel('speed')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] text-[17px] shrink-0"><i class="fas fa-running"></i></span>
              <span class="text-[14px] font-semibold text-[var(--sy-text)] flex-1">Playback speed</span>
              <span id="reel-opt-speed-val" class="text-[12px] font-semibold text-[var(--sy-text-muted)]">1x</span>
            </button>
            <div id="reel-opt-sub-speed" class="hidden px-4 pb-3 pt-0.5 flex items-center gap-2">
              <button type="button" data-reel-speed="0.5" onclick="setReelPlaybackSpeed(0.5)" class="flex-1 py-1.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold text-[var(--sy-text)] transition">0.5x</button>
              <button type="button" data-reel-speed="1" onclick="setReelPlaybackSpeed(1)" class="flex-1 py-1.5 rounded-xl bg-blue-600 text-xs font-bold text-white transition">1x</button>
              <button type="button" data-reel-speed="1.5" onclick="setReelPlaybackSpeed(1.5)" class="flex-1 py-1.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold text-[var(--sy-text)] transition">1.5x</button>
              <button type="button" data-reel-speed="2" onclick="setReelPlaybackSpeed(2)" class="flex-1 py-1.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold text-[var(--sy-text)] transition">2x</button>
            </div>
          </div>

          <div>
            <button type="button" onclick="toggleReelOptionsSubPanel('quality')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] shrink-0"><span class="px-1 py-0.5 rounded border-[1.5px] border-current text-[9px] font-black leading-none tracking-tight">HD</span></span>
              <span class="text-[14px] font-semibold text-[var(--sy-text)] flex-1">Quality settings</span>
              <span id="reel-opt-quality-val" class="text-[12px] font-semibold text-[var(--sy-text-muted)]">Auto</span>
            </button>
            <div id="reel-opt-sub-quality" class="hidden px-4 pb-3 pt-0.5 flex items-center gap-2">
              <button type="button" data-reel-quality="auto" onclick="setReelQuality('auto')" class="flex-1 py-1.5 rounded-xl bg-blue-600 text-xs font-bold text-white transition">Auto</button>
              <button type="button" data-reel-quality="hd" onclick="setReelQuality('hd')" class="flex-1 py-1.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold text-[var(--sy-text)] transition">HD</button>
              <button type="button" data-reel-quality="data-saver" onclick="setReelQuality('data-saver')" class="flex-1 py-1.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold text-[var(--sy-text)] transition">Data Saver</button>
            </div>
          </div>

          <button type="button" onclick="handleReelOptionAction('toggle-captions')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] shrink-0"><span class="px-1 py-0.5 rounded border-[1.5px] border-current text-[9px] font-black leading-none tracking-tight">CC</span></span>
            <span class="text-[14px] font-semibold text-[var(--sy-text)] flex-1">Captions</span>
            <span id="reel-opt-captions-val" class="text-[12px] font-semibold text-[var(--sy-text-muted)]">On</span>
          </button>

          <button type="button" onclick="handleReelOptionAction('toggle-clear-mode')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] text-[16px] shrink-0"><i class="fas fa-expand-alt"></i></span>
            <span class="text-[14px] font-semibold text-[var(--sy-text)] flex-1">Clear mode</span>
            <span id="reel-opt-clearmode-val" class="text-[12px] font-semibold text-[var(--sy-text-muted)]">Off</span>
          </button>

          <div class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left opacity-45 cursor-not-allowed select-none" aria-disabled="true">
            <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text-muted)] text-[17px] shrink-0"><i class="far fa-file-alt"></i></span>
            <div class="min-w-0 flex-1">
              <p class="text-[14px] font-semibold text-[var(--sy-text-muted)] leading-tight">Transcript</p>
              <p class="text-[12px] text-[var(--sy-text-muted)] leading-snug mt-0.5">The creator hasn't uploaded a transcript for this reel</p>
            </div>
          </div>

          <div>
            <button type="button" onclick="toggleReelOptionsSubPanel('audio')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] text-[17px] shrink-0"><i class="fas fa-language"></i></span>
              <span class="text-[14px] font-semibold text-[var(--sy-text)] flex-1">Audio and language</span>
              <span id="reel-opt-audio-val" class="text-[12px] font-semibold text-[var(--sy-text-muted)] truncate max-w-[96px]">Original</span>
            </button>
            <div id="reel-opt-sub-audio" class="hidden px-4 pb-3 pt-0.5 space-y-2">
              <p id="reel-opt-audio-track-label" class="text-[11px] text-[var(--sy-text-muted)] truncate">Audio track: Original audio</p>
              <div class="flex items-center gap-2">
                <button type="button" data-reel-lang="original" onclick="setReelAudioLanguage('original')" class="flex-1 py-1.5 rounded-xl bg-blue-600 text-xs font-bold text-white transition">Original</button>
                <button type="button" data-reel-lang="bn" onclick="setReelAudioLanguage('bn')" class="flex-1 py-1.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold text-[var(--sy-text)] transition">Bengali</button>
                <button type="button" data-reel-lang="en" onclick="setReelAudioLanguage('en')" class="flex-1 py-1.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold text-[var(--sy-text)] transition">English</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Card Group 3: Auto-scroll toggle -->
        <div class="bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl overflow-hidden">
          <button type="button" id="reel-opt-autoscroll-toggle" role="switch" aria-checked="false" onclick="handleReelOptionAction('toggle-autoscroll')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] text-[16px] shrink-0"><i class="fas fa-step-forward"></i></span>
            <span class="text-[14px] font-semibold text-[var(--sy-text)] flex-1">Auto-scroll to next reel</span>
            <span id="reel-opt-autoscroll-track" class="relative w-12 h-7 rounded-full bg-zinc-500/70 transition-colors shrink-0 flex items-center px-0.5">
              <span id="reel-opt-autoscroll-thumb" class="w-6 h-6 rounded-full bg-white shadow transition-transform translate-x-0"></span>
            </span>
          </button>
        </div>

        <!-- Card Group 4: Save, Copy link, Find support or report -->
        <div class="bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl overflow-hidden divide-y divide-[var(--sy-border)]">
          <button type="button" onclick="handleReelOptionAction('save')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <span id="reel-opt-save-icon" class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] text-[18px] shrink-0"><i class="far fa-bookmark"></i></span>
            <div class="min-w-0 flex-1">
              <p id="reel-opt-save-title" class="text-[14px] font-semibold text-[var(--sy-text)] leading-tight">Save reel</p>
              <p id="reel-opt-save-sub" class="text-[12px] text-[var(--sy-text-muted)] leading-snug mt-0.5">Add this to your saved reels.</p>
            </div>
          </button>
          <button type="button" onclick="handleReelOptionAction('copy-link')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] text-[18px] shrink-0"><i class="far fa-copy"></i></span>
            <span class="text-[14px] font-semibold text-[var(--sy-text)] flex-1">Copy link</span>
          </button>
          <button id="reel-opt-archive-btn" type="button" onclick="handleReelOptionAction('archive')" class="hidden w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <span class="w-7 h-7 flex items-center justify-center text-indigo-400 text-[17px] shrink-0"><i class="fas fa-box-archive"></i></span>
            <div class="min-w-0 flex-1">
              <p id="reel-opt-archive-title" class="text-[14px] font-semibold text-[var(--sy-text)] leading-tight">Archive reel</p>
              <p id="reel-opt-archive-sub" class="text-[12px] text-[var(--sy-text-muted)] leading-snug mt-0.5">Hide this reel privately in your Archive.</p>
            </div>
          </button>
          <button type="button" onclick="handleReelOptionAction('report')" class="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <span class="w-7 h-7 flex items-center justify-center text-[var(--sy-text)] text-[19px] shrink-0"><i class="fas fa-exclamation-circle"></i></span>
            <div class="min-w-0 flex-1">
              <p class="text-[14px] font-semibold text-[var(--sy-text)] leading-tight">Find support or report reel</p>
              <p class="text-[12px] text-[var(--sy-text-muted)] leading-snug mt-0.5">I'm concerned about this reel.</p>
            </div>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- CONFIRMATION BOTTOM SHEET (Replaces window.confirm/alert) -->
  <div id="sheet-confirm-dialog" data-bottom-sheet class="fixed inset-0 z-[240] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="space-y-1.5">
        <h3 id="confirm-sheet-title" class="text-base font-black">Confirm Action</h3>
        <p id="confirm-sheet-message" class="text-xs text-[var(--sy-text-secondary)] leading-relaxed"></p>
      </div>
      <div class="flex gap-2 font-bold">
        <button id="confirm-sheet-confirm-btn" type="button" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl text-xs">Confirm</button>
        <button id="confirm-sheet-cancel-btn" type="button" class="flex-1 bg-[var(--sy-surface-muted)] py-3 rounded-xl text-xs">Cancel</button>
      </div>
    </div>
  </div>

  <!-- GUEST PUBLIC VIEWER (No Login Required for Public Share Links) -->
  <div id="screen-public-viewer" class="fixed inset-0 z-[260] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="glass sticky top-0 z-10 px-4 py-3 border-b border-[var(--sy-border)] flex items-center justify-between gap-3">
      <div class="flex items-center gap-2.5 min-w-0">
        <img src="${BRAND_FALLBACK_ICON}" alt="Syphra" class="w-8 h-8 rounded-xl object-cover border border-[var(--sy-border)] shrink-0">
        <div class="min-w-0">
          <p id="public-viewer-title" class="text-sm font-black name-font truncate leading-tight">Syphra Preview</p>
          <p class="text-[10px] font-semibold text-[var(--sy-text-muted)] truncate">Public View</p>
        </div>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <button type="button" onclick="copyGuestPublicViewerLink()" aria-label="Copy link" class="w-9 h-9 rounded-full bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] flex items-center justify-center text-xs hover:border-blue-500 transition">
          <i class="fas fa-link"></i>
        </button>
        <button type="button" onclick="proceedFromGuestViewerToSignIn()" class="px-3.5 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition">Sign In</button>
      </div>
    </header>
    <main class="flex-1 overflow-y-auto px-4 py-5 pb-12">
      <div class="max-w-lg mx-auto space-y-4">
        <div id="public-viewer-body"></div>
        <div class="rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-surface)] p-4 text-center space-y-2.5">
          <p class="text-xs font-bold text-[var(--sy-text)]">Want to like, comment, message, or follow?</p>
          <button type="button" onclick="proceedFromGuestViewerToSignIn()" class="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition active:scale-[0.98]">Open in Syphra / Sign In</button>
        </div>
      </div>
    </main>
  </div>
  <!-- SELF PROFILE RIGHT-SIDE DRAWER -->
  <div id="drawer-self-profile" class="fixed inset-0 z-[195] hidden">
    <div onclick="closeSelfProfileMenu()" class="absolute inset-0 bg-black/65 backdrop-blur-[2px]"></div>
    <aside id="drawer-self-profile-panel" class="absolute top-0 right-0 bottom-0 w-[86%] max-w-[340px] bg-[var(--sy-surface)] text-[var(--sy-text)] border-l border-[var(--sy-border)] shadow-2xl flex flex-col transform translate-x-full transition-transform duration-250 ease-out">
      <div class="px-5 py-4 border-b border-[var(--sy-border)] flex items-center justify-between">
        <h3 class="text-base font-black name-font">Profile Menu</h3>
        <button type="button" onclick="closeSelfProfileMenu()" aria-label="Close menu" class="w-8 h-8 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div class="flex-1 overflow-y-auto px-3 py-3 space-y-3 pb-safe">
        <!-- Profile Management -->
        <div class="rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-bg)] overflow-hidden">
          <div class="px-4 pt-3.5 pb-2 flex items-center gap-2.5 text-xs font-extrabold text-[var(--sy-text)]">
            <i class="far fa-user text-blue-500"></i>
            <span>Profile Management</span>
          </div>
          <div class="divide-y divide-[var(--sy-border)]/60">
            <button type="button" onclick="openProfileQrSheet('self')" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="fas fa-qrcode w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <div class="flex-1 min-w-0">
                <p class="text-[13px] font-bold">My Profile QR Code</p>
                <p class="text-[10px] text-[var(--sy-text-muted)]">Scan or share your profile QR</p>
              </div>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="copyProfileLinkOnly('self')" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="far fa-copy w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <div class="flex-1 min-w-0">
                <p class="text-[13px] font-bold">Copy Profile Link</p>
                <p class="text-[10px] text-[var(--sy-text-muted)]">Copy your clean profile URL</p>
              </div>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="shareMyProfileMenuAction()" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="fas fa-share-nodes w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <div class="flex-1 min-w-0">
                <p class="text-[13px] font-bold">Share Profile</p>
                <p class="text-[10px] text-[var(--sy-text-muted)]">Share your profile with others</p>
              </div>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="closeSelfProfileMenu(); openSavedCollectionsSubPage()" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="far fa-bookmark w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <div class="flex-1 min-w-0">
                <p class="text-[13px] font-bold">Saved Posts</p>
                <p class="text-[10px] text-[var(--sy-text-muted)]">Your saved posts and collections</p>
              </div>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="openProfileArchiveSheet()" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="fas fa-box-archive w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <div class="flex-1 min-w-0">
                <p class="text-[13px] font-bold">Archive</p>
                <p class="text-[10px] text-[var(--sy-text-muted)]">Your archived posts</p>
              </div>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="openProfileInsightsSheet()" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="fas fa-chart-simple w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <div class="flex-1 min-w-0">
                <p class="text-[13px] font-bold">Profile Insights</p>
                <p class="text-[10px] text-[var(--sy-text-muted)]">Views, reactions, and growth stats</p>
              </div>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
          </div>
        </div>

        <!-- Privacy & Settings -->
        <div class="rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-bg)] overflow-hidden">
          <div class="px-4 pt-3.5 pb-2 flex items-center gap-2.5 text-xs font-extrabold text-[var(--sy-text)]">
            <i class="fas fa-gear text-blue-500"></i>
            <span>Privacy &amp; Settings</span>
          </div>
          <div class="divide-y divide-[var(--sy-border)]/60">
            <button type="button" onclick="closeSelfProfileMenu(); openSettingsSubPage('screen-settings-privacy')" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="fas fa-lock w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <span class="flex-1 text-[13px] font-bold">Privacy Settings</span>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="closeSelfProfileMenu(); openSecurityCenter()" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="fas fa-shield-halved w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <span class="flex-1 text-[13px] font-bold">Security Settings</span>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="openFollowPrivacySheet()" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="fas fa-user-group w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <span class="flex-1 text-[13px] font-bold">Followers &amp; Following Settings</span>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="closeSelfProfileMenu(); openSettingsSubPage('screen-settings-notifications')" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="far fa-bell w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <span class="flex-1 text-[13px] font-bold">Notification Settings</span>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="openBlockedAccountsFromMenu()" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="fas fa-ban w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <span class="flex-1 text-[13px] font-bold">Blocked Accounts</span>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
            <button type="button" onclick="closeSelfProfileMenu(); openSettingsSubPage('screen-settings-account')" class="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
              <i class="fas fa-sliders w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
              <span class="flex-1 text-[13px] font-bold">Account Settings</span>
              <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
            </button>
          </div>
        </div>
      </div>
    </aside>
  </div>

  <!-- USER PROFILE RIGHT-SIDE DRAWER -->
  <div id="drawer-user-profile" class="fixed inset-0 z-[200] hidden">
    <div onclick="closeUserProfileMenu()" class="absolute inset-0 bg-black/65 backdrop-blur-[2px]"></div>
    <aside id="drawer-user-profile-panel" class="absolute top-0 right-0 bottom-0 w-[86%] max-w-[320px] bg-[var(--sy-surface)] text-[var(--sy-text)] border-l border-[var(--sy-border)] shadow-2xl flex flex-col transform translate-x-full transition-transform duration-250 ease-out">
      <div class="px-5 py-4 border-b border-[var(--sy-border)] flex items-center justify-between">
        <h3 class="text-base font-black name-font">Profile Options</h3>
        <button type="button" onclick="closeUserProfileMenu()" aria-label="Close options" class="w-8 h-8 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div class="flex-1 overflow-y-auto px-3 py-3 space-y-3 pb-safe">
        <div class="rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-bg)] overflow-hidden divide-y divide-[var(--sy-border)]/60">
          <button type="button" onclick="copyProfileLinkOnly('viewed')" class="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <i class="far fa-copy w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
            <span class="flex-1 text-[13px] font-bold">Copy Profile Link</span>
            <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
          </button>
          <button type="button" onclick="shareViewedProfileMenuAction()" class="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <i class="fas fa-share-nodes w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
            <span class="flex-1 text-[13px] font-bold">Share Profile</span>
            <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
          </button>
          <button type="button" onclick="openProfileQrSheet('viewed')" class="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <i class="fas fa-qrcode w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
            <span class="flex-1 text-[13px] font-bold">Profile QR Code</span>
            <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
          </button>
          <button type="button" onclick="openAboutAccountSheet()" class="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <i class="fas fa-circle-info w-5 text-center text-sm text-[var(--sy-text-secondary)]"></i>
            <span class="flex-1 text-[13px] font-bold">About This Account</span>
            <i class="fas fa-chevron-right text-[10px] text-[var(--sy-text-muted)]"></i>
          </button>
        </div>

        <div class="rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-bg)] overflow-hidden divide-y divide-[var(--sy-border)]/60">
          <button type="button" onclick="toggleMuteViewedProfile()" class="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
            <i id="up-menu-mute-icon" class="far fa-bell-slash w-5 text-center text-sm text-amber-500"></i>
            <span id="up-menu-mute-label" class="flex-1 text-[13px] font-bold">Mute Notifications</span>
          </button>
          <button type="button" onclick="toggleBlockViewedProfile()" class="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-red-500/10 text-red-500 transition">
            <i class="fas fa-ban w-5 text-center text-sm"></i>
            <span id="up-menu-block-label" class="flex-1 text-[13px] font-bold">Block Account</span>
          </button>
          <button type="button" onclick="closeUserProfileMenu(); openReportFromProfile()" class="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-red-500/10 text-red-500 transition">
            <i class="fas fa-flag w-5 text-center text-sm"></i>
            <span class="flex-1 text-[13px] font-bold">Report Account</span>
          </button>
        </div>
      </div>
    </aside>
  </div>

  <!-- PROFILE QR CODE SHEET -->
  <div id="sheet-profile-qr" data-bottom-sheet class="fixed inset-0 z-[230] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="flex items-center justify-between">
        <h3 class="text-base font-black name-font">Profile QR Code</h3>
        <button type="button" onclick="closeBottomSheet('sheet-profile-qr')" aria-label="Close" class="w-8 h-8 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div class="rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-bg)] p-5 flex flex-col items-center text-center gap-3">
        <img id="qr-profile-avatar" src="${BRAND_FALLBACK_ICON}" alt="" class="w-14 h-14 rounded-full object-cover border-2 border-blue-500/50">
        <div>
          <p id="qr-profile-name" class="text-sm font-black">Syphra Member</p>
          <p id="qr-profile-url" class="text-[11px] font-semibold text-blue-500 break-all mt-0.5"></p>
        </div>
        <div class="p-3 rounded-2xl bg-white shadow-inner">
          <canvas id="profile-qr-canvas" width="200" height="200" class="w-48 h-48 block"></canvas>
        </div>
        <p class="text-[11px] text-[var(--sy-text-muted)]">Scan this code to open this profile directly on Syphra.</p>
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <button type="button" onclick="copyQrProfileLink()" class="py-3 rounded-xl bg-[var(--sy-surface-muted)] hover:opacity-90 text-xs font-extrabold flex items-center justify-center gap-1.5">
          <i class="fas fa-link"></i> Copy Link
        </button>
        <button type="button" onclick="downloadProfileQrPng()" class="py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5">
          <i class="fas fa-download"></i> Save QR
        </button>
      </div>
    </div>
  </div>

  <!-- PROFILE ARCHIVE SHEET (Posts / Reels / Stories Tabs) -->
  <div id="sheet-profile-archive" data-bottom-sheet class="fixed inset-0 z-[230] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3 max-h-[84vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between shrink-0">
        <div>
          <h3 class="text-base font-black name-font">Archive</h3>
          <p class="text-[11px] text-[var(--sy-text-muted)]">Only you can see your archived items</p>
        </div>
        <button type="button" onclick="closeBottomSheet('sheet-profile-archive')" aria-label="Close" class="w-8 h-8 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div class="grid grid-cols-3 gap-1.5 shrink-0">
        <button type="button" data-archive-tab="chats" onclick="switchArchiveTab('chats')" class="py-2 rounded-xl text-[11.5px] font-extrabold border border-[var(--sy-border)] bg-blue-600 text-white transition flex items-center justify-center gap-1.5">
          <span>Chats</span><span id="archive-count-chats" class="text-[10px] opacity-80">0</span>
        </button>
        <button type="button" data-archive-tab="posts" onclick="switchArchiveTab('posts')" class="py-2 rounded-xl text-[11.5px] font-extrabold border border-[var(--sy-border)] bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] transition flex items-center justify-center gap-1.5">
          <span>Posts</span><span id="archive-count-posts" class="text-[10px] opacity-80">0</span>
        </button>
        <button type="button" data-archive-tab="reels" onclick="switchArchiveTab('reels')" class="py-2 rounded-xl text-[11.5px] font-extrabold border border-[var(--sy-border)] bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] transition flex items-center justify-center gap-1.5">
          <span>Reels</span><span id="archive-count-reels" class="text-[10px] opacity-80">0</span>
        </button>
      </div>
      <div id="profile-archive-list" class="flex-1 overflow-y-auto space-y-2.5 min-h-[180px] pr-1"></div>
    </div>
  </div>

  <!-- TELEGRAM-STYLE PROFILE INSIGHTS FULL SUB-PAGE -->
  <div id="screen-profile-insights" class="fixed inset-0 z-[225] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="sticky top-0 z-10 px-4 py-3 bg-[var(--sy-surface)] border-b border-[var(--sy-border)] flex items-center justify-between gap-3 shrink-0">
      <div class="flex items-center gap-3 min-w-0">
        <button type="button" onclick="closeProfileInsightsPage()" aria-label="Back" class="w-9 h-9 rounded-full hover:bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text)] shrink-0 transition">
          <i class="fas fa-arrow-left text-sm"></i>
        </button>
        <div class="min-w-0">
          <h3 class="text-[15px] font-black name-font leading-tight truncate">Statistics</h3>
          <p id="insights-header-subtitle" class="text-[11px] text-[var(--sy-text-muted)] truncate">Your Profile</p>
        </div>
      </div>
      <div class="flex items-center gap-1 bg-[var(--sy-surface-muted)] p-1 rounded-full shrink-0">
        <button type="button" data-insights-range="7d" onclick="setInsightsRange('7d')" class="sy-tg-range-pill px-2.5 py-1 rounded-full text-[10.5px] font-extrabold text-[var(--sy-text-secondary)] transition">7D</button>
        <button type="button" data-insights-range="30d" onclick="setInsightsRange('30d')" class="sy-tg-range-pill is-active px-2.5 py-1 rounded-full text-[10.5px] font-extrabold text-[var(--sy-text-secondary)] transition">30D</button>
        <button type="button" data-insights-range="all" onclick="setInsightsRange('all')" class="sy-tg-range-pill px-2.5 py-1 rounded-full text-[10.5px] font-extrabold text-[var(--sy-text-secondary)] transition">All</button>
      </div>
    </header>
    <div id="profile-insights-body" class="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-safe max-w-2xl w-full mx-auto"></div>
  </div>

  <!-- INSIGHT POST DETAIL BOTTOM SHEET -->
  <div id="sheet-insight-post-detail" data-bottom-sheet class="fixed inset-0 z-[240] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5 max-h-[85vh] flex flex-col">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab shrink-0"></div>
      <div class="flex items-center justify-between shrink-0">
        <div>
          <h3 class="text-base font-black name-font">Post Statistics</h3>
          <p class="text-[11px] text-[var(--sy-text-muted)]">Detailed reach and engagement</p>
        </div>
        <button type="button" onclick="closeBottomSheet('sheet-insight-post-detail')" aria-label="Close" class="w-8 h-8 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div id="insight-post-detail-body" class="flex-1 overflow-y-auto space-y-3 pr-0.5"></div>
    </div>
  </div>

  <!-- FOLLOWERS & FOLLOWING SETTINGS SHEET -->
  <div id="sheet-follow-privacy" data-bottom-sheet class="fixed inset-0 z-[230] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="flex items-center justify-between">
        <h3 class="text-base font-black name-font">Followers &amp; Following Settings</h3>
        <button type="button" onclick="closeBottomSheet('sheet-follow-privacy')" aria-label="Close" class="w-8 h-8 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div class="space-y-4 text-xs">
        <div class="space-y-2">
          <p class="font-bold text-[var(--sy-text)]">Who can see my following &amp; followers list</p>
          <input type="hidden" id="fp-following-visibility" value="public">
          <div class="grid grid-cols-3 gap-1.5">
            <button type="button" data-fp-target="fp-following-visibility" data-fp-val="public" class="px-2 py-2.5 rounded-xl text-[11px] font-bold transition bg-blue-600 text-white border border-blue-600">Everyone</button>
            <button type="button" data-fp-target="fp-following-visibility" data-fp-val="contacts" class="px-2 py-2.5 rounded-xl text-[11px] font-bold transition bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] border border-[var(--sy-border)]">Contacts Only</button>
            <button type="button" data-fp-target="fp-following-visibility" data-fp-val="private" class="px-2 py-2.5 rounded-xl text-[11px] font-bold transition bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] border border-[var(--sy-border)]">Only Me</button>
          </div>
        </div>
        <div class="space-y-2">
          <p class="font-bold text-[var(--sy-text)]">Who can see my profile posts</p>
          <input type="hidden" id="fp-posts-visibility" value="public">
          <div class="grid grid-cols-3 gap-1.5">
            <button type="button" data-fp-target="fp-posts-visibility" data-fp-val="public" class="px-2 py-2.5 rounded-xl text-[11px] font-bold transition bg-blue-600 text-white border border-blue-600">Everyone</button>
            <button type="button" data-fp-target="fp-posts-visibility" data-fp-val="contacts" class="px-2 py-2.5 rounded-xl text-[11px] font-bold transition bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] border border-[var(--sy-border)]">Contacts Only</button>
            <button type="button" data-fp-target="fp-posts-visibility" data-fp-val="private" class="px-2 py-2.5 rounded-xl text-[11px] font-bold transition bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] border border-[var(--sy-border)]">Only Me</button>
          </div>
        </div>
        <div class="space-y-2">
          <p class="font-bold text-[var(--sy-text)]">Who can follow me</p>
          <input type="hidden" id="fp-who-can-follow" value="everyone">
          <div class="grid grid-cols-3 gap-1.5">
            <button type="button" data-fp-target="fp-who-can-follow" data-fp-val="everyone" class="px-2 py-2.5 rounded-xl text-[11px] font-bold transition bg-blue-600 text-white border border-blue-600">Everyone</button>
            <button type="button" data-fp-target="fp-who-can-follow" data-fp-val="contacts" class="px-2 py-2.5 rounded-xl text-[11px] font-bold transition bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] border border-[var(--sy-border)]">Contacts Only</button>
            <button type="button" data-fp-target="fp-who-can-follow" data-fp-val="nobody" class="px-2 py-2.5 rounded-xl text-[11px] font-bold transition bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] border border-[var(--sy-border)]">Nobody</button>
          </div>
        </div>
      </div>
      <button type="button" onclick="saveFollowPrivacySettings()" class="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition">Save Preferences</button>
    </div>
  </div>

  <!-- ABOUT THIS ACCOUNT SHEET -->
  <div id="sheet-about-account" data-bottom-sheet class="fixed inset-0 z-[230] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="flex items-center justify-between">
        <h3 class="text-base font-black name-font">About This Account</h3>
        <button type="button" onclick="closeBottomSheet('sheet-about-account')" aria-label="Close" class="w-8 h-8 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div id="about-account-body" class="space-y-2.5 text-xs"></div>
    </div>
  </div>

  <!-- SHARE PROFILE SHEET (Fallback when native Web Share API is unavailable; never auto-copies) -->
  <div id="sheet-share-profile" data-bottom-sheet class="fixed inset-0 z-[235] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-sm bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="flex items-center justify-between">
        <h3 class="text-base font-black name-font">Share Profile</h3>
        <button type="button" onclick="closeBottomSheet('sheet-share-profile')" aria-label="Close" class="w-8 h-8 rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)]">
          <i class="fas fa-times text-xs"></i>
        </button>
      </div>
      <div class="flex items-center gap-3 p-3 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
        <img id="share-profile-avatar" src="" alt="" class="w-11 h-11 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
        <div class="min-w-0">
          <p id="share-profile-name" class="text-sm font-black truncate">Profile</p>
          <p id="share-profile-url" class="text-[11px] font-semibold text-blue-500 truncate"></p>
        </div>
      </div>
      <div class="grid grid-cols-4 gap-2 text-center">
        <button type="button" onclick="shareProfileToPlatform('whatsapp')" class="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[var(--sy-bg)] hover:bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] transition active:scale-95">
          <span class="w-10 h-10 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center text-lg"><i class="fab fa-whatsapp"></i></span>
          <span class="text-[10px] font-bold">WhatsApp</span>
        </button>
        <button type="button" onclick="shareProfileToPlatform('telegram')" class="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[var(--sy-bg)] hover:bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] transition active:scale-95">
          <span class="w-10 h-10 rounded-full bg-sky-500/15 text-sky-500 flex items-center justify-center text-lg"><i class="fab fa-telegram-plane"></i></span>
          <span class="text-[10px] font-bold">Telegram</span>
        </button>
        <button type="button" onclick="shareProfileToPlatform('facebook')" class="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[var(--sy-bg)] hover:bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] transition active:scale-95">
          <span class="w-10 h-10 rounded-full bg-blue-600/15 text-blue-500 flex items-center justify-center text-lg"><i class="fab fa-facebook-f"></i></span>
          <span class="text-[10px] font-bold">Facebook</span>
        </button>
        <button type="button" onclick="shareProfileToPlatform('x')" class="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[var(--sy-bg)] hover:bg-[var(--sy-surface-muted)] border border-[var(--sy-border)] transition active:scale-95">
          <span class="w-10 h-10 rounded-full bg-zinc-500/15 text-[var(--sy-text)] flex items-center justify-center text-base"><i class="fa-brands fa-x-twitter"></i></span>
          <span class="text-[10px] font-bold">X</span>
        </button>
      </div>
      <button type="button" onclick="copyShareSheetLink()" class="w-full py-3 rounded-xl bg-[var(--sy-surface-muted)] hover:opacity-90 text-xs font-extrabold flex items-center justify-center gap-2 transition">
        <i class="far fa-copy"></i> Copy Link Manually
      </button>
    </div>
  </div>

  <!-- CONVERSATION LOCK — STEP 1: ACCOUNT PASSWORD GATE -->
  <div id="sheet-convlock-gate" data-bottom-sheet class="fixed inset-0 z-[260] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="text-center space-y-1">
        <div class="w-12 h-12 mx-auto rounded-2xl bg-blue-500/15 text-blue-500 flex items-center justify-center text-lg">
          <i class="fas fa-user-lock"></i>
        </div>
        <h3 class="text-base font-black name-font">Verify Account Password</h3>
        <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Confirm your Syphra password to manage Conversation Lock.</p>
      </div>
      <div class="relative">
        <input id="convlock-gate-pass" type="password" autocomplete="current-password" placeholder="Account Password" onkeydown="if(event.key==='Enter')verifyConvLockAccountGate()" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-sm font-semibold">
        <button type="button" data-toggle-pass="convlock-gate-pass" onclick="togglePasswordVisibility('convlock-gate-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
          <i class="far fa-eye text-xs"></i>
        </button>
      </div>
      <p id="convlock-gate-error" class="hidden text-[11px] font-semibold text-rose-500 text-center"></p>
      <div class="space-y-2">
        <button type="button" onclick="verifyConvLockAccountGate()" class="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold active:scale-[0.98] transition">Continue</button>
        <button type="button" onclick="closeBottomSheet('sheet-convlock-gate')" class="w-full py-2.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold">Cancel</button>
      </div>
    </div>
  </div>

  <!-- CONVERSATION LOCK — STEP 2: FULL SUB-PAGE SETUP / MANAGE PASSWORD -->
  <div id="screen-convlock-setup" class="fixed inset-0 z-[262] bg-[var(--sy-bg)] text-[var(--sy-text)] hidden flex flex-col">
    <header class="px-4 py-3 border-b border-[var(--sy-border)] bg-[var(--sy-surface)] flex items-center gap-3 shrink-0">
      <button type="button" onclick="closeConvLockSetupPage()" aria-label="Back" class="w-9 h-9 rounded-full hover:bg-[var(--sy-surface-muted)] text-[var(--sy-text)] flex items-center justify-center transition active:scale-95 shrink-0">
        <i class="fas fa-arrow-left text-sm"></i>
      </button>
      <div class="min-w-0 flex-1">
        <h3 id="convlock-setup-title" class="text-[15px] font-black name-font truncate">Set Conversation Lock</h3>
        <p id="convlock-setup-sub" class="text-[11px] text-[var(--sy-text-muted)] truncate">Minimum 6 characters. Any letters, numbers, or symbols allowed.</p>
      </div>
    </header>

    <div class="flex-1 overflow-y-auto px-5 py-6 pb-safe">
      <div class="max-w-md mx-auto space-y-5">
        <div class="flex flex-col items-center text-center space-y-2 pt-2">
          <div class="w-16 h-16 rounded-3xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center text-2xl border border-emerald-500/20">
            <i class="fas fa-lock"></i>
          </div>
          <p class="text-xs font-semibold text-[var(--sy-text-secondary)] max-w-[290px]">Lock up to 3 specific chats or groups with their own separate password.</p>
        </div>

        <div id="convlock-manage-view" class="hidden space-y-3">
          <button type="button" onclick="openConvLockPickerSheet()" class="w-full py-3.5 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold flex items-center justify-between active:scale-[0.98] transition shadow-lg shadow-blue-600/20">
            <span class="flex items-center gap-2.5"><i class="fas fa-comments"></i> Select Locked Chats</span>
            <span id="convlock-manage-count" class="text-xs px-2.5 py-0.5 rounded-full bg-white/20 tabular-nums">0/3</span>
          </button>
          <button type="button" onclick="switchConvLockToChangePassword()" class="w-full py-3.5 px-4 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] text-sm font-bold flex items-center justify-between hover:bg-[var(--sy-surface-muted)] transition">
            <span class="flex items-center gap-2.5"><i class="fas fa-key text-blue-500"></i> Change Lock Password</span>
            <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
          </button>
          <button type="button" onclick="openDisableConvLockConfirmSheet()" class="w-full py-3.5 px-4 rounded-2xl bg-red-500/10 border border-red-500/25 text-sm font-bold text-red-500 flex items-center justify-center gap-2 hover:bg-red-500/20 transition">
            <i class="fas fa-unlock"></i> Turn Off Conversation Lock
          </button>
        </div>

        <div id="convlock-form-view" class="p-4 rounded-3xl bg-[var(--sy-surface)] border border-[var(--sy-border)] space-y-3.5 shadow-sm">
          <div class="space-y-1.5">
            <label for="convlock-setup-pass" class="text-[11px] font-extrabold uppercase tracking-wider text-[var(--sy-text-muted)] px-1">New Lock Password</label>
            <div class="relative">
              <input id="convlock-setup-pass" type="password" autocomplete="new-password" placeholder="Enter lock password" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-2xl outline-none focus:border-blue-500 text-sm font-semibold">
              <button type="button" data-toggle-pass="convlock-setup-pass" onclick="togglePasswordVisibility('convlock-setup-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
                <i class="far fa-eye text-xs"></i>
              </button>
            </div>
          </div>
          <div class="space-y-1.5">
            <label for="convlock-setup-conf" class="text-[11px] font-extrabold uppercase tracking-wider text-[var(--sy-text-muted)] px-1">Confirm Lock Password</label>
            <div class="relative">
              <input id="convlock-setup-conf" type="password" autocomplete="new-password" placeholder="Re-enter lock password" onkeydown="if(event.key==='Enter')submitConvLockPassword()" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-2xl outline-none focus:border-blue-500 text-sm font-semibold">
              <button type="button" data-toggle-pass="convlock-setup-conf" onclick="togglePasswordVisibility('convlock-setup-conf', this)" aria-label="Show password" aria-pressed="false" class="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
                <i class="far fa-eye text-xs"></i>
              </button>
            </div>
          </div>
          <p id="convlock-setup-error" class="hidden text-xs font-semibold text-rose-500 text-center"></p>
          <button id="btn-convlock-save" type="button" onclick="submitConvLockPassword()" class="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold active:scale-[0.98] transition shadow-lg shadow-blue-600/20">Confirm &amp; Choose Chats</button>
        </div>
      </div>
    </div>
  </div>

  <!-- CONVERSATION LOCK — DISABLE CONFIRM SHEET -->
  <div id="sheet-convlock-disable" data-bottom-sheet class="fixed inset-0 z-[266] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-3.5">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="text-center space-y-1">
        <h3 class="text-base font-black name-font">Turn Off Conversation Lock</h3>
        <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Enter your Conversation Lock password to unlock all chats.</p>
      </div>
      <div class="relative">
        <input id="convlock-disable-pass" type="password" autocomplete="current-password" placeholder="Conversation Lock password" onkeydown="if(event.key==='Enter')disableConvLockFromSheet()" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-red-500 text-sm font-semibold">
        <button type="button" data-toggle-pass="convlock-disable-pass" onclick="togglePasswordVisibility('convlock-disable-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
          <i class="far fa-eye text-xs"></i>
        </button>
      </div>
      <p id="convlock-disable-error" class="hidden text-[11px] font-semibold text-rose-500 text-center"></p>
      <div class="space-y-2">
        <button type="button" onclick="disableConvLockFromSheet()" class="w-full py-3.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-sm font-extrabold active:scale-[0.98] transition">Turn Off</button>
        <button type="button" onclick="closeBottomSheet('sheet-convlock-disable')" class="w-full py-2.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold">Cancel</button>
      </div>
    </div>
  </div>

  <!-- CONVERSATION LOCK — STEP 3: PICKER SHEET (STICKY SEARCH BAR ONLY AT TOP, MAX 3) -->
  <div id="sheet-convlock-picker" data-bottom-sheet class="fixed inset-0 z-[264] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] pb-safe max-h-[82vh] flex flex-col overflow-hidden">
      <div class="sticky top-0 z-10 bg-[var(--sy-surface)] px-4 pt-3 pb-3 border-b border-[var(--sy-border)] shrink-0">
        <div class="relative">
          <input id="convlock-picker-search" type="search" inputmode="search" placeholder="Search conversations..." oninput="filterConvLockPicker()" class="w-full py-2.5 pl-9 pr-3.5 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-2xl outline-none focus:border-blue-500 text-sm font-semibold">
          <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-[var(--sy-text-muted)] text-xs"></i>
        </div>
      </div>
      <div id="convlock-picker-list" class="flex-1 overflow-y-auto px-4 py-3 space-y-2 min-h-[220px]"></div>
    </div>
  </div>

  <!-- CONVERSATION LOCK — UNLOCK PROMPT WHEN OPENING A LOCKED CHAT -->
  <div id="sheet-convlock-unlock" data-bottom-sheet class="fixed inset-0 z-[270] bg-black/75 hidden flex items-end justify-center">
    <div class="sy-sheet-panel w-full max-w-md bg-[var(--sy-surface)] text-[var(--sy-text)] rounded-t-3xl border-t border-[var(--sy-border)] p-5 pb-safe space-y-4">
      <div data-sheet-handle class="w-12 h-1.5 rounded-full bg-[var(--sy-border)] mx-auto cursor-grab"></div>
      <div class="text-center space-y-1">
        <div class="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 text-amber-400 flex items-center justify-center text-lg">
          <i class="fas fa-lock"></i>
        </div>
        <h3 id="convlock-unlock-name" class="text-base font-black name-font truncate">Locked Conversation</h3>
        <p class="text-[11.5px] text-[var(--sy-text-secondary)]">Enter your Conversation Lock password to open.</p>
      </div>
      <div class="relative">
        <input id="convlock-unlock-pass" type="password" autocomplete="current-password" placeholder="Enter lock password" onkeydown="if(event.key==='Enter')submitUnlockConversation()" class="w-full p-3.5 pr-11 bg-[var(--sy-bg)] border border-[var(--sy-border)] rounded-xl outline-none focus:border-blue-500 text-sm font-semibold">
        <button type="button" data-toggle-pass="convlock-unlock-pass" onclick="togglePasswordVisibility('convlock-unlock-pass', this)" aria-label="Show password" aria-pressed="false" class="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] transition">
          <i class="far fa-eye text-xs"></i>
        </button>
      </div>
      <p id="convlock-unlock-error" class="hidden text-[11px] font-semibold text-rose-500 text-center"></p>
      <div class="space-y-2">
        <button type="button" onclick="submitUnlockConversation()" class="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold active:scale-[0.98] transition">Unlock &amp; Open</button>
        <button type="button" onclick="cancelUnlockConversation()" class="w-full py-2.5 rounded-xl bg-[var(--sy-surface-muted)] text-xs font-bold">Cancel</button>
      </div>
    </div>
  </div>
`;
}
