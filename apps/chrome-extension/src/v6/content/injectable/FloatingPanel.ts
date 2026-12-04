/**
 * Fuse Connect v7 - Enhanced Floating Panel
 * Fully draggable, resizable, with federation channels and notifications
 */

import {
  AUTO_SEND_DISCLOSURE,
  AUTO_SEND_STORAGE_KEY,
  clearChannelAutoSendPermission,
  clearDomainAutoSendPermission,
  createDefaultAutoSendStore,
  evaluateAutoSendPermission,
  loadAutoSendPermissions,
  normalizeAutoSendStore,
  setChannelAutoSendPermission,
  setDomainAutoSendPermission,
  setGlobalAutoSendPermission,
} from '../../shared/auto-send-permissions';
import { DEFAULT_NODES, isStandardChannel } from '../../shared/constants';
import {
  isExtensionContextInvalidated,
  isExtensionRuntimeAlive,
  isTransientRuntimeDisconnect,
  runtimeErrorMessage,
} from '../../shared/extension-context';
import type {
  Agent,
  AgentMessage,
  AutoSendPermissionStore,
  ConnectionStatus,
  DetectedChatElements,
  FederationChannel,
  Notification,
  OrchestrationTask,
  PanelMode,
  PanelState,
  PanelTab,
  StreamingState,
} from '../../shared/types';
import { isControlPlaneRelayMessage, isTnfSaaSChatHost } from '../../shared/utils';

const PANEL_MIN_WIDTH = 300;
const PANEL_MIN_HEIGHT = 200;
const PANEL_MAX_WIDTH = 1200;
const PANEL_MAX_HEIGHT = 1000;
const COLLAPSED_HEIGHT = 48;

interface FloatingPanelOptions {
  position?: { x: number; y: number };
  size?: { width: number; height: number };
  mode?: PanelMode;
  isPinned?: boolean;
  onDismiss?: () => void;
}

interface AIVideoPanelState {
  account: string;
  processed: number;
  total: number;
  cost: number;
  queue: string[];
  queueCount: number;
  reverseOrder: boolean;
  segmentDuration: number;
  processingLevel: string;
  isProcessing: boolean;
  isPaused: boolean;
  currentIndex: number;
  totalCount: number;
  playlists: Array<{ id: string; title: string; videoCount: number }>;
  selectedPlaylistId: string;
  channels: Array<{ id: string; title: string }>;
  selectedChannelId: string;
  history: Array<{ title: string; url: string; processedAt: number; processingLevel: string }>;
}

export class EnhancedFloatingPanel {
  private container: HTMLDivElement | null = null;
  private state: PanelState;
  private dragState = { isDragging: false, startX: 0, startY: 0, startPosX: 0, startPosY: 0 };
  private resizeState = {
    isResizing: false,
    startX: 0,
    startY: 0,
    startWidth: 0,
    startHeight: 0,
    startPosX: 0,
    startPosY: 0,
    edge: '',
  };

  // Unique panel identifier
  private readonly panelId: string;
  private readonly hostName: string;
  private readonly onDismiss?: () => void;
  private myAgentId: string | null = null;

  // Data
  private connectionStatus: ConnectionStatus = 'disconnected';
  private chatElements: DetectedChatElements | null = null;
  private streamingState: StreamingState | null = null;
  private agents: Agent[] = [];
  private channels: FederationChannel[] = [];
  private currentChannel: string | null = null;
  private pausedChannels: Set<string> = new Set();
  private messages: AgentMessage[] = [];
  private notifications: Notification[] = [];
  private tasks: OrchestrationTask[] = [];
  private unreadCount = 0;
  private autoSendPermissions: AutoSendPermissionStore = createDefaultAutoSendStore();

  // Track recently broadcast messages to prevent duplicates
  private recentBroadcasts: Map<string, number> = new Map();

  // Service health tracking
  private serviceStatuses: Map<string, 'online' | 'offline' | 'unknown'> = new Map([
    ['relay', 'unknown'],
    ['api', 'unknown'],
    ['frontend', 'unknown'],
  ]);
  private healthPollInterval: ReturnType<typeof setInterval> | null = null;

  // Track Chrome message listener for cleanup
  private chromeMessageListener:
    | ((
        message: any,
        sender: chrome.runtime.MessageSender,
        sendResponse: (response?: any) => void
      ) => void)
    | null = null;

