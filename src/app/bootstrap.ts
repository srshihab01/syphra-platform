import { onAuthStateChanged } from 'firebase/auth';
import { appState } from './state';
import { renderAppShellHtml } from './template';
import {
  checkUser,
  configureAuthHooks,
  filterCountryPicker,
  handleAuthAction,
  handleSignupPhoneInput,
  handleSuspensionLogout,
  logout,
  openCommunityGuidelines,
  openCountryPickerSheet,
  openWarningDetailsModal,
  retryAppLoading,
  selectSignupCountry,
  showAuthScreen,
  toggleAuthMode,
  togglePasswordVisibility,
} from '../auth/auth';
import {
  bindProfileTabLongPress,
  closeAccountsSubPage,
  closeProfileAccountPopover,
  hideAddAccountForm,
  openAccountsSubPage,
  openProfileAccountPopover,
  promptSwitchAccount,
  registerCurrentAccountInSwitcher,
  removeSavedAccount,
  renderAccountSubPageAccounts,
  renderSettingsTopAccounts,
  showAddAccountForm,
  submitAddOrSwitchAccount,
  syncSavedAccountsBadge,
} from '../auth/accounts';
import {
  callBackUser,
  cleanupCallState,
  declineCall,
  endCall,
  handleCallScreenTap,
  initIncomingCallsListener,
  initiateCall,
  setupCallTouchControls,
  switchCamera,
  toggleCallCamera,
  toggleCallMute,
  toggleCallSpeaker,
  toggleScreenShare,
  unlockCallAudio,
} from '../calls/calls';
import {
  applyChatBubbleThemeToDocument,
  closeChatBubbleThemePage,
  openChatBubbleThemePage,
  saveSelectedChatBubbleTheme,
  selectPreviewBubbleTheme,
} from '../chat/bubbleThemes';
import {
  clearAllConversations,
  clearMessagesFromChatConversationOptions,
  clearReplyPreview,
  closeAppMediaModal,
  closeChat,
  closeChatsDropdownMenus,
  configureChatHooks,
  deleteChatFromConversationOptions,
  deleteSelectedMessage,
  downloadActivePreviewMedia,
  downloadChatMedia,
  executeSingleChatClear,
  filterActiveChatMessages,
  filterLocalChats,
  handleChatHeaderClick,
  initChatDropdownDismissHandlers,
  leaveGroupFromChatConversationOptions,
  loadChatList,
  loadOlderChatMessages,
  markAllChatsAsRead,
  openAppMediaModal,
  openBlockedUsersFromMenu,
  openChat,
  openChatConversationOptions,
  openChatMediaFullview,
  openFullscreenVideoPreview,
  openPhotoGalleryPreview,
  openChatThemeModal,
  openForwardMessageSheet,
  openInfoFromChatConversationOptions,
  openMessageReactionPanel,
  openReactionDetailsModal,
  openSingleChatClearSheet,
  openViewOnceChatMedia,
  quickHeartMessage,
  replyToSelectedMessage,
  scrollToChatMessage,
  sendMessage,
  setChatTheme,
  setupChatInputAndMediaHandlers,
  submitMessageReaction,
  toggleBlockFromChatConversationOptions,
  toggleBlockUser,
  toggleChatMenu,
  toggleChatsDropdownMenu,
  toggleInChatSearch,
  toggleLocalChatsSearch,
  toggleMuteChatConversation,
  togglePendingChatViewOnce,
  retryPendingChatMedia,
  toggleArchiveChatConversation,
  togglePinChatConversation,
  toggleUnreadChatConversation,
  toggleUnreadChatsFilter,
  triggerThemeGallery,
} from '../chat/chat';
import {
  closeLanguageSettingsPage,
  filterLanguageSettingsList,
  initI18n,
  openLanguageSettingsPage,
  setAppLanguage,
} from '../i18n/i18n';
import {
  backspaceChatInput,
  closeChatAttachSheet,
  closeChatEmojiDrawer,
  insertEmojiIntoChatInput,
  openChatAttachSheet,
  selectEmojiCategory,
  sendCuratedGif,
  sendCuratedSticker,
  sendGalleryQuickItem,
  setGalleryExpanded,
  switchEmojiDrawerTab,
  toggleChatEmojiDrawer,
  triggerAttachGalleryPicker,
  triggerAttachGenericFilePicker,
} from '../chat/chatComposer';
import { closeBottomSheet, initBottomSheets, openBottomSheet } from '../components/bottomSheet';
import { openCustomSelectSheet, selectCustomOption } from '../components/customSelect';
import { dismissGlobalToast, showToast } from '../components/toast';
import { auth, initFirebaseClient } from '../firebase/client';
import {
  addMemberToActiveGroup,
  applyMemberRestriction,
  closeGroupProfileModal,
  closeGroupSettingsPage,
  configureGroupsHooks,
  openAdminPopup,
  openCreateGroupModal,
  openGroupEditInfoModal,
  openGroupMemberListModal,
  openGroupOwnerBlueTickModal,
  openGroupProfile,
  closeMyGroupsSheet,
  openMyGroupsSheet,
  openGroupSettingsPage,
  performGroupUserSearch,
  removeGroupMember,
  saveEditedGroupInfo,
  selectRestrictMember,
  setupGroupPfpHandler,
  shareActiveGroupLink,
  submitCreateGroup,
  submitGroupBlueTickRequest,
  switchGpProfileSubTab,
  toggleGroupAdminRole,
  toggleGroupSecureOnServer,
  triggerGroupPfpUpload,
  unrestrictGroupMember,
  verifyGroupAuthority,
} from '../groups/groups';
import {
  bindPwaInstallPromptListener,
  configureNavigationHooks,
  navigateFromDrawer,
  openDrawer,
  setupNavigationInteractions,
  switchTab,
} from '../navigation/navigation';
import {
  closeNotificationsPage,
  configureNotificationsHooks,
  markAllNotificationsRead,
  openNotificationsPage,
} from '../notifications/notifications';
import { openInfoPage, openReportPage, openSupportPage, submitSupportTicket, submitUserReport } from '../pages/subpages';
import {
  closeGuestPublicViewer,
  copyGuestPublicViewerLink,
  openGuestPublicViewer,
  proceedFromGuestViewerToSignIn,
} from '../pages/publicViewer';
import { loadAppConfig } from '../services/appConfig';
import { applyAppFontSize } from '../utils/preferences';
import { areHapticsEnabled, setHapticsEnabled, triggerHaptic } from '../utils/haptics';
import { parseShareRoute } from '../utils/shareLinks';
import { get, ref } from 'firebase/database';
import { rtdb } from '../firebase/client';
import {
  clearCreatePostFeeling,
  clearCreatePostLocation,
  clearCreatePostMedia,
  closeCreatePostPage,
  configurePostsHooks,
  copyCurrentShareLink,
  deletePostComment,
  deleteCurrentPost,
  toggleArchiveCurrentPost,
  editCurrentPostCaption,
  hasLoadedFeedSuccessfully,
  hydratePersistentUsersCache,
  insertPostEmoji,
  loadHomeFeed,
  openPostDetail,
  openPostOptionsSheet,
  openPostReactionPicker,
  openPostReportSheet,
  canAutoplayInContext,
  openPostSelectorModal,
  openSharePostSheet,
  pauseAllFeedVideos,
  registerBackgroundAudioPauser,
  removeCreatePostPhotoAt,
  selectCreatePostFeeling,
  selectCreatePostLocation,
  selectCreatePostPrivacy,
  selectCreatePostReelAudio,
  setCreatePostPhotoLayout,
  selectPostReportReason,
  setupPostMediaHelpers,
  submitPostComment,
  submitPostReport,
  submitUnifiedPost,
  subscribeMyFollowsRealtime,
  syncAuthorIdentityToOwnPosts,
  toggleCreatePostPrivacyMenu,
  toggleCreatePostTool,
  togglePostReaction,
  triggerPostMediaPicker,
} from '../posts/posts';
import {
  configureCollectionsHooks,
  createCollectionAndSaveActivePost,
  createCollectionFromSettings,
  handleCollectionsBackClick,
  openSaveToCollectionSheet,
  openSavedCollectionsSubPage,
  syncSavedCollectionsFromServer,
} from '../posts/collections';
import {
  backToAccountEmailStep1,
  checkUsernameAvailabilityLive,
  closeAvatarCropModal,
  closeCoverCropModal,
  closeUserProfileModal,
  configureProfileHooks,
  loadMyProfile,
  onAvatarCropZoomChange,
  onCoverCropZoomChange,
  openAccountEmailSheet,
  openAccountFieldSheet,
  openAvatarCropModal,
  openBlueTickRequestModal,
  openEditInfoModal,
  openMyFollowsModal,
  openMyUserProfile,
  openReportFromProfile,
  pasteAccountEmailOtp,
  profileStartChat,
  resendAccountEmailOtp,
  saveAccountSingleField,
  saveCroppedAvatarPhoto,
  saveCroppedCoverPhoto,
  saveEditedInfo,
  handleProfileAvatarTap,
  handleProfileCoverTap,
  setupCoverUploadHandler,
  setupPfpUploadHandler,
  shareMyProfileLink,
  shareViewedProfileLink,
  submitAccountEmailStep1,
  submitAccountEmailVerifyOtp,
  submitBlueTickRequest,
  switchProfileSubTab,
  switchUpProfileSubTab,
  toggleFollowUser,
  verifyMyAccountEmail,
  viewUserProfile,
} from '../profile/profile';
import {
  closeSelfProfileMenu,
  closeUserProfileMenu,
  copyProfileLinkOnly,
  copyQrProfileLink,
  copyShareSheetLink,
  downloadProfileQrPng,
  openAboutAccountSheet,
  openBlockedAccountsFromMenu,
  openFollowPrivacySheet,
  openArchivedChatFromArchive,
  openProfileArchiveSheet,
  unarchiveChatFromArchive,
  openProfileInsightsSheet,
  openProfileQrSheet,
  openSelfProfileMenu,
  openUserProfileMenu,
  deleteArchivedItem,
  restoreArchivedItem,
  restoreArchivedPost,
  saveFollowPrivacySettings,
  shareMyProfileMenuAction,
  shareProfileToPlatform,
  shareViewedProfileMenuAction,
  switchArchiveTab,
  toggleBlockViewedProfile,
  toggleMuteViewedProfile,
} from '../profile/profileMenus';
import {
  closeProfileInsightsPage,
  openInsightPostDetail,
  selectInsightsDay,
  setInsightsRange,
  toggleInsightsChartSeries,
} from '../profile/profileInsights';
import {
  handleReelOptionAction,
  hideHomeReelsShelf,
  loadReelsFeed,
  openReelFromHomeShelf,
  openReelOptionsSheet,
  resumeActiveReelIfVisible,
  setReelAudioLanguage,
  setReelPlaybackSpeed,
  setReelQuality,
  toggleHomeReelsShelfMenu,
  toggleReelClearMode,
  toggleReelOptionsSubPanel,
} from '../reels/reels';
import { configureSearchHooks, performSearch, setSearchMode, setupSearchHandlers, toggleSearch } from '../search/search';
import {
  backToForgotPasswordStep1,
  cancel2FAForm,
  cancelChatLockForm,
  cancelChatUnlockVerify,
  challengePasscodeSecurity,
  confirmDisable2FAWithPasscode,
  confirmDisableChatLockWithPasscode,
  confirmResetPasscodeWithAccountPassword,
  cycleChatLockAutoTimer,
  disable2FA,
  disableChatLock,
  logoutFrom2FA,
  open2FASetupModal,
  openChatLockSetup,
  openDisable2FASheet,
  openDisableChatLockSheet,
  openForgotPasswordSheet,
  openPrivacySecurityModal,
  openRecoveryEmailSheet,
  openResetPasscodeSheet,
  openSecurityCenter,
  openVerifyEmailOtpSheet,
  pasteVerifyEmailOtp,
  refreshChatLockStatus,
  removeVerifiedAccountEmail,
  requireChatUnlock,
  resendForgotPasswordOtp,
  resendVerifyEmailOtp,
  revokeOtherSessions,
  revokeSingleSession,
  save2FASettings,
  saveRecoveryEmailAction,
  saveSecureSettings,
  sendResetEmailFromPasscodeSheet,
  show2FAForm,
  showChatLockForm,
  submit2FAVerification,
  submitChatUnlockVerify,
  submitForgotPasswordConfirmOtp,
  submitForgotPasswordEmail,
  submitForgotPasswordVerifyOtp,
  submitNewChatLockPassword,
  submitPasswordChallenge,
  submitVerifyEmailOtp,
  toggleOnlineStatusVisibility,
  toggleSelfDestructFromChatLock,
  updatePasswordAction,
  verify2FAAccountGate,
  verifyChatLockAccountGate,
  verifyRecoveryEmail,
} from '../security/security';
import {
  cancelUnlockConversation,
  closeConvLockSetupPage,
  disableConvLockFromSheet,
  filterConvLockPicker,
  openConversationLockFlow,
  openConvLockPickerSheet,
  openDisableConvLockConfirmSheet,
  submitConvLockPassword,
  submitUnlockConversation,
  switchConvLockToChangePassword,
  toggleConversationLockItem,
  verifyConvLockAccountGate,
} from '../security/convLock';
import {
  clearLocalAppCache,
  closeSettingsSubPage,
  cycleStorageAutoDownload,
  cycleStorageUploadQuality,
  exportMyAccountData,
  initSettingsCustomSelects,
  openBlockedUsersFromPrivacy,
  openFaqDoc,
  toggleDataSaverMode,
  openNotificationsFromSettings,
  openPrivacyActions,
  openReportFromSettings,
  openSettingsSubPage,
  openSupportFromSettings,
  backToDeleteAccountStep1,
  confirmDeleteMyAccountWithOtp,
  confirmDeleteMyAccountWithPassword,
  requestDeleteMyAccount,
  resendDeleteAccountOtp,
  saveAppearancePreference,
  saveHomeFollowPreference,
  saveNotificationPreference,
  savePrivacyPreference,
  saveProfileVisibilitySetting,
  selectAppFontSize,
  selectAppearanceTheme,
  shareSyphraApp,
  toggleAppearanceThemeSwitch,
  submitVerificationFromSubPage,
  syncTelegramSettingsOverview,
  toggleSelfDestructFromPrivacy,
} from '../settings/settings';
import {
  addAnotherStoryFromViewer,
  addStorySticker,
  clearPendingStoryMusic,
  clearStoryLocationTag,
  closeStoryCreator,
  closeStoryView,
  configureStoriesHooks,
  archiveActiveOwnStory,
  deleteActiveOwnStory,
  handleStoryTap,
  invalidateStoriesCache,
  loadStoriesBar,
  openMyStoryChain,
  openStoryByTarget,
  openStoryChainAt,
  openStoryCreatorToolSheet,
  openStoryInsightsSheet,
  openStoryShareSheet,
  openStoryTextEditor,
  pauseActiveStoryForBackground,
  reactToStory,
  resetStoryMediaPicker,
  saveStoryTextEditor,
  selectStoryEffect,
  selectStoryLocationTag,
  selectStoryPresetAudio,
  selectStoryTextColor,
  selectStoryTextFont,
  sendStoryPrivateReply,
  setupChatsStorySwipeGesture,
  setupStoryFileHandlers,
  setupStoryViewerHandlers,
  shareStoryFromCreator,
  startStoryUploadFlow,
  switchStoryInsightsTab,
  toggleStoriesExpand,
  toggleStoryMute,
  toggleStoryReactionTray,
  toggleStoryTextBg,
  triggerStoryCreatorPicker,
} from '../stories/stories';
import { applyAppTheme, getSavedTheme } from '../styles/theme';
import { openSafeFilePicker } from '../utils/media';
import { initNetworkGuard } from '../utils/network';
import { buildAvatarFallback } from '../utils/sanitize';

