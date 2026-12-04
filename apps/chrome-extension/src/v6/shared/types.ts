/**
 * Fuse Connect v7 - Ultimate Chrome Extension
 * Comprehensive Type Definitions
 */

// ============================================
// AGENT & NETWORK TYPES
// ============================================

export type AgentStatus = 'active' | 'idle' | 'busy' | 'offline' | 'connected' | 'disconnected';
export type AgentPlatform =
  | 'chrome-extension'
  | 'vscode'
  | 'antigravity'
  | 'electron-desktop'
  | 'theia-ide'
  | 'api-gateway'
  | 'backend-service'
  | 'saas'
  | 'browser-page'
  | 'browser-side-panel'
  | 'unknown';

export interface Agent {
  id: string;
  name: string;
  platform: AgentPlatform;
  status: AgentStatus;
  capabilities: string[];
  lastSeen: number;
  operationalHandle?: string | null;
  runtimeSessionId?: string | null;
  canonicalEntityId?: string | null;
  idNumber?: string | null;
  aliases?: string[];
  daccRole?: string;
  correlationId?: string;
  mcid?: unknown;
  metadata?: Record<string, unknown>;
  channels?: string[];
}

export interface AgentMessage {
  id: string;
  from: string;
  to: string | 'broadcast';
  channel?: string;
  content: string;
  timestamp: number;
  type: 'text' | 'command' | 'response' | 'notification' | 'stream' | 'system';
  metadata?: Record<string, unknown>;
  isStreaming?: boolean;
  streamComplete?: boolean;
}

// ============================================
// FEDERATION & CHANNELS
// ============================================

export interface FederationChannel {
  id: string;
  name: string;
  description?: string;
  members: string[];
  createdAt: number;
  createdBy?: string;
  isPrivate: boolean;
  topic?: string;
  metadata?: Record<string, unknown>;
}

export interface ChannelMessage extends AgentMessage {
  channel: string;
  reactions?: { emoji: string; agentIds: string[] }[];
  thread?: string;
  pinned?: boolean;
}

// ============================================
// UNIVERSAL CHAT DETECTION
// ============================================

export interface DetectedChatElements {
  input: HTMLElement | null;
  sendButton: HTMLElement | null;
  messageContainer: HTMLElement | null;
  lastMessage: HTMLElement | null;
  isStreaming: boolean;
  confidence: number;
  detectedAt: number;
}

export interface ChatDetectionConfig {
  // Input detection
  inputSelectors: string[];
  contentEditableCheck: boolean;
  textareaCheck: boolean;

  // Send button detection
  sendButtonSelectors: string[];
  buttonTextPatterns: RegExp[];
  ariaLabelPatterns: RegExp[];

  // Output detection
  messageContainerSelectors: string[];
  streamingIndicatorSelectors: string[];

  // Timing
  retryInterval: number;
  maxRetries: number;
  inputDebounce: number;
}

export interface StreamingState {
  isStreaming: boolean;
  content: string;
  startedAt: number;
  lastUpdate: number;
  observer: MutationObserver | null;
}

// ============================================
// CONNECTION TYPES
// ============================================

export type ConnectionStatus =
  | 'connected'
  | 'connecting'
  | 'disconnected'
  | 'error'
  | 'reconnecting';
export type NodeType = 'relay' | 'api-gateway' | 'backend' | 'saas' | 'redis' | 'websocket';

export interface TNFNode {
  id: string;
  type: NodeType;
  url: string;
  status: ConnectionStatus;
  lastConnected: number | null;
  latency: number | null;
  features: string[];
}

export interface ConnectionState {
  nodes: Map<string, TNFNode>;
  primaryNode: string | null;
  isOnline: boolean;
  lastHealthCheck: number;
}

export interface NodeDiscoveryConfig {
  endpoints: {
    relay: string;
    apiGateway: string;
    backend: string;
    saas: string;
    tnfWorker?: string;
  };
  autoDiscover: boolean;
  healthCheckInterval: number;
}

