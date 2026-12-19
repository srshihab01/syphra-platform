import type {
  BroadcastChannelConfig,
  FeatureLimitsConfig,
  MainTab,
  MessageReplyPreview,
  PostRecord,
  ProfileVisibility,
  StoryChainUser,
  SubPage,
  UserProfile,
} from '../types/models';
import { ListenerRegistry, TtlCache } from '../utils/quota';

export const BRAND_FALLBACK_ICON = './assets/brand.png';

export const DEFAULT_BROADCAST_CONFIG: BroadcastChannelConfig = {
  name: 'Syphra Official',
  username: 'syphra_officials',
  bio: 'Official verified Syphra announcements globally.',
  pfp: BRAND_FALLBACK_ICON,
  phone: '+4257',
  email: 'admin@nexgen.com',
  isVerified: true,
  channelLink: 'https://t.me/sr_mods_OFC',
};

export interface AppRuntimeState {
  myData: UserProfile | null;
  currentTab: MainTab;
  activeSubPage: SubPage | null;
  isDrawerOpen: boolean;
  isSignUpMode: boolean;
  isSigningUp: boolean;
  hasInitializedSucceeded: boolean;
  activeChatId: string | null;
  currentChatWithId: string | null;
  currentChatWithName: string;
  currentChatWithPfp: string;
  replyingToMessage: MessageReplyPreview | null;
  currentSearchMode: 'global' | 'newchat';
  currentDetailPostId: string | null;
  currentDetailAuthorUid: string | null;
  viewingProfileUid: string | null;
  viewingProfileUserObj: UserProfile | null;
  activeStoryUserId: string | null;
  activeStoryId: string | null;
  allUsersStoriesChain: StoryChainUser[];
  currentUserChainIndex: number;
  currentStorySubIndex: number;
  isStoriesExpanded: boolean;
  selectedMsgKey: string | null;
  selectedMsgSender: string | null;
  currentlyReactingMsgKey: string | null;
  currentlySharingPostId: string | null;
  currentlySharingAuthorUid: string | null;
  activeGroupId: string | null;
  currentlyRestrictingUid: string | null;
  isChatUnlocked: boolean;
  chatLockToken: string | null;
  currentSessionId: string | null;
  broadcastConfig: BroadcastChannelConfig;
  featureLimits: FeatureLimitsConfig;
  postsRegistry: Record<string, PostRecord>;
  followingUidSet: Set<string>;
  contactUidSet: Set<string>;
  createPostVisibility: ProfileVisibility;
  usersCache: TtlCache<UserProfile>;
  listeners: ListenerRegistry;
}

export const appState: AppRuntimeState = {
  myData: null,
  currentTab: 'home',
  activeSubPage: null,
  isDrawerOpen: false,
  isSignUpMode: false,
  isSigningUp: false,
  hasInitializedSucceeded: false,
  activeChatId: null,
  currentChatWithId: null,
  currentChatWithName: '',
  currentChatWithPfp: '',
  replyingToMessage: null,
  currentSearchMode: 'global',
  currentDetailPostId: null,
  currentDetailAuthorUid: null,
  viewingProfileUid: null,
  viewingProfileUserObj: null,
  activeStoryUserId: null,
  activeStoryId: null,
  allUsersStoriesChain: [],
  currentUserChainIndex: 0,
  currentStorySubIndex: 0,
  isStoriesExpanded: false,
  selectedMsgKey: null,
  selectedMsgSender: null,
  currentlyReactingMsgKey: null,
  currentlySharingPostId: null,
  currentlySharingAuthorUid: null,
  activeGroupId: null,
  currentlyRestrictingUid: null,
  isChatUnlocked: false,
  chatLockToken: null,
  currentSessionId: null,
  broadcastConfig: { ...DEFAULT_BROADCAST_CONFIG },
  featureLimits: {},
  postsRegistry: {},
  followingUidSet: new Set<string>(),
  contactUidSet: new Set<string>(),
  createPostVisibility: 'public',
  usersCache: new TtlCache<UserProfile>(120_000, 400),
  listeners: new ListenerRegistry(),
};