let previousOnlineState: boolean | null = null;

function setupConnectivityBanner(): void {
  const updateBanner = () => {
    const banner = document.getElementById('fb-connection-banner');
    const text = document.getElementById('connection-banner-text');
    if (!banner || !text) return;

    if (navigator.onLine) {
      if (previousOnlineState === false) {
        banner.classList.remove('bg-rose-600');
        banner.classList.add('bg-emerald-600');
        text.textContent = 'Connection restored.';
        banner.classList.remove('-translate-y-full');
        banner.classList.add('translate-y-0');
        setTimeout(() => {
          banner.classList.add('-translate-y-full');
          banner.classList.remove('translate-y-0');
        }, 2800);
      }
      previousOnlineState = true;
    } else {
      banner.classList.remove('bg-emerald-600');
      banner.classList.add('bg-rose-600');
      text.textContent = 'No Internet Connection.';
      banner.classList.remove('-translate-y-full');
      banner.classList.add('translate-y-0');
      previousOnlineState = false;
    }
  };

  window.addEventListener('online', updateBanner);
  window.addEventListener('offline', updateBanner);
  updateBanner();
}

function closeModal(id: string): void {
  if (id === 'modal-user-profile') {
    closeUserProfileModal();
    return;
  }
  if (id === 'modal-group-profile') {
    closeGroupProfileModal();
    return;
  }
  if (id === 'modal-chat-media-fullview') {
    closeAppMediaModal();
    return;
  }
  document.getElementById(id)?.classList.add('hidden');
}