// ============================================
// NOTIFICATION SYSTEM
// ============================================

export type NotificationType =
  | 'message'
  | 'agent_joined'
  | 'agent_left'
  | 'channel_update'
  | 'system'
  | 'error'
  | 'success'
  | 'warning'
  | 'info';
export type NotificationPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  priority: NotificationPriority;
  timestamp: number;
  read: boolean;
  data?: Record<string, unknown>;
  actions?: NotificationAction[];
}

export interface NotificationAction {
  id: string;
  label: string;
  action: string;
  data?: Record<string, unknown>;
}

export interface NotificationSettings {
  enabled: boolean;
  sound: boolean;
  desktop: boolean;
  badge: boolean;

  // Filtering
  showMessages: boolean;
  showAgentEvents: boolean;
  showSystemEvents: boolean;
  muteChannels: string[];

  // Quiet hours
  quietHoursEnabled: boolean;
  quietHoursStart: string; // "22:00"
  quietHoursEnd: string; // "08:00"
}

// ============================================
// INJECTABLE PANEL
// ============================================

export type PanelMode = 'expanded' | 'collapsed' | 'minimized' | 'hidden';
export type PanelTab =
  | 'chat'
  | 'agents'
  | 'channels'
  | 'notifications'
  | 'services'
  | 'settings'
  | 'tasks';

// ============================================
// AI STUDIO TYPES
// ============================================

export type ProcessingTier = 'metadata' | 'transcript' | 'flash' | 'pro' | 'vision' | 'ai-studio';

export interface AIStudioState {
  isAuthenticated: boolean;
  userEmail: string | null;
  currentPlaylist: YouTubePlaylist | null;
  videoQueue: VideoQueueItem[];
  processingTier: ProcessingTier;
  isProcessing: boolean;
  isPaused: boolean;
  currentVideoIndex: number;
  sessionCost: number;
  totalCost: number;
  knowledgeBase: KnowledgeBase;
  settings: AIStudioSettings;
}

export interface AIStudioSettings {
  autoDownloadReports: boolean;
  autoConsolidateKB: boolean;
  segmentDuration: number; // seconds
  defaultTier: ProcessingTier;
}

export interface VideoQueueItem {
  id: string;
  title: string;
  url: string;
  duration: number;
  thumbnail: string;
  processed: boolean;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  tier?: ProcessingTier;
  report?: string;
  cost?: number;
  error?: string;
  processedAt?: number;
}

export interface YouTubePlaylist {
  id: string;
  title: string;
  description: string;
  videoCount: number;
  videos: VideoQueueItem[];
}

export interface KnowledgeBase {
  concepts: Concept[];
  totalVideos: number;
  lastUpdated: number;
  totalConcepts: number;
}

export interface Concept {
  id: string;
  name: string;
  description: string;
  sources: string[]; // video IDs
  count: number;
  category?: string;
  tags?: string[];
}

export interface PanelPosition {
  x: number;
  y: number;
}

export interface PanelSize {
  width: number;
  height: number;
}

export interface PanelState {
  mode: PanelMode;
  position: PanelPosition;
  size: PanelSize;
  activeTab: PanelTab;
  isDragging: boolean;
  isResizing: boolean;
  isPinned: boolean;
  opacity: number;
}

// ============================================
// SETTINGS & CONFIGURATION
// ============================================

export interface ExtensionSettings {
  // Connection
  nodes: NodeDiscoveryConfig;
  autoConnect: boolean;

  // Chat Detection
  chatDetection: ChatDetectionConfig;
  autoInject: boolean;
  /** Auto-open the floating injectable panel when the content script loads. */
  autoOpenPanel: boolean;

  // UI
  panel: {
    defaultPosition: PanelPosition;
    defaultSize: PanelSize;
    defaultMode: PanelMode;
    opacity: number;
    theme: 'dark' | 'light' | 'auto' | 'neon';
  };

