export type ThemeMode = 'dark' | 'light';

export type MainTab = 'home' | 'chats' | 'reels' | 'profile' | 'settings';

export type SubPage =
  | 'notifications'
  | 'support'
  | 'report'
  | 'about'
  | 'contact'
  | 'disclaimer'
  | 'privacy'
  | 'terms';

export type ToastType = 'info' | 'success' | 'warning' | 'error' | 'loading';

export interface UserWarning {
  active: boolean;
  level: 1 | 2;
  reason?: string;
  timestamp: number;
}

export type ProfileVisibility = 'public' | 'contacts' | 'private';

export interface UserProfile {
  uid: string;
  name: string;
  username: string;
  phone: string;
  email: string;
  bio: string;
  pfp: string;
  coverPhoto?: string;
  followingVisibility?: ProfileVisibility;
  postsVisibility?: ProfileVisibility;
  phoneVisibility?: ProfileVisibility;
  emailVisibility?: ProfileVisibility;
  whoCanFollow?: 'everyone' | 'contacts' | 'nobody';
  joined: number;
  usernameChangedAt?: number;
  phoneChangedAt?: number;
  emailChangedAt?: number;
  isVerified?: boolean;
  channelLink?: string;
  blocked_until?: number;
  lastProcessedSuspension?: number;
  permanentlyDisabled?: boolean;
  warning?: UserWarning | null;
  twoFactorEnabled?: boolean;
  emailVerified?: boolean;
  verifiedEmail?: string;
  emailVerifiedAt?: number;
  emailChangeAllowedAt?: number;
  /** Legacy plaintext field migrated lazily on server sign-in; never created by new code */
  two_factor_pass?: string | null;
}

export interface BroadcastChannelConfig {
  name: string;
  username: string;
  bio: string;
  pfp: string;
  phone: string;
  email: string;
  isVerified: boolean;
  channelLink: string;
}

export interface FeatureLimitsConfig {
  post_setting?: string | number;
  post_disabled?: boolean;
  story_setting?: string | number;
  story_disabled?: boolean;
}

export interface PostReelAudio {
  id: string;
  title: string;
  artist?: string;
  url?: string;
}

export type PostPhotoLayout = 'grid' | 'split-v' | 'split-h' | 'hero-top' | 'mosaic' | 'carousel';

export interface PostRecord {
  postId: string;
  authorUid: string;
  caption?: string;
  type: 'text' | 'image' | 'video' | 'reel';
  url?: string;
  mediaUrls?: string[];
  photoLayout?: PostPhotoLayout;
  thumbnail?: string;
  time: number;
  likesCount?: number;
  commentsCount?: number;
  isReel?: boolean;
  visibility?: ProfileVisibility;
  feeling?: string;
  location?: string;
  reelAudio?: PostReelAudio | null;
  authorName?: string;
  authorUsername?: string;
  authorPfp?: string;
  authorVerified?: boolean;
  archived?: boolean;
  archivedAt?: number;
}

export interface CommentRecord {
  commentId: string;
  uid: string;
  name: string;
  pfp: string;
  text: string;
  isVerified?: boolean;
  time: number;
}

export type StoryEffectId = 'normal' | 'warm' | 'vivid' | 'vintage' | 'bw' | 'cool';

export interface StoryTextOverlay {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  fontFamily: string;
  color: string;
  hasBg: boolean;
}

export interface StoryStickerItem {
  id: string;
  emoji: string;
  x: number;
  y: number;
  size: number;
}

export interface StoryRecord {
  storyId: string;
  uid: string;
  url: string;
  type: 'image' | 'video';
  thumbnail?: string;
  musicUrl?: string;
  musicTitle?: string;
  caption?: string;
  effect?: StoryEffectId;
  location?: string;
  textOverlay?: StoryTextOverlay | null;
  stickers?: StoryStickerItem[];
  durationSec?: number;
  time: number;
  archived?: boolean;
  archivedAt?: number;
}

export interface StoryChainUser {
  uid: string;
  user: UserProfile;
  stories: Array<[string, StoryRecord]>;
}

export interface ChatSummary {
  partnerUid: string;
  name: string;
  pfp: string;
  lastMsg: string;
  time: number;
  pinned?: boolean;
  muted?: boolean;
  unread?: boolean;
  archived?: boolean;
  archivedAt?: number;
}