function closeSubPage(id: string): void {
  document.getElementById(id)?.classList.add('hidden');
  appState.activeSubPage = null;
}

async function promptStoragePermission(target: 'pfp' | 'cover' | 'post' | 'story' | 'chat-media'): Promise<void> {
  if (target === 'chat-media' && appState.activeChatId === 'nexgen_broadcast') {
    showToast('Media sharing is disabled in this read-only channel.', 'warning');
    return;
  }
  if (target === 'post') {
    await openPostSelectorModal('image');
    return;
  }
  if (target === 'story') {
    await startStoryUploadFlow();
    return;
  }
  if (target === 'pfp') {
    const el = document.getElementById('pfp-file-input') as HTMLInputElement | null;
    openSafeFilePicker(el);
    return;
  }
  if (target === 'cover') {
    const el = document.getElementById('cover-file-input') as HTMLInputElement | null;
    openSafeFilePicker(el);
    return;
  }
  if (target === 'chat-media') {
    const el = document.getElementById('chat-file-input') as HTMLInputElement | null;
    openSafeFilePicker(el);
  }
}

function exposeWindowBridge(): void {
  const api: Record<string, unknown> = {
    // Auth & core
    showAuthScreen,
    toggleAuthMode,
    togglePasswordVisibility,
    handleAuthAction,
    handleSignupPhoneInput,
    openCountryPickerSheet,
    filterCountryPicker,
    selectSignupCountry,
    retryAppLoading,
    logout,
    handleSuspensionLogout,
    openWarningDetailsModal,
    openCommunityGuidelines,
    closeModal,
    closeSubPage,
    openBottomSheet,
    closeBottomSheet,
    openCustomSelectSheet,
    selectCustomOption,
    dismissGlobalToast,
    triggerHaptic,
    setHapticsEnabled,
    areHapticsEnabled,
    promptStoragePermission,
    // Navigation & drawer subpages
    switchTab,
    openDrawer,
    navigateFromDrawer,
    closeNotificationsPage,
    markAllNotificationsRead,
    submitSupportTicket,
    submitUserReport,
    // Posts & Reels
    openPostSelectorModal,
    closeCreatePostPage,
    clearCreatePostMedia,
    triggerPostMediaPicker,
    removeCreatePostPhotoAt,
    toggleCreatePostPrivacyMenu,
    selectCreatePostPrivacy,
    toggleCreatePostTool,
    insertPostEmoji,
    selectCreatePostFeeling,
    clearCreatePostFeeling,
    selectCreatePostLocation,
    clearCreatePostLocation,
    selectCreatePostReelAudio,
    setCreatePostPhotoLayout,
    submitUnifiedPost,
    openPostDetail,
    openPostOptionsSheet,
    openPostReportSheet,
    selectPostReportReason,
    submitPostReport,
    submitPostComment,
    deletePostComment,
    editCurrentPostCaption,
    deleteCurrentPost,
    toggleArchiveCurrentPost,
    togglePostReaction,
    openPostReactionPicker,
    openSharePostSheet,
    copyCurrentShareLink,
    openSaveToCollectionSheet,
    createCollectionAndSaveActivePost,
    openSavedCollectionsSubPage,
    handleCollectionsBackClick,
    createCollectionFromSettings,
    // Reels & Home Reels Shelf
    hideHomeReelsShelf,
    loadHomeFeed,
    loadReelsFeed,
    toggleHomeReelsShelfMenu,
    openReelFromHomeShelf,
    openReelOptionsSheet,
    resumeActiveReelIfVisible,
    handleReelOptionAction,
    setReelPlaybackSpeed,
    setReelQuality,
    setReelAudioLanguage,
    toggleReelOptionsSubPanel,
    toggleReelClearMode,
    // Stories
    toggleStoriesExpand,
    openMyStoryChain,
    addAnotherStoryFromViewer,
    archiveActiveOwnStory,
    deleteActiveOwnStory,
    openStoryInsightsSheet,
    switchStoryInsightsTab,
    openStoryChainAt,
    openStoryByTarget,
    handleStoryTap,
    closeStoryView,
    reactToStory,
    toggleStoryMute,
    toggleStoryReactionTray,
    sendStoryPrivateReply,
    openStoryShareSheet,
    clearPendingStoryMusic,
    closeStoryCreator,
    resetStoryMediaPicker,
    triggerStoryCreatorPicker,
    openStoryTextEditor,
    toggleStoryTextBg,
    selectStoryTextColor,
    selectStoryTextFont,
    saveStoryTextEditor,
    openStoryCreatorToolSheet,
    selectStoryEffect,
    selectStoryPresetAudio,
    addStorySticker,
    selectStoryLocationTag,
    clearStoryLocationTag,
    shareStoryFromCreator,
    // Chats
    loadChatList,
    openChat,
    closeChat,
    sendMessage,
    loadOlderChatMessages,
    scrollToChatMessage,
    quickHeartMessage,
    openMessageReactionPanel,
    submitMessageReaction,
    replyToSelectedMessage,
    clearReplyPreview,
    openForwardMessageSheet,
    deleteSelectedMessage,
    openReactionDetailsModal,
    toggleChatMenu,
    closeChatsDropdownMenus,
    handleChatHeaderClick,
    toggleBlockUser,
    openChatThemeModal,
    setChatTheme,
    triggerThemeGallery,
    toggleChatEmojiDrawer,
    closeChatEmojiDrawer,
    switchEmojiDrawerTab,
    selectEmojiCategory,
    insertEmojiIntoChatInput,
    backspaceChatInput,
    sendCuratedGif,
    sendCuratedSticker,
    openChatAttachSheet,
    closeChatAttachSheet,
    setGalleryExpanded,
    triggerAttachGalleryPicker,
    triggerAttachGenericFilePicker,
    sendGalleryQuickItem,
    downloadChatMedia,
    downloadActivePreviewMedia,
    togglePendingChatViewOnce,
    retryPendingChatMedia,
    toggleArchiveChatConversation,
    openViewOnceChatMedia,
    openAppMediaModal,
    closeAppMediaModal,
    openFullscreenVideoPreview,
    openPhotoGalleryPreview,
    openChatMediaFullview,
    toggleLocalChatsSearch,
    filterLocalChats,
    toggleChatsDropdownMenu,
    toggleUnreadChatsFilter,
    openBlockedUsersFromMenu,
    toggleInChatSearch,
    filterActiveChatMessages,
    openSingleChatClearSheet,
    executeSingleChatClear,
    markAllChatsAsRead,
    clearAllConversations,
    openChatConversationOptions,
    togglePinChatConversation,
    toggleMuteChatConversation,
    toggleUnreadChatConversation,
    openInfoFromChatConversationOptions,
    clearMessagesFromChatConversationOptions,
    deleteChatFromConversationOptions,
    toggleBlockFromChatConversationOptions,
    leaveGroupFromChatConversationOptions,
    // Calls
    initiateCall,
    callBackUser,
    declineCall,
    endCall,
    toggleCallMute,
    toggleCallCamera,
    switchCamera,
    toggleCallSpeaker,
    toggleScreenShare,
    unlockCallAudio,
    handleCallScreenTap,
    pauseAllFeedVideos,
    // Profile
    openMyUserProfile,
    closeUserProfileModal,
    viewUserProfile,
    switchProfileSubTab,
    switchUpProfileSubTab,
    verifyMyAccountEmail,
    toggleFollowUser,
    profileStartChat,
    openReportFromProfile,
    openEditInfoModal,
    saveEditedInfo,
    openAccountFieldSheet,
    saveAccountSingleField,
    checkUsernameAvailabilityLive,
    openAccountEmailSheet,
    backToAccountEmailStep1,
    submitAccountEmailStep1,
    submitAccountEmailVerifyOtp,
    resendAccountEmailOtp,
    pasteAccountEmailOtp,
    openMyFollowsModal,
    openBlueTickRequestModal,
    submitBlueTickRequest,
    closeCoverCropModal,
    onCoverCropZoomChange,
    saveCroppedCoverPhoto,
    closeAvatarCropModal,
    onAvatarCropZoomChange,
    saveCroppedAvatarPhoto,
    handleProfileAvatarTap,
    handleProfileCoverTap,
    openSelfProfileMenu,
    closeSelfProfileMenu,
    openUserProfileMenu,
    closeUserProfileMenu,
    copyProfileLinkOnly,
    copyShareSheetLink,
    shareMyProfileMenuAction,
    shareProfileToPlatform,
    shareViewedProfileMenuAction,
    openProfileQrSheet,
    copyQrProfileLink,
    downloadProfileQrPng,
    openProfileArchiveSheet,
    openArchivedChatFromArchive,
    unarchiveChatFromArchive,
    switchArchiveTab,
    restoreArchivedPost,
    restoreArchivedItem,
    deleteArchivedItem,
    openProfileInsightsSheet,
    closeProfileInsightsPage,
    setInsightsRange,
    openInsightPostDetail,
    toggleInsightsChartSeries,
    selectInsightsDay,
    openFollowPrivacySheet,
    saveFollowPrivacySettings,
    openBlockedAccountsFromMenu,
    openAboutAccountSheet,
    toggleMuteViewedProfile,
    toggleBlockViewedProfile,
    // Groups
    openCreateGroupModal,
    openMyGroupsSheet,
    closeMyGroupsSheet,
    submitCreateGroup,
    openGroupProfile,
    closeGroupProfileModal,
    switchGpProfileSubTab,
    openGroupMemberListModal,
    openGroupEditInfoModal,
    saveEditedGroupInfo,
    openGroupSettingsPage,
    closeGroupSettingsPage,
    openGroupOwnerBlueTickModal,
    submitGroupBlueTickRequest,
    openAdminPopup,
    performGroupUserSearch,
    addMemberToActiveGroup,
    removeGroupMember,
    toggleGroupAdminRole,
    selectRestrictMember,
    applyMemberRestriction,
    unrestrictGroupMember,
    toggleGroupSecureOnServer,
    triggerGroupPfpUpload,
    // Search
    toggleSearch,
    setSearchMode,
    performSearch,
    // Security
    challengePasscodeSecurity,
    submitPasswordChallenge,
    openChatLockSetup,
    verifyChatLockAccountGate,
    showChatLockForm,
    cancelChatLockForm,
    cycleChatLockAutoTimer,
    toggleSelfDestructFromChatLock,
    submitNewChatLockPassword,
    openDisableChatLockSheet,
    confirmDisableChatLockWithPasscode,
    disableChatLock,
    submitChatUnlockVerify,
    cancelChatUnlockVerify,
    openConversationLockFlow,
    closeConvLockSetupPage,
    verifyConvLockAccountGate,
    switchConvLockToChangePassword,
    submitConvLockPassword,
    openDisableConvLockConfirmSheet,
    disableConvLockFromSheet,
    openConvLockPickerSheet,
    filterConvLockPicker,
    toggleConversationLockItem,
    submitUnlockConversation,
    cancelUnlockConversation,
    openPrivacySecurityModal,
    updatePasswordAction,
    saveSecureSettings,
    toggleOnlineStatusVisibility,
    open2FASetupModal,
    verify2FAAccountGate,
    show2FAForm,
    cancel2FAForm,
    save2FASettings,
    openDisable2FASheet,
    confirmDisable2FAWithPasscode,
    disable2FA,
    openRecoveryEmailSheet,
    saveRecoveryEmailAction,
    openForgotPasswordSheet,
    submitForgotPasswordEmail,
    backToForgotPasswordStep1,
    resendForgotPasswordOtp,
    submitForgotPasswordVerifyOtp,
    submitForgotPasswordConfirmOtp,
    openVerifyEmailOtpSheet,
    verifyRecoveryEmail,
    resendVerifyEmailOtp,
    pasteVerifyEmailOtp,
    submitVerifyEmailOtp,
    removeVerifiedAccountEmail,
    openLanguageSettingsPage,
    closeLanguageSettingsPage,
    filterLanguageSettingsList,
    selectAppLanguage: (code: string) => {
      setAppLanguage(code);
      closeLanguageSettingsPage();
      showToast('Language updated', 'success');
    },
    openResetPasscodeSheet,
    confirmResetPasscodeWithAccountPassword,
    sendResetEmailFromPasscodeSheet,
    submit2FAVerification,
    logoutFrom2FA,
    openSecurityCenter,
    revokeOtherSessions,
    revokeSingleSession,
    // Telegram Settings & Sub-Pages
    openSettingsSubPage,
    closeSettingsSubPage,
    selectAppearanceTheme,
    toggleAppearanceThemeSwitch,
    openChatBubbleThemePage,
    closeChatBubbleThemePage,
    selectPreviewBubbleTheme,
    saveSelectedChatBubbleTheme,
    openAccountsSubPage,
    closeAccountsSubPage,
    openProfileAccountPopover,
    closeProfileAccountPopover,
    renderSettingsTopAccounts,
    renderAccountSubPageAccounts,
    showAddAccountForm,
    hideAddAccountForm,
    promptSwitchAccount,
    removeSavedAccount,
    submitAddOrSwitchAccount,
    saveNotificationPreference,
    savePrivacyPreference,
    saveAppearancePreference,
    saveHomeFollowPreference,
    saveProfileVisibilitySetting,
    toggleSelfDestructFromPrivacy,
    submitVerificationFromSubPage,
    clearLocalAppCache,
    toggleDataSaverMode,
    cycleStorageAutoDownload,
    cycleStorageUploadQuality,
    openNotificationsFromSettings,
    openSupportFromSettings,
    openReportFromSettings,
    openSupportPage,
    openReportPage,
    openPrivacyActions,
    openFaqDoc,
    selectAppFontSize,
    exportMyAccountData,
    requestDeleteMyAccount,
    confirmDeleteMyAccountWithPassword,
    confirmDeleteMyAccountWithOtp,
    resendDeleteAccountOtp,
    backToDeleteAccountStep1,
    openBlockedUsersFromPrivacy,
    shareSyphraApp,
    shareMyProfileLink,
    shareViewedProfileLink,
    shareActiveGroupLink,
    closeGuestPublicViewer,
    copyGuestPublicViewerLink,
    proceedFromGuestViewerToSignIn,
  };

  Object.entries(api).forEach(([key, fn]) => {
    (window as unknown as Record<string, unknown>)[key] = fn;
  });

  Object.defineProperty(window, 'viewingProfileUid', {
    get: () => appState.viewingProfileUid,
    configurable: true,
  });
}