  // Notifications
  notifications: NotificationSettings;

  // Federation
  federation: {
    autoJoinChannels: string[];
    defaultChannel: string;
  };

  // Debug
  debug: {
    enabled: boolean;
    logLevel: 'error' | 'warn' | 'info' | 'debug' | 'trace';
    logToConsole: boolean;
    logToStorage: boolean;
    recordNetworkTraffic: boolean;
  };

  // Keyboard shortcuts
  shortcuts: {
    togglePanel: string;
    quickMessage: string;
    focusInput: string;
  };
}

// ============================================
// MESSAGE PROTOCOL
// ============================================

export type MessageType =
  // Agent lifecycle
  | 'AGENT_REGISTER'
  | 'AGENT_UNREGISTER'
  | 'AGENT_LIST'
  | 'AGENT_STATUS'
  | 'AGENT_HEARTBEAT'

  // Messaging
  | 'MESSAGE_SEND'
  | 'MESSAGE_RECEIVE'
  | 'MESSAGE_STREAM_START'
  | 'MESSAGE_STREAM_CHUNK'
  | 'MESSAGE_STREAM_END'

  // Channels
  | 'CHANNEL_CREATE'
  | 'CHANNEL_JOIN'
  | 'CHANNEL_LEAVE'
  | 'CHANNEL_LIST'
  | 'CHANNEL_MESSAGE'
  // Relay -> client confirmations for CHANNEL_CREATE, carrying the real channel.
  | 'CHANNEL_CREATED'
  | 'CHANNEL_JOINED'

  // Chat injection
  | 'INJECT_MESSAGE'
  | 'INJECT_RESULT'
  | 'RESPONSE_DETECTED'
  | 'RESPONSE_STREAMING'
  | 'RESPONSE_COMPLETE'

  // System
  | 'HEARTBEAT'
  | 'ERROR'
  | 'WELCOME'
  | 'NODE_STATUS'
  | 'SYNC_REQUEST'
  | 'SYNC_RESPONSE'
  | 'TASK_ASSIGN'

  // Browser-automation parity (navigate/click/type/screenshot/eval/console/
  // network/resize/tabs) — see background/browser-automation.ts
  | 'BROWSER_ACTION'
  | 'BROWSER_ACTION_RESULT';

// ============================================
// ORCHESTRATION TYPES
// ============================================

export interface OrchestrationTask {
  id: string;
  type: 'question' | 'generation' | 'analysis' | 'review' | 'continuation';
  priority: 'low' | 'medium' | 'high' | 'critical';

  // Task definition
  title: string;
  description: string;
  instructions: string[];

  // Targeting
  targetAgents?: string[];
  requiredCapabilities?: string[];

  // Response handling
  requiresResponse: boolean;
  responseTimeout: number;
  maxRetries: number;

  // Chaining
  dependencies?: string[];
  nextTasks?: string[];

  // Metadata
  correlationId: string;
  parentTaskId?: string;
  createdAt: number;
  createdBy: string;
}

export interface ProtocolMessage<T = unknown> {
  id: string;
  type: MessageType;
  timestamp: number;
  source: string;
  target?: string;
  channel?: string;
  payload: T;
  metadata?: Record<string, unknown>;
}

// ============================================
// SERVER CONTROL (Native Messaging)
// ============================================

export interface ServerControlMessage {
  action: 'start' | 'stop' | 'restart' | 'status';
  service: 'relay' | 'api' | 'all';
}

export interface ServerStatus {
  relay: { running: boolean; port: number; pid?: number };
  api: { running: boolean; port: number; pid?: number };
  lastChecked: number;
}

export interface NativeHostResponse {
  success: boolean;
  action: string;
  service?: string;
  status?: 'running' | 'stopped' | 'error';
  pid?: number;
  port?: number;
  output?: string;
  error?: string;
  services?: {
    relay?: { running: boolean; port: number; pid?: number };
    backend?: { running: boolean; port: number; pid?: number };
    frontend?: { running: boolean; port: number; pid?: number };
    masterClock?: { running: boolean; pid?: number };
    monitor?: { running: boolean; pid?: number };
  };
}