export type RichChatMediaType =
  | 'image'
  | 'video'
  | 'audio'
  | 'file'
  | 'sticker'
  | 'gif'
  | 'location'
  | 'article'
  | 'contact';

export interface MessageReplyPreview {
  key: string;
  senderUid: string;
  senderName: string;
  text: string;
  mediaType?: RichChatMediaType;
}

export interface ChatMessage {
  key?: string;
  sender: string;
  text: string;
  type?: 'text' | 'call_log';
  callStatus?: 'missed' | 'ended' | 'declined';
  callMode?: 'audio' | 'video';
  callDurationSec?: number;
  mediaUrl?: string | null;
  mediaType?: RichChatMediaType | null;
  fileName?: string | null;
  fileSize?: number | null;
  fileExt?: string | null;
  articleTitle?: string | null;
  articleBody?: string | null;
  locationLat?: number | null;
  locationLng?: number | null;
  locationLabel?: string | null;
  contactUid?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactPfp?: string | null;
  stickerEmoji?: string | null;
  stickerLabel?: string | null;
  gifId?: string | null;
  gifLabel?: string | null;
  time: number;
  status: 'sent' | 'delivered' | 'seen';
  reactions?: Record<string, string>;
  replyTo?: MessageReplyPreview | null;
  forwarded?: boolean;
  isDeleted?: boolean;
  expiresAt?: number;
  viewOnce?: boolean;
  viewOnceOpened?: boolean;
  viewOnceOpenedBy?: Record<string, boolean>;
}

export interface MemberRestriction {
  always: boolean;
  until: number;
}

export interface GroupRecord {
  id: string;
  name: string;
  description?: string;
  pfp: string;
  owner: string;
  createdAt?: number;
  lastMsg?: string;
  time?: number;
  secure?: boolean;
  isVerified?: boolean;
  members?: Record<string, boolean>;
  admins?: Record<string, boolean>;
  restrictions?: Record<string, MemberRestriction>;
}

export interface BlueTickRequest {
  uid?: string;
  groupId?: string;
  name?: string;
  details: string;
  status: 'pending' | 'approved' | 'rejected';
  time: number;
  rejected_time?: number;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  actorUid?: string;
  actorName?: string;
  actorPfp?: string;
  type: 'reaction' | 'comment' | 'follow' | 'message' | 'security' | 'system' | 'verification';
  title: string;
  body: string;
  targetId?: string;
  read: boolean;
  createdAt: number;
}

export interface ReportRecord {
  id?: string;
  reporterUid: string;
  targetType: 'user' | 'post' | 'message' | 'group' | 'bug';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  createdAt: number;
}

export interface SupportTicketRecord {
  id?: string;
  uid: string;
  subject: string;
  category: string;
  message: string;
  status: 'open' | 'answered' | 'closed';
  createdAt: number;
}

export interface UserSessionRecord {
  sessionId: string;
  uid: string;
  deviceLabel: string;
  browser: string;
  platform: string;
  ipMasked?: string;
  createdAt: number;
  lastActiveAt: number;
  revoked?: boolean;
}

export interface SecurityEventRecord {
  id: string;
  uid: string;
  type: 'login_success' | 'login_failed' | 'chat_lock_changed' | 'chat_lock_failed' | '2fa_changed' | 'sessions_revoked' | 'password_changed';
  summary: string;
  deviceLabel?: string;
  createdAt: number;
}

export interface CallRecord {
  callId: string;
  callerId: string;
  callerName: string;
  callerPfp: string;
  receiverId: string;
  type: 'audio' | 'video';
  status: 'calling' | 'ringing' | 'active' | 'declined' | 'ended';
  offer?: { type: RTCSdpType; sdp: string };
  answer?: { type: RTCSdpType; sdp: string };
  callerCameraOn?: boolean;
  receiverCameraOn?: boolean;
  timestamp: number;
}

export interface PresenceStatus {
  state: 'online' | 'offline';
  lastChanged?: number;
}

export interface SavedCollectionItem {
  postId: string;
  authorUid: string;
  savedAt: number;
  caption?: string;
  type?: PostRecord['type'];
  url?: string;
  thumbnail?: string;
  authorName?: string;
  authorPfp?: string;
}

export interface SavedCollection {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  items: Record<string, SavedCollectionItem>;
}