let globalLongPressBound = false;
let deepLinksHandled = false;

function installGlobalLongPressGuard(): void {
  if (globalLongPressBound || typeof document === 'undefined') return;
  globalLongPressBound = true;
  document.addEventListener(
    'contextmenu',
    (ev) => {
      const target = ev.target as HTMLElement | null;
      if (
        target?.closest('#chats-list .sy-chat-list-row') ||
        target?.closest('#messages-container [data-chat-msg-bubble]') ||
        target?.closest('[id^="feed-like-btn-"]') ||
        target?.closest('#story-love-btn') ||
        target?.closest('input, textarea, [contenteditable="true"]')
      ) {
        return;
      }
      ev.preventDefault();
      ev.stopPropagation();
    },
    { capture: true },
  );

  // Clean whitespace when pasting into email or phone inputs across the entire app
  document.addEventListener(
    'paste',
    (ev) => {
      const target = ev.target as HTMLInputElement | null;
      if (!target || target.tagName !== 'INPUT') return;
      const type = (target.type || '').toLowerCase();
      if (type !== 'email' && type !== 'tel' && target.id !== 'auth-email' && target.id !== 'account-email-input') {
        return;
      }
      const raw = ev.clipboardData?.getData('text');
      if (!raw) return;
      const cleaned = type === 'email' ? raw.replace(/\s+/g, '') : raw.trim();
      if (cleaned !== raw) {
        ev.preventDefault();
        const start = target.selectionStart ?? target.value.length;
        const end = target.selectionEnd ?? target.value.length;
        target.value = `${target.value.slice(0, start)}${cleaned}${target.value.slice(end)}`;
        target.dispatchEvent(new Event('input', { bubbles: true }));
      }
    },
    { capture: true },
  );
}