// ============================================
// TRANSCRIPT & AI VIDEO PROCESSING
// ============================================

export type TranscriptRole = 'user' | 'assistant' | 'system' | 'tool';

export interface TranscriptEntry {
  id?: string;
  role: TranscriptRole;
  content: string;
  timestamp?: number;
  ts?: number;
  metadata?: Record<string, unknown>;
  meta?: Record<string, unknown>;
}

export interface AIVideoQueueItem {
  videoId?: string;
  id?: string;
  title: string;
  url?: string;
  addedAt?: number;
  channelTitle?: string;
  tier?: ProcessingTier;
  status?: 'pending' | 'processing' | 'completed' | 'failed';
  progress?: number;
  report?: string;
  cost?: number;
  error?: string;
  startedAt?: number;
  completedAt?: number;
}

export interface AIVideoProcessingState {
  isProcessing: boolean;
  isPaused: boolean;
  queue?: AIVideoQueueItem[];
  currentIndex: number;
  totalCount?: number;
  currentVideo?: AIVideoQueueItem | string | null;
  totalProcessed?: number;
  totalFailed?: number;
  sessionCost?: number;
  totalCost?: number;
  lastUpdated?: number;
}

// ============================================
// EXTENSION LOGGING
// ============================================

export type ExtensionLogLevel = 'debug' | 'info' | 'warn' | 'error' | 'trace';

export interface ExtensionLogEntry {
  id?: string;
  ts?: number;
  category?: string;
  event?: string;
  details?: Record<string, unknown>;
  level: ExtensionLogLevel;
  message?: string;
  timestamp?: number;
  context?: string;
  data?: Record<string, unknown>;
}

// ============================================
// STORAGE SCHEMA
// ============================================

export interface StorageSchema {
  settings: ExtensionSettings;
  agentId: string;
  panelState: PanelState;
  channels: FederationChannel[];
  joinedChannels: string[];
  notifications: Notification[];
  recentMessages: AgentMessage[];
  knownNodes: TNFNode[];
  serverStatus: ServerStatus;
}

export type StorageKey = keyof StorageSchema;

// ============================================
// EVENT SYSTEM
// ============================================

export type ExtensionEvent =
  | { type: 'CONNECTION_CHANGE'; node: TNFNode }
  | { type: 'AGENT_UPDATE'; agents: Agent[] }
  | { type: 'MESSAGE_RECEIVED'; message: AgentMessage }
  | { type: 'CHANNEL_UPDATE'; channel: FederationChannel }
  | { type: 'CHAT_DETECTED'; elements: DetectedChatElements }
  | { type: 'STREAMING_UPDATE'; state: StreamingState }
  | { type: 'NOTIFICATION'; notification: Notification }
  | { type: 'SETTINGS_CHANGE'; settings: Partial<ExtensionSettings> }
  | { type: 'PANEL_STATE_CHANGE'; state: PanelState }
  | { type: 'ERROR'; error: string; context?: string };

// ============================================
// UTILITY TYPES
// ============================================

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export interface Disposable {
  dispose(): void;
}

// ============================================
// AI BOOKMARK ORGANIZER
// ============================================

/** How finely the AI should split bookmarks into folders when generating a taxonomy. */
export type BookmarkGranularity = 'compact' | 'balanced' | 'detailed';

/** A `chrome.bookmarks` tree node flattened into a single record. */
export interface FlatBookmark {
  id: string;
  parentId: string | null;
  title: string;
  url?: string;
  dateAdded?: number;
  /** Human-readable folder path this bookmark currently lives under, e.g. "Bookmarks Bar/Dev/Tools". */
  path: string;
}

export interface TaxonomyFolder {
  name: string;
  /** Full proposed path, e.g. "Dev/Tools". */
  path: string;
  description?: string;
}

