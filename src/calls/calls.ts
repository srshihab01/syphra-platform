import { get, onValue, push, ref, remove, set, update } from 'firebase/database';
import { appState } from '../app/state';
import { showToast } from '../components/toast';
import { rtdb } from '../firebase/client';
import { getSortedChatRoomId, stopAllVoiceNotePlayback } from '../chat/chat';
import { pauseAllFeedVideos } from '../posts/posts';
import type { CallRecord } from '../types/models';
import { onNetworkOffline, requireOnline, runLockedAction } from '../utils/network';
import { isNotifSoundsEnabled } from '../utils/preferences';
import { buildAvatarFallback, sanitizeUrl } from '../utils/sanitize';

function buildRtcConfig(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const turnUrl = env?.VITE_TURN_URL?.trim();
  if (turnUrl) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      const turnServer: RTCIceServer = { urls };
      const username = env?.VITE_TURN_USERNAME?.trim();
      const credential = env?.VITE_TURN_CREDENTIAL?.trim();
      if (username) turnServer.username = username;
      if (credential) turnServer.credential = credential;
      iceServers.push(turnServer);
    }
  }
  return { iceServers };
}

function findVideoSender(pc: RTCPeerConnection | null): RTCRtpSender | undefined {
  if (!pc) return undefined;
  const byTrack = pc.getSenders().find((s) => s.track?.kind === 'video');
  if (byTrack) return byTrack;
  return pc.getTransceivers?.().find((t) => t.receiver?.track?.kind === 'video')?.sender;
}

let peerConnection: RTCPeerConnection | null = null;
let localStream: MediaStream | null = null;
let screenStream: MediaStream | null = null;
let remoteStream: MediaStream | null = null;
let currentCallId: string | null = null;
let activeCallPartnerId: string | null = null;
let activeCallType: 'audio' | 'video' = 'audio';
let isCallerRole = false;
let isCallConnected = false;
let isLocalFullScreen = false;
let pipPosition: { left: number; top: number } | null = null;
let callDurationSeconds = 0;
let callTimerInterval: ReturnType<typeof setInterval> | null = null;
let ringtoneCtx: AudioContext | null = null;
let ringtoneOsc: OscillatorNode | null = null;
let ringtoneTimer: ReturnType<typeof setInterval> | null = null;
let currentFacingMode: 'user' | 'environment' = 'user';
let isAudioMuted = false;
let isSpeakerBoost = true;
let isVideoEnabled = true;
let isScreenSharing = false;
let callControlsAutoHideTimer: ReturnType<typeof setTimeout> | null = null;
let callControlsHidden = false;
let offlineCallGuardBound = false;
let pendingRemoteCandidates: RTCIceCandidateInit[] = [];
let seenRemoteCandidateKeys = new Set<string>();
let outgoingRingTimeout: ReturnType<typeof setTimeout> | null = null;
let iceRestartAttempted = false;
let iceRestartTimer: ReturnType<typeof setTimeout> | null = null;
let suppressNextAcceptClick = false;
const loggedCallIds = new Set<string>();

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

async function sendCallLogMessage(params: {
  callId: string | null;
  partnerId: string | null;
  callMode: 'audio' | 'video';
  callStatus: 'missed' | 'ended' | 'declined';
  durationSec: number;
}): Promise<void> {
  const myUid = appState.myData?.uid;
  const { callId, partnerId, callMode, callStatus, durationSec } = params;
  if (!myUid || !partnerId || !rtdb) return;
  if (partnerId.startsWith('-') || partnerId === 'nexgen_broadcast') return;
  const dedupeKey = callId ? `${callId}:${callStatus === 'ended' ? 'ended' : 'missed'}` : '';
  if (dedupeKey && loggedCallIds.has(dedupeKey)) return;
  if (dedupeKey) loggedCallIds.add(dedupeKey);

  const roomId = getSortedChatRoomId(myUid, partnerId);
  const modeLabel = callMode === 'video' ? 'Video call' : 'Audio call';
  const durationLabel = durationSec > 0 ? formatCallDuration(durationSec) : '00:00';
  const text =
    callStatus === 'missed'
      ? `Missed ${modeLabel.toLowerCase()}`
      : callStatus === 'declined'
        ? `Declined ${modeLabel.toLowerCase()}`
        : `${modeLabel} • ${durationLabel}`;

  const nowTs = Date.now();
  await push(ref(rtdb, `chats/${roomId}/messages`), {
    sender: myUid,
    text,
    type: 'call_log',
    callStatus,
    callMode,
    callDurationSec: Math.max(0, Math.floor(durationSec)),
    time: nowTs,
    status: 'sent',
  }).catch(() => undefined);

  const partnerSnap = await get(ref(rtdb, `users/${partnerId}`)).catch(() => null);
  const partnerVal = partnerSnap?.exists() ? (partnerSnap.val() as { deletedAt?: number; permanentlyDisabled?: boolean }) : null;
  const partnerActive = Boolean(partnerVal && !partnerVal.deletedAt && !partnerVal.permanentlyDisabled);

  const updates: Promise<unknown>[] = [
    update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), {
      lastMsg: text,
      time: nowTs,
      unread: false,
    }),
  ];
  if (partnerActive) {
    updates.push(
      update(ref(rtdb, `user_chats/${partnerId}/${myUid}`), {
        lastMsg: text,
        time: nowTs,
        unread: true,
      }),
    );
  }
  await Promise.all(updates).catch(() => undefined);
}

export async function callBackUser(partnerUid: string, mode: 'audio' | 'video'): Promise<void> {
  if (!partnerUid || partnerUid.startsWith('-') || partnerUid === 'nexgen_broadcast') return;
  appState.currentChatWithId = partnerUid;
  const cached = appState.usersCache.get(partnerUid);
  if (cached?.name) appState.currentChatWithName = cached.name;
  if (cached?.pfp) appState.currentChatWithPfp = cached.pfp;
  await initiateCall(mode);
}

function clearOutgoingRingTimeout(): void {
  if (outgoingRingTimeout) {
    clearTimeout(outgoingRingTimeout);
    outgoingRingTimeout = null;
  }
}