function setupPasswordErrorClearHandlers(root: ParentNode = document): void {
  const bindings: Array<{ inputIds: string[]; errorId: string }> = [
    { inputIds: ['auth-pass', 'auth-conf-pass'], errorId: 'auth-error-pass' },
    { inputIds: ['setup-chatlock-pass', 'setup-chatlock-conf'], errorId: 'setup-chatlock-error' },
    { inputIds: ['chat-lock-pass-input'], errorId: 'chat-lock-verify-error' },
    { inputIds: ['ps-current-pass', 'ps-new-pass', 'ps-conf-pass'], errorId: 'ps-pass-error' },
    { inputIds: ['setup-2fa-current-pass', 'setup-2fa-new-pass', 'setup-2fa-conf-pass'], errorId: 'setup-2fa-error' },
  ];

  bindings.forEach(({ inputIds, errorId }) => {
    inputIds.forEach((id) => {
      const input = root.querySelector<HTMLInputElement>(`#${id}`);
      if (!input || input.dataset.passErrClearBound === 'true') return;
      input.dataset.passErrClearBound = 'true';
      input.addEventListener('input', () => {
        const errEl = document.getElementById(errorId);
        if (errEl) errEl.classList.add('hidden');
      });
    });
  });
}

function resolveInitialShareRoute() {
  if (typeof window === 'undefined') return null;
  return parseShareRoute(window.location.pathname || '/', window.location.search || '');
}