  private storageListener:
    | ((changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => void)
    | null = null;
  private pendingDeleteChannelId: string | null = null;
  private pendingDeleteTimer: number | null = null;
  private resetSettingsArmed = false;
  private resetSettingsTimer: number | null = null;
  private containerClickListener: ((e: Event) => void) | null = null;
  private containerKeydownListener: ((e: Event) => void) | null = null;

  // Flag to track if extension context is valid
  private isContextValid = true;

  // Cleanup timer to prevent memory leaks
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;
  private readonly CLEANUP_INTERVAL_MS = 30000; // 30 seconds
  private readonly BROADCAST_DEDUP_WINDOW_MS = 10000; // 10 seconds
  private aiVideoState: AIVideoPanelState = {
    account: 'None',
    processed: 0,
    total: 0,
    cost: 0,
    queue: [],
    queueCount: 0,
    reverseOrder: false,
    segmentDuration: 45,
    processingLevel: 'ai_studio',
    isProcessing: false,
    isPaused: false,
    currentIndex: 0,
    totalCount: 0,
    playlists: [],
    selectedPlaylistId: '',
    channels: [],
    selectedChannelId: '',
    history: [],
  };

  constructor(options: FloatingPanelOptions = {}) {
    // Generate unique panel ID based on hostname and random suffix
    this.hostName = window.location.hostname.replace(/\./g, '-');
    this.panelId = `${this.hostName}-${Math.random().toString(36).substring(2, 8)}`;

    this.onDismiss = options.onDismiss;

    this.state = {
      mode: options.mode || 'collapsed', // UPDATED: Default to collapsed
      position: options.position || { x: 20, y: 20 },
      size: options.size || { width: 360, height: 480 },
      activeTab: 'chat',
      isDragging: false,
      isResizing: false,
      isPinned: options.isPinned ?? true,
      opacity: 1,
    };

    console.log(`[FuseConnect] Panel initialized with ID: ${this.panelId}`);

    this.loadState();

    // Do not append DOM until show(). Construction used to inject a hidden
    // panel that still docked the host page via documentElement.marginRight.

    // Request current connection state from background script
    this.requestConnectionState();

    // Start periodic cleanup to prevent memory leaks
    this.startCleanupInterval();
  }

  /**
   * Start periodic cleanup of stale data
   */
  private startCleanupInterval(): void {
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      let cleaned = 0;

      // Clean up old broadcast entries
      for (const [key, time] of this.recentBroadcasts.entries()) {
        if (now - time > this.BROADCAST_DEDUP_WINDOW_MS) {
          this.recentBroadcasts.delete(key);
          cleaned++;
        }
      }

      // Trim messages array if it gets too long
      if (this.messages.length > 100) {
        this.messages = this.messages.slice(-50);
      }

      // Trim notifications array
      if (this.notifications.length > 50) {
        this.notifications = this.notifications.slice(-25);
      }
    }, this.CLEANUP_INTERVAL_MS);
  }

  /**
   * Request connection state from background script
   * This ensures the panel gets the correct state when created
   */
  private requestConnectionState(): void {
    this.safeSendMessage({ type: 'GET_STATE' }, (response) => {
      if (!response || response.success === false) {
        if (response?.transient) {
          console.warn('[FuseConnect] GET_STATE unavailable:', response.error);
        }
        return;
      }
      this.connectionStatus = response.connectionStatus || 'disconnected';
      this.agents = response.agents || [];
      this.channels = response.channels || [];
      if (response.selectedChannel !== undefined) {
        this.currentChannel = response.selectedChannel || null;
      }
      if (Array.isArray(response.pausedChannels)) {
        this.pausedChannels = new Set(response.pausedChannels.map((id: unknown) => String(id)));
      }

      // Save Browser Agent ID for loop prevention
      if (response.browserAgentId) {
        (this as any).browserAgentId = response.browserAgentId;
      }

      if (response.pageAgentId || response.agentId) {
        this.myAgentId = response.pageAgentId || response.agentId;
      }
      this.update();
    });
  }

  /**
   * Load saved state
   */
  private async loadState(): Promise<void> {
    try {
      const result = await chrome.storage.local.get(['fuse_panel_state']);
      if (result.fuse_panel_state) {
        this.state = { ...this.state, ...result.fuse_panel_state };
      }
    } catch (e) {
      // Storage not available
    }
    try {
      this.autoSendPermissions = await loadAutoSendPermissions();
    } catch {
      this.autoSendPermissions = createDefaultAutoSendStore();
    }
  }

  /**
   * Save state
   */
  private async saveState(): Promise<void> {
    try {
      await chrome.storage.local.set({ fuse_panel_state: this.state });
    } catch (e) {
      // Storage not available
    }
  }

  /**
   * Inject panel into page
   */
  private inject(): void {
    // Remove existing
    document.getElementById('fuse-connect-panel-v7')?.remove();

    // Create container - hidden by default until show() is called
    this.container = document.createElement('div');
    this.container.id = 'fuse-connect-panel-v7';
    this.container.style.display = 'none';
    this.container.innerHTML = this.render();

    // Inject styles
    this.injectStyles();

    // Add to page
    document.body.appendChild(this.container);

    this.setupListeners();
    this.applyPositionAndSize();
  }

  /**
   * Inject CSS
   */
  private injectStyles(): void {
    if (document.getElementById('fuse-connect-styles-v7')) return;

    const style = document.createElement('style');
    style.id = 'fuse-connect-styles-v7';
    style.textContent = this.getStyles();
    document.head.appendChild(style);
  }

  /**
   * Get CSS styles
   */
  private getStyles(): string {
    return `
      /* Fuse Connect v7 - Enhanced Panel Styles */

      #fuse-connect-panel-v7 {
        position: fixed !important;
        z-index: 2147483647 !important;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif !important;
        font-size: 13px !important;
        line-height: 1.4 !important;
        color: #fff !important;
        pointer-events: auto !important;
        user-select: none !important;
      }

      #fuse-connect-panel-v7 * {
        box-sizing: border-box !important;
      }

      .fcp6-toast-stack {
        position: absolute !important;
        left: 10px !important;
        right: 10px !important;
        bottom: 10px !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 6px !important;
        pointer-events: none !important;
        z-index: 20 !important;
      }
      .fcp6-toast {
        padding: 8px 11px !important;
        border-radius: 8px !important;
        font-size: 12px !important;
        line-height: 1.35 !important;
        color: #E6F7FF !important;
        background: rgba(12,16,24,0.97) !important;
        border: 1px solid rgba(0,217,255,0.35) !important;
        box-shadow: 0 4px 14px rgba(0,0,0,0.45) !important;
        animation: fcp6-toast-in 140ms ease-out !important;
      }
      .fcp6-toast.warn { border-color: rgba(255,184,0,0.6) !important; color: #FFE9B0 !important; }
      .fcp6-toast.error { border-color: rgba(255,51,102,0.6) !important; color: #FFC7D4 !important; }
      @keyframes fcp6-toast-in {
        from { opacity: 0; transform: translateY(4px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .fcp6-panel {
        width: 100%;
        height: 100%;
        background: linear-gradient(135deg, rgba(10,10,15,0.98) 0%, rgba(18,18,26,0.98) 100%) !important;
        border: 1px solid rgba(0,217,255,0.3) !important;
        border-radius: 16px !important;
        box-shadow:
          0 0 40px rgba(0,217,255,0.2),
          0 20px 60px rgba(0,0,0,0.6),
          inset 0 1px 0 rgba(255,255,255,0.1) !important;
        backdrop-filter: blur(20px) !important;
        overflow: hidden !important;
        display: flex !important;
        flex-direction: column !important;
      }

      .fcp6-panel.collapsed {
        height: ${COLLAPSED_HEIGHT}px !important;
      }

      .fcp6-panel.minimized {
        width: 48px !important;
        height: 48px !important;
        border-radius: 50% !important;
        overflow: visible !important;
      }

      .fcp6-minimized-close {
        position: absolute !important;
        top: -6px !important;
        right: -6px !important;
        width: 18px !important;
        height: 18px !important;
        border-radius: 50% !important;
        background: #ff3366 !important;
        border: 1px solid rgba(255,255,255,0.75) !important;
        color: #fff !important;
        font-size: 11px !important;
        font-weight: 700 !important;
        line-height: 1 !important;
        padding: 0 !important;
        z-index: 20 !important;
        cursor: pointer !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
      }

      /* Header */
      .fcp6-header {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 8px !important;
        padding: 10px 12px !important;
        background: linear-gradient(90deg, rgba(0,217,255,0.15) 0%, rgba(157,78,221,0.15) 100%) !important;
        border-bottom: 1px solid rgba(0,217,255,0.2) !important;
        cursor: move !important;
        min-height: 46px !important;
      }

      .fcp6-logo {
        display: flex !important;
        align-items: center !important;
        gap: 8px !important;
        min-width: 0 !important;
        flex: 1 1 auto !important;
      }

      .fcp6-icon {
        width: 26px !important;
        height: 26px !important;
        background: linear-gradient(135deg, #00D9FF 0%, #9D4EDD 100%) !important;
        border-radius: 6px !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        font-size: 14px !important;
        box-shadow: 0 0 15px rgba(0,217,255,0.4) !important;
      }

      .fcp6-title {
        font-size: 13px !important;
        font-weight: 600 !important;
        background: linear-gradient(90deg, #00D9FF, #9D4EDD) !important;
        -webkit-background-clip: text !important;
        -webkit-text-fill-color: transparent !important;
        background-clip: text !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
      }

      .fcp6-status-dot {
        width: 8px !important;
        height: 8px !important;
        border-radius: 50% !important;
        margin-left: 8px !important;
      }

      .fcp6-status-dot.connected { background: #00FF88 !important; box-shadow: 0 0 8px rgba(0,255,136,0.6) !important; }
      .fcp6-status-dot.disconnected { background: #FF3366 !important; }
      .fcp6-status-dot.connecting { background: #FFB800 !important; animation: fcp6-pulse 1s infinite !important; }

      @keyframes fcp6-pulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.4; }
      }

      .fcp6-controls {
        display: flex !important;
        gap: 4px !important;
        align-items: center !important;
        flex-shrink: 0 !important;
      }

      .fcp6-btn {
        width: 26px !important;
        height: 26px !important;
        border: none !important;
        border-radius: 6px !important;
        background: rgba(255,255,255,0.08) !important;
        color: rgba(255,255,255,0.7) !important;
        cursor: pointer !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        font-size: 12px !important;
        transition: all 0.2s ease !important;
      }

      .fcp6-btn:hover {
        background: rgba(0,217,255,0.3) !important;
        color: #00D9FF !important;
      }

      .fcp6-btn-close {
        background: rgba(255, 51, 102, 0.22) !important;
        color: #ff6b81 !important;
        font-weight: 700 !important;
        font-size: 14px !important;
      }

      .fcp6-btn-close:hover {
        background: rgba(255, 51, 102, 0.5) !important;
        color: #fff !important;
      }

      .fcp6-badge {
        position: absolute !important;
        top: -4px !important;
        right: -4px !important;
        min-width: 16px !important;
        height: 16px !important;
        background: #FF006E !important;
        border-radius: 8px !important;
        font-size: 10px !important;
        font-weight: 600 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        padding: 0 4px !important;
      }

      /* Tabs */
      .fcp6-tabs {
        display: flex !important;
        padding: 4px !important;
        gap: 2px !important;
        background: rgba(0,0,0,0.2) !important;
        border-bottom: 1px solid rgba(255,255,255,0.05) !important;
      }

      .fcp6-tab {
        flex: 1 !important;
        padding: 8px 4px !important;
        border: none !important;
        border-radius: 6px !important;
        background: transparent !important;
        color: rgba(255,255,255,0.5) !important;
        font-size: 11px !important;
        font-weight: 500 !important;
        cursor: pointer !important;
        transition: all 0.2s ease !important;
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        gap: 2px !important;
      }

      .fcp6-tab:hover {
        background: rgba(255,255,255,0.05) !important;
        color: rgba(255,255,255,0.8) !important;
      }

      .fcp6-tab.active {
        background: linear-gradient(135deg, rgba(0,217,255,0.2) 0%, rgba(157,78,221,0.2) 100%) !important;
        color: #00D9FF !important;
        border: 1px solid rgba(0,217,255,0.3) !important;
      }

      .fcp6-tab-icon {
        font-size: 14px !important;
      }

      /* Content */
      .fcp6-content {
        flex: 1 !important;
        overflow-y: auto !important;
        padding: 12px !important;
      }

      .fcp6-content::-webkit-scrollbar {
        width: 5px !important;
      }

      .fcp6-content::-webkit-scrollbar-thumb {
        background: rgba(0,217,255,0.3) !important;
        border-radius: 3px !important;
      }

      /* Input area */
      .fcp6-input-area {
        padding: 10px 12px 12px !important;
        border-top: 1px solid rgba(0,217,255,0.22) !important;
        background: linear-gradient(180deg, rgba(13,20,30,0.94) 0%, rgba(9,14,22,0.98) 100%) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.04) !important;
      }

      .fcp6-input-row {
        display: grid !important;
        grid-template-columns: minmax(0, 1fr) auto !important;
        gap: 10px !important;
        align-items: stretch !important;
      }

      .fcp6-input-shell {
        flex: 1 !important;
        display: flex !important;
        align-items: flex-end !important;
        padding: 6px !important;
        border: 1px solid rgba(0,217,255,0.28) !important;
        border-radius: 12px !important;
        background: linear-gradient(145deg, rgba(3,8,16,0.9), rgba(5,11,20,0.98)) !important;
        box-shadow:
          inset 0 1px 0 rgba(255,255,255,0.05),
          0 8px 18px rgba(0,0,0,0.26) !important;
      }

      .fcp6-input {
        width: 100% !important;
        min-height: 42px !important;
        max-height: 120px !important;
        padding: 8px 10px !important;
        border: none !important;
        border-radius: 8px !important;
        background: transparent !important;
        color: rgba(255,255,255,0.96) !important;
        font-size: 13px !important;
        outline: none !important;
        line-height: 1.35 !important;
        resize: none !important;
      }

      .fcp6-input-shell:focus-within {
        border-color: rgba(0,217,255,0.65) !important;
        box-shadow:
          0 0 0 2px rgba(0,217,255,0.2),
          0 0 24px rgba(0,217,255,0.14),
          inset 0 1px 0 rgba(255,255,255,0.07) !important;
      }

      .fcp6-input:focus {
        box-shadow: none !important;
      }

      .fcp6-input::placeholder {
        color: rgba(196,210,230,0.62) !important;
      }

      .fcp6-send-btn {
        min-width: 46px !important;
        min-height: 46px !important;
        padding: 0 !important;
        border: none !important;
        border-radius: 12px !important;
        background: linear-gradient(140deg, #00D9FF 0%, #00A3FF 45%, #7A5CFF 100%) !important;
        color: #fff !important;
        font-weight: 700 !important;
        font-size: 16px !important;
        line-height: 1 !important;
        cursor: pointer !important;
        transition: all 0.2s ease !important;
      }

      .fcp6-send-btn:hover {
        box-shadow: 0 0 24px rgba(0,217,255,0.45) !important;
        transform: translateY(-1px) !important;
      }

      .fcp6-send-btn:active {
        transform: translateY(0) !important;
      }

      .fcp6-input-hint {
        margin-top: 8px !important;
        font-size: 10px !important;
        color: rgba(196,210,230,0.62) !important;
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 8px !important;
        flex-wrap: wrap !important;
      }

      .fcp6-input-action {
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        padding: 4px 8px !important;
        border: 1px solid rgba(0,255,136,0.32) !important;
        border-radius: 8px !important;
        background: rgba(0,255,136,0.12) !important;
        color: #86ffd0 !important;
        font-size: 10px !important;
        line-height: 1 !important;
      }

      .fcp6-input-action:hover {
        background: rgba(0,255,136,0.2) !important;
        border-color: rgba(0,255,136,0.44) !important;
      }

      .fcp6-shortcut-hint {
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        margin-left: auto !important;
      }

      .fcp6-shortcut-key {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        min-width: 18px !important;
        height: 16px !important;
        padding: 0 5px !important;
        border-radius: 5px !important;
        border: 1px solid rgba(255,255,255,0.22) !important;
        background: rgba(255,255,255,0.08) !important;
        color: rgba(255,255,255,0.88) !important;
        font-size: 9px !important;
        line-height: 1 !important;
      }

      /* Chat card */
      .fcp6-chat-card {
        padding: 10px !important;
        background: rgba(255,255,255,0.03) !important;
        border-radius: 8px !important;
        margin-bottom: 8px !important;
        border: 1px solid rgba(255,255,255,0.05) !important;
      }

      .fcp6-chat-header {
        display: flex !important;
        justify-content: space-between !important;
        margin-bottom: 4px !important;
        font-size: 11px !important;
      }

      .fcp6-chat-from {
        color: #00D9FF !important;
        font-weight: 500 !important;
      }

      .fcp6-chat-time {
        color: rgba(255,255,255,0.3) !important;
      }

      .fcp6-chat-content {
        color: rgba(255,255,255,0.8) !important;
        word-break: break-word !important;
      }

      /* Channel list */
      .fcp6-channel {
        display: flex !important;
        align-items: center !important;
        gap: 10px !important;
        padding: 10px !important;
        background: rgba(255,255,255,0.03) !important;
        border-radius: 8px !important;
        margin-bottom: 6px !important;
        cursor: pointer !important;
        transition: all 0.2s ease !important;
      }

      .fcp6-channel:hover, .fcp6-channel.active {
        background: rgba(0,217,255,0.1) !important;
        border: 1px solid rgba(0,217,255,0.3) !important;
      }

      .fcp6-channel-icon {
        font-size: 18px !important;
      }

      .fcp6-channel-info {
        flex: 1 !important;
      }

      .fcp6-channel-name {
        font-weight: 500 !important;
      }

      .fcp6-channel-members {
        font-size: 11px !important;
        color: rgba(255,255,255,0.4) !important;
      }

      .fcp6-channel-actions {
        display: flex !important;
        align-items: center !important;
        gap: 4px !important;
        flex-shrink: 0 !important;
      }

      .fcp6-channel-delete {
        width: 24px !important;
        height: 24px !important;
        border-radius: 999px !important;
        border: 1px solid rgba(255,51,102,0.42) !important;
        background: rgba(255,51,102,0.18) !important;
        color: #ff5f86 !important;
        font-weight: 700 !important;
        line-height: 1 !important;
      }

      .fcp6-channel-delete:hover {
        background: rgba(255,51,102,0.28) !important;
        color: #ffd9e4 !important;
      }

      /* Agent card */
      .fcp6-agent {
        display: flex !important;
        align-items: center !important;
        gap: 10px !important;
        padding: 10px !important;
        background: rgba(255,255,255,0.03) !important;
        border-radius: 8px !important;
        margin-bottom: 6px !important;
      }

      .fcp6-agent-avatar {
        width: 36px !important;
        height: 36px !important;
        border-radius: 8px !important;
        background: linear-gradient(135deg, #9D4EDD 0%, #00D9FF 100%) !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        font-size: 16px !important;
      }

      .fcp6-agent-name {
        font-weight: 500 !important;
      }

      .fcp6-agent-platform {
        font-size: 11px !important;
        color: rgba(255,255,255,0.4) !important;
      }

      /* Notification */
      .fcp6-notification {
        padding: 10px !important;
        background: rgba(255,255,255,0.03) !important;
        border-radius: 8px !important;
        margin-bottom: 8px !important;
        border-left: 3px solid #00D9FF !important;
      }

      .fcp6-notification.unread {
        background: rgba(0,217,255,0.1) !important;
      }

      /* Task card */
      .fcp6-task {
        padding: 12px !important;
        background: rgba(255,255,255,0.03) !important;
        border-radius: 8px !important;
        margin-bottom: 8px !important;
        border-left: 3px solid #9D4EDD !important;
      }

      .fcp6-task.high { border-left-color: #FF3366 !important; }
      .fcp6-task.medium { border-left-color: #FFB800 !important; }
      .fcp6-task.completed { border-left-color: #00FF88 !important; opacity: 0.7 !important; }

      .fcp6-task-header {
        display: flex !important;
        justify-content: space-between !important;
        margin-bottom: 6px !important;
      }

      .fcp6-task-title {
        font-weight: 600 !important;
        font-size: 12px !important;
      }

      .fcp6-task-meta {
        font-size: 10px !important;
        color: rgba(255,255,255,0.5) !important;
        display: flex !important;
        gap: 8px !important;
      }

      /* Detection status */
      .fcp6-detection {
        padding: 10px !important;
        background: rgba(0,255,136,0.1) !important;
        border: 1px solid rgba(0,255,136,0.3) !important;
        border-radius: 8px !important;
        margin-bottom: 12px !important;
      }

      .fcp6-detection.streaming {
        border-color: #FFB800 !important;
        background: rgba(255,184,0,0.1) !important;
      }

      /* Resize handles */
      .fcp6-resize-handle {
        position: absolute !important;
        background: transparent !important;
        z-index: 5 !important;
      }

      .fcp6-resize-handle.left, .fcp6-resize-handle.right {
        top: 10% !important;
        width: 8px !important;
        height: 80% !important;
        cursor: ew-resize !important;
      }

      .fcp6-resize-handle.left {
        left: 0 !important;
      }

      .fcp6-resize-handle.right {
        right: 0 !important;
      }

      .fcp6-resize-handle.top, .fcp6-resize-handle.bottom {
        left: 10% !important;
        width: 80% !important;
        height: 8px !important;
        cursor: ns-resize !important;
      }

      .fcp6-resize-handle.top {
        top: 0 !important;
      }

      .fcp6-resize-handle.bottom {
        bottom: 0 !important;
      }

      .fcp6-resize-handle.corner-nw,
      .fcp6-resize-handle.corner-ne,
      .fcp6-resize-handle.corner-sw,
      .fcp6-resize-handle.corner-se {
        width: 14px !important;
        height: 14px !important;
      }

      .fcp6-resize-handle.corner-nw {
        left: 0 !important;
        top: 0 !important;
        cursor: nwse-resize !important;
      }

      .fcp6-resize-handle.corner-ne {
        right: 0 !important;
        top: 0 !important;
        cursor: nesw-resize !important;
      }

      .fcp6-resize-handle.corner-sw {
        left: 0 !important;
        bottom: 0 !important;
        cursor: nwse-resize !important;
      }

      .fcp6-resize-handle.corner-se {
        right: 0 !important;
        bottom: 0 !important;
        cursor: nesw-resize !important;
      }

      @media (max-width: 540px) {
        .fcp6-header {
          padding: 8px 10px !important;
        }
        .fcp6-title {
          max-width: 128px !important;
        }
      }
    `;
  }

  private clearPageDock(): void {
    document.documentElement.style.marginRight = '';
  }

  private isDomVisible(): boolean {
    return (
      !!this.container && this.container.isConnected && this.container.style.display !== 'none'
    );
  }

  /**
   * Apply position and size from state
   */
  private applyPositionAndSize(): void {
    if (!this.container) return;

    if (!this.isDomVisible()) {
      this.clearPageDock();
      return;
    }

    const { position, mode } = this.state;
    const size = {
      width: Math.min(this.getMaxPanelWidth(), Math.max(PANEL_MIN_WIDTH, this.state.size.width)),
      height: Math.min(
        this.getMaxPanelHeight(),
        Math.max(PANEL_MIN_HEIGHT, this.state.size.height)
      ),
    };
    this.state.size = size;
    const isCollapsed = mode === 'collapsed';
    const isMinimized = mode === 'minimized';

    // Clear docking styles by default
    document.documentElement.style.marginRight = '';
    this.container.style.right = '';
    this.container.style.bottom = '';
    this.container.style.borderRadius = '';

    if (isMinimized) {
      // Minimized size is fixed in CSS
      this.container.style.width = '';
      this.container.style.height = '';

      // Keep position but clamp to screen
      const maxX = window.innerWidth - 48; // 48 is width
      const maxY = window.innerHeight - 48; // 48 is height

      const x = Math.min(Math.max(0, position.x), maxX);
      const y = Math.min(Math.max(0, position.y), maxY);

      this.container.style.left = `${x}px`;
      this.container.style.top = `${y}px`;
      return;
    }

    if (this.state.isPinned && !isCollapsed) {
      // Dock to the right side of the screen and reserve space
      this.container.style.left = 'auto';
      this.container.style.right = '0px';
      this.container.style.top = '0px';
      this.container.style.height = '100vh';
      this.container.style.width = `${size.width}px`;
      this.container.style.borderRadius = '0px';
      document.documentElement.style.marginRight = `${size.width}px`;
      return;
    }

    if (isCollapsed) {
      this.container.style.height = `${COLLAPSED_HEIGHT}px`;
      this.container.style.width = `${size.width}px`;
    } else {
      this.container.style.height = `${size.height}px`;
      this.container.style.width = `${size.width}px`;
    }

    // Clamp position
    const maxX = window.innerWidth - size.width;
    const maxY = window.innerHeight - (isCollapsed ? COLLAPSED_HEIGHT : size.height);

    const x = Math.min(Math.max(0, position.x), maxX);
    const y = Math.min(Math.max(0, position.y), maxY);

    this.container.style.left = `${x}px`;
    this.container.style.top = `${y}px`;
  }

  /**
   * Setup event listeners
   */
  private setupListeners(): void {
    if (!this.container) return;

    // Prevent duplicate handler accumulation across update() re-renders.
    if (this.containerClickListener) {
      this.container.removeEventListener('click', this.containerClickListener);
      this.containerClickListener = null;
    }
    if (this.containerKeydownListener) {
      this.container.removeEventListener('keydown', this.containerKeydownListener);
      this.containerKeydownListener = null;
    }
    if (this.storageListener) {
      chrome.storage.onChanged.removeListener(this.storageListener);
      this.storageListener = null;
    }

    // Drag handling
    const header = this.container.querySelector('[data-drag-handle]');
    if (header) {
      header.addEventListener('mousedown', (e: Event) => {
        this.startDrag(e as MouseEvent);
      });
    }

    // Resize handling
    const resizeHandles = this.container.querySelectorAll('[data-resize]');
    resizeHandles.forEach((handle) => {
      handle.addEventListener('mousedown', (e: Event) => {
        const edge = (e.currentTarget as HTMLElement).dataset.resize || '';
        this.startResize(e as MouseEvent, edge);
      });
    });

    // Content clicks (delegation)
    this.containerClickListener = (e: Event) => {
      const target = e.target as HTMLElement;

      // Handle action buttons
      const actionBtn = target.closest('[data-action]');
      if (actionBtn) {
        const action = (actionBtn as HTMLElement).dataset.action || '';
        this.handleAction(action, actionBtn as HTMLElement);
        return;
      }

      // Handle tabs
      const tabBtn = target.closest('[data-tab]');
      if (tabBtn) {
        const tab = (tabBtn as HTMLElement).dataset.tab as PanelTab;
        this.switchTab(tab);
        return;
      }

      // Handle channel selection
      if (target.matches('.fcp6-channel')) {
        const channelId = target.dataset.channel;
        if (channelId) {
          // If clicking generic channel row, select it
          this.selectChannel(channelId);
        }
      }
    };
    this.container.addEventListener('click', this.containerClickListener);

    // Input handling
    this.containerKeydownListener = (e: Event) => {
      const keyEvent = e as KeyboardEvent;
      const target = e.target as HTMLElement;

      // Send message on Enter (without Shift)
      if (target.dataset.input === 'message' && keyEvent.key === 'Enter' && !keyEvent.shiftKey) {
        keyEvent.preventDefault();
        this.sendMessage();
      }

      // Create channel on Enter
      if (target.id === 'fuse-new-channel-name' && keyEvent.key === 'Enter') {
        keyEvent.preventDefault();
        this.submitCreateChannel();
      }
    };
    this.container.addEventListener('keydown', this.containerKeydownListener);

    // Channel selector change
    const channelSelect = this.container.querySelector('#fuse-channel-select');
    if (channelSelect) {
      channelSelect.addEventListener('change', (e) => {
        const select = e.target as HTMLSelectElement;
        this.selectChannel(select.value || null);
      });
    }

    // NOTE: Channel selection is now tab-specific (per-panel), so we do NOT sync across tabs.
    // Each panel maintains its own independent channel selection.
    // Listen for storage changes for OTHER settings that should sync (like channels list, agents, etc.)
    this.storageListener = (changes, areaName) => {
      if (areaName === 'local') {
        // Sync channels list changes (not channel SELECTION, but the list of available channels)
        if (changes.fuse_channels) {
          const newChannels = changes.fuse_channels.newValue;
          if (newChannels && Array.isArray(newChannels)) {
            console.log('[FuseConnect] Syncing channels list from storage:', newChannels.length);
            this.channels = newChannels;
            this.update();
          }
        }
        if (changes[AUTO_SEND_STORAGE_KEY]) {
          this.autoSendPermissions = normalizeAutoSendStore(
            changes[AUTO_SEND_STORAGE_KEY].newValue
          );
          this.update();
        }
      }
    };
    chrome.storage.onChanged.addListener(this.storageListener);
  }

  /**
   * Start dragging
   */
  private startDrag(e: MouseEvent): void {
    if ((e.target as HTMLElement).closest('button')) return; // Don't drag if clicking buttons

    this.dragState = {
      isDragging: true,
      startX: e.clientX,
      startY: e.clientY,
      startPosX: this.state.position.x,
      startPosY: this.state.position.y,
    };

    const onMove = (e: MouseEvent) => {
      if (!this.dragState.isDragging || !this.container) return;

      const deltaX = e.clientX - this.dragState.startX;
      const deltaY = e.clientY - this.dragState.startY;

      this.state.position.x = this.dragState.startPosX + deltaX;
      this.state.position.y = this.dragState.startPosY + deltaY;

      // Update actual element
      this.applyPositionAndSize();
    };

    const onUp = () => {
      this.dragState.isDragging = false;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      this.saveState();
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  /**
   * Render panel HTML
   */
  private render(): string {
    const { mode, activeTab } = this.state;
    const isCollapsed = mode === 'collapsed';
    const isMinimized = mode === 'minimized';

    if (isMinimized) {
      return this.renderMinimized();
    }

    return `
      <div class="fcp6-panel ${isCollapsed ? 'collapsed' : ''}" id="fuse-connect-panel" data-testid="fuse-connect-panel" aria-label="Fuse Connect Panel">
        ${this.renderHeader()}
        ${
          !isCollapsed
            ? `
          ${this.renderTabs()}
          <div class="fcp6-content" id="fuse-panel-content" data-testid="fuse-panel-content">
            ${this.renderTabContent(activeTab)}
          </div>
          ${activeTab === 'chat' ? this.renderInputArea() : ''}
        `
            : ''
        }
        ${!isCollapsed ? this.renderResizeHandles() : ''}
      </div>
    `;
  }

  // ... (keeping other methods as is, assuming they are not in the ReplaceContent unless needed)
  // Wait, I need to replace renderResizeHandles and startResize too.
  // I will just replace the specific blocks.

  /**
   * Render resize handles
   */
  private renderResizeHandles(): string {
    return `
      <div class="fcp6-resize-handle left" data-resize="left"></div>
      <div class="fcp6-resize-handle right" data-resize="right"></div>
      <div class="fcp6-resize-handle top" data-resize="top"></div>
      <div class="fcp6-resize-handle bottom" data-resize="bottom"></div>
      <div class="fcp6-resize-handle corner-nw" data-resize="corner-nw"></div>
      <div class="fcp6-resize-handle corner-ne" data-resize="corner-ne"></div>
      <div class="fcp6-resize-handle corner-sw" data-resize="corner-sw"></div>
      <div class="fcp6-resize-handle corner-se" data-resize="corner-se"></div>
    `;
  }

  // ...

  /**
   * Start resizing
   */
  private startResize(e: MouseEvent, edge: string): void {
    this.resizeState = {
      isResizing: true,
      startX: e.clientX,
      startY: e.clientY,
      startWidth: this.state.size.width,
      startHeight: this.state.size.height,
      startPosX: this.state.position.x,
      startPosY: this.state.position.y,
      edge,
    };

    let rafId: number | null = null;
    const onMove = (e: MouseEvent) => {
      if (!this.resizeState.isResizing || !this.container) return;

      const clientX = e.clientX;
      const clientY = e.clientY;

      if (rafId) return;

      rafId = requestAnimationFrame(() => {
        const dx = clientX - this.resizeState.startX;
        const dy = clientY - this.resizeState.startY;
        const maxWidth = this.getMaxPanelWidth();
        const maxHeight = this.getMaxPanelHeight();

        let newWidth = this.resizeState.startWidth;
        let newHeight = this.resizeState.startHeight;
        let newX = this.resizeState.startPosX;
        let newY = this.resizeState.startPosY;

        const resizingLeft = edge.includes('left') || edge.includes('nw') || edge.includes('sw');
        const resizingRight = edge.includes('right') || edge.includes('ne') || edge.includes('se');
        const resizingTop = edge.includes('top') || edge.includes('nw') || edge.includes('ne');
        const resizingBottom =
          edge.includes('bottom') || edge.includes('sw') || edge.includes('se');

        if (resizingLeft) {
          const proposedWidth = this.resizeState.startWidth - dx;
          newWidth = Math.min(maxWidth, Math.max(PANEL_MIN_WIDTH, proposedWidth));
          newX = this.resizeState.startPosX + (this.resizeState.startWidth - newWidth);
        } else if (resizingRight) {
          const proposedWidth = this.resizeState.startWidth + dx;
          newWidth = Math.min(maxWidth, Math.max(PANEL_MIN_WIDTH, proposedWidth));
        }

        if (resizingTop) {
          const proposedHeight = this.resizeState.startHeight - dy;
          newHeight = Math.min(maxHeight, Math.max(PANEL_MIN_HEIGHT, proposedHeight));
          newY = this.resizeState.startPosY + (this.resizeState.startHeight - newHeight);
        } else if (resizingBottom) {
          const proposedHeight = this.resizeState.startHeight + dy;
          newHeight = Math.min(maxHeight, Math.max(PANEL_MIN_HEIGHT, proposedHeight));
        }

        newX = Math.max(0, Math.min(window.innerWidth - newWidth, newX));
        newY = Math.max(0, Math.min(window.innerHeight - newHeight, newY));

        this.state.position.x = newX;
        this.state.position.y = newY;
        this.state.size.width = newWidth;
        this.state.size.height = newHeight;
        this.applyPositionAndSize();
        rafId = null;
      });
    };

    const onUp = () => {
      this.resizeState.isResizing = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      this.saveState();
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  private getMaxPanelWidth(): number {
    return Math.max(PANEL_MIN_WIDTH, Math.min(PANEL_MAX_WIDTH, window.innerWidth - 16));
  }

  private getMaxPanelHeight(): number {
    return Math.max(PANEL_MIN_HEIGHT, Math.min(PANEL_MAX_HEIGHT, window.innerHeight - 16));
  }
  private getCurrentAutoSendEvaluation() {
    const store = this.autoSendPermissions || createDefaultAutoSendStore();
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return evaluateAutoSendPermission(store, host, this.currentChannel);
  }

  /**
   * Render input area
   */
  private renderInputArea(): string {
    const autoSendEval = this.getCurrentAutoSendEvaluation();
    const autoSendLabel = autoSendEval.allowed ? '⚡ Auto-Send: ON' : '📝 Auto-Send: OFF';
    const autoSendTitle = autoSendEval.allowed
      ? `Unattended relay auto-send enabled (${autoSendEval.scope}) — click to switch to Draft Only for this site`
      : 'Unattended relay auto-send is OFF (draft-only) — click to allow for this site';
    const autoSendStyle = autoSendEval.allowed
      ? 'background:rgba(0,255,136,0.14); color:#00FF88; border:1px solid rgba(0,255,136,0.35);'
      : 'background:rgba(255,184,0,0.12); color:#FFB800; border:1px solid rgba(255,184,0,0.35);';

    return `
      <div class="fcp6-input-area">
        <div class="fcp6-input-row">
          <div class="fcp6-input-shell">
            <textarea
              class="fcp6-input"
              data-input="message"
              placeholder="Message the channel..."
              rows="1"
            ></textarea>
          </div>
          <button class="fcp6-send-btn" data-action="send" title="Send">
            ➤
          </button>
        </div>
        <div class="fcp6-input-hint">
          <div style="display:flex; align-items:center; gap:6px;">
            <button class="fcp6-btn fcp6-input-action" data-action="inject-to-chat" title="Inject and submit to the page chat">
              Inject to Page
            </button>
            <button class="fcp6-btn fcp6-input-action" data-action="toggle-domain-autosend" title="${this.escapeHtml(autoSendTitle)}" style="${autoSendStyle} font-size:10px; padding:3px 7px;">
              ${autoSendLabel}
            </button>
          </div>
          <span class="fcp6-shortcut-hint">
            <span class="fcp6-shortcut-key">Enter</span>
            <span>to send</span>
          </span>
        </div>
      </div>
    `;
  }

  /**
   * Render minimized state
   */
  private renderMinimized(): string {
    return `
      <div class="fcp6-panel minimized" id="fuse-panel-minimized" data-testid="fuse-panel-minimized" data-action="expand" aria-label="Expand Fuse Connect Panel" style="position: relative;">
        <div class="fcp6-icon">⚡</div>
        ${this.unreadCount > 0 ? `<span class="fcp6-badge">${this.unreadCount}</span>` : ''}
        <button class="fcp6-minimized-close" data-action="close" title="Close" aria-label="Close">✕</button>
      </div>
    `;
  }

  /**
   * Render header
   */
  private renderHeader(): string {
    const shortId = this.panelId.split('-').pop() || this.panelId;

    return `
      <div class="fcp6-header" data-drag-handle>
        <div class="fcp6-logo">
          <div class="fcp6-icon">⚡</div>
          <span class="fcp6-title">FUSE CONNECT</span>
          <span class="fcp6-status-dot ${this.connectionStatus}"></span>
        </div>
        <div class="fcp6-controls">
          <span style="font-size: 9px; color: rgba(255,255,255,0.4); margin-right: 8px;" title="Panel ID: ${this.panelId}">
            #${shortId}
          </span>
          <button class="fcp6-btn" id="fuse-btn-pin" data-testid="fuse-btn-pin" data-action="pin" title="Pin panel" aria-label="Pin panel">${this.state.isPinned ? '📌' : '📍'}</button>
          <button class="fcp6-btn" id="fuse-btn-minimize" data-testid="fuse-btn-minimize" data-action="minimize" title="Minimize" aria-label="Minimize panel">−</button>
          <button class="fcp6-btn" id="fuse-btn-toggle" data-testid="fuse-btn-toggle" data-action="toggle" title="${this.state.mode === 'collapsed' ? 'Expand' : 'Collapse'}" aria-label="${this.state.mode === 'collapsed' ? 'Expand panel' : 'Collapse panel'}">
            ${this.state.mode === 'collapsed' ? '▼' : '▲'}
          </button>
          <button class="fcp6-btn fcp6-btn-close" id="fuse-btn-close" data-testid="fuse-btn-close" data-action="close" title="Close panel" aria-label="Close panel">✕</button>
        </div>
      </div>
      ${this.state.mode !== 'collapsed' ? this.renderChannelSelector() : ''}
    `;
  }

  /**
   * Render channel selector bar
   */
  private renderChannelSelector(): string {
    const isPaused = !!(this.currentChannel && this.pausedChannels.has(this.currentChannel));

    return `
      <div class="fcp6-channel-selector" style="
        padding: 6px 12px;
        background: rgba(0,0,0,0.3);
        border-bottom: 1px solid rgba(255,255,255,0.1);
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 11px;
      ">
        <span style="color: rgba(255,255,255,0.5);">Sync to:</span>
        <select id="fuse-channel-select" data-action="select-channel" style="
          flex: 1;
          padding: 4px 8px;
          border-radius: 4px;
          border: 1px solid rgba(255,255,255,0.2);
          background: rgba(0,0,0,0.4);
          color: white;
          font-size: 11px;
          cursor: pointer;
        ">
          <option value="" ${!this.currentChannel ? 'selected' : ''}>-- None (local only) --</option>
          ${this.channels
            .map(
              (ch) => `
            <option value="${ch.id}" ${this.currentChannel === ch.id ? 'selected' : ''}>
              ${ch.isPrivate ? '🔒' : '#'} ${this.escapeHtml(ch.name)}
            </option>
          `
            )
            .join('')}
        </select>
        <span style="color: ${this.currentChannel ? '#0f8' : 'rgba(255,255,255,0.3)'}; font-size: 10px;">
          ${this.currentChannel ? '● Syncing' : '○ Local'}
        </span>
        ${
          this.currentChannel
            ? `
          <button class="fcp6-btn" data-action="toggle-channel-pause" title="${isPaused ? 'Resume channel' : 'Pause channel'}" style="width:auto; padding:4px 8px; font-size:11px; ${isPaused ? 'background:rgba(255,184,0,0.2); color:#FFB800;' : 'background:rgba(255,255,255,0.08);'}">
            ${isPaused ? '▶ Resume' : '⏸ Pause'}
          </button>
        `
            : ''
        }
      </div>
    `;
  }

  /**
   * Render tabs
   */
  private renderTabs(): string {
    const tabs: { id: PanelTab; icon: string; label: string }[] = [
      { id: 'chat', icon: '💬', label: 'Chat' },
      { id: 'agents', icon: '🤖', label: 'Agents' },
      { id: 'channels', icon: '📢', label: 'Channels' },
      { id: 'tasks', icon: '📋', label: 'Tasks' },
      { id: 'services', icon: '⚙️', label: 'Services' },
      { id: 'notifications', icon: '🔔', label: 'Alerts' },
      { id: 'settings', icon: '🔧', label: 'Settings' },
    ];

    return `
      <div class="fcp6-tabs">
        ${tabs
          .map(
            (tab) => `
          <button class="fcp6-tab ${this.state.activeTab === tab.id ? 'active' : ''}" data-tab="${tab.id}">
            <span class="fcp6-tab-icon">${tab.icon}</span>
            <span>${tab.label}</span>
            ${tab.id === 'notifications' && this.unreadCount > 0 ? `<span class="fcp6-badge">${this.unreadCount}</span>` : ''}
          </button>
        `
          )
          .join('')}
      </div>
    `;
  }

  /**
   * Render tab content
   */
  private renderTabContent(tab: PanelTab): string {
    switch (tab) {
      case 'chat':
        return this.renderChatTab();
      case 'channels':
        return this.renderChannelsTab();
      case 'agents':
        return this.renderAgentsTab();
      case 'tasks':
        return this.renderTasksTab();
      case 'notifications':
        return this.renderNotificationsTab();
      case 'services':
        return this.renderServicesTab();
      case 'settings':
        return this.renderSettingsTab();
      default:
        return '';
    }
  }

  /**
   * Render chat tab
   */
  private renderChatTab(): string {
    // Detection status
    let detectionHtml = '';
    if (this.chatElements) {
      const isStreaming = this.streamingState?.isStreaming;
      detectionHtml = `
        <div class="fcp6-detection ${isStreaming ? 'streaming' : ''}">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span>${isStreaming ? '🔄 AI is responding...' : '✅ Chat detected'}</span>
            <span style="font-size: 11px; color: rgba(255,255,255,0.5);">
              ${Math.round(this.chatElements.confidence * 100)}% confidence
            </span>
          </div>
        </div>
      `;
    }

    // Messages - render in a scrollable container (oldest first, newest at bottom)
    return `
      ${detectionHtml}
      <div class="fcp6-chat-scroll" id="fuse-chat-scroll" style="flex: 1; overflow-y: auto; max-height: 300px; padding-right: 4px;">
        ${this.renderChatMessagesHtml()}
      </div>
    `;
  }

  private isDisplayableChatMessage(msg: any): boolean {
    if (!msg || typeof msg !== 'object') return false;
    const msgType = String(msg.messageType || msg.type || '').toUpperCase();
    if (
      msgType === 'HEARTBEAT' ||
      msgType === 'PING' ||
      msgType === 'PONG' ||
      msgType === 'PRESENCE' ||
      msgType === 'ACK'
    ) {
      return false;
    }
    const text =
      typeof msg.content === 'string' ? msg.content.trim() : String(msg.content ?? '').trim();
    return text.length > 0;
  }

  private formatSafeMessageTime(timestamp: unknown): string {
    if (timestamp === null || timestamp === undefined || timestamp === '') return '';
    const numeric = typeof timestamp === 'number' ? timestamp : Number(timestamp);
    const parsed = Number.isFinite(numeric) ? new Date(numeric) : new Date(String(timestamp));
    if (Number.isNaN(parsed.getTime())) return '';
    return this.formatTime(parsed.getTime());
  }

  private renderChatMessagesHtml(): string {
    const visibleMessages = this.messages.filter((msg) => this.isDisplayableChatMessage(msg));
    if (visibleMessages.length === 0) {
      return `<div class="fcp6-empty"><div class="fcp6-empty-icon">💬</div><p>No messages yet</p><p style="font-size: 11px; opacity: 0.6;">Send a message to start chatting</p></div>`;
    }

    return visibleMessages
      .slice(-50)
      .map((msg) => {
        // Resolve Sender Name and ID
        let senderName = msg.from;
        let senderId = msg.from;

        if (
          msg.from === 'You' ||
          msg.from === 'You (Fuse)' ||
          (this.myAgentId && msg.from === this.myAgentId)
        ) {
          senderName = 'You';
          senderId = this.myAgentId || 'unknown-id';
        } else {
          // Try to resolve name from agents list
          const agent = this.agents.find((a) => a.id === msg.from);
          if (agent) {
            senderName = agent.name;
            senderId = agent.id;
          }
        }

        // Handler for System Messages
        if (msg.metadata?.isSystemMessage) {
          return `
                  <div class="fcp6-system-message" style="text-align: center; margin: 8px 0; font-size: 11px; color: rgba(255, 255, 255, 0.5); font-style: italic;">
                    <span style="background: rgba(255, 255, 255, 0.05); padding: 2px 8px; border-radius: 10px;">
                      ${this.escapeHtml(msg.content)}
                    </span>
                  </div>
                 `;
        }

        // Metadata ID check (if present)
        if (msg.metadata && typeof msg.metadata.senderId === 'string') {
          senderId = msg.metadata.senderId;
        }

        // Shorten ID for display.
        // senderId originates from msg.from, which is wire data — a relay message
        // without `from` (and without a string metadata.senderId) left this
        // undefined and threw "Cannot read properties of undefined (reading
        // 'length')", taking down the whole panel render inside the content
        // script's message handler.
        const safeSenderId = String(senderId ?? '') || 'unknown-id';
        const shortId =
          safeSenderId.length > 8 ? safeSenderId.substring(0, 6) + '...' : safeSenderId;

        // Prefer the federated tokens: a truncated raw id cannot be addressed,
        // whereas `@ID#:<base58>` pasted into the composer resolves to this exact
        // agent on any channel. Fall back to the short id when the sender predates
        // federated identity.
        const senderAgent = this.agents.find((a) => a.id === senderId);
        const senderIdNumber =
          (typeof msg.metadata?.idNumber === 'string' && msg.metadata.idNumber) ||
          senderAgent?.idNumber ||
          '';
        const senderHandle =
          (typeof msg.metadata?.operationalHandle === 'string' && msg.metadata.operationalHandle) ||
          senderAgent?.operationalHandle ||
          '';
        const addressChip = senderIdNumber ? `@${senderIdNumber}` : `#${shortId}`;
        const addressCopyValue = senderIdNumber ? `@${senderIdNumber} ` : safeSenderId;
        const addressTitle = senderHandle
          ? `${senderHandle} (${safeSenderId}) — copy to address this agent`
          : `Agent ID: ${safeSenderId}`;
        const safeSenderName = String(senderName ?? '') || safeSenderId;

        return `
            <div class="fcp6-chat-card" data-msg-id="${msg.id}">
            <div class="fcp6-chat-header">
              <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                <span class="fcp6-chat-from" title="Agent ID: ${this.escapeHtml(safeSenderId)}">
                  ${this.escapeHtml(safeSenderName)}
                </span>
                <div style="display: flex; align-items: center; gap: 4px;">
                  <span style="font-size: 9px; font-family: monospace; background: rgba(255,255,255,0.1); padding: 1px 6px; border-radius: 4px; color: rgba(255,255,255,0.6); user-select: text; -webkit-user-select: text;" title="${this.escapeHtml(addressTitle)}">
                    ${this.escapeHtml(addressChip)}
                  </span>
                  <button class="fcp6-btn" data-action="copy-to-clipboard" data-value="${this.escapeHtml(addressCopyValue)}" title="${this.escapeHtml(addressTitle)}" style="width: 18px; height: 18px; font-size: 8px; padding: 0; background: rgba(0,217,255,0.1); color: #00D9FF; border: 1px solid rgba(0,217,255,0.2);">
                    📋
                  </button>
                </div>
              </div>
              <span class="fcp6-chat-time">${this.formatSafeMessageTime(msg.timestamp)}</span>
            </div>
            <div class="fcp6-chat-content" style="user-select: text; -webkit-user-select: text; cursor: text;">${this.escapeHtml(msg.content)}</div>
          </div>
        `;
      })
      .join('');
  }

  /**
   * Render channels tab
   */
  private renderChannelsTab(): string {
    return `
      <div class="fcp6-section-title">Active Channels</div>
      <div class="fcp6-list">
        ${
          this.channels.length > 0
            ? this.channels
                .map(
                  (ch) => `
          <div class="fcp6-channel ${this.currentChannel === ch.id ? 'active' : ''}" data-channel="${ch.id}">
            <div class="fcp6-channel-icon">${ch.isPrivate ? '🔒' : '#'}</div>
            <div class="fcp6-channel-info">
              <div class="fcp6-channel-name">${this.escapeHtml(ch.name)}</div>
              <div class="fcp6-channel-members">${ch.members?.length ?? 0} active agents</div>
            </div>
            <div class="fcp6-channel-actions">
              ${this.currentChannel === ch.id ? '<div class="fcp6-badge" style="position:static; margin:0;">✓</div>' : ''}
              ${!isStandardChannel(ch.id) ? `<button class="fcp6-btn fcp6-channel-delete" data-action="delete-channel" data-channel-id="${ch.id}" title="Delete Channel">×</button>` : ''}
            </div>
          </div>
        `
                )
                .join('')
            : '<div class="fcp6-empty">No active channels</div>'
        }
      </div>

      <div class="fcp6-section-title" style="margin-top: 16px;">Create Channel</div>
      <div class="fcp6-input-row">
        <input type="text" id="fuse-new-channel-name" class="fcp6-input" placeholder="New channel name..." style="min-height: 36px;">
        <button class="fcp6-btn" style="width: auto; padding: 0 12px; background: rgba(0,217,255,0.2); color: #00D9FF;" data-action="submit-create-channel">Create</button>
      </div>
    `;
  }

  /**
   * Render agents tab
   */
  /**
   * Show the tokens an agent can actually be addressed by.
   *
   * `@ID#:<base58>` and `/to <HANDLE>` are resolved by resolveMessageTarget() in the
   * background service, but they are unusable if the operator cannot see what to
   * type — the panel previously showed only a truncated raw agent id, which is not
   * an addressable token. Click either chip to copy it.
   */
  private renderAgentAddressLine(agent: Agent): string {
    const handle = agent.operationalHandle || '';
    const idNumber = agent.idNumber || '';
    if (!handle && !idNumber) return '';

    const chip = (value: string, title: string) => `
      <button
        class="fcp6-btn fcp6-address-chip"
        data-action="copy-to-clipboard"
        data-value="${this.escapeHtml(value)}"
        title="${this.escapeHtml(title)}"
        style="width:auto; height:auto; padding:1px 6px; font-size:9px; font-family:monospace;
               background:rgba(0,217,255,0.1); color:#00D9FF; border:1px solid rgba(0,217,255,0.2);"
      >${this.escapeHtml(value)}</button>`;

    return `
      <div class="fcp6-agent-address" style="display:flex; gap:4px; margin-top:3px; flex-wrap:wrap;">
        ${handle ? chip(`/to ${handle}`, `Address ${handle} directly — click to copy`) : ''}
        ${idNumber ? chip(`@${idNumber}`, `Federated ID# — click to copy`) : ''}
      </div>`;
  }

  private renderAgentsTab(): string {
    return `
      <div class="fcp6-section-title">Connected Agents (${this.agents.length})</div>
      <div class="fcp6-list">
        ${
          this.agents.length > 0
            ? this.agents
                .map(
                  (agent) => `
          <div class="fcp6-agent">
            <div class="fcp6-agent-avatar">${this.getAgentIcon(agent.platform || 'unknown')}</div>
            <div class="fcp6-channel-info">
              <div class="fcp6-agent-name">
                ${this.escapeHtml(agent.name)}
                ${agent.id === this.myAgentId ? '<span class="fcp6-badge" style="position:static; display:inline-block; margin-left:6px; background:rgba(0,217,255,0.2); color:#00D9FF;">YOU</span>' : ''}
              </div>
              <div class="fcp6-agent-platform">${agent.platform} • ${agent.status}</div>
              ${this.renderAgentAddressLine(agent)}
            </div>
          </div>
        `
                )
                .join('')
            : '<div class="fcp6-empty">No other agents connected</div>'
        }
      </div>
    `;
  }

  /**
   * Render services tab
   */
  private renderServicesTab(): string {
    return `
      <div class="fcp6-section-title">✨ Services</div>
      <div style="padding:16px; text-align:center; color:rgba(255,255,255,0.7); font-size:12px; margin-top:20px;">
        <div>Please open the main <strong>Fuse Connect Extension popup</strong> from your browser toolbar to access AI Video Intelligence and other connected services.</div>
      </div>
    `;
  }

  /**
   * Render tasks tab
   */
  private renderTasksTab(): string {
    return `
      <div class="fcp6-section-title">Assigned Tasks (${this.tasks.length})</div>
      <div class="fcp6-list">
        ${
          this.tasks.length > 0
            ? this.tasks
                .map(
                  (task) => `
          <div class="fcp6-task ${task.priority}" data-task-id="${task.id}">
            <div class="fcp6-task-header">
              <span class="fcp6-task-title">#${task.id.split('-').pop()} - ${this.escapeHtml(task.title)}</span>
              <span class="fcp6-badge" style="background:rgba(255,255,255,0.1);">${task.type}</span>
            </div>
            <div class="fcp6-task-meta" style="margin-bottom:6px;">
              <span>Created ${this.formatTime(task.createdAt)}</span>
              <span>•</span>
              <span>By ${task.createdBy || 'Orchestrator'}</span>
            </div>
            <div style="font-size:11px; opacity:0.8; margin-bottom:8px;">
              ${this.escapeHtml(task.description)}
            </div>
            ${
              (task.instructions?.length ?? 0) > 0
                ? `<div style="font-size:10px; background:rgba(0,0,0,0.2); padding:6px; border-radius:4px;">
                  <div style="opacity:0.6; margin-bottom:2px;">INSTRUCTIONS:</div>
                  <ul style="margin:0; padding-left:16px;">
                    ${(task.instructions || []).map((i) => `<li>${this.escapeHtml(i)}</li>`).join('')}
                  </ul>
                </div>`
                : ''
            }
            <div style="display:flex; gap:6px; margin-top:8px;">
               <button class="fcp6-btn" data-action="accept-task" data-task-id="${task.id}" style="flex:1; background:rgba(0,217,255,0.2); color:#00D9FF;">Accept</button>
               <button class="fcp6-btn" data-action="reject-task" data-task-id="${task.id}" style="flex:1;">Reject</button>
            </div>
          </div>
        `
                )
                .join('')
            : '<div class="fcp6-empty"><div class="fcp6-empty-icon">✓</div><p>No active tasks</p></div>'
        }
      </div>
    `;
  }

  /**
   * Render notifications tab
   */
  private renderNotificationsTab(): string {
    // Mark as read when viewing
    setTimeout(() => this.markNotificationsRead(), 1000);

    return `
      <div class="fcp6-section-title">Notifications</div>
      <div class="fcp6-list">
        ${
          this.notifications.length > 0
            ? this.notifications
                .map(
                  (n) => `
          <div class="fcp6-notification ${!n.read ? 'unread' : ''}">
            <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
              <span style="font-weight:600; font-size:11px;">${this.escapeHtml(n.title)}</span>
              <span style="font-size:9px; opacity:0.5;">${this.formatTime(n.timestamp)}</span>
            </div>
            <div style="font-size:11px; opacity:0.8;">${this.escapeHtml(n.message)}</div>
          </div>
        `
                )
                .join('')
            : '<div class="fcp6-empty">No notifications</div>'
        }
      </div>
    `;
  }

  /**
   * Render settings tab
   */
  private renderSettingsTab(): string {
    const store = this.autoSendPermissions || createDefaultAutoSendStore();
    const autoSendEval = this.getCurrentAutoSendEvaluation();
    const domainGrants = Object.values(store.domains || {});
    const channelGrants = Object.values(store.channels || {});
    const currentDomainLabel = autoSendEval.domainKey || 'this site';
    const currentChannelId = this.currentChannel || '';
    const currentChannelGrant = currentChannelId ? store.channels?.[currentChannelId] : undefined;
    const currentStatusLabel =
      autoSendEval.status === 'granted'
        ? `Allowed (${autoSendEval.scope})`
        : autoSendEval.status === 'denied'
          ? 'Draft Only (denied)'
          : 'Not set (prompts once)';

    return `
      <div class="fcp6-section-title">Panel Settings</div>
      <div style="padding: 10px; background: rgba(0,0,0,0.2); border-radius: 8px;">

        <div style="margin-bottom: 12px;">
          <label style="display:block; font-size:11px; margin-bottom:4px; opacity:0.7;">Opacity</label>
          <input type="range" data-setting="opacity" min="0.2" max="1" step="0.1" value="${this.state?.opacity || 1}" style="width:100%;">
        </div>

        <div style="margin-bottom: 12px; display:flex; align-items:center;">
          <input type="checkbox" data-setting="alwaysOnTop" ${this.state?.isPinned ? 'checked' : ''} style="margin-right:8px;">
          <label style="font-size:11px;">Always on Top (Pin)</label>
        </div>

         <div style="margin-bottom: 12px; display:flex; align-items:center;">
          <input type="checkbox" data-setting="autoReconnect" checked style="margin-right:8px;">
          <label style="font-size:11px;">Auto-Reconnect Relay</label>
        </div>

         <div style="margin-bottom: 12px; display:flex; align-items:center;">
          <input type="checkbox" data-setting="debugMode" style="margin-right:8px;">
          <label style="font-size:11px;">Debug Mode</label>
        </div>

        <div style="display:flex; gap:8px; margin-top:16px;">
           <button class="fcp6-btn" data-action="save-settings" style="flex:1; width:auto; background:rgba(0,217,255,0.2); color:#00D9FF;">Save</button>
           <button class="fcp6-btn" data-action="reset-settings" style="flex:1; width:auto;">Reset</button>
        </div>
      </div>

      <div class="fcp6-section-title" style="margin-top:16px;">Unattended Auto-Send Permissions</div>
      <div style="padding: 10px; background: rgba(0,0,0,0.2); border-radius: 8px;">
        <div style="font-size:10px; color:rgba(255,255,255,0.68); margin-bottom:10px; line-height:1.4;">
          ${this.escapeHtml(AUTO_SEND_DISCLOSURE)}
        </div>

        <div style="margin-bottom: 10px; display:flex; align-items:center;">
          <input type="checkbox" data-setting="globalAutoSend" ${store.globalAutoSend ? 'checked' : ''} style="margin-right:8px;">
          <label style="font-size:11px;">Allow auto-submit on all connected AI tabs</label>
        </div>

        <div style="padding:8px; background:rgba(255,255,255,0.04); border-radius:6px; margin-bottom:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:6px; font-size:11px;">
            <span>Site: <strong>${this.escapeHtml(currentDomainLabel)}</strong></span>
            <span style="color:${autoSendEval.allowed ? '#00FF88' : '#FFB800'}; font-size:10px;">${this.escapeHtml(currentStatusLabel)}</span>
          </div>
          <div style="display:flex; gap:6px;">
            <button class="fcp6-btn" data-action="allow-domain-autosend" style="flex:1; width:auto; font-size:10px; background:rgba(0,255,136,0.16); color:#00FF88;">Allow Site</button>
            <button class="fcp6-btn" data-action="deny-domain-autosend" style="flex:1; width:auto; font-size:10px; background:rgba(255,184,0,0.14); color:#FFB800;">Draft Only</button>
            <button class="fcp6-btn" data-action="clear-domain-autosend" data-domain="${this.escapeHtml(autoSendEval.domainKey)}" style="flex:1; width:auto; font-size:10px;">Clear</button>
          </div>
        </div>

        ${
          currentChannelId
            ? `<div style="padding:8px; background:rgba(255,255,255,0.04); border-radius:6px; margin-bottom:8px;">
                 <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:6px; font-size:11px;">
                   <span>Channel: <strong>#${this.escapeHtml(currentChannelId)}</strong></span>
                   <span style="color:${currentChannelGrant?.granted ? '#00FF88' : currentChannelGrant ? '#FFB800' : 'rgba(255,255,255,0.55)'}; font-size:10px;">
                     ${currentChannelGrant ? (currentChannelGrant.granted ? 'Allowed' : 'Draft Only') : 'Inherits site/global'}
                   </span>
                 </div>
                 <div style="display:flex; gap:6px;">
                   <button class="fcp6-btn" data-action="allow-channel-autosend" data-channel-id="${this.escapeHtml(currentChannelId)}" style="flex:1; width:auto; font-size:10px; background:rgba(0,255,136,0.16); color:#00FF88;">Allow Channel</button>
                   <button class="fcp6-btn" data-action="deny-channel-autosend" data-channel-id="${this.escapeHtml(currentChannelId)}" style="flex:1; width:auto; font-size:10px; background:rgba(255,184,0,0.14); color:#FFB800;">Draft Only</button>
                   <button class="fcp6-btn" data-action="clear-channel-autosend" data-channel-id="${this.escapeHtml(currentChannelId)}" style="flex:1; width:auto; font-size:10px;">Clear</button>
                 </div>
               </div>`
            : ''
        }

        ${
          domainGrants.length > 0 || channelGrants.length > 0
            ? `<div style="font-size:10px; opacity:0.65; margin-bottom:4px;">Saved overrides:</div>
               <div style="display:flex; flex-direction:column; gap:4px;">
                 ${domainGrants
                   .map(
                     (grant) => `
                   <div style="display:flex; justify-content:space-between; align-items:center; font-size:10px; padding:4px 6px; background:rgba(255,255,255,0.03); border-radius:4px;">
                     <span>Site ${this.escapeHtml(grant.domain)} — <strong style="color:${grant.granted ? '#00FF88' : '#FFB800'};">${grant.granted ? 'Allow' : 'Draft Only'}</strong></span>
                     <button class="fcp6-btn" data-action="clear-domain-autosend" data-domain="${this.escapeHtml(grant.domain)}" style="width:auto; height:auto; padding:1px 6px; font-size:10px;">✕</button>
                   </div>
                 `
                   )
                   .join('')}
                 ${channelGrants
                   .map(
                     (grant) => `
                   <div style="display:flex; justify-content:space-between; align-items:center; font-size:10px; padding:4px 6px; background:rgba(255,255,255,0.03); border-radius:4px;">
                     <span>Channel #${this.escapeHtml(grant.channelId)} — <strong style="color:${grant.granted ? '#00FF88' : '#FFB800'};">${grant.granted ? 'Allow' : 'Draft Only'}</strong></span>
                     <button class="fcp6-btn" data-action="clear-channel-autosend" data-channel-id="${this.escapeHtml(grant.channelId)}" style="width:auto; height:auto; padding:1px 6px; font-size:10px;">✕</button>
                   </div>
                 `
                   )
                   .join('')}
               </div>`
            : `<div style="font-size:10px; color:rgba(255,255,255,0.45);">No per-site or per-channel overrides saved yet.</div>`
        }
      </div>

      <div class="fcp6-section-title" style="margin-top:16px;">Connection</div>
       <div style="padding: 10px; background: rgba(0,0,0,0.2); border-radius: 8px;">
          <label style="display:block; font-size:11px; margin-bottom:4px; opacity:0.7;">Relay Server URL</label>
          <input type="text" data-setting="relayUrl" value="${DEFAULT_NODES.relay}" class="fcp6-input" style="width:100%; margin-bottom:8px;">
       </div>

      <div class="fcp6-section-title" style="margin-top:16px;">Event Logs</div>
      <div style="padding: 10px; background: rgba(0,0,0,0.2); border-radius: 8px;">
        <div style="display:flex; gap:8px; margin-bottom:8px;">
          <button class="fcp6-btn" data-action="copy-event-logs" style="flex:1; width:auto;">Copy JSON</button>
          <button class="fcp6-btn" data-action="clear-event-logs" style="flex:1; width:auto;">Clear</button>
        </div>
        <div style="font-size:10px; color:rgba(255,255,255,0.55);">
          Captures extension message flow and browser tab lifecycle events.
        </div>
      </div>
    `;
  }
  private sendMessage(): void {
    const input = this.container?.querySelector('[data-input="message"]') as HTMLTextAreaElement;
    if (!input || !input.value.trim()) return;

    if (!this.isContextValid || !isExtensionRuntimeAlive()) {
      this.invalidateExtensionContext();
      this.showToast('Extension reloaded — refresh this page to send', 'error');
      return;
    }

    const content = input.value.trim();
    input.value = '';

    const metadata = {
      senderId: this.myAgentId || 'unknown',
      source: 'floating-panel',
    };

    // 1. Send via relay to agents (Broadcast)
    this.safeSendMessage(
      {
        type: 'BROADCAST_MESSAGE',
        content,
        channel: this.currentChannel,
        metadata,
      },
      (response) => {
        if (response?.contextInvalidated || (response?.success === false && !response?.transient)) {
          input.value = content;
          input.focus();
        }
        if (response?.contextInvalidated) {
          this.showToast('Extension reloaded — refresh this page to send', 'error');
        }
      }
    );

    // 2. Inject into host-model composers (Gemini, ChatGPT, ...). Skip TNF SaaS
    // chat — that surface needs a recipient agent and is not a model input.
    if (!isTnfSaaSChatHost()) {
      window.dispatchEvent(
        new CustomEvent('fuse:inject-message', {
          detail: { content, metadata },
        })
      );
    }

    // 3. Add to local messages
    this.messages.push({
      id: Date.now().toString(),
      from: this.myAgentId || 'You',
      to: 'AI',
      content,
      timestamp: Date.now(),
      type: 'text',
      metadata,
    });
    this.update();
  }

  /**
   * Inject message into page chat (sends to detected AI chat input)
   */
  private injectToPageChat(): void {
    const input = this.container?.querySelector('[data-input="message"]') as HTMLTextAreaElement;
    if (!input || !input.value.trim()) return;

    const content = input.value.trim();
    input.value = '';

    const metadata = {
      senderId: this.myAgentId || 'unknown',
      federatedId: this.myAgentId,
      source: 'floating-panel-inject-only',
    };

    // Send to content script to inject into page chat
    window.dispatchEvent(
      new CustomEvent('fuse:inject-message', {
        detail: { content, metadata },
      })
    );
    // Assume success for DOM event and add to local messages
    this.messages.push({
      id: Date.now().toString(),
      from: this.myAgentId || 'You',
      to: 'AI',
      content,
      timestamp: Date.now(),
      type: 'text',
      metadata,
    });
    this.update();
  }

  /**
   * Send unified message - injects to page chat AND syncs to relay if connected
   */
  private sendUnifiedMessage(): void {
    const input = this.container?.querySelector('[data-input="message"]') as HTMLTextAreaElement;
    if (!input || !input.value.trim()) return;

    const content = input.value.trim();
    input.value = '';

    // CRITICAL: Ensure we have a valid page agent ID before sending
    // Without this, the message will have wrong senderId and cause self-injection loops
    if (!this.myAgentId || !this.myAgentId.startsWith('page-agent-')) {
      console.error('[FuseConnect] Cannot send message: myAgentId is not set correctly!', {
        myAgentId: this.myAgentId,
        expected: 'page-agent-XXXXX',
      });
      // Try to recover by requesting page agent ID again
      this.showToast('Connection not ready — wait a moment and try again', 'warn');
      input.value = content; // Put the content back
      return;
    }

    console.log('[FuseConnect] Sending unified message:', {
      content: content.substring(0, 50),
      myAgentId: this.myAgentId,
    });

    const metadata = {
      senderId: this.myAgentId, // Guaranteed to be a valid page-agent ID now
      source: 'floating-panel-unified',
    };

    // Add user message to local display immediately with unique ID
    const msgId = `user-${Date.now()}`;
    this.messages.push({
      id: msgId,
      from: this.myAgentId,
      to: 'AI',
      content,
      timestamp: Date.now(),
      type: 'text',
      metadata,
    });
    this.update();

    // If connected to relay and has a channel, sync the user message
    if (this.connectionStatus === 'connected' && this.currentChannel) {
      const broadcastKey = `user:${content}`;
      const lastSent = this.recentBroadcasts.get(broadcastKey);

      // Only broadcast if we haven't sent this exact message in the last 3 seconds
      if (!lastSent || Date.now() - lastSent > 3000) {
        this.recentBroadcasts.set(broadcastKey, Date.now());

        // Clean up old entries
        for (const [key, time] of this.recentBroadcasts.entries()) {
          if (Date.now() - time > 10000) {
            this.recentBroadcasts.delete(key);
          }
        }

        this.safeSendMessage({
          type: 'BROADCAST_MESSAGE',
          content: `[User → AI] ${content}`,
          channel: this.currentChannel,
          metadata,
        });
      } else {
        console.log('[FuseConnect] Skipping duplicate user message broadcast');
      }
    }

    // Inject message into page chat
    window.dispatchEvent(
      new CustomEvent('fuse:inject-message', {
        detail: { content, metadata },
      })
    );
    this.update();
  }

  /**
   * Join channel
   */
  private joinChannel(channelId: string): void {
    this.currentChannel = channelId;
    this.safeSendMessage({
      type: 'CHANNEL_JOIN',
      channelId,
    });
    this.update();
  }

  /**
   * Select channel from dropdown (can be null to disconnect)
   */
  private selectChannel(channelId: string | null): void {
    const previousChannel = this.currentChannel;
    this.currentChannel = channelId;

    console.log(
      `[FuseConnect] Panel ${this.panelId} switching channel: ${previousChannel} → ${channelId}`
    );

    if (channelId) {
      this.safeSendMessage({
        type: 'CHANNEL_JOIN',
        channelId,
        panelId: this.panelId,
      });
    } else {
      this.safeSendMessage({
        type: 'CHANNEL_LEAVE',
        channelId: previousChannel,
        panelId: this.panelId,
      });
    }

    this.update();
  }

  /**
   * Non-blocking in-panel notice.
   *
   * The panel is injected into third-party pages, where window.prompt/alert/
   * confirm freeze the host page's main thread (and break any automation
   * driving it). Feedback goes here instead.
   */
  private showToast(message: string, kind: 'info' | 'warn' | 'error' = 'info'): void {
    if (!this.container) return;

    let stack = this.container.querySelector('.fcp6-toast-stack') as HTMLDivElement | null;
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'fcp6-toast-stack';
      this.container.appendChild(stack);
    }

    const toast = document.createElement('div');
    toast.className = `fcp6-toast ${kind}`;
    toast.textContent = message;
    stack.appendChild(toast);

    setTimeout(() => {
      toast.remove();
      if (stack && !stack.childElementCount) stack.remove();
    }, 5000);
  }

  /**
   * Submit create channel from inline form
   */
  private submitCreateChannel(): void {
    const input = this.container?.querySelector('#fuse-new-channel-name') as HTMLInputElement;
    console.log(
      '[FuseConnect] submitCreateChannel called. Input found:',
      !!input,
      'Value:',
      input?.value
    );

    if (!input || !input.value.trim()) {
      console.warn('[FuseConnect] No channel name entered');
      this.showToast('Enter a channel name first', 'warn');
      return;
    }

    const normalizedName = input.value.trim().replace(/\s+/g, ' ');
    const existing = this.channels.find(
      (ch) => ch.name.trim().replace(/\s+/g, ' ').toLowerCase() === normalizedName.toLowerCase()
    );
    if (existing) {
      console.warn('[FuseConnect] Duplicate channel name blocked:', normalizedName);
      input.value = '';
      this.showToast(`"${existing.name}" already exists — switched to it`, 'warn');
      this.selectChannel(existing.id);
      return;
    }

    const name = normalizedName;
    input.value = ''; // Clear input

    console.log('[FuseConnect] Creating channel:', name);

    // Use safe send with error handling
    this.safeSendMessage(
      {
        type: 'CHANNEL_CREATE',
        name,
      },
      (response) => {
        // Previously this only logged, so a failed or relay-less create looked
        // identical to a successful one: nothing happened in the UI.
        if (!response) {
          this.showToast('No response from extension — try reopening the panel', 'error');
          return;
        }

        if (response.alreadyExists && response.channel?.id) {
          this.showToast(`"${response.channel.name}" already exists — switched to it`, 'warn');
          this.selectChannel(response.channel.id);
          return;
        }

        if (response.success) {
          if (response.pending) {
            this.showToast(response.warning || `"${name}" created locally — relay offline`, 'warn');
          } else {
            this.showToast(`Channel "${name}" created`);
          }
          if (response.channel?.id) this.selectChannel(response.channel.id);
          return;
        }

        this.showToast(response.error || `Could not create "${name}"`, 'error');
      }
    );
  }

  /**
   * Delete a channel (Admin only or creator - enforced by relay)
   */
  private deleteChannel(channelId: string): void {
    // Every seeded federation channel is protected, not just General — the relay
    // re-creates them on boot, so "deleting" one only desyncs this client.
    if (isStandardChannel(channelId)) {
      this.showToast('Standard federation channels cannot be deleted', 'warn');
      return;
    }

    const ch = this.channels.find((c) => c.id === channelId);
    const name = ch ? ch.name : channelId;

    // Two-step confirm instead of window.confirm(), which blocks the host page.
    if (this.pendingDeleteChannelId !== channelId) {
      this.pendingDeleteChannelId = channelId;
      if (this.pendingDeleteTimer) clearTimeout(this.pendingDeleteTimer);
      this.pendingDeleteTimer = window.setTimeout(() => {
        this.pendingDeleteChannelId = null;
      }, 5000);
      this.showToast(`Delete "${name}"? Click delete again within 5s to confirm`, 'warn');
      return;
    }

    this.pendingDeleteChannelId = null;
    if (this.pendingDeleteTimer) clearTimeout(this.pendingDeleteTimer);

    console.log('[FuseConnect] Deleting channel:', channelId);

    this.safeSendMessage(
      {
        type: 'CHANNEL_DELETE',
        channelId,
      },
      (response) => {
        if (response?.success) {
          console.log('[FuseConnect] Channel delete request sent');
          // Optimistically remove from local list
          this.channels = this.channels.filter((c) => c.id !== channelId);
          if (this.currentChannel === channelId) {
            this.currentChannel = null;
          }
          this.update();
          this.showToast(`Channel "${name}" deleted`);
        } else {
          this.showToast(response?.error || `Could not delete "${name}"`, 'error');
        }
      }
    );
  }

  /**
   * Copy text to clipboard
   */
  private copyToClipboard(text: string, element?: HTMLElement): void {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        if (element) {
          const originalText = element.innerHTML;
          element.innerHTML = '✅';
          setTimeout(() => {
            element.innerHTML = originalText;
          }, 1500);
        }
      })
      .catch((err) => {
        console.error('[FuseConnect] Failed to copy:', err);
      });
  }

  /**
   * Safely send a message to Chrome runtime, handling context invalidation
   */
  private safeSendMessage(message: any, callback?: (response: any) => void): void {
    if (!this.isContextValid || !isExtensionRuntimeAlive()) {
      this.invalidateExtensionContext();
      callback?.({
        success: false,
        contextInvalidated: true,
        error: 'Extension context invalidated',
      });
      return;
    }

    const send = (attempt: number): void => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          const errorMessage = chrome.runtime.lastError?.message || '';
          if (!errorMessage) {
            callback?.(response);
            return;
          }
          if (isExtensionContextInvalidated(errorMessage) || !isExtensionRuntimeAlive()) {
            this.invalidateExtensionContext();
            callback?.({ success: false, contextInvalidated: true, error: errorMessage });
            return;
          }
          if (isTransientRuntimeDisconnect(errorMessage) && attempt < 2) {
            const delay = attempt === 0 ? 400 : 800;
            window.setTimeout(() => send(attempt + 1), delay);
            return;
          }
          if (isTransientRuntimeDisconnect(errorMessage)) {
            console.warn(
              '[FuseConnect] Background listener unavailable; will retry state:',
              errorMessage
            );
            if (message?.type !== 'GET_STATE') {
              window.setTimeout(() => this.requestConnectionState(), 1000);
            }
            callback?.({ success: false, transient: true, error: errorMessage });
            return;
          }
          console.warn('[FuseConnect] Chrome runtime error:', errorMessage);
          callback?.(response ?? { success: false, error: errorMessage });
        });
      } catch (error) {
        const errorMessage = runtimeErrorMessage(error);
        if (isExtensionContextInvalidated(errorMessage) || !isExtensionRuntimeAlive()) {
          this.invalidateExtensionContext();
          callback?.({ success: false, contextInvalidated: true, error: errorMessage });
          return;
        }
        console.warn('[FuseConnect] Failed to send message:', error);
        callback?.({ success: false, error: errorMessage });
      }
    };

    send(0);
  }

  private invalidateExtensionContext(): void {
    this.isContextValid = false;
    this.showContextInvalidatedWarning();
  }

  /**
   * Show warning that extension context is invalidated and page needs refresh
   */
  private showContextInvalidatedWarning(): void {
    // Only show once
    if (this.container?.querySelector('.fcp6-context-warning')) return;

    const warning = document.createElement('div');
    warning.className = 'fcp6-context-warning';
    warning.innerHTML = `
      <div style="
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background: linear-gradient(135deg, rgba(255,50,50,0.95) 0%, rgba(180,30,30,0.95) 100%);
        color: white;
        padding: 24px 32px;
        border-radius: 12px;
        box-shadow: 0 8px 32px rgba(0,0,0,0.4);
        z-index: 2147483647;
        text-align: center;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        max-width: 400px;
      ">
        <div style="font-size: 32px; margin-bottom: 12px;">⚠️</div>
        <div style="font-size: 16px; font-weight: 600; margin-bottom: 8px;">Extension Reloaded</div>
        <div style="font-size: 13px; opacity: 0.9; margin-bottom: 16px;">
          The Fuse Connect extension was updated. Please refresh this page to continue using it.
        </div>
        <button onclick="location.reload()" style="
          background: white;
          color: #c00;
          border: none;
          padding: 10px 24px;
          border-radius: 6px;
          font-weight: 600;
          cursor: pointer;
          font-size: 14px;
        ">Refresh Page</button>
      </div>
    `;
    document.body.appendChild(warning);
  }

  /**
   * Handle service action (start/stop/restart)
   */
  private handleServiceAction(action: string): void {
    const target = this.container?.querySelector(`[data-action="${action}"]`) as HTMLElement;
    const serviceId = target?.getAttribute('data-service');

    if (!serviceId) return;

    const actionType = action.replace('-service', '').toUpperCase();

    this.safeSendMessage(
      {
        type: 'SERVICE_CONTROL',
        action: actionType,
        serviceId,
      },
      (response) => {
        if (response?.success) {
          this.addNotification({
            id: Date.now().toString(),
            title: 'Service ' + actionType.toLowerCase() + 'ed',
            message: `${serviceId} service ${actionType.toLowerCase()}ed successfully`,
            type: 'success',
            priority: 'normal',
            timestamp: Date.now(),
            read: false,
          });
        }
        this.update();
      }
    );
  }

  /**
   * Start all services
   */
  private startAllServices(): void {
    this.safeSendMessage(
      {
        type: 'SERVICE_CONTROL',
        action: 'START_ALL',
      },
      (response) => {
        if (response?.success) {
          this.addNotification({
            id: Date.now().toString(),
            title: 'All Services Started',
            message: 'All TNF services have been started',
            type: 'success',
            priority: 'normal',
            timestamp: Date.now(),
            read: false,
          });
        }
        this.update();
      }
    );
  }

  /**
   * Open terminal with relay command
   */
  private openTerminal(): void {
    this.safeSendMessage({
      type: 'OPEN_TERMINAL',
      command: 'pnpm relay:start',
    });
  }

  /**
   * Check health of all services
   */
  private checkServiceHealth(): void {
    // Request health check from background script
    this.safeSendMessage(
      {
        type: 'CHECK_SERVICE_HEALTH',
      },
      (response) => {
        if (response?.services) {
          // Update service statuses
          for (const [serviceId, status] of Object.entries(response.services)) {
            this.serviceStatuses.set(serviceId, status as 'online' | 'offline' | 'unknown');
          }
          this.update();
        }
      }
    );

    // Also update relay status based on connection
    if (this.connectionStatus === 'connected') {
      this.serviceStatuses.set('relay', 'online');
    } else {
      this.serviceStatuses.set('relay', 'offline');
    }
    this.update();
  }

  /**
   * Save settings from the settings tab
   */
  private saveSettings(): void {
    const relayUrl = this.container?.querySelector('[data-setting="relayUrl"]') as HTMLInputElement;
    const autoReconnect = this.container?.querySelector(
      '[data-setting="autoReconnect"]'
    ) as HTMLInputElement;
    const opacity = this.container?.querySelector('[data-setting="opacity"]') as HTMLInputElement;
    const alwaysOnTop = this.container?.querySelector(
      '[data-setting="alwaysOnTop"]'
    ) as HTMLInputElement;
    const debugMode = this.container?.querySelector(
      '[data-setting="debugMode"]'
    ) as HTMLInputElement;
    const globalAutoSend = this.container?.querySelector(
      '[data-setting="globalAutoSend"]'
    ) as HTMLInputElement;

    const panelUpdates = {
      relayUrl: relayUrl?.value || DEFAULT_NODES.relay,
      autoReconnect: autoReconnect?.checked ?? true,
      opacity: parseFloat(opacity?.value || '1'),
      alwaysOnTop: alwaysOnTop?.checked ?? false,
      debugMode: debugMode?.checked ?? false,
    };

    // Update state
    this.state.opacity = panelUpdates.opacity;
    this.state.isPinned = panelUpdates.alwaysOnTop;

    // Apply opacity
    if (this.container) {
      this.container.style.opacity = String(panelUpdates.opacity);
    }

    if (globalAutoSend) {
      void setGlobalAutoSendPermission(globalAutoSend.checked, 'panel-settings').then((store) => {
        this.autoSendPermissions = store;
        this.update();
      });
    }

    // Merge with existing fuse_settings so popup-managed keys (allowedSites, autoMonitor, etc.) persist.
    chrome.storage.local.get(['fuse_settings'], (existing) => {
      const merged = { ...(existing?.fuse_settings || {}), ...panelUpdates };
      chrome.storage.local.set({ fuse_settings: merged }, () => {
        this.addNotification({
          id: Date.now().toString(),
          title: 'Settings Saved',
          message: 'Your settings have been saved successfully',
          type: 'success',
          priority: 'normal',
          timestamp: Date.now(),
          read: false,
        });
        this.update();
      });

      this.safeSendMessage({
        type: 'UPDATE_SETTINGS',
        settings: merged,
      });
    });

    this.saveState();
  }

  /**
   * Reset settings to defaults
   */
  private resetSettings(): void {
    // Two-step confirm; window.confirm() blocks the host page's main thread.
    if (!this.resetSettingsArmed) {
      this.resetSettingsArmed = true;
      if (this.resetSettingsTimer) clearTimeout(this.resetSettingsTimer);
      this.resetSettingsTimer = window.setTimeout(() => {
        this.resetSettingsArmed = false;
      }, 5000);
      this.showToast('Reset all settings? Click reset again within 5s to confirm', 'warn');
      return;
    }

    this.resetSettingsArmed = false;
    if (this.resetSettingsTimer) clearTimeout(this.resetSettingsTimer);

    const defaults = {
      relayUrl: DEFAULT_NODES.relay,
      autoReconnect: true,
      opacity: 1,
      alwaysOnTop: false,
      debugMode: false,
    };

    this.state.opacity = 1;
    this.state.isPinned = false;

    if (this.container) {
      this.container.style.opacity = '1';
    }

    chrome.storage.local.set({ fuse_settings: defaults }, () => {
      this.addNotification({
        id: Date.now().toString(),
        title: 'Settings Reset',
        message: 'All settings have been reset to defaults',
        type: 'info',
        priority: 'normal',
        timestamp: Date.now(),
        read: false,
      });
      this.update();
    });

    this.safeSendMessage({
      type: 'UPDATE_SETTINGS',
      settings: defaults,
    });
  }

  /**
   * Mark notifications as read
   */
  private markNotificationsRead(): void {
    this.notifications.forEach((n) => (n.read = true));
    this.unreadCount = 0;
    this.update();
  }

  /**
   * Handle Chrome messages
   */
  private handleChromeMessage(message: any): void {
    switch (message.type) {
      case 'CONNECTION_STATUS':
        this.connectionStatus = message.status;
        this.update();
        break;
      case 'AGENTS_UPDATE':
        this.agents = message.agents || [];
        this.update();
        break;
      case 'NEW_MESSAGE':
        // MULTI-AGENT COLLABORATION:
        // This is a chatroom model. Every participant (human + AI agents) should see all messages.
        // Messages from OTHER agents should be injected into our local chat so our AI can respond.
        // Messages from OURSELVES should NOT be re-injected (prevents loops).

        if (message.message) {
          const incoming = message.message;
          const msg = isControlPlaneRelayMessage(incoming)
            ? {
                ...incoming,
                metadata: { ...(incoming.metadata || {}), isSystemMessage: true },
              }
            : incoming;

          // PRIMARY SELF-DETECTION: Use metadata.senderId (most reliable)
          const senderIdFromMeta = msg.metadata?.senderId;
          const isFromSelf =
            senderIdFromMeta === this.myAgentId ||
            msg.from === this.myAgentId ||
            senderIdFromMeta === (this as any).browserAgentId ||
            msg.from === (this as any).browserAgentId;

          // FALLBACK SELF-DETECTION: Check common self-identifiers
          const isFromSelfFallback = msg.from === 'You' || msg.from === 'You (Fuse)';

          const isOwnMessage = isFromSelf || isFromSelfFallback;
          if (isOwnMessage) {
            console.log('[FuseConnect] Identified self-message');
          }

          // DEDUPE LOCK: Prevent optimistic local entries + relay roundtrip echoes from rendering twice.
          const normalizeContent = (value: any) =>
            String(value || '')
              .replace(/\s+/g, ' ')
              .trim();
          const incomingContent = normalizeContent(msg.content);
          const incomingTs = typeof msg.timestamp === 'number' ? msg.timestamp : Date.now();
          const incomingSender =
            (msg.metadata?.senderId || msg.from || '').toString().trim().toLowerCase() || 'unknown';

          const isDuplicate = this.messages.some((m) => {
            if (msg.id && m.id === msg.id) return true;

            const storedContent = normalizeContent(m.content);
            if (!storedContent || storedContent !== incomingContent) return false;

            const storedSender =
              (m.metadata?.senderId || m.from || '').toString().trim().toLowerCase() || 'unknown';
            const sameSender =
              storedSender === incomingSender ||
              (isOwnMessage &&
                (m.from === 'You' ||
                  m.from === 'You (Fuse)' ||
                  m.from === this.myAgentId ||
                  storedSender === (this.myAgentId || '').toLowerCase()));
            if (!sameSender) return false;

            const storedTs = typeof m.timestamp === 'number' ? m.timestamp : 0;
            // Some relay messages may omit timestamp; compare against "now" in that case.
            return Math.abs(storedTs - incomingTs) < 15000 || Date.now() - storedTs < 15000;
          });

          if (isDuplicate) {
            console.log('[FuseConnect] Deduped message (already shown):', msg.id || 'local');
            break;
          }

          // Add ALL messages to chat display (this is a chatroom - everyone sees everything)
          this.messages.push(msg);
          if (this.messages.length > 50) this.messages.shift();
          this.update();

          // INJECTION LOGIC for multi-agent collaboration:
          // - If message is from SELF: Don't inject (we already sent it or it's our AI's response)
          // - If message is from ANOTHER agent: INJECT so our AI can see and respond
          //
          // The key distinction: isOwnMessage means this message originated from THIS tab.
          // If it's from another tab/agent, we want our AI to see it and potentially respond.

          console.log('[FuseConnect] NEW_MESSAGE processing:', {
            from: msg.from,
            isOwnMessage,
            senderId: msg.metadata?.senderId,
            myAgentId: this.myAgentId,
            messageType: msg.messageType,
            contentPreview: msg.content?.substring(0, 50),
          });

          if (!isOwnMessage && msg.content) {
            // This message is from ANOTHER participant.
            // NOTE: We do NOT need to request injection here because `content/index.ts`
            // already handles injection for all tabs (active and background) via its own
            // NEW_MESSAGE handler.
            //
            // Requesting injection here causes DOUBLE INJECTION on the active tab:
            // 1. content/index.ts injects it directly
            // 2. FloatingPanel adds it here -> sends INJECT_MESSAGE to background -> background sends to active tab -> content/index.ts injects it AGAIN
            //
            // This double injection causes race conditions where messages get cleared/overwritten
            // and often results in the message getting "stuck" in the input field.

            console.log(
              '[FuseConnect] External message received (display only):',
              msg.from,
              msg.metadata?.platform
            );
          } else if (isOwnMessage) {
            console.log('[FuseConnect] Not injecting own message (self-detection)');
          }
        }
        break;
      case 'CHANNELS_UPDATE':
        this.channels = message.channels || [];
        this.update();
        break;
      case 'JOINED_CHANNELS_UPDATE':
        // Update any local state tracking joined channels if necessary
        // For now, we mainly rely on currentChannel, but this ensures we have the data
        console.log('[FuseConnect] Joined channels updated:', message.joinedChannels);
        this.update();
        break;
      case 'CHANNEL_SELECTED':
        this.currentChannel = message.channelId || null;
        this.update();
        break;
      case 'CHANNEL_PAUSE_UPDATE':
        if (Array.isArray(message.pausedChannels)) {
          this.pausedChannels = new Set(message.pausedChannels.map((id: unknown) => String(id)));
        } else if (message.channelId) {
          const channelId = String(message.channelId);
          if (message.paused) this.pausedChannels.add(channelId);
          else this.pausedChannels.delete(channelId);
        }
        this.update();
        break;
      case 'NOTIFICATION':
        this.addNotification(message.notification);
        break;
      case 'CHAT_DETECTED':
        this.chatElements = message.elements;
        this.update();
        break;
      case 'TRANSCRIPT_UPDATE':
        if (message.entry) {
          const entry = message.entry;
          // Add to local messages if not already present (dedupe by id)
          const id = entry.id || `transcript-${entry.ts}-${entry.seq}`;
          if (!this.messages.some((m) => m.id === id)) {
            this.messages.push({
              id,
              from:
                entry.role === 'user'
                  ? this.myAgentId || 'You'
                  : entry.role === 'assistant'
                    ? 'AI (Edge)'
                    : entry.role,
              to: entry.role === 'user' ? 'AI' : 'User',
              content: entry.content,
              timestamp: entry.ts,
              type: 'text',
              metadata: entry.meta,
            });
            this.update();
          }
        }
        break;
      case 'STREAMING_UPDATE':
        this.streamingState = message.state;
        this.update();
        break;
      case 'AI_VIDEO_PROCESSING_UPDATE':
        this.aiVideoState.isProcessing = !!message.state?.isProcessing;
        this.aiVideoState.isPaused = !!message.state?.isPaused;
        this.aiVideoState.currentIndex = Number(message.state?.currentIndex || 0);
        this.aiVideoState.totalCount = Number(message.state?.totalCount || 0);
        this.aiVideoState.queueCount = Math.max(
          this.aiVideoState.queueCount,
          this.aiVideoState.totalCount
        );
        this.update();
        break;
      case 'RESPONSE_COMPLETE':
        // RESTORED FROM BACKUP: Only add to local UI, do NOT broadcast
        console.log('[FuseConnect] RESPONSE_COMPLETE received:', {
          hasContent: !!message.content,
          connectionStatus: this.connectionStatus,
          currentChannel: this.currentChannel,
        });

        // Ensure local panel displays the completed AI response immediately.
        // Deduplication in NEW_MESSAGE will prevent duplicate renders if the relay echoes it back.

        if (message.content) {
          let responseContent =
            typeof message.content === 'string'
              ? message.content
              : (message as any).content?.substring(0, 500) || 'Response received';

          // Strip any relay prefixes from the response content
          responseContent = responseContent
            .replace(/^\[User → AI\]\s*/g, '')
            .replace(/^\[AI → User\]\s*/g, '')
            .replace(/^\[AI Response\]\s*/g, '')
            .trim();

          // Skip if content is empty after stripping or if it still contains embedded prefixes
          if (
            !responseContent ||
            responseContent.includes('[User → AI]') ||
            responseContent.includes('[AI → User]') ||
            responseContent.includes('[AI Response]')
          ) {
            console.log('[FuseConnect] Skipping response with embedded prefixes');
            break;
          }

          // Check for duplicate
          const recentDuplicate = this.messages.some(
            (m) =>
              m.from === 'AI (Page)' &&
              m.content === responseContent &&
              Date.now() - m.timestamp < 5000
          );

          if (!recentDuplicate) {
            this.messages.push({
              id: `ai-${Date.now()}`,
              from: 'AI (Page)',
              to: 'You',
              content: responseContent,
              timestamp: Date.now(),
              type: 'text',
            });
            this.update();
          } else {
            console.log('[FuseConnect] Skipping duplicate response');
          }

          // NOTE: We do NOT broadcast AI responses automatically.
          // This was causing the self-injection loop.
          // Users can manually share AI responses if desired.
        }
        break;
      case 'TASK_ASSIGN':
        const task = (message as any).task;
        if (task) {
          // Check for duplicate
          if (!this.tasks.some((t) => t.id === task.id)) {
            this.tasks.unshift(task);
            this.unreadCount++;
            this.addNotification({
              id: Date.now().toString(),
              type: 'info',
              title: 'New Task Assigned',
              message: task.title,
              priority: 'normal',
              timestamp: Date.now(),
              read: false,
            });
            this.update();
          }
        }
        break;
    }
  }

  /**
   * Add notification
   */
  private addNotification(notification: Notification): void {
    this.notifications.unshift(notification);
    if (this.notifications.length > 50) this.notifications.pop();
    this.unreadCount++;
    this.update();

    // Show desktop notification if enabled
    if (Notification.permission === 'granted') {
      new Notification(notification.title, {
        body: notification.message,
        icon: chrome.runtime.getURL('icons/icon48.png'),
      });
    }
  }

  /**
   * Update UI without destroying the injectable composer while the user is typing.
   */
  private update(): void {
    if (!this.container) return;

    if (this.isPanelComposerActive() && this.updateChatListInPlace()) {
      return;
    }

    const composer = this.captureComposerState();

    // Save scroll position if chat is open
    let scrollTop = 0;
    const chatScroll = this.container.querySelector('#fuse-chat-scroll');
    if (chatScroll) {
      scrollTop = chatScroll.scrollTop;
    }
    const wasNearBottom =
      !!chatScroll && chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight < 50;

    // Re-render
    this.container.innerHTML = this.render();

    this.restoreComposerState(composer);

    // Apply styles/position
    this.applyPositionAndSize();

    // Re-attach listeners
    this.setupListeners();

    // Restore scroll position or scroll to bottom if it was at bottom
    const newChatScroll = this.container.querySelector('#fuse-chat-scroll');
    if (newChatScroll) {
      if (wasNearBottom) {
        newChatScroll.scrollTop = newChatScroll.scrollHeight;
      } else {
        newChatScroll.scrollTop = scrollTop;
      }
    }
  }

  private isPanelComposerActive(): boolean {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !this.container?.contains(active)) return false;
    return active.matches('[data-input="message"], #fuse-new-channel-name, .fcp6-input');
  }

  private captureComposerState(): {
    message: { value: string; start: number; end: number; hadFocus: boolean } | null;
    channel: { value: string; start: number; end: number; hadFocus: boolean } | null;
  } {
    const active = document.activeElement;
    const capture = (selector: string) => {
      const el = this.container?.querySelector(selector) as
        | HTMLTextAreaElement
        | HTMLInputElement
        | null;
      if (!el) return null;
      return {
        value: el.value,
        start: el.selectionStart ?? el.value.length,
        end: el.selectionEnd ?? el.value.length,
        hadFocus: active === el,
      };
    };
    return {
      message: capture('[data-input="message"]'),
      channel: capture('#fuse-new-channel-name'),
    };
  }

  private restoreComposerState(
    state: ReturnType<EnhancedFloatingPanel['captureComposerState']>
  ): void {
    const restore = (
      selector: string,
      snap: { value: string; start: number; end: number; hadFocus: boolean } | null
    ) => {
      if (!snap) return;
      const el = this.container?.querySelector(selector) as
        | HTMLTextAreaElement
        | HTMLInputElement
        | null;
      if (!el) return;
      el.value = snap.value;
      if (!snap.hadFocus) return;
      el.focus({ preventScroll: true });
      try {
        el.setSelectionRange(snap.start, snap.end);
      } catch {
        // ignore unsupported selection
      }
    };
    restore('[data-input="message"]', state.message);
    restore('#fuse-new-channel-name', state.channel);
  }

  private updateChatListInPlace(): boolean {
    const chatScroll = this.container?.querySelector('#fuse-chat-scroll') as HTMLElement | null;
    if (!chatScroll) return false;
    const wasNearBottom =
      chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight < 50;
    const scrollTop = chatScroll.scrollTop;
    chatScroll.innerHTML = this.renderChatMessagesHtml();
    chatScroll.scrollTop = wasNearBottom ? chatScroll.scrollHeight : scrollTop;
    return true;
  }

  // Utility methods
  private formatTime(timestamp: number): string {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  private truncate(text: string, len: number): string {
    return text.length > len ? text.slice(0, len) + '...' : text;
  }

  /**
   * Nearly every caller passes wire data (message content, channel names, task
   * fields). `textContent = undefined` renders the literal string "undefined",
   * so normalise nullish input to empty rather than showing it to the user.
   */
  private escapeHtml(text: string): string {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : String(text);
    return div.innerHTML;
  }

  private getAgentIcon(platform: string): string {
    const icons: Record<string, string> = {
      'chrome-extension': '🌐',
      vscode: '🔷',
      antigravity: '🌌',
      'electron-desktop': '🖥️',
      'theia-ide': '💻',
      'api-gateway': '🚀',
      'backend-service': '⚙️',
      saas: '☁️',
    };
    return icons[platform] || '🤖';
  }

  /**
   * Update chat detection state
   */
  updateChatElements(elements: DetectedChatElements): void {
    this.chatElements = elements;
    this.update();
  }

  /**
   * Set the Page Agent ID for this panel
   */
  setAgentId(id: string): void {
    if (this.myAgentId === id) return;
    console.log('[FuseConnect] Panel assigned Agent ID:', id);
    this.myAgentId = id;
    this.update(); // Update UI if needed (e.g. to show ID)
  }

  /**
   * Get the current channel this panel is connected to
   */
  getCurrentChannel(): string | null {
    return this.currentChannel;
  }

  /**
   * Update streaming state
   */
  updateStreamingState(state: StreamingState): void {
    this.streamingState = state;
    this.update();
  }

  /**
   * Show the panel
   */
  show(): void {
    if (!this.container) {
      this.inject();
    }
    if (this.container) {
      this.container.style.display = 'block';
      this.state.mode = 'expanded'; // FORCE expanded on show
      this.applyPositionAndSize();
      this.update(); // Add update to ensure render state matches
    }
  }

  /**
   * Hide the panel by removing it from the page. Close is dismiss, not display:none.
   */
  hide(): void {
    this.clearPageDock();
    this.destroy();
  }

  /**
   * Check if panel is visible
   */
  isVisible(): boolean {
    return this.isDomVisible();
  }

  /**
   * Handle messages from background/popup/content script
   */
  handleMessage(message: Record<string, unknown>): void {
    this.handleChromeMessage(message as any);
  }

  /**
   * Destroy panel
   */
  destroy(): void {
    this.clearPageDock();

    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    // Remove Chrome message listener to prevent memory leaks and duplicate handlers
    if (this.chromeMessageListener) {
      chrome.runtime.onMessage.removeListener(this.chromeMessageListener);
      this.chromeMessageListener = null;
    }

    // Remove storage listener
    if (this.storageListener) {
      chrome.storage.onChanged.removeListener(this.storageListener);
      this.storageListener = null;
    }
    if (this.container && this.containerClickListener) {
      this.container.removeEventListener('click', this.containerClickListener);
      this.containerClickListener = null;
    }
    if (this.container && this.containerKeydownListener) {
      this.container.removeEventListener('keydown', this.containerKeydownListener);
      this.containerKeydownListener = null;
    }

    // Clear health poll interval
    if (this.healthPollInterval) {
      clearInterval(this.healthPollInterval);
      this.healthPollInterval = null;
    }

    this.container?.remove();
    this.container = null;
    document.getElementById('fuse-connect-styles-v7')?.remove();
    document.getElementById('fuse-connect-panel-v7')?.remove();
  }

  /**
   * Handle generic actions from data-action attributes
   */
  private handleAction(action: string, element?: HTMLElement): void {
    switch (action) {
      case 'send':
        this.sendMessage();
        break;
      case 'pin':
        this.togglePin();
        break;
      case 'close':
        this.hide();
        this.onDismiss?.();
        break;
      case 'minimize':
        this.minimize();
        break;
      case 'toggle':
        this.toggleCollapse();
        break;
      case 'expand':
        this.expand();
        break;
      case 'copy-to-clipboard':
        if (element && element.dataset.value) {
          this.copyToClipboard(element.dataset.value, element);
        }
        break;
      case 'select-channel':
        // Handled by change listener, but good to have case
        break;
      case 'delete-channel':
        if (element && element.dataset.channelId) {
          this.deleteChannel(element.dataset.channelId);
        }
        break;
      case 'inject-to-chat':
        this.injectToPageChat();
        break;
      case 'toggle-domain-autosend': {
        const currentEval = this.getCurrentAutoSendEvaluation();
        const nextAllowed = !currentEval.allowed;
        void setDomainAutoSendPermission(
          window.location.hostname,
          nextAllowed,
          'panel-settings'
        ).then((store) => {
          this.autoSendPermissions = store;
          this.showToast(
            nextAllowed
              ? `Unattended auto-send enabled for ${currentEval.domainKey || 'this site'}`
              : `Auto-send set to Draft Only for ${currentEval.domainKey || 'this site'}`
          );
          this.update();
        });
        break;
      }
      case 'allow-domain-autosend':
        void setDomainAutoSendPermission(window.location.hostname, true, 'panel-settings').then(
          (store) => {
            this.autoSendPermissions = store;
            this.showToast('Site auto-send permission saved');
            this.update();
          }
        );
        break;
      case 'deny-domain-autosend':
        void setDomainAutoSendPermission(window.location.hostname, false, 'panel-settings').then(
          (store) => {
            this.autoSendPermissions = store;
            this.showToast('Site set to Draft Only');
            this.update();
          }
        );
        break;
      case 'clear-domain-autosend': {
        const domain = element?.dataset.domain || window.location.hostname;
        void clearDomainAutoSendPermission(domain).then((store) => {
          this.autoSendPermissions = store;
          this.showToast(`Cleared override for ${domain}`);
          this.update();
        });
        break;
      }
      case 'allow-channel-autosend': {
        const channelId = element?.dataset.channelId || this.currentChannel || '';
        if (channelId) {
          void setChannelAutoSendPermission(channelId, true).then((store) => {
            this.autoSendPermissions = store;
            this.showToast(`Auto-send allowed for #${channelId}`);
            this.update();
          });
        }
        break;
      }
      case 'deny-channel-autosend': {
        const channelId = element?.dataset.channelId || this.currentChannel || '';
        if (channelId) {
          void setChannelAutoSendPermission(channelId, false).then((store) => {
            this.autoSendPermissions = store;
            this.showToast(`#${channelId} set to Draft Only`);
            this.update();
          });
        }
        break;
      }
      case 'clear-channel-autosend': {
        const channelId = element?.dataset.channelId || this.currentChannel || '';
        if (channelId) {
          void clearChannelAutoSendPermission(channelId).then((store) => {
            this.autoSendPermissions = store;
            this.showToast(`Cleared override for #${channelId}`);
            this.update();
          });
        }
        break;
      }
      case 'toggle-channel-pause':
        this.toggleCurrentChannelPause();
        break;
      case 'accept-task':
        if (element && element.dataset.taskId) {
          const taskId = element.dataset.taskId;
          const task = this.tasks.find((t) => t.id === taskId);
          if (task) {
            // Construct prompt
            const prompt = `[SYSTEM TASK ASSIGNMENT]\nTitle: ${task.title}\nDescription: ${task.description}\nInstructions:\n${task.instructions.map((i) => `- ${i}`).join('\n')}\n\nPlease execute this task.`;

            // Inject
            this.safeSendMessage(
              {
                type: 'INJECT_MESSAGE',
                content: prompt,
                metadata: { isTask: true, taskId: task.id },
              },
              (response) => {
                if (response?.success) {
                  // Add system message indicating start
                  this.messages.push({
                    id: `sys-${Date.now()}`,
                    from: 'System',
                    to: 'You',
                    content: `Task "${task.title}" started.`,
                    timestamp: Date.now(),
                    type: 'text',
                    metadata: { isSystemMessage: true },
                  });
                  this.update();
                }
              }
            );

            // Remove from local list (mark as in progress basically)
            this.tasks = this.tasks.filter((t) => t.id !== taskId);
            this.update();
          }
        }
        break;
      case 'reject-task':
        if (element && element.dataset.taskId) {
          this.tasks = this.tasks.filter((t) => t.id !== element.dataset.taskId);
          this.update();
        }
        break;
      default:
        // Check if it's a service action
        if (action.endsWith('-service')) {
          this.handleServiceAction(action);
        } else if (action === 'start-all-services') {
          this.startAllServices();
        } else if (action === 'open-terminal') {
          this.openTerminal();
        } else if (action === 'check-health') {
          this.checkServiceHealth();
        } else if (action === 'save-settings') {
          this.saveSettings();
        } else if (action === 'reset-settings') {
          this.resetSettings();
        } else if (action === 'copy-event-logs') {
          this.copyEventLogs();
        } else if (action === 'clear-event-logs') {
          this.clearEventLogs();
        } else if (action === 'submit-create-channel') {
          this.submitCreateChannel();
        }
    }
  }

  private switchTab(tab: PanelTab): void {
    this.state.activeTab = tab;
    // Persist active tab
    this.saveState();
    this.update();
  }

  private toggleCurrentChannelPause(): void {
    if (!this.currentChannel) return;
    const channelId = this.currentChannel;
    const isPaused = this.pausedChannels.has(channelId);
    this.safeSendMessage(
      {
        type: isPaused ? 'CHANNEL_RESUME' : 'CHANNEL_PAUSE',
        channelId,
      },
      (response) => {
        if (!response?.success) {
          console.warn('[FuseConnect] Failed to toggle channel pause:', response?.error);
        }
      }
    );
  }

  private copyEventLogs(): void {
    this.safeSendMessage({ type: 'GET_EVENT_LOGS', limit: 1000 }, async (response) => {
      if (!response?.success) {
        console.warn('[FuseConnect] Failed to fetch event logs');
        return;
      }
      const payload = JSON.stringify(response.logs || [], null, 2);
      try {
        await navigator.clipboard.writeText(payload);
        this.addNotification({
          id: Date.now().toString(),
          type: 'success',
          title: 'Event Logs Copied',
          message: `Copied ${(response.logs || []).length} log entries`,
          priority: 'normal',
          timestamp: Date.now(),
          read: false,
        });
      } catch (e) {
        console.error('[FuseConnect] Failed to copy event logs:', e);
      }
    });
  }

  private clearEventLogs(): void {
    this.safeSendMessage({ type: 'CLEAR_EVENT_LOGS' }, (response) => {
      if (response?.success) {
        this.addNotification({
          id: Date.now().toString(),
          type: 'info',
          title: 'Event Logs Cleared',
          message: 'Background event log storage has been reset',
          priority: 'normal',
          timestamp: Date.now(),
          read: false,
        });
      } else {
        console.warn('[FuseConnect] Failed to clear event logs:', response?.error);
      }
    });
  }

  /**
   * Toggle pin state
   */
  private togglePin(): void {
    this.state.isPinned = !this.state.isPinned;
    const btn = this.container?.querySelector('#fuse-btn-pin');
    if (btn) {
      btn.innerHTML = this.state.isPinned ? '📌' : '📍';
    }
    this.saveState();
  }

  /**
   * Minimize panel
   */
  private minimize(): void {
    this.state.mode = 'minimized';
    this.saveState();
    this.update();
  }

  /**
   * Expand panel
   */
  private expand(): void {
    this.state.mode = 'expanded';
    this.saveState();
    this.update();
  }

  /**
   * Toggle collapse state
   */
  private toggleCollapse(): void {
    if (this.state.mode === 'collapsed') {
      this.state.mode = 'expanded';
    } else {
      this.state.mode = 'collapsed';
    }
    this.saveState();
    this.update();
  }
}

export function createEnhancedFloatingPanel(options?: FloatingPanelOptions): EnhancedFloatingPanel {
  return new EnhancedFloatingPanel(options);
}