function addUniqueRemoteTrack(event: RTCTrackEvent): void {
  if (!remoteStream) return;
  const incomingTracks: MediaStreamTrack[] = [];
  if (event.track) incomingTracks.push(event.track);
  event.streams?.[0]?.getTracks().forEach((t) => {
    if (!incomingTracks.some((it) => it.id === t.id)) {
      incomingTracks.push(t);
    }
  });
  incomingTracks.forEach((track) => {
    if (!remoteStream?.getTracks().some((existing) => existing.id === track.id)) {
      remoteStream?.addTrack(track);
    }
  });
  attachRemoteStreams();
}

function clearIceRestartTimer(): void {
  if (iceRestartTimer) {
    clearTimeout(iceRestartTimer);
    iceRestartTimer = null;
  }
}

function attachPeerConnectionGuards(pc: RTCPeerConnection, callId: string): void {
  const triggerIceRecovery = (): void => {
    if (currentCallId !== callId) return;
    const statusLabel = document.getElementById('call-status-label');
    if (!iceRestartAttempted && typeof pc.restartIce === 'function') {
      iceRestartAttempted = true;
      if (statusLabel) statusLabel.textContent = 'Reconnecting...';
      try {
        pc.restartIce();
      } catch {
        // ignore if restartIce is unavailable in this browser state
      }
      clearIceRestartTimer();
      iceRestartTimer = setTimeout(() => {
        iceRestartTimer = null;
        if (currentCallId === callId && (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed')) {
          showToast('Call connection lost', 'warning');
          void endCall();
        }
      }, 4000);
      return;
    }
    showToast('Call connection lost', 'warning');
    void endCall();
  };

  pc.onconnectionstatechange = () => {
    if (currentCallId !== callId) return;
    const statusLabel = document.getElementById('call-status-label');
    if (pc.connectionState === 'connected') {
      clearIceRestartTimer();
      iceRestartAttempted = false;
      isCallConnected = true;
      if (statusLabel) statusLabel.textContent = 'Connected';
      if (!callTimerInterval) startCallTimer();
    } else if (pc.connectionState === 'disconnected') {
      if (statusLabel) statusLabel.textContent = 'Reconnecting...';
    } else if (pc.connectionState === 'failed') {
      triggerIceRecovery();
    }
  };
  pc.oniceconnectionstatechange = () => {
    if (currentCallId !== callId) return;
    if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
      clearIceRestartTimer();
      iceRestartAttempted = false;
    } else if (pc.iceConnectionState === 'failed') {
      triggerIceRecovery();
    }
  };
}

async function flushPendingIceCandidates(): Promise<void> {
  if (!peerConnection || !peerConnection.remoteDescription) return;
  const queued = pendingRemoteCandidates.splice(0);
  for (const cand of queued) {
    await peerConnection.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
  }
}

async function addOrQueueIceCandidate(key: string, cand: RTCIceCandidateInit): Promise<void> {
  if (!peerConnection || seenRemoteCandidateKeys.has(key)) return;
  seenRemoteCandidateKeys.add(key);
  if (!peerConnection.remoteDescription) {
    pendingRemoteCandidates.push(cand);
    return;
  }
  await peerConnection.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
}

export function setCallControlsHidden(hidden: boolean): void {
  callControlsHidden = hidden;
  document.getElementById('modal-call-screen')?.classList.toggle('sy-call-controls-hidden', hidden);
}

function clearCallAutoHideTimer(): void {
  if (callControlsAutoHideTimer) {
    clearTimeout(callControlsAutoHideTimer);
    callControlsAutoHideTimer = null;
  }
}

export function scheduleCallControlsAutoHide(): void {
  clearCallAutoHideTimer();
  // Auto-hide applies STRICTLY to video calls, never audio calls
  if (activeCallType !== 'video') {
    setCallControlsHidden(false);
    return;
  }
  if (!isCallerRole && !isCallConnected) {
    setCallControlsHidden(false);
    return;
  }
  callControlsAutoHideTimer = setTimeout(() => {
    callControlsAutoHideTimer = null;
    if (activeCallType === 'video') {
      setCallControlsHidden(true);
    }
  }, 2000);
}

function startRingtone(): void {
  stopRingtone();
  if (!isNotifSoundsEnabled()) return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    ringtoneCtx = new AudioCtx();
    const beep = () => {
      if (!ringtoneCtx) return;
      const osc = ringtoneCtx.createOscillator();
      const gain = ringtoneCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 440;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ringtoneCtx.destination);
      osc.start();
      osc.stop(ringtoneCtx.currentTime + 0.35);
      ringtoneOsc = osc;
    };
    beep();
    ringtoneTimer = setInterval(beep, 1800);
  } catch {
    // ignore autoplay restriction
  }
}

function stopRingtone(): void {
  if (ringtoneTimer) {
    clearInterval(ringtoneTimer);
    ringtoneTimer = null;
  }
  if (ringtoneOsc) {
    try {
      ringtoneOsc.stop();
    } catch {
      // ignore
    }
    ringtoneOsc = null;
  }
  if (ringtoneCtx) {
    void ringtoneCtx.close().catch(() => undefined);
    ringtoneCtx = null;
  }
}

function startCallTimer(): void {
  if (callTimerInterval) clearInterval(callTimerInterval);
  callDurationSeconds = 0;
  const timerEl = document.getElementById('call-timer-duration');
  timerEl?.classList.remove('hidden');
  callTimerInterval = setInterval(() => {
    callDurationSeconds += 1;
    const mins = String(Math.floor(callDurationSeconds / 60)).padStart(2, '0');
    const secs = String(callDurationSeconds % 60).padStart(2, '0');
    if (timerEl) timerEl.textContent = `${mins}:${secs}`;
  }, 1000);
}

function clearSlotPositionStyles(el: HTMLElement | null): void {
  if (!el) return;
  el.style.left = '';
  el.style.top = '';
  el.style.right = '';
  el.style.bottom = '';
}