/** Phase-1 output: a unified folder structure proposed for the whole bookmark library. */
export interface FolderTaxonomy {
  id: string;
  generatedAt: number;
  granularity: BookmarkGranularity;
  folders: TaxonomyFolder[];
}

export interface BookmarkPlanItem {
  bookmarkId: string;
  title: string;
  url?: string;
  currentPath: string;
  /** Proposed folder path; undefined/unchanged means "leave where it is". */
  proposedPath?: string;
  isNewFolder?: boolean;
  tags?: string[];
  summary?: string;
  /** Whether the user has this item checked for the upcoming Apply (manual override support). */
  selected?: boolean;
}

export interface BookmarkDuplicateGroup {
  url: string;
  bookmarkIds: string[];
}

/** Phase-2 output: the concrete, previewable, non-destructive move plan. */
export interface BookmarkPlan {
  id: string;
  generatedAt: number;
  granularity: BookmarkGranularity;
  taxonomy: FolderTaxonomy;
  items: BookmarkPlanItem[];
  duplicates: BookmarkDuplicateGroup[];
  /** True once classifyAll() has processed every batch (vs. a partial/interrupted run). */
  complete: boolean;
  /** Index of the next unprocessed bookmark, for resuming an interrupted classify job. */
  cursor: number;
}

export interface BookmarkTagRecord {
  bookmarkId: string;
  tags: string[];
  summary?: string;
  updatedAt: number;
}

/** Snapshot of pre-Apply bookmark locations, used to power Undo. */
export interface BookmarkSnapshotEntry {
  bookmarkId: string;
  parentId: string | null;
  title: string;
  index?: number;
}

export interface BookmarkSnapshot {
  id: string;
  createdAt: number;
  entries: BookmarkSnapshotEntry[];
  /** Folder ids created purely to apply this plan, removable on undo once emptied. */
  createdFolderIds: string[];
}

export interface BookmarkOrganizerSettings {
  granularity: BookmarkGranularity;
  /** MyMind-style: skip folder moves entirely, rely on tags + search only. */
  zeroFolderMode: boolean;
  /** Bookmark-Genie-style: classify new bookmarks the moment they're created. Off by default. */
  realtimeEnabled: boolean;
  /** Off by default: only title+URL are sent to the agent unless the user opts in. */
  fullPageContentOptIn: boolean;
  /** Hostnames (and subdomains) excluded from every analyze/search/realtime request. */
  privateDomains: string[];
  /** Explicit relay agent id to target; null falls back to capability match then broadcast. */
  targetAgentId: string | null;
  /** Relay channel to broadcast on when no explicit/capable agent is available. */
  targetChannel: string | null;
}

// ============================================
// UNATTENDED AUTO-SEND PERMISSIONS
// ============================================

export type AutoSendDecision = 'granted' | 'denied' | 'unset';

export type AutoSendGrantSource = 'in-page-dialog' | 'panel-settings' | 'popup-settings';

export interface AutoSendDomainGrant {
  domain: string;
  granted: boolean;
  grantedAt?: number;
  updatedAt: number;
  source: AutoSendGrantSource;
}

export interface AutoSendChannelGrant {
  channelId: string;
  granted: boolean;
  updatedAt: number;
}

export interface AutoSendPermissionStore {
  version: 1;
  /** Off by default; explicit opt-in allows unattended relay submit across supported AI tabs. */
  globalAutoSend: boolean;
  /** Per-domain explicit auto-send permissions keyed by normalized domain. */
  domains: Record<string, AutoSendDomainGrant>;
  /** Optional per-channel overrides. */
  channels: Record<string, AutoSendChannelGrant>;
  acknowledgedAt?: number;
  updatedAt: number;
}

export interface AutoSendEvaluation {
  allowed: boolean;
  status: AutoSendDecision;
  scope: 'domain' | 'channel' | 'global' | 'unset';
  domainKey: string;
}