async function resolveProfileUidByHandle(handle: string): Promise<string | null> {
  const clean = handle.trim().replace(/^@+/, '').toLowerCase();
  if (!clean || !rtdb) return null;
  try {
    const snap = await get(ref(rtdb, `username_index/${clean}`));
    if (snap.exists() && typeof snap.val() === 'string') {
      return snap.val().trim() || null;
    }
    const direct = await get(ref(rtdb, `users/${clean}/name`));
    if (direct.exists()) return clean;
  } catch {
    // ignore lookup errors
  }
  return null;
}

function handleInitialDeepLinks(): void {
  if (deepLinksHandled || typeof window === 'undefined') return;
  deepLinksHandled = true;
  const route = resolveInitialShareRoute();
  if (!route) return;

  if (route.kind === 'story' && route.authorUid) {
    void openStoryByTarget(route.authorUid, route.storyId);
  } else if (route.kind === 'group') {
    openGroupProfile(route.id);
  } else if (route.kind === 'profile' && route.username) {
    void resolveProfileUidByHandle(route.username).then((uid) => {
      if (uid) {
        void viewUserProfile(uid);
      } else {
        void openGuestPublicViewer(route);
      }
    });
  } else if (route.authorUid && route.postId) {
    void openPostDetail(route.postId, route.authorUid);
  } else {
    void openGuestPublicViewer(route);
  }

  if (window.history?.replaceState && window.location.search.includes('__route=')) {
    try {
      const params = new URLSearchParams(window.location.search);
      const cleanPath = params.get('__route') || '/';
      window.history.replaceState({}, document.title, cleanPath);
    } catch {
      // ignore history restriction
    }
  }
}