function applyPipPositionStyles(el: HTMLElement | null): void {
  if (!el) return;
  if (pipPosition) {
    el.style.left = `${pipPosition.left}px`;
    el.style.top = `${pipPosition.top}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
  } else {
    el.style.left = '';
    el.style.bottom = '';
    el.style.top = '76px';
    el.style.right = '16px';
  }
}

function enterVideoCallFullscreen(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.add('sy-video-call-fullscreen');
  document.body.classList.add('sy-video-call-fullscreen');
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', '#000000');

  try {
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (!document.fullscreenElement) {
      if (typeof el.requestFullscreen === 'function') {
        void Promise.resolve(el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions)).catch(() => undefined);
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        void Promise.resolve(el.webkitRequestFullscreen()).catch(() => undefined);
      }
    }
  } catch {
    // Browser may restrict fullscreen outside a direct gesture
  }
}

function exitVideoCallFullscreen(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.remove('sy-video-call-fullscreen');
  document.body.classList.remove('sy-video-call-fullscreen');
  try {
    const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      void Promise.resolve(document.exitFullscreen()).catch(() => undefined);
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      void Promise.resolve(doc.webkitExitFullscreen()).catch(() => undefined);
    }
  } catch {
    // ignore fullscreen exit failures
  }
}

export function applyVideoCallLayout(): void {
  const videoContainer = document.getElementById('call-video-container');
  const remoteLayer = document.getElementById('call-layer-remote');
  const localLayer = document.getElementById('call-layer-local');
  const camToggleBtn = document.getElementById('btn-call-camera-toggle');
  const switchBtn = document.getElementById('btn-call-switch');
  const screenShareBtn = document.getElementById('btn-call-screenshare');

  const isVideo = activeCallType === 'video';
  videoContainer?.classList.toggle('hidden', !isVideo);
  camToggleBtn?.classList.toggle('hidden', !isVideo);
  switchBtn?.classList.toggle('hidden', !isVideo);
  screenShareBtn?.classList.toggle('hidden', !(isVideo && isCallConnected));

  if (!isVideo) {
    exitVideoCallFullscreen();
    remoteLayer?.classList.add('hidden');
    localLayer?.classList.add('hidden');
    clearCallAutoHideTimer();
    setCallControlsHidden(false);
    return;
  }

  if (!isCallConnected) {
    // Pre-accept / ringing / outgoing: own face is full screen on both caller and incoming receiver
    remoteLayer?.classList.add('hidden');
    clearSlotPositionStyles(remoteLayer);

    if (localLayer) {
      localLayer.classList.remove('hidden', 'sy-call-slot-pip');
      localLayer.classList.add('sy-call-slot-full');
      clearSlotPositionStyles(localLayer);
    }
    return;
  }

  // Connected: default remote is full screen and own face is small draggable PiP; tap swaps!
  if (!remoteLayer || !localLayer) return;
  remoteLayer.classList.remove('hidden');
  localLayer.classList.remove('hidden');

  if (isLocalFullScreen) {
    localLayer.classList.remove('sy-call-slot-pip');
    localLayer.classList.add('sy-call-slot-full');
    clearSlotPositionStyles(localLayer);

    remoteLayer.classList.remove('sy-call-slot-full');
    remoteLayer.classList.add('sy-call-slot-pip');
    applyPipPositionStyles(remoteLayer);
  } else {
    remoteLayer.classList.remove('sy-call-slot-pip');
    remoteLayer.classList.add('sy-call-slot-full');
    clearSlotPositionStyles(remoteLayer);

    localLayer.classList.remove('sy-call-slot-full');
    localLayer.classList.add('sy-call-slot-pip');
    applyPipPositionStyles(localLayer);
  }
}

function updateCallUiForState(status: string, type: 'audio' | 'video', partnerName: string, partnerPfp: string): void {
  const modal = document.getElementById('modal-call-screen');
  const avatarContainer = document.getElementById('call-avatar-container');
  const typeLabel = document.getElementById('call-type-label');
  const statusLabel = document.getElementById('call-status-label');
  const userNameEl = document.getElementById('call-user-name');
  const userPfpEl = document.getElementById('call-user-pfp') as HTMLImageElement | null;
  const preControls = document.getElementById('call-pre-accept-controls');
  const activeControls = document.getElementById('call-active-controls');
  const incomingLabel = document.getElementById('call-incoming-label');
  const localCamPfp = document.getElementById('local-camera-off-pfp') as HTMLImageElement | null;
  const remoteCamPfp = document.getElementById('remote-camera-off-pfp') as HTMLImageElement | null;

  modal?.classList.remove('hidden');
  setCallControlsHidden(false);
  const safePfp = sanitizeUrl(partnerPfp, buildAvatarFallback(partnerName));
  if (userNameEl) userNameEl.textContent = partnerName;
  if (userPfpEl) userPfpEl.src = safePfp;
  if (remoteCamPfp) remoteCamPfp.src = safePfp;
  if (localCamPfp && appState.myData) {
    localCamPfp.src = sanitizeUrl(appState.myData.pfp, buildAvatarFallback(appState.myData.name));
  }

  if (typeLabel) typeLabel.textContent = type === 'video' ? 'Video Call' : 'Audio Call';
  if (statusLabel) statusLabel.textContent = status;

  const isVideo = type === 'video';
  avatarContainer?.classList.toggle('hidden', isVideo && (isCallConnected || status === 'Connected'));
  applyVideoCallLayout();

  const isIncomingPending = !isCallerRole && (status === 'Ringing' || status === 'Incoming Call');
  preControls?.classList.toggle('hidden', !isIncomingPending);
  activeControls?.classList.toggle('hidden', isIncomingPending);
  incomingLabel?.classList.toggle('hidden', !isIncomingPending);

  if (isVideo && !isIncomingPending) {
    scheduleCallControlsAutoHide();
  }
}

async function openCameraStream(facingMode: 'user' | 'environment', includeAudio: boolean): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: includeAudio,
      video: { facingMode: { exact: facingMode } },
    });
  } catch {
    return await navigator.mediaDevices.getUserMedia({
      audio: includeAudio,
      video: { facingMode },
    });
  }
}

export function initIncomingCallsListener(): void {
  const myUid = appState.myData?.uid;
  if (!myUid) return;

  if (!offlineCallGuardBound) {
    offlineCallGuardBound = true;
    onNetworkOffline(() => {
      if (currentCallId && !isCallConnected) {
        showToast('Connection lost — call cancelled', 'warning');
        cleanupCallState();
      }
    });
  }

  const unsub = onValue(
    ref(rtdb, `incoming_calls/${myUid}`),
    async (snap) => {
      if (!snap.exists() || currentCallId) return;
      const data = snap.val() as {
        callId?: string;
        callerId?: string;
        callerName?: string;
        callerPfp?: string;
        type?: 'audio' | 'video';
        timestamp?: number;
      };
      if (!data?.callId || !data.callerId) return;
      if (typeof data.timestamp === 'number' && Date.now() - data.timestamp > 60_000) {
        void remove(ref(rtdb, `incoming_calls/${myUid}`)).catch(() => undefined);
        return;
      }

      currentCallId = data.callId;
      activeCallPartnerId = data.callerId;
      activeCallType = data.type === 'video' ? 'video' : 'audio';
      isCallerRole = false;
      isCallConnected = false;
      isLocalFullScreen = false;
      isVideoEnabled = activeCallType === 'video';
      isScreenSharing = false;
      pipPosition = null;
      pendingRemoteCandidates = [];
      seenRemoteCandidateKeys.clear();
      pauseAllFeedVideos();
      stopAllVoiceNotePlayback();

      await update(ref(rtdb, `calls/${currentCallId}`), { status: 'ringing' }).catch(() => undefined);
      updateCallUiForState('Incoming Call', activeCallType, data.callerName || '', data.callerPfp || '');
      startRingtone();
      watchActiveCallState(currentCallId);
    },
    (err) => {
      console.warn('[RTDB denied] initIncomingCallsListener:', err);
    },
  );

  appState.listeners.register('call:incoming', unsub);
}

function watchActiveCallState(callId: string): void {
  const unsubCall = onValue(ref(rtdb, `calls/${callId}`), (snap) => {
    if (currentCallId !== callId) return;
    if (!snap.exists()) {
      cleanupCallState();
      return;
    }
    const call = snap.val() as Partial<CallRecord>;
    const statusLabel = document.getElementById('call-status-label');

    if (call.status === 'ringing' && isCallerRole && statusLabel) {
      statusLabel.textContent = 'Ringing...';
    } else if (call.status === 'active') {
      stopRingtone();
      clearOutgoingRingTimeout();
      isCallConnected = true;
      if (statusLabel) statusLabel.textContent = 'Connected';
      if (!callTimerInterval) startCallTimer();
      document.getElementById('call-incoming-label')?.classList.add('hidden');
      document.getElementById('call-pre-accept-controls')?.classList.add('hidden');
      document.getElementById('call-active-controls')?.classList.remove('hidden');
      if (activeCallType === 'video') {
        document.getElementById('call-avatar-container')?.classList.add('hidden');
      }
      applyVideoCallLayout();
      scheduleCallControlsAutoHide();
    } else if (call.status === 'declined' || call.status === 'ended') {
      clearOutgoingRingTimeout();
      showToast(call.status === 'declined' ? 'Call declined' : 'Call ended', 'info');
      cleanupCallState();
    }

    const partnerCamOn = isCallerRole ? call.receiverCameraOn !== false : call.callerCameraOn !== false;
    document.getElementById('remote-camera-off-overlay')?.classList.toggle('hidden', partnerCamOn || activeCallType !== 'video');
  });
  appState.listeners.register('call:state', unsubCall);
}

export async function initiateCall(type: 'audio' | 'video'): Promise<void> {
  if (!requireOnline()) return;
  const myData = appState.myData;
  const partnerId = appState.currentChatWithId;
  if (!myData || !partnerId || partnerId.startsWith('-') || partnerId === 'nexgen_broadcast') return;
  if (currentCallId) {
    showToast('A call is already active.', 'warning');
    return;
  }

  await runLockedAction('call:initiate', async () => {
    const [partnerSnap, blockedByMeSnap, blockedMeSnap] = await Promise.all([
      get(ref(rtdb, `users/${partnerId}`)).catch(() => null),
      get(ref(rtdb, `blocks/${myData.uid}/${partnerId}`)).catch(() => null),
      get(ref(rtdb, `blocks/${partnerId}/${myData.uid}`)).catch(() => null),
    ]);
    const partnerData = partnerSnap?.exists()
      ? (partnerSnap.val() as { deletedAt?: number; permanentlyDisabled?: boolean })
      : null;
    if (!partnerData || partnerData.deletedAt || partnerData.permanentlyDisabled) {
      showToast('Account not found.', 'error');
      return;
    }
    if (blockedByMeSnap?.exists() || blockedMeSnap?.exists()) {
      showToast('Unable to call this user.', 'warning');
      return;
    }

    if (type === 'video') enterVideoCallFullscreen();
    pauseAllFeedVideos();
    stopAllVoiceNotePlayback();
    pendingRemoteCandidates = [];
    seenRemoteCandidateKeys.clear();
    currentFacingMode = 'user';
    try {
      localStream =
        type === 'video'
          ? await openCameraStream(currentFacingMode, true)
          : await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch {
      showToast('Camera or microphone permission is required for calls.', 'error');
      return;
    }

    activeCallType = type;
    activeCallPartnerId = partnerId;
    isCallerRole = true;
    isCallConnected = false;
    isLocalFullScreen = false;
    isScreenSharing = false;
    pipPosition = null;
    isAudioMuted = false;
    isVideoEnabled = type === 'video';

    const callRef = push(ref(rtdb, 'calls'));
    const callId = callRef.key;
    if (!callId) {
      localStream?.getTracks().forEach((t) => t.stop());
      localStream = null;
      showToast('Unable to start call right now.', 'error');
      return;
    }
    currentCallId = callId;

    try {
      updateCallUiForState('Calling...', type, appState.currentChatWithName, appState.currentChatWithPfp);
      attachLocalMediaPreview();

      peerConnection = new RTCPeerConnection(buildRtcConfig());
      remoteStream = new MediaStream();

      localStream.getTracks().forEach((track) => peerConnection?.addTrack(track, localStream!));
      peerConnection.ontrack = addUniqueRemoteTrack;
      peerConnection.onicecandidate = (event) => {
        if (event.candidate && currentCallId === callId) {
          void push(ref(rtdb, `calls/${callId}/callerCandidates`), event.candidate.toJSON()).catch(() => undefined);
        }
      };
      attachPeerConnectionGuards(peerConnection, callId);

      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);

      await set(callRef, {
        callerId: myData.uid,
        callerName: myData.name,
        callerPfp: myData.pfp,
        receiverId: partnerId,
        type,
        status: 'calling',
        offer: { type: offer.type, sdp: offer.sdp || '' },
        callerCameraOn: type === 'video',
        receiverCameraOn: type === 'video',
        timestamp: Date.now(),
      });

      await set(ref(rtdb, `incoming_calls/${partnerId}`), {
        callId,
        callerId: myData.uid,
        callerName: myData.name,
        callerPfp: myData.pfp,
        type,
        timestamp: Date.now(),
      });

      clearOutgoingRingTimeout();
      outgoingRingTimeout = setTimeout(() => {
        if (currentCallId === callId && !isCallConnected) {
          showToast('No answer', 'info');
          void endCall();
        }
      }, 45_000);

      const unsubAnswer = onValue(ref(rtdb, `calls/${callId}/answer`), async (snap) => {
        if (currentCallId !== callId) return;
        const answer = snap.val() as RTCSessionDescriptionInit | null;
        if (answer && peerConnection && !peerConnection.currentRemoteDescription) {
          try {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
            await flushPendingIceCandidates();
          } catch (err) {
            console.warn('[Calls] setRemoteDescription failed:', err);
          }
        }
      });
      appState.listeners.register('call:answer', unsubAnswer);

      const unsubCandidates = onValue(ref(rtdb, `calls/${callId}/receiverCandidates`), (snap) => {
        if (currentCallId !== callId || !snap.exists() || !peerConnection) return;
        Object.entries(snap.val() as Record<string, RTCIceCandidateInit>).forEach(([key, cand]) => {
          void addOrQueueIceCandidate(key, cand);
        });
      });
      appState.listeners.register('call:rx-candidates', unsubCandidates);

      watchActiveCallState(callId);
    } catch {
      showToast('Unable to place call right now.', 'error');
      await Promise.all([
        remove(ref(rtdb, `incoming_calls/${partnerId}`)).catch(() => undefined),
        remove(ref(rtdb, `calls/${callId}`)).catch(() => undefined),
      ]);
      cleanupCallState();
    }
  });
}

export async function acceptIncomingCall(): Promise<void> {
  if (!requireOnline()) return;
  const myUid = appState.myData?.uid;
  if (!currentCallId || !myUid) return;

  await runLockedAction('call:accept', async () => {
    if (activeCallType === 'video') enterVideoCallFullscreen();
    stopRingtone();
    pauseAllFeedVideos();
    stopAllVoiceNotePlayback();
    pendingRemoteCandidates = [];
    seenRemoteCandidateKeys.clear();

    const callId = currentCallId;
    if (!callId) return;

    const callSnap = await get(ref(rtdb, `calls/${callId}`));
    if (!callSnap.exists() || currentCallId !== callId) {
      cleanupCallState();
      return;
    }
    const callData = callSnap.val() as CallRecord;
    if (callData.status === 'ended' || callData.status === 'declined') {
      cleanupCallState();
      return;
    }

    const hasLiveMedia =
      Boolean(localStream) &&
      localStream!.getAudioTracks().some((t) => t.readyState === 'live') &&
      (activeCallType !== 'video' || localStream!.getVideoTracks().some((t) => t.readyState === 'live'));

    if (!hasLiveMedia) {
      localStream?.getTracks().forEach((t) => t.stop());
      try {
        localStream =
          activeCallType === 'video'
            ? await openCameraStream(currentFacingMode, true)
            : await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } catch {
        showToast('Microphone/camera access denied.', 'error');
        await declineCall();
        return;
      }
    }

    if (currentCallId !== callId) {
      localStream?.getTracks().forEach((t) => t.stop());
      localStream = null;
      return;
    }

    try {
      const statusLabel = document.getElementById('call-status-label');
      if (statusLabel) statusLabel.textContent = 'Connecting...';
      document.getElementById('call-incoming-label')?.classList.add('hidden');

      isCallConnected = true;
      isLocalFullScreen = false;
      isScreenSharing = false;
      attachLocalMediaPreview();
      document.getElementById('call-pre-accept-controls')?.classList.add('hidden');
      document.getElementById('call-active-controls')?.classList.remove('hidden');
      if (activeCallType === 'video') {
        document.getElementById('call-avatar-container')?.classList.add('hidden');
      }
      applyVideoCallLayout();
      scheduleCallControlsAutoHide();

      peerConnection = new RTCPeerConnection(buildRtcConfig());
      remoteStream = new MediaStream();

      localStream?.getTracks().forEach((track) => peerConnection?.addTrack(track, localStream!));
      peerConnection.ontrack = addUniqueRemoteTrack;
      peerConnection.onicecandidate = (event) => {
        if (event.candidate && currentCallId === callId) {
          void push(ref(rtdb, `calls/${callId}/receiverCandidates`), event.candidate.toJSON()).catch(() => undefined);
        }
      };
      attachPeerConnectionGuards(peerConnection, callId);

      if (callData.offer) {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(callData.offer));
        await flushPendingIceCandidates();
      }
      const answer = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answer);

      await set(ref(rtdb, `calls/${callId}/answer`), {
        type: answer.type,
        sdp: answer.sdp || '',
      });
      await update(ref(rtdb, `calls/${callId}`), {
        status: 'active',
        receiverCameraOn: activeCallType === 'video' && isVideoEnabled,
      });
      await remove(ref(rtdb, `incoming_calls/${myUid}`));

      const unsubCallerCands = onValue(ref(rtdb, `calls/${callId}/callerCandidates`), (snap) => {
        if (currentCallId !== callId || !snap.exists() || !peerConnection) return;
        Object.entries(snap.val() as Record<string, RTCIceCandidateInit>).forEach(([key, cand]) => {
          void addOrQueueIceCandidate(key, cand);
        });
      });
      appState.listeners.register('call:tx-candidates', unsubCallerCands);
    } catch {
      showToast('Unable to connect call.', 'error');
      await declineCall();
    }
  });
}

export async function declineCall(): Promise<void> {
  const myUid = appState.myData?.uid;
  const callId = currentCallId;
  const partnerId = activeCallPartnerId;
  const mode = activeCallType;
  stopRingtone();
  if (callId) {
    await update(ref(rtdb, `calls/${callId}`), { status: 'declined' }).catch(() => undefined);
  }
  if (myUid) {
    await remove(ref(rtdb, `incoming_calls/${myUid}`)).catch(() => undefined);
  }
  if (partnerId) {
    await sendCallLogMessage({
      callId,
      partnerId,
      callMode: mode,
      callStatus: 'missed',
      durationSec: 0,
    });
  }
  cleanupCallState();
}

export async function endCall(): Promise<void> {
  const myUid = appState.myData?.uid;
  const callId = currentCallId;
  const partnerId = activeCallPartnerId;
  const duration = callDurationSeconds;
  const mode = activeCallType;
  const wasConnected = isCallConnected;
  const wasCaller = isCallerRole;

  stopRingtone();
  if (callId) {
    await update(ref(rtdb, `calls/${callId}`), { status: 'ended' }).catch(() => undefined);
  }
  if (myUid) await remove(ref(rtdb, `incoming_calls/${myUid}`)).catch(() => undefined);
  if (partnerId) await remove(ref(rtdb, `incoming_calls/${partnerId}`)).catch(() => undefined);

  if (myUid && partnerId) {
    if (wasConnected || duration > 0) {
      if (wasCaller || duration > 0) {
        await sendCallLogMessage({
          callId,
          partnerId,
          callMode: mode,
          callStatus: 'ended',
          durationSec: duration,
        });
      }
    } else if (wasCaller) {
      await sendCallLogMessage({
        callId,
        partnerId,
        callMode: mode,
        callStatus: 'missed',
        durationSec: 0,
      });
    }
  }

  cleanupCallState();
}

function attachLocalMediaPreview(): void {
  const localVid = document.getElementById('local-video') as HTMLVideoElement | null;
  if (localVid && localStream && activeCallType === 'video') {
    localVid.srcObject = localStream;
    const shouldMirror = !isScreenSharing && currentFacingMode === 'user';
    localVid.classList.toggle('mirrored', shouldMirror);
    localVid.classList.toggle('non-mirrored', !shouldMirror);
    void localVid.play?.().catch(() => undefined);
  }
}

function attachRemoteStreams(): void {
  const remoteVid = document.getElementById('remote-video') as HTMLVideoElement | null;
  const remoteAud = document.getElementById('remote-audio') as HTMLAudioElement | null;
  if (activeCallType === 'video' && remoteVid && remoteStream) {
    remoteVid.srcObject = remoteStream;
    void remoteVid.play?.().catch(() => undefined);
  }
  if (remoteAud && remoteStream) {
    remoteAud.srcObject = remoteStream;
    void remoteAud.play?.().catch(() => undefined);
  }
}

export function cleanupCallState(): void {
  exitVideoCallFullscreen();
  stopRingtone();
  clearOutgoingRingTimeout();
  clearIceRestartTimer();
  iceRestartAttempted = false;
  clearCallAutoHideTimer();
  setCallControlsHidden(false);
  if (callTimerInterval) {
    clearInterval(callTimerInterval);
    callTimerInterval = null;
  }
  callDurationSeconds = 0;

  appState.listeners.unregister('call:state');
  appState.listeners.unregister('call:answer');
  appState.listeners.unregister('call:rx-candidates');
  appState.listeners.unregister('call:tx-candidates');

  screenStream?.getTracks().forEach((t) => {
    t.onended = null;
    t.stop();
  });
  screenStream = null;
  isScreenSharing = false;
  localStream?.getTracks().forEach((t) => t.stop());
  localStream = null;
  remoteStream = null;
  if (peerConnection) {
    peerConnection.ontrack = null;
    peerConnection.onicecandidate = null;
    peerConnection.onconnectionstatechange = null;
    peerConnection.oniceconnectionstatechange = null;
    peerConnection.close();
  }
  peerConnection = null;

  const localVid = document.getElementById('local-video') as HTMLVideoElement | null;
  const remoteVid = document.getElementById('remote-video') as HTMLVideoElement | null;
  const remoteAud = document.getElementById('remote-audio') as HTMLAudioElement | null;
  if (localVid) localVid.srcObject = null;
  if (remoteVid) remoteVid.srcObject = null;
  if (remoteAud) {
    remoteAud.srcObject = null;
    remoteAud.volume = 1;
  }

  pendingRemoteCandidates = [];
  seenRemoteCandidateKeys.clear();
  currentCallId = null;
  activeCallPartnerId = null;
  activeCallType = 'audio';
  isCallConnected = false;
  isLocalFullScreen = false;
  pipPosition = null;
  currentFacingMode = 'user';
  isAudioMuted = false;
  isSpeakerBoost = true;
  isVideoEnabled = true;

  const muteBtn = document.getElementById('btn-call-mute');
  if (muteBtn) {
    muteBtn.classList.remove('muted-state');
    muteBtn.innerHTML = '<i class="fas fa-microphone"></i>';
  }
  const speakerBtn = document.getElementById('btn-call-speaker');
  if (speakerBtn) {
    speakerBtn.classList.remove('muted-state');
  }
  const camToggleBtn = document.getElementById('btn-call-camera-toggle');
  if (camToggleBtn) {
    camToggleBtn.classList.add('hidden');
    camToggleBtn.classList.remove('muted-state');
    camToggleBtn.innerHTML = '<i class="fas fa-video"></i>';
  }

  document.getElementById('modal-call-screen')?.classList.add('hidden');
  document.getElementById('call-video-container')?.classList.add('hidden');
  document.getElementById('call-layer-local')?.classList.add('hidden');
  document.getElementById('call-layer-remote')?.classList.add('hidden');
  document.getElementById('btn-call-switch')?.classList.add('hidden');
  const screenShareBtn = document.getElementById('btn-call-screenshare');
  if (screenShareBtn) {
    screenShareBtn.classList.add('hidden');
    screenShareBtn.classList.remove('active-accent');
    screenShareBtn.setAttribute('aria-pressed', 'false');
  }
  document.getElementById('call-incoming-label')?.classList.add('hidden');
  document.getElementById('call-timer-duration')?.classList.add('hidden');
  document.getElementById('local-camera-off-overlay')?.classList.add('hidden');
  document.getElementById('remote-camera-off-overlay')?.classList.add('hidden');
  clearSlotPositionStyles(document.getElementById('call-layer-local'));
  clearSlotPositionStyles(document.getElementById('call-layer-remote'));
}

export function toggleCallMute(): void {
  isAudioMuted = !isAudioMuted;
  localStream?.getAudioTracks().forEach((t) => {
    t.enabled = !isAudioMuted;
  });
  const btn = document.getElementById('btn-call-mute');
  if (btn) {
    btn.classList.toggle('muted-state', isAudioMuted);
    btn.innerHTML = isAudioMuted ? '<i class="fas fa-microphone-slash"></i>' : '<i class="fas fa-microphone"></i>';
  }
}

export async function toggleCallCamera(): Promise<void> {
  if (activeCallType !== 'video') return;
  if (isScreenSharing) {
    isVideoEnabled = true;
    await stopScreenShare(true);
    const btn = document.getElementById('btn-call-camera-toggle');
    if (btn) {
      btn.classList.remove('muted-state');
      btn.innerHTML = '<i class="fas fa-video"></i>';
    }
    return;
  }
  isVideoEnabled = !isVideoEnabled;
  localStream?.getVideoTracks().forEach((t) => {
    t.enabled = isVideoEnabled;
  });
  document.getElementById('local-camera-off-overlay')?.classList.toggle('hidden', isVideoEnabled);
  const btn = document.getElementById('btn-call-camera-toggle');
  if (btn) {
    btn.classList.toggle('muted-state', !isVideoEnabled);
    btn.innerHTML = isVideoEnabled ? '<i class="fas fa-video"></i>' : '<i class="fas fa-video-slash"></i>';
  }
  if (currentCallId) {
    const key = isCallerRole ? 'callerCameraOn' : 'receiverCameraOn';
    await update(ref(rtdb, `calls/${currentCallId}`), { [key]: isVideoEnabled }).catch(() => undefined);
  }
}

export async function switchCamera(): Promise<void> {
  if (!localStream || activeCallType !== 'video') return;
  if (isScreenSharing) {
    await stopScreenShare(false);
  }
  const prevFacing = currentFacingMode;
  const nextFacing: 'user' | 'environment' = currentFacingMode === 'user' ? 'environment' : 'user';
  try {
    // Stop old video tracks first so Android/iOS hardware camera releases cleanly before acquiring the opposite lens
    localStream.getVideoTracks().forEach((track) => {
      track.stop();
      localStream?.removeTrack(track);
    });

    const newStream = await openCameraStream(nextFacing, false);
    const newTrack = newStream.getVideoTracks()[0];
    if (!newTrack) throw new Error('No camera track available');

    newTrack.enabled = isVideoEnabled;
    localStream.addTrack(newTrack);
    currentFacingMode = nextFacing;

    const sender = findVideoSender(peerConnection);
    if (sender) {
      await sender.replaceTrack(newTrack);
    }

    attachLocalMediaPreview();
  } catch {
    // Attempt to restore previous camera lens so the user isn't left with a black stream
    try {
      const fallbackStream = await openCameraStream(prevFacing, false);
      const fallbackTrack = fallbackStream.getVideoTracks()[0];
      if (fallbackTrack && localStream) {
        fallbackTrack.enabled = isVideoEnabled;
        localStream.addTrack(fallbackTrack);
        const sender = findVideoSender(peerConnection);
        if (sender) await sender.replaceTrack(fallbackTrack);
        attachLocalMediaPreview();
      }
    } catch {
      // ignore fallback failure
    }
    showToast('Unable to switch camera.', 'warning');
  }
}

export async function stopScreenShare(restoreCamera = true): Promise<void> {
  screenStream?.getTracks().forEach((track) => {
    track.onended = null;
    track.stop();
  });
  screenStream = null;
  isScreenSharing = false;

  const btn = document.getElementById('btn-call-screenshare');
  if (btn) {
    btn.classList.remove('active-accent');
    btn.setAttribute('aria-pressed', 'false');
  }

  if (!restoreCamera || !localStream || activeCallType !== 'video') return;

  try {
    localStream.getVideoTracks().forEach((track) => {
      track.stop();
      localStream?.removeTrack(track);
    });
    const camStream = await openCameraStream(currentFacingMode, false);
    const camTrack = camStream.getVideoTracks()[0];
    if (camTrack) {
      camTrack.enabled = isVideoEnabled;
      localStream.addTrack(camTrack);
      const sender = findVideoSender(peerConnection);
      if (sender) {
        await sender.replaceTrack(camTrack);
      }
    }
    document.getElementById('local-camera-off-overlay')?.classList.toggle('hidden', isVideoEnabled);
    attachLocalMediaPreview();
    if (currentCallId && rtdb) {
      const key = isCallerRole ? 'callerCameraOn' : 'receiverCameraOn';
      await update(ref(rtdb, `calls/${currentCallId}`), { [key]: isVideoEnabled }).catch(() => undefined);
    }
  } catch {
    showToast('Camera restored without video preview.', 'info');
  }
}

export async function toggleScreenShare(): Promise<void> {
  if (!currentCallId || activeCallType !== 'video' || !isCallConnected) {
    showToast('Screen sharing is available once the video call connects.', 'info');
    return;
  }
  if (!requireOnline()) return;

  if (isScreenSharing) {
    await stopScreenShare(true);
    scheduleCallControlsAutoHide();
    return;
  }

  if (typeof navigator.mediaDevices?.getDisplayMedia !== 'function') {
    showToast('Screen sharing is not supported on this browser or device.', 'warning');
    return;
  }

  try {
    const capture = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    });
    const screenTrack = capture.getVideoTracks()[0];
    if (!screenTrack) {
      capture.getTracks().forEach((t) => t.stop());
      return;
    }

    screenStream = capture;
    isScreenSharing = true;

    localStream?.getVideoTracks().forEach((track) => {
      track.stop();
      localStream?.removeTrack(track);
    });
    if (!localStream) {
      localStream = new MediaStream();
    }
    localStream.addTrack(screenTrack);

    const sender = findVideoSender(peerConnection);
    if (sender) {
      await sender.replaceTrack(screenTrack);
    }

    document.getElementById('local-camera-off-overlay')?.classList.add('hidden');
    attachLocalMediaPreview();

    const btn = document.getElementById('btn-call-screenshare');
    if (btn) {
      btn.classList.add('active-accent');
      btn.setAttribute('aria-pressed', 'true');
    }

    if (rtdb) {
      const key = isCallerRole ? 'callerCameraOn' : 'receiverCameraOn';
      await update(ref(rtdb, `calls/${currentCallId}`), { [key]: true }).catch(() => undefined);
    }

    screenTrack.onended = () => {
      void stopScreenShare(true);
    };
    scheduleCallControlsAutoHide();
  } catch (err) {
    const errName = (err as { name?: string })?.name || '';
    if (errName !== 'AbortError' && errName !== 'NotAllowedError') {
      showToast('Unable to start screen sharing.', 'warning');
    }
  }
}

export function toggleCallSpeaker(): void {
  isSpeakerBoost = !isSpeakerBoost;
  const audioEl = document.getElementById('remote-audio') as
    | (HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> })
    | null;
  if (audioEl) {
    if (typeof audioEl.setSinkId === 'function') {
      void audioEl.setSinkId(isSpeakerBoost ? 'default' : '').catch(() => {
        audioEl.volume = isSpeakerBoost ? 1 : 0.45;
      });
    } else {
      audioEl.volume = isSpeakerBoost ? 1 : 0.45;
    }
    audioEl.volume = isSpeakerBoost ? 1 : 0.45;
  }
  const btn = document.getElementById('btn-call-speaker');
  btn?.classList.toggle('muted-state', !isSpeakerBoost);
}

export function swapVideoCallView(): void {
  if (activeCallType !== 'video' || !isCallConnected) return;
  isLocalFullScreen = !isLocalFullScreen;
  applyVideoCallLayout();
}

export function handleCallScreenTap(event: Event): void {
  if ((event.target as HTMLElement)?.closest('button, #swipe-accept-btn, .sy-call-slot-pip')) {
    if (activeCallType === 'video' && !callControlsHidden) {
      scheduleCallControlsAutoHide();
    }
    return;
  }
  if (activeCallType !== 'video') {
    setCallControlsHidden(false);
    return;
  }
  if (callControlsHidden) {
    setCallControlsHidden(false);
    scheduleCallControlsAutoHide();
  } else {
    clearCallAutoHideTimer();
    setCallControlsHidden(true);
  }
}

function setupPipDragAndSwap(layer: HTMLElement | null): void {
  const container = document.getElementById('call-video-container');
  if (!layer || !container) return;

  let startX = 0;
  let startY = 0;
  let originLeft = 0;
  let originTop = 0;
  let hasMoved = false;
  let dragging = false;

  layer.addEventListener('pointerdown', (e) => {
    if (!layer.classList.contains('sy-call-slot-pip')) return;
    e.stopPropagation();
    dragging = true;
    hasMoved = false;
    startX = e.clientX;
    startY = e.clientY;
    const containerRect = container.getBoundingClientRect();
    const layerRect = layer.getBoundingClientRect();
    originLeft = layerRect.left - containerRect.left;
    originTop = layerRect.top - containerRect.top;
    layer.style.transition = 'none';
    try {
      layer.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic test events
    }
  });

  layer.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    e.stopPropagation();
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!hasMoved && Math.hypot(dx, dy) < 6) return;
    hasMoved = true;

    const maxLeft = Math.max(12, container.clientWidth - layer.offsetWidth - 12);
    const maxTop = Math.max(12, container.clientHeight - layer.offsetHeight - 12);
    const nextLeft = Math.min(maxLeft, Math.max(12, Math.round(originLeft + dx)));
    const nextTop = Math.min(maxTop, Math.max(12, Math.round(originTop + dy)));

    pipPosition = { left: nextLeft, top: nextTop };
    layer.style.left = `${nextLeft}px`;
    layer.style.top = `${nextTop}px`;
    layer.style.right = 'auto';
    layer.style.bottom = 'auto';
  });

  const endGesture = (e: PointerEvent) => {
    if (!dragging) return;
    e.stopPropagation();
    dragging = false;
    layer.style.transition = '';
    if (!hasMoved) {
      swapVideoCallView();
    }
  };

  layer.addEventListener('pointerup', endGesture);
  layer.addEventListener('pointercancel', endGesture);
}

export function setupCallTouchControls(): void {
  setupPipDragAndSwap(document.getElementById('call-layer-local'));
  setupPipDragAndSwap(document.getElementById('call-layer-remote'));

  const swipeBtn = document.getElementById('swipe-accept-btn');
  const swipeTrack = document.getElementById('swipe-track');
  if (!swipeBtn || !swipeTrack) return;

  let startY = 0;
  let dragging = false;

  swipeBtn.addEventListener('pointerdown', (e) => {
    startY = e.clientY;
    dragging = true;
    swipeBtn.setPointerCapture(e.pointerId);
  });

  swipeBtn.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dy = Math.min(0, Math.max(-110, e.clientY - startY));
    swipeBtn.style.transform = `translateY(${dy}px)`;
  });

  swipeBtn.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    const dy = e.clientY - startY;
    swipeBtn.style.transform = '';
    if (dy < -65) {
      suppressNextAcceptClick = true;
      setTimeout(() => {
        suppressNextAcceptClick = false;
      }, 600);
      void acceptIncomingCall();
    }
  });

  swipeBtn.addEventListener('pointercancel', () => {
    dragging = false;
    swipeBtn.style.transform = '';
  });

  swipeBtn.addEventListener('click', () => {
    if (suppressNextAcceptClick) {
      suppressNextAcceptClick = false;
      return;
    }
    void acceptIncomingCall();
  });
}

// Helper for unit testing call screen state transitions cleanly
export function configureCallScreenForTest(state: {
  type: 'audio' | 'video';
  connected: boolean;
  localFullScreen?: boolean;
  scheduleAutoHide?: boolean;
}): void {
  activeCallType = state.type;
  isCallConnected = state.connected;
  isLocalFullScreen = Boolean(state.localFullScreen);
  isScreenSharing = false;
  clearCallAutoHideTimer();
  setCallControlsHidden(false);
  applyVideoCallLayout();
  if (state.type === 'video' && state.connected && state.scheduleAutoHide !== false) {
    scheduleCallControlsAutoHide();
  }
}