export async function bootstrapSyphraApp(): Promise<void> {
  applyAppTheme(getSavedTheme());
  applyAppFontSize();
  applyChatBubbleThemeToDocument();
  void loadAppConfig();
  bindPwaInstallPromptListener();

  const mountTarget = document.getElementById('app');
  if (mountTarget) {
    mountTarget.innerHTML = renderAppShellHtml();
  }

  // Pause background videos/Reels when hidden; reopen fresh on Home after leaving app for >= 3s
  if (typeof document !== 'undefined') {
    // Global capture-phase avatar fallback so broken/"none" images never show anywhere
    document.addEventListener(
      'error',
      (ev) => {
        const target = ev.target;
        if (!(target instanceof HTMLImageElement)) return;
        if (target.dataset.avatarFallbackApplied === '1') return;
        const isAvatar =
          target.id === 'prof-img' ||
          target.id === 'home-small-pfp' ||
          target.id === 'nav-profile-img' ||
          target.id === 'drawer-profile-img' ||
          target.id === 'chat-with-img' ||
          target.hasAttribute('data-my-story-avatar') ||
          target.hasAttribute('data-reel-author-pfp') ||
          target.hasAttribute('data-chat-row-img') ||
          target.hasAttribute('data-feed-avatar') ||
          target.classList.contains('rounded-full');
        if (!isAvatar) return;
        target.dataset.avatarFallbackApplied = '1';
        const label =
          target.alt?.trim() ||
          target.dataset.avatarName?.trim() ||
          (target.hasAttribute('data-my-story-avatar') ? appState.myData?.name || '' : '') ||
          'User';
        target.src = buildAvatarFallback(label);
      },
      true,
    );

    registerBackgroundAudioPauser(pauseActiveStoryForBackground);

    // 0ms global media guard: if an async play() resolves after switching tab/page/overlay, halt it instantly
    document.addEventListener(
      'play',
      (ev) => {
        const target = ev.target;
        if (!(target instanceof HTMLVideoElement)) return;
        if (target.id === 'local-video' || target.id === 'remote-video' || target.closest('#modal-call-screen')) return;
        if (target.closest('#modal-story-viewer') || target.closest('#modal-story-creator') || target.closest('#modal-chat-media-fullview')) return;
        const context: 'home' | 'reels' | 'profile' = target.classList.contains('sy-reel-video')
          ? 'reels'
          : target.closest('#tab-profile, #modal-user-profile')
            ? 'profile'
            : 'home';
        if (!canAutoplayInContext(context)) {
          try {
            target.pause();
          } catch {
            // ignore
          }
        }
      },
      true,
    );

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        pauseAllFeedVideos();
        return;
      }
      resumeActiveReelIfVisible();
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        pauseAllFeedVideos();
      });
      window.addEventListener('pageshow', (ev) => {
        if ((ev as PageTransitionEvent).persisted) {
          resumeActiveReelIfVisible();
        }
      });
    }
  }

  exposeWindowBridge();
  initNetworkGuard();
  initBottomSheets();
  bindProfileTabLongPress();
  initSettingsCustomSelects();
  setupNavigationInteractions();
  setupConnectivityBanner();
  setupPostMediaHelpers();
  setupStoryFileHandlers();
  setupStoryViewerHandlers();
  setupChatsStorySwipeGesture();
  setupChatInputAndMediaHandlers();
  initChatDropdownDismissHandlers();
  setupPfpUploadHandler();
  setupCoverUploadHandler();
  setupGroupPfpHandler();
  setupSearchHandlers();
  setupCallTouchControls();
  setupPasswordErrorClearHandlers();
  installGlobalLongPressGuard();

  configureNavigationHooks({
    onLoadChats: () => {
      loadChatList();
    },
    onLoadReels: () => {
      void loadReelsFeed();
    },
    onLoadProfile: () => {
      loadMyProfile();
    },
    onLoadSettings: () => {
      syncTelegramSettingsOverview();
    },
    onPauseVideos: pauseAllFeedVideos,
    onResumeReel: resumeActiveReelIfVisible,
    onCloseChat: closeChat,
    onCloseStory: closeStoryView,
    onCloseCreatePost: closeCreatePostPage,
    onCloseStoryCreator: closeStoryCreator,
    onOpenNotifications: openNotificationsPage,
    onOpenSecurityCenter: () => void openSecurityCenter(),
    onOpenSupport: openSupportPage,
    onOpenReport: () => openReportPage(),
    onOpenCollections: () => openSavedCollectionsSubPage(),
    onOpenMyGroups: () => openMyGroupsSheet(),
    onShareApp: () => void shareSyphraApp(),
    onOpenInfoPage: openInfoPage,
    onRequireChatUnlock: async (onSuccess) => {
      const ok = await requireChatUnlock();
      if (ok) onSuccess();
    },
  });

  configureAuthHooks({
    onShowMain: () => {
      // Stage 0: Hydrate cached real user profiles synchronously so 0ms renders never show placeholders
      hydratePersistentUsersCache();
      if (appState.myData) {
        registerCurrentAccountInSwitcher(appState.myData);
      } else {
        syncSavedAccountsBadge();
      }
      // Stage 1 (Critical Path — start Home, Stories, Chats, and Chat Lock cache prefetch in parallel)
      subscribeMyFollowsRealtime();
      void refreshChatLockStatus().catch(() => undefined);
      initIncomingCallsListener();
      handleInitialDeepLinks();
      loadChatList();

      void Promise.all([loadHomeFeed(), loadStoriesBar()]).finally(() => {
        // Stage 2 (Deferred Idle): Warm saved collections & sync own author identity
        const warmSecondary = () => {
          void syncSavedCollectionsFromServer();
          if (appState.myData) {
            void syncAuthorIdentityToOwnPosts(appState.myData);
          }
        };
        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
          (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback(
            warmSecondary,
            { timeout: 1800 },
          );
        } else {
          setTimeout(warmSecondary, 900);
        }
        // Stage 3 (Lazy On-Demand): Profile & Reels load when the user actually taps Profile or Reels tab
        // (Reels reuses the cached Home feed snapshot so opening Reels costs zero extra posts reads.)
      });
    },
    onConnectionRecovered: () => {
      if (!hasLoadedFeedSuccessfully()) {
        void loadHomeFeed(true);
      }
      void loadStoriesBar(true);
      loadChatList();
    },
    onRefreshChatList: () => loadChatList(),
  });

  configureNotificationsHooks({
    onOpenPost: (postId, authorUid) => void openPostDetail(postId, authorUid),
    onOpenStory: (ownerUid, storyId) => void openStoryByTarget(ownerUid, storyId),
    onOpenProfile: (uid) => void viewUserProfile(uid),
  });

  configurePostsHooks({
    onOpenUserProfile: (uid) => void viewUserProfile(uid),
    onOpenChatFromShare: (uid, name, pfp) => void openChat(uid, name, pfp),
  });

  configureCollectionsHooks({
    onOpenPostDetail: (postId, authorUid) => void openPostDetail(postId, authorUid),
  });

  configureStoriesHooks({
    onOpenUserProfile: (uid) => void viewUserProfile(uid),
  });

  configureChatHooks({
    onOpenUserProfile: (uid) => void viewUserProfile(uid),
    onOpenGroupProfile: (gid) => openGroupProfile(gid),
    onOpenBlockedUsers: () => void openSecurityCenter(),
  });

  configureProfileHooks({
    onStartChat: (uid, name, pfp) => void openChat(uid, name, pfp),
    verifyGroupAdmin: async (gid) => Boolean(await verifyGroupAuthority(gid, 'admin')),
    onStoryPosted: async () => {
      invalidateStoriesCache();
      await loadStoriesBar(true);
    },
  });

  configureGroupsHooks({
    onOpenChat: (gid, name, pfp) => void openChat(gid, name, pfp),
    onOpenUserProfile: (uid) => void viewUserProfile(uid),
    onCropGroupAvatar: (file, groupId) => void openAvatarCropModal(file, { mode: 'group', groupId }),
  });

  configureSearchHooks({
    onOpenUserProfile: (uid) => void viewUserProfile(uid),
    onStartChat: (uid, name, pfp) => void openChat(uid, name, pfp),
    onOpenGroupProfile: (gid) => openGroupProfile(gid),
  });

  // 10s initialization watchdog so the app never gets stuck loading
  setTimeout(() => {
    if (!appState.hasInitializedSucceeded) {
      document.getElementById('loader-normal-container')?.classList.add('hidden');
      document.getElementById('loader-error-container')?.classList.remove('hidden');
    }
  }, 10_000);

  try {
    initI18n();
    await initFirebaseClient();
    initNetworkGuard();
  } catch (err) {
    console.error('Failed to initialize Firebase client from /api/firebase-config:', err);
    const errMsgEl = document.getElementById('loader-error-message');
    if (errMsgEl) {
      errMsgEl.textContent = 'Unable to load app configuration. Please check your connection and retry.';
    }
    document.getElementById('loader-normal-container')?.classList.add('hidden');
    document.getElementById('loader-error-container')?.classList.remove('hidden');
    return;
  }

  onAuthStateChanged(auth, async (user) => {
    if (user) {
      closeGuestPublicViewer();
      await checkUser(user);
    } else {
      appState.hasInitializedSucceeded = true;
      appState.listeners.clearAll();
      cleanupCallState();
      document.getElementById('screen-loading')?.classList.add('hidden');
      document.getElementById('screen-main')?.classList.add('hidden');
      document.getElementById('screen-welcome')?.classList.remove('hidden');

      const guestRoute = resolveInitialShareRoute();
      if (guestRoute && guestRoute.kind !== 'story') {
        void openGuestPublicViewer(guestRoute);
        if (window.history?.replaceState && window.location.search.includes('__route=')) {
          try {
            const params = new URLSearchParams(window.location.search);
            const cleanPath = params.get('__route') || '/';
            window.history.replaceState({}, document.title, cleanPath);
          } catch {
            // ignore history restriction
          }
        }
      }
    }
  });
}
