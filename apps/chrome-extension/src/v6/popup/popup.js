/**
 * Fuse Connect v7 - Popup Logic
 */

import {
  AUTO_SEND_STORAGE_KEY,
  clearDomainAutoSendPermission,
  createDefaultAutoSendStore,
  loadAutoSendPermissions,
  normalizeAutoSendStore,
  setDomainAutoSendPermission,
  setGlobalAutoSendPermission,
} from '../shared/auto-send-permissions.js';
import {
  API_URLS,
  DEFAULT_NODES,
  NATIVE_HOST_NAME,
  relayActivityUrl,
  relayHealthUrl,
} from '../shared/constants.js';

class FuseConnectPopup {
  constructor() {
    this.state = {
      connectionStatus: 'disconnected',
      backgroundReachable: null,
      agents: [],
      platform: null,
      messages: [],
      channels: [],
      joinedChannels: [],
      selectedChannel: null,
      agentId: null,
      services: {
        'ai-studio': { running: false, port: null },
      },
      aiVideo: {
        queue: [],
        queueCount: 0,
        playlistVideos: [],
        filteredPlaylistVideos: [],
        selectedPlaylistVideoIds: new Set(),
        reverseOrder: false,
        segmentDuration: 45,
        processingLevel: 'ai_studio',
        youtubeChannels: [],
        selectedYouTubeChannelId: '',
        requiresYouTubeChannelSelection: false,
        processingState: {
          isProcessing: false,
          isPaused: false,
          currentIndex: 0,
          totalCount: 0,
        },
      },
      nativeHostAvailable: false,
      projectRoot: null,
      autonomy: {
        monitorRunning: false,
        masterClockRunning: false,
        autoWakePing: true,
        lastWakePingAt: null,
        source: 'unknown',
      },
      settings: {
        relayUrl: DEFAULT_NODES.relay,
        autoReconnect: true,
        autoMonitor: true,
        autoMasterClock: true,
        autoWakePing: true,
        showPanel: true,
        debugMode: false,
        allowedSites: [],
        popupSelectedChannel: null,
        popupSelectedChannelName: null,
        aiviSegmentDuration: 45,
        aiviConcurrentProcesses: 1,
        aiviAutoOpenNotebook: false,
        aiviAutoAudioOverview: false,
      },
      sidePanelPair: null,
      pageAgent: null,
      sidePanelAgent: null,
      autoSendPermissions: createDefaultAutoSendStore(),
    };

    /** AI Bookmark Organizer tab state — separate from the legacy `settings` blob above;
     * bookmark settings are owned exclusively by the background service worker
     * (BOOKMARKS_GET_SETTINGS/BOOKMARKS_SET_SETTINGS) so both this popup and the
     * full-tab manager page stay in sync. */
    this.state.bookmarks = {
      summary: null,
      settings: null,
      plan: null,
      analyzing: false,
      progress: null,
      searchResults: [],
    };

    /** Serializes chrome.storage.local fuse_settings writes to avoid get/set races. */
    this._settingsWriteChain = Promise.resolve();
    this._handlersBound = false;

    this.init();
  }

  /**
   * Yield to the browser so popup HTML/CSS can paint before heavy JS work.
   * Double-rAF is more reliable than a single timeout for first paint.
   */
  afterFirstPaint(task) {
    const run = () => {
      try {
        task();
      } catch (err) {
        console.error('Popup deferred init error:', err);
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(run));
      return;
    }
    setTimeout(run, 0);
  }

  /** Run non-critical hydration when the popup is idle (short timeout for MV3). */
  whenIdle(task, timeoutMs = 120) {
    const run = () => {
      try {
        task();
      } catch (err) {
        console.error('Popup idle init error:', err);
      }
    };
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(run, { timeout: timeoutMs });
      return;
    }
    setTimeout(run, 0);
  }

  wakeBackground(attempt = 0) {
    // MV3 cold-starts the service worker on the first message; the wake
    // handshake can outlast a single round-trip, so retry before declaring
    // the background degraded.
    const MAX_ATTEMPTS = 3;
    const RETRY_DELAY_MS = 350;
    try {
      chrome.runtime.sendMessage({ type: 'PING' }, (response) => {
        const err = chrome.runtime.lastError;
        if (err) {
          if (attempt + 1 < MAX_ATTEMPTS) {
            setTimeout(() => this.wakeBackground(attempt + 1), RETRY_DELAY_MS);
            return;
          }
          console.error('Background PING failed:', err.message);
          this.state.backgroundReachable = false;
          this.markBackgroundDegraded(err.message);
          return;
        }
        this.state.backgroundReachable = true;
        if (response && typeof response === 'object') {
          // Optional: background may echo status in PING replies.
        }
      });
    } catch (err) {
      console.error('Runtime message error:', err);
      this.state.backgroundReachable = false;
      this.markBackgroundDegraded(String(err?.message || err));
    }
  }

  markBackgroundDegraded(reason) {
    const statusText = document.getElementById('connection-status-text');
    if (statusText && this.state.connectionStatus === 'disconnected') {
      statusText.textContent = 'Background unavailable';
      statusText.title = reason || 'Extension service worker did not respond';
    }
  }

  async init() {
    // Tabs + connect only — shell stays interactive while the heavy app hydrates.
    this.setupTabs();
    this.bindCriticalHandlers();
    try {
      document.documentElement.classList.add('fuse-popup-ready');
    } catch (_e) {
      // ignore
    }

    // Immediately wake background and register listeners
    this.wakeBackground();
    this.setupEventHandlers();
    this.setupMessageListener();
    this.updateConnectionStatus();

    // Fast-path state & settings hydration (non-blocking)
    this.loadSettings().catch((err) => console.error('loadSettings failed:', err));

    this.loadState()
      .then(() => {
        this.updateUI();
        this.checkRelayAndUpdateHelper().catch((err) =>
          console.warn('Relay health check failed:', err?.message || err)
        );
        // Autonomy status is non-critical for first open — defer
        setTimeout(() => {
          this.refreshAutonomyStatus().catch((err) =>
            console.warn('Autonomy status refresh failed:', err?.message || err)
          );
        }, 300);
      })
      .catch((err) => console.error('loadState failed:', err));

    // Native host check runs asynchronously in background
    setTimeout(() => {
      this.checkNativeHost().catch((err) => {
        console.warn('Native host check failed:', err?.message || err);
      });
    }, 200);
  }

  /** Connect / panel actions only — keeps first paint cheap. */
  bindCriticalHandlers() {
    document.getElementById('connect-btn')?.addEventListener('click', () => {
      if (this.state.connectionStatus === 'connected') {
        this.disconnect();
      } else {
        this.connect();
      }
    });

    document.getElementById('open-panel-btn')?.addEventListener('click', () => {
      this.openPanelOnPage();
    });

    document.getElementById('open-sidepanel-btn')?.addEventListener('click', () => {
      this.openSidePanelChat();
    });
    document.getElementById('open-sidepanel-chat-btn')?.addEventListener('click', () => {
      this.openSidePanelChat();
    });
    document.getElementById('sidepanel-a2a-toggle')?.addEventListener('change', (event) => {
      this.setSidePanelPairing(event.target.checked);
    });
  }

  async checkRelayAndUpdateHelper() {
    const helper = document.getElementById('quick-start-helper');
    if (!helper) return;

    // Set initial state - assume relay not running until proven otherwise
    helper.style.display = 'block';

    try {
      const healthUrl = relayHealthUrl(this.state.settings?.relayUrl || DEFAULT_NODES.relay);

      const response = await fetch(healthUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(800),
      }).catch(() => null);

      if (response && response.ok) {
        try {
          const data = await response.json();
          if (data?.status === 'ok' && data?.relay === 'running') {
            helper.style.display = 'none';
          }
        } catch (err) {
          console.warn('Relay health JSON parse failed:', err?.message || err);
        }
      }
    } catch (e) {
      console.warn('Relay health check error:', e?.message || e);
    }
  }

  enqueueSettingsWrite(mutator) {
    this._settingsWriteChain = this._settingsWriteChain
      .then(async () => {
        const result = await chrome.storage.local.get(['fuse_settings']);
        const currentSettings = result.fuse_settings || {};
        const nextSettings = mutator({ ...currentSettings });
        if (!nextSettings || nextSettings === currentSettings) return;
        await chrome.storage.local.set({ fuse_settings: nextSettings });
      })
      .catch((err) => {
        console.error('Settings write failed:', err?.message || err);
      });
    return this._settingsWriteChain;
  }

  setRelayUrlState(relayUrl, persist = false) {
    const nextRelayUrl = String(relayUrl || '').trim();
    if (!nextRelayUrl) return;

    this.state.settings.relayUrl = nextRelayUrl;

    const relayUrlInput = document.getElementById('relay-url');
    if (relayUrlInput && relayUrlInput !== document.activeElement) {
      relayUrlInput.value = nextRelayUrl;
    }

    if (!persist) return;

    this.enqueueSettingsWrite((currentSettings) => {
      if (String(currentSettings.relayUrl || '').trim() === nextRelayUrl) {
        return currentSettings;
      }
      return {
        ...currentSettings,
        relayUrl: nextRelayUrl,
      };
    });
  }

  setupTabs() {
    const tabs = document.querySelectorAll('.tab');

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const tabId = tab.dataset.tab;

        // Update active tab
        tabs.forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');

        // Show tab content
        document.querySelectorAll('.tab-content').forEach((content) => {
          content.classList.remove('active');
        });
        document.getElementById(`tab-${tabId}`)?.classList.add('active');

        // Refresh services when switching to services tab
        if (tabId === 'services') {
          this.refreshServiceStatus();
        }

        // Refresh bookmark summary/settings when switching to the Bookmarks tab
        if (tabId === 'bookmarks') {
          this.refreshBookmarksSummary();
        }
      });
    });
  }

  setupEventHandlers() {
    if (this._handlersBound) return;
    this._handlersBound = true;

    // Connect / open-panel are bound in bindCriticalHandlers() for first paint.

    // Refresh agents
    document.getElementById('refresh-agents')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'REQUEST_SYNC' }, () => {
        if (chrome.runtime.lastError) {
          console.error('REQUEST_SYNC failed:', chrome.runtime.lastError.message);
        }
      });
    });

    // Central chat controls
    document.getElementById('central-refresh-channels')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'REQUEST_SYNC' });
      this.showToast('Channel sync requested');
    });

    document.getElementById('central-channel-select')?.addEventListener('change', (e) => {
      const channelId = e.target.value || null;
      this.setSelectedChannel(channelId);
    });

    document.getElementById('central-create-channel')?.addEventListener('click', () => {
      this.createChannelFromPopup();
    });

    document.getElementById('central-new-channel')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.createChannelFromPopup();
      }
    });

    document.getElementById('central-send-message')?.addEventListener('click', () => {
      this.sendCentralMessage();
    });

    document.getElementById('central-chat-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.sendCentralMessage();
      }
    });

    // Refresh services
    document.getElementById('refresh-services')?.addEventListener('click', () => {
      this.refreshServiceStatus();
    });

    // Refresh ports
    document.getElementById('refresh-ports')?.addEventListener('click', () => {
      this.refreshPortMonitor();
    });

    // Service control buttons
    document.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const action = e.target.dataset.action;
        const service = e.target.dataset.service;
        if (action && service) {
          this.controlService(action, service);
        }
      });
    });

    document.getElementById('ai-video-save-queue')?.addEventListener('click', () => {
      this.saveAIVideoQueue();
    });

    document.getElementById('ai-video-refresh-playlists')?.addEventListener('click', () => {
      this.refreshAIVideoPlaylists({ interactiveAuth: true });
    });
    document.getElementById('ai-video-refresh-channels')?.addEventListener('click', () => {
      this.refreshAIVideoPlaylists({ interactiveAuth: true, forceReloadChannels: true });
    });
    document.getElementById('ai-video-channel-select')?.addEventListener('change', (e) => {
      const channelId = String(e.target?.value || '').trim();
      this.setAIVideoSourceChannel(channelId);
    });
    document.getElementById('ai-video-auth-btn')?.addEventListener('click', () => {
      this.handleAIStudioAuth();
    });
    document.getElementById('ai-video-signout-btn')?.addEventListener('click', () => {
      this.handleAIStudioSignOut();
    });

    document.getElementById('ai-video-load-playlist')?.addEventListener('click', () => {
      this.loadSelectedPlaylistIntoQueue();
    });
    document.getElementById('ai-video-playlist-select')?.addEventListener('change', () => {
      this.loadSelectedPlaylistIntoQueue();
    });
    document.getElementById('ai-video-search-filter')?.addEventListener('input', () => {
      this.applyAIVideoPlaylistFilters();
      this.renderAIVideoPlaylistBrowser();
    });
    document.getElementById('ai-video-filter-short')?.addEventListener('change', () => {
      this.applyAIVideoPlaylistFilters();
      this.renderAIVideoPlaylistBrowser();
    });
    document.getElementById('ai-video-select-all')?.addEventListener('click', () => {
      this.state.aiVideo.filteredPlaylistVideos.forEach((video) =>
        this.state.aiVideo.selectedPlaylistVideoIds.add(String(video.id || ''))
      );
      this.renderAIVideoPlaylistBrowser();
    });
    document.getElementById('ai-video-deselect-all')?.addEventListener('click', () => {
      this.state.aiVideo.selectedPlaylistVideoIds.clear();
      this.renderAIVideoPlaylistBrowser();
    });
    document.getElementById('ai-video-add-selected')?.addEventListener('click', () => {
      this.addSelectedPlaylistVideosToQueue();
    });
    document.getElementById('ai-video-process-selected')?.addEventListener('click', () => {
      this.processSelectedPlaylistVideos();
    });
    document.getElementById('ai-video-clear-filter')?.addEventListener('click', () => {
      const searchEl = document.getElementById('ai-video-search-filter');
      const shortEl = document.getElementById('ai-video-filter-short');
      const watchedEl = document.getElementById('ai-video-filter-watched');
      const duplicatesEl = document.getElementById('ai-video-filter-duplicates');
      if (searchEl) searchEl.value = '';
      if (shortEl) shortEl.checked = false;
      if (watchedEl) watchedEl.checked = false;
      if (duplicatesEl) duplicatesEl.checked = false;
      this.applyAIVideoPlaylistFilters();
      this.renderAIVideoPlaylistBrowser();
    });
    document.getElementById('ai-video-filter-watched')?.addEventListener('change', () => {
      this.applyAIVideoPlaylistFilters();
      this.renderAIVideoPlaylistBrowser();
    });
    document.getElementById('ai-video-filter-duplicates')?.addEventListener('change', () => {
      this.applyAIVideoPlaylistFilters();
      this.renderAIVideoPlaylistBrowser();
    });
    document.getElementById('ai-video-subtab-queue')?.addEventListener('click', () => {
      const queueView = document.getElementById('ai-video-queue-view');
      const historyView = document.getElementById('ai-video-history-view');
      if (queueView) queueView.style.display = 'block';
      if (historyView) historyView.style.display = 'none';
    });
    document.getElementById('ai-video-subtab-history')?.addEventListener('click', () => {
      const queueView = document.getElementById('ai-video-queue-view');
      const historyView = document.getElementById('ai-video-history-view');
      if (queueView) queueView.style.display = 'none';
      if (historyView) historyView.style.display = 'block';
      this.refreshAIVideoHistory();
    });
    document.getElementById('ai-video-dashboard-link')?.addEventListener('click', () => {
      chrome.tabs.create({ url: 'https://connect.thenewfuse.com/', active: true });
    });
    document.getElementById('ai-video-bulk-import-btn')?.addEventListener('click', () => {
      this.openAIVideoPage('notebooklm');
    });
    document.getElementById('ai-video-export-queue-btn')?.addEventListener('click', () => {
      this.handleAIStudioExport('urls');
    });
    document.getElementById('ai-video-send-urls-channel')?.addEventListener('click', () => {
      this.sendSelectedUrlsToChannel();
    });
    document.getElementById('ai-video-send-analysis-channel')?.addEventListener('click', () => {
      this.sendRecentAnalysesToChannel();
    });

    document.getElementById('ai-video-create-playlist')?.addEventListener('click', () => {
      this.createAIVideoPlaylist();
    });
    document.getElementById('ai-video-processing-level')?.addEventListener('change', () => {
      this.updateProcessingLevelDescription();
      this.saveAIVideoPreferences();
    });

    document.getElementById('ai-video-single-url')?.addEventListener('input', () => {
      this.updateSingleVideoPreview();
    });

    document.getElementById('ai-video-single-add')?.addEventListener('click', () => {
      this.addSingleVideoToQueue();
    });

    document.getElementById('ai-video-clear-queue')?.addEventListener('click', () => {
      this.clearAIVideoQueue();
    });

    document.getElementById('ai-video-dedupe-queue')?.addEventListener('click', () => {
      this.dedupeQueueText();
    });

    document.getElementById('ai-video-clean-queue')?.addEventListener('click', () => {
      this.cleanQueueText();
    });

    document.getElementById('ai-video-save-preferences')?.addEventListener('click', () => {
      this.saveAIVideoPreferences();
    });

    document.getElementById('ai-video-open-ai-studio')?.addEventListener('click', () => {
      this.openAIVideoPage('ai-studio');
    });

    document.getElementById('ai-video-open-notebooklm')?.addEventListener('click', () => {
      this.openAIVideoPage('notebooklm');
    });

    document.getElementById('ai-video-process-panel')?.addEventListener('click', () => {
      this.handleAIStudioProcess();
    });

    document.getElementById('ai-video-start')?.addEventListener('click', () => {
      this.controlAIVideoProcessing('start');
    });

    document.getElementById('ai-video-pause')?.addEventListener('click', () => {
      this.controlAIVideoProcessing('pause');
    });

    document.getElementById('ai-video-resume')?.addEventListener('click', () => {
      this.controlAIVideoProcessing('resume');
    });

    document.getElementById('ai-video-stop')?.addEventListener('click', () => {
      this.controlAIVideoProcessing('stop');
    });

    document.getElementById('ai-video-generate-history')?.addEventListener('click', () => {
      this.handleAIStudioHistory();
    });

    document.getElementById('ai-video-export-urls')?.addEventListener('click', () => {
      this.handleAIStudioExport('urls');
    });

    document.getElementById('ai-video-export-json')?.addEventListener('click', () => {
      this.handleAIStudioExport('json');
    });

    document.getElementById('ai-video-refresh-history')?.addEventListener('click', () => {
      this.refreshAIVideoHistory();
    });

    document.getElementById('ai-video-export-reports')?.addEventListener('click', () => {
      this.handleAIStudioExport('reports-md');
    });

    document.getElementById('ai-video-clear-history')?.addEventListener('click', () => {
      this.clearAIVideoHistory();
    });

    // Save settings
    document.getElementById('save-settings')?.addEventListener('click', () => {
      this.saveSettings();
    });
    document.getElementById('clearCacheBtn')?.addEventListener('click', async () => {
      await chrome.storage.local.remove(['videoQueue', 'processingState']);
      this.showToast('AI Video cache cleared');
      await this.refreshAIVideoQueueAndPreferences();
      this.updateServiceUI();
    });
    document.getElementById('exportDataBtn')?.addEventListener('click', async () => {
      const allData = await chrome.storage.local.get(null);
      const blob = new Blob([JSON.stringify(allData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tnf-aivi-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Settings inputs
    document.getElementById('relay-url')?.addEventListener('change', (e) => {
      this.state.settings.relayUrl = e.target.value;
    });

    document.getElementById('auto-reconnect')?.addEventListener('change', (e) => {
      this.state.settings.autoReconnect = e.target.checked;
    });

    document.getElementById('show-panel')?.addEventListener('change', (e) => {
      this.state.settings.showPanel = e.target.checked;
    });

    document.getElementById('debug-mode')?.addEventListener('change', (e) => {
      this.state.settings.debugMode = e.target.checked;
    });

    document.getElementById('auto-monitor')?.addEventListener('change', (e) => {
      this.state.settings.autoMonitor = e.target.checked;
    });

    document.getElementById('auto-master-clock')?.addEventListener('change', (e) => {
      this.state.settings.autoMasterClock = e.target.checked;
    });

    document.getElementById('auto-wake-ping')?.addEventListener('change', (e) => {
      this.state.settings.autoWakePing = e.target.checked;
    });

    document.getElementById('start-autonomy-now')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'START_AUTONOMY' }, async (response) => {
        if (response?.success) {
          this.showToast('Autonomy started');
          setTimeout(() => this.refreshServiceStatus(), 1000);
          return;
        }

        // Fallback path for older background bundles: start services directly
        await this.controlService('start', 'monitor');
        await this.controlService('start', 'masterClock');
        this.showToast('Autonomy start fallback executed');
      });
    });

    // Managed Sites
    document.getElementById('add-site-btn')?.addEventListener('click', () => {
      this.addManagedSite();
    });

    document.getElementById('new-site-input')?.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.addManagedSite();
    });

    document.getElementById('sites-list')?.addEventListener('click', (e) => {
      if (e.target.classList.contains('delete-site-btn')) {
        const site = e.target.dataset.site;
        this.removeManagedSite(site);
      }
    });

    // Unattended Auto-Send permissions
    document.getElementById('auto-send-global')?.addEventListener('change', async (e) => {
      const store = await setGlobalAutoSendPermission(!!e.target.checked, 'popup-settings');
      this.state.autoSendPermissions = store;
      this.updateAutoSendPermissionsUI();
      this.showToast(
        store.globalAutoSend
          ? 'Unattended auto-send enabled across AI tabs'
          : 'Global unattended auto-send turned OFF'
      );
    });

    document.getElementById('auto-send-allow-domain-btn')?.addEventListener('click', () => {
      void this.addAutoSendDomainRule(true);
    });

    document.getElementById('auto-send-deny-domain-btn')?.addEventListener('click', () => {
      void this.addAutoSendDomainRule(false);
    });

    document.getElementById('auto-send-domains-list')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-autosend-action]');
      if (!btn) return;
      const action = btn.dataset.autosendAction;
      const domain = btn.dataset.domain;
      if (!domain) return;
      if (action === 'remove') {
        this.state.autoSendPermissions = await clearDomainAutoSendPermission(domain);
        this.updateAutoSendPermissionsUI();
      } else if (action === 'toggle') {
        const current = this.state.autoSendPermissions?.domains?.[domain];
        this.state.autoSendPermissions = await setDomainAutoSendPermission(
          domain,
          !(current?.granted === true),
          'popup-settings'
        );
        this.updateAutoSendPermissionsUI();
      }
    });

    try {
      chrome.storage?.onChanged?.addListener((changes, areaName) => {
        if (areaName === 'local' && changes[AUTO_SEND_STORAGE_KEY]) {
          this.state.autoSendPermissions = normalizeAutoSendStore(
            changes[AUTO_SEND_STORAGE_KEY].newValue
          );
          this.updateAutoSendPermissionsUI();
        }
      });
    } catch {
      // ignore if storage listener unavailable
    }

    // Export logs
    document.getElementById('export-logs')?.addEventListener('click', () => {
      this.exportLogs();
    });

    // Docs hub
    document.getElementById('open-docs')?.addEventListener('click', (e) => {
      e.preventDefault();
      const docsUrl = chrome.runtime.getURL('popup/docs-index.html');
      chrome.tabs.create({ url: docsUrl });
    });

    // AI Bookmark Organizer
    this.setupBookmarksTab();

    // Quick start relay button
    document.getElementById('quick-start-relay')?.addEventListener('click', () => {
      this.quickStartRelay();
    });
  }

  async quickStartRelay() {
    const btn = document.getElementById('quick-start-relay');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '⏳ Starting...';
    }

    if (this.state.nativeHostAvailable) {
      // Use native host to open Terminal and run relay command
      try {
        const response = await this.sendNativeMessage({
          action: 'open-terminal',
          command: 'pnpm relay:start',
        });

        if (response.success) {
          this.showToast('Terminal opened! Wait for relay to start...');
          // Wait and try to connect
          setTimeout(() => {
            this.connect();
            this.checkRelayAndUpdateHelper();
          }, 5000);
        } else {
          // Fallback to background start
          const startResponse = await this.sendNativeMessage({ action: 'start', service: 'relay' });
          if (startResponse.result?.success) {
            this.showToast('Relay started! Connecting...');
            setTimeout(() => {
              this.connect();
              this.checkRelayAndUpdateHelper();
            }, 3000);
          } else {
            this.showToast(startResponse.result?.error || 'Failed to start relay');
          }
        }
      } catch (e) {
        this.showToast('Error: ' + e.message);
      }
    } else {
      // No native host - show installation helper
      this.showInstallHelper();
    }

    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '🚀 Start Relay Server';
    }
  }

  showInstallHelper() {
    const repoRoot = this.state.projectRoot || '$HOME/Desktop/A1-Inter-LLM-Com/TNF/The-New-Fuse';
    // Absolute path from native host when available; otherwise a shell-expandable fallback.
    const installCmd = this.state.projectRoot
      ? `cd "${repoRoot}/apps/chrome-extension" && ./install-v7.sh`
      : `cd ${repoRoot}/apps/chrome-extension && ./install-v7.sh`;
    const relayCmd = this.state.projectRoot
      ? `cd "${repoRoot}" && pnpm relay:start`
      : `cd ${repoRoot} && pnpm relay:start`;

    const modal = document.createElement('div');
    modal.id = 'install-helper-modal';
    modal.innerHTML = `
      <div class="modal-overlay">
        <div class="modal-content">
          <h3 style="margin:0 0 12px 0; color: var(--neon-cyan);">⚡ Setup Required</h3>
          <p style="margin:0 0 16px 0; font-size: 13px; color: var(--text-secondary);">
            To start services from the browser, install the native helper:
          </p>
          <div class="install-steps">
            <div class="install-step">
              <span class="step-num">1</span>
              <span>Open Terminal</span>
            </div>
            <div class="install-step">
              <span class="step-num">2</span>
              <span>Run this command:</span>
            </div>
            <code class="install-command" id="install-command">
              ${installCmd}
            </code>
            <button class="btn-secondary" style="width:100%; margin-top:8px;" id="copy-install-cmd">
              📋 Copy Command
            </button>
          </div>
          <div style="margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border-subtle);">
            <p style="margin:0 0 8px 0; font-size: 12px; color: var(--text-muted);">
              Or start relay manually in terminal:
            </p>
            <code class="install-command" id="manual-command">
              ${relayCmd}
            </code>
            <button class="btn-primary" style="width:100%; margin-top:8px;" id="copy-manual-cmd">
              📋 Copy & Close
            </button>
          </div>
          <button class="modal-close" id="close-modal">✕</button>
        </div>
      </div>
    `;

    // Add modal styles
    const styles = `
      .modal-overlay {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0,0,0,0.8);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10000;
        padding: 20px;
      }
      .modal-content {
        background: var(--bg-card);
        border: 1px solid var(--border-accent);
        border-radius: var(--radius-lg);
        padding: 20px;
        max-width: 340px;
        position: relative;
        box-shadow: 0 0 40px rgba(0, 217, 255, 0.2);
      }
      .modal-close {
        position: absolute;
        top: 10px;
        right: 10px;
        background: none;
        border: none;
        color: var(--text-muted);
        cursor: pointer;
        font-size: 16px;
      }
      .modal-close:hover {
        color: var(--neon-red);
      }
      .install-steps {
        background: var(--bg-elevated);
        border-radius: var(--radius-md);
        padding: 12px;
      }
      .install-step {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 8px;
        font-size: 13px;
        color: var(--text-primary);
      }
      .step-num {
        width: 22px;
        height: 22px;
        background: var(--neon-cyan);
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: 600;
        color: #000;
      }
      .install-command {
        display: block;
        background: var(--bg-deep);
        padding: 10px;
        border-radius: var(--radius-sm);
        font-family: 'Monaco', 'Consolas', monospace;
        font-size: 10px;
        color: var(--neon-green);
        word-break: break-all;
        user-select: all;
        cursor: text;
        margin-top: 8px;
      }
    `;

    const styleEl = document.createElement('style');
    styleEl.textContent = styles;
    document.head.appendChild(styleEl);
    document.body.appendChild(modal);

    // Event handlers
    document.getElementById('copy-install-cmd')?.addEventListener('click', () => {
      navigator.clipboard.writeText(installCmd);
      this.showToast('Command copied!');
    });

    document.getElementById('copy-manual-cmd')?.addEventListener('click', () => {
      navigator.clipboard.writeText(relayCmd);
      this.showToast('Command copied!');
      modal.remove();
      styleEl.remove();
    });

    document.getElementById('close-modal')?.addEventListener('click', () => {
      modal.remove();
      styleEl.remove();
    });
  }

  async openPanelOnPage() {
    // Get the active tab
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0]?.id) {
      try {
        // Did we inject?
        const isScriptInjected = await this.checkContentScript(tabs[0].id);

        if (!isScriptInjected) {
          this.showToast('Injecting content script...');
          await chrome.scripting.executeScript({
            target: { tabId: tabs[0].id },
            files: ['content/index.js'],
          });
          // Brief wait for initialization
          await new Promise((r) => setTimeout(r, 500));
        }

        // Send message to content script to show panel
        chrome.tabs.sendMessage(tabs[0].id, { type: 'SHOW_PANEL' }, (response) => {
          if (chrome.runtime.lastError) {
            const err = chrome.runtime.lastError;
            const errMsg = err.message || JSON.stringify(err);
            this.showToast(`Cannot open panel: ${errMsg}`);
            console.error('Fuse Panel Open Error:', errMsg, err);
          } else if (response?.success) {
            this.showToast('Panel opened! (Ctrl+Shift+F to toggle)');
            // Close popup after opening panel
            window.close();
          }
        });
      } catch (e) {
        this.showToast(`Cannot open panel: ${e.message}`);
        console.error('Fuse Panel Exception:', e);
      }
    } else {
      this.showToast('No active tab found');
    }
  }

  async openSidePanelChat() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab?.id) {
      this.showToast('No active tab found');
      return;
    }
    const pairWithPageChat = document.getElementById('sidepanel-a2a-toggle')?.checked !== false;
    const sidePanelApi = chrome.sidePanel;
    if (!sidePanelApi?.open) {
      this.showToast('Side panel API unavailable in this Chrome build');
      return;
    }
    try {
      if (sidePanelApi.setOptions) {
        await sidePanelApi.setOptions({
          tabId: tab.id,
          path: 'sidepanel/index.html',
          enabled: true,
        });
      }
      await sidePanelApi.open({ tabId: tab.id });
      chrome.runtime.sendMessage(
        { type: 'SIDE_PANEL_OPENED', tabId: tab.id, pairWithPageChat },
        () => {
          void chrome.runtime.lastError;
        }
      );
      this.showToast('Side panel chat opened');
    } catch (error) {
      this.showToast(`Cannot open side panel: ${error.message || error}`);
    }
  }

  setSidePanelPairing(enabled) {
    const tabId = this.state.sidePanelPair?.tabId;
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const resolvedTabId = tabId || tabs[0]?.id;
      if (!resolvedTabId) return;
      chrome.runtime.sendMessage(
        {
          type: 'SET_SIDE_PANEL_PAIRING',
          tabId: resolvedTabId,
          a2aEnabled: !!enabled,
        },
        (response) => {
          void chrome.runtime.lastError;
          if (response?.pair) {
            this.state.sidePanelPair = response.pair;
            this.updateSidePanelCard();
          }
        }
      );
    });
  }

  updateSidePanelCard() {
    const ids = document.getElementById('sidepanel-ids');
    const subtitle = document.getElementById('sidepanel-target-subtitle');
    const toggle = document.getElementById('sidepanel-a2a-toggle');
    const pair = this.state.sidePanelPair;
    const pageAgent = this.state.pageAgent;
    const sidePanelAgent = this.state.sidePanelAgent;
    if (toggle && pair) toggle.checked = pair.a2aEnabled !== false;
    if (subtitle) {
      subtitle.textContent = pair?.a2aEnabled
        ? 'A2A pairing on — unaddressed messages route over WS by ID#'
        : 'Optional overlay with the same ID# role as page chat';
    }
    if (!ids) return;
    if (!sidePanelAgent && !pageAgent) {
      ids.innerHTML =
        '<div class="empty-state small"><p>Open the side panel to assign a federated ID#</p></div>';
      return;
    }
    const pageLine = pageAgent
      ? `${pageAgent.operationalHandle || pageAgent.id} ${pageAgent.idNumber || ''}`
      : 'page chat not registered yet';
    const sideLine = sidePanelAgent
      ? `${sidePanelAgent.operationalHandle || sidePanelAgent.id} ${sidePanelAgent.idNumber || ''}`
      : 'side panel not open';
    ids.innerHTML = `<div>Page: <code>${pageLine}</code></div><div>Side: <code>${sideLine}</code></div>`;
  }

  async checkContentScript(tabId) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: 'GET_PANEL_STATUS' });
      return !!response;
    } catch (e) {
      return false;
    }
  }

  async checkNativeHost() {
    try {
      const response = await this.sendNativeMessage({ action: 'ping' });
      this.state.nativeHostAvailable = response.action === 'pong';
      if (response.projectRoot) {
        this.state.projectRoot = response.projectRoot;
      }
    } catch (e) {
      this.state.nativeHostAvailable = false;
    }
    // Defer UI update to avoid blocking
    setTimeout(() => this.updateNativeHostIndicator(), 0);
  }

  async sendNativeMessage(message) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Native host timeout')), 400);
      try {
        chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, message, (response) => {
          clearTimeout(timer);
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(response);
          }
        });
      } catch (e) {
        clearTimeout(timer);
        reject(e);
      }
    });
  }

  async refreshServiceStatus() {
    await this.checkNativeHost();
    if (this.state.nativeHostAvailable) {
      try {
        const response = await this.sendNativeMessage({ action: 'status' });
        if (response.services) {
          this.state.services = response.services;
        }
      } catch (e) {
        console.error('Failed to get native service status:', e);
      }
    }

    await this.refreshAIVideoStats();
    await this.refreshAIVideoQueueAndPreferences();
    await this.refreshAIVideoPlaylists();
    await this.refreshAIVideoHistory();
    await this.refreshAIVideoAccountSettings();
    this.updateServiceUI();
  }

  async refreshAutonomyStatus() {
    // Preferred path: background exposes full autonomy status
    try {
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'GET_AUTONOMY_STATUS' }, (r) => resolve(r || null));
      });
      if (response?.success) {
        this.state.autonomy.monitorRunning = !!response.monitor?.running;
        this.state.autonomy.masterClockRunning = !!response.masterClock?.running;
        this.state.autonomy.autoWakePing = !!response.settings?.autoWakePing;
        this.state.autonomy.source = 'background';
        // Update UI asynchronously
        setTimeout(() => this.updateAutonomyStatusUI(), 0);
        return;
      }
    } catch (e) {
      // Fallback below
    }

    // Fallback: native host status only
    if (this.state.nativeHostAvailable) {
      try {
        const response = await this.sendNativeMessage({ action: 'status' });
        const monitor = response?.services?.monitor;
        const masterClock = response?.services?.masterClock;
        this.state.autonomy.monitorRunning = !!monitor?.running;
        this.state.autonomy.masterClockRunning = !!masterClock?.running;
        this.state.autonomy.autoWakePing = !!this.state.settings.autoWakePing;
        this.state.autonomy.source = 'native-host-fallback';
        setTimeout(() => this.updateAutonomyStatusUI(), 0);
      } catch (e) {
        // Keep existing values, update UI with default
        setTimeout(() => this.updateAutonomyStatusUI(), 0);
      }
    } else {
      setTimeout(() => this.updateAutonomyStatusUI(), 0);
    }
  }

  async refreshLastWakePingTime() {
    try {
      const activityUrl = relayActivityUrl(
        this.state.settings?.relayUrl || DEFAULT_NODES.relay,
        100
      );
      const response = await fetch(activityUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(1200),
      });
      const data = await response.json();
      const activities = Array.isArray(data?.events)
        ? data.events
        : Array.isArray(data)
          ? data
          : [];
      const lastWake = activities.find(
        (ev) =>
          ev?.eventType === 'wake_ping_sent' ||
          ev?.metadata?.eventType === 'wake_ping_sent' ||
          ev?.metadata?.eventType === 'wake_ping'
      );
      this.state.autonomy.lastWakePingAt = lastWake?.timestamp || lastWake?.ts || null;
    } catch (e) {
      console.warn('Wake ping activity fetch failed:', e?.message || e);
    }
  }

  updateAutonomyStatusUI() {
    const overall = document.getElementById('autonomy-overall-indicator');
    const monitor = document.getElementById('autonomy-monitor-status');
    const masterClock = document.getElementById('autonomy-master-clock-status');
    const wakePing = document.getElementById('autonomy-wake-ping-status');
    const lastWake = document.getElementById('autonomy-last-wake-ping');

    if (monitor) monitor.textContent = this.state.autonomy.monitorRunning ? 'Running' : 'Stopped';
    if (masterClock)
      masterClock.textContent = this.state.autonomy.masterClockRunning ? 'Running' : 'Stopped';
    if (wakePing) wakePing.textContent = this.state.autonomy.autoWakePing ? 'Enabled' : 'Disabled';
    if (lastWake) {
      lastWake.textContent = this.state.autonomy.lastWakePingAt
        ? this.formatTime(this.state.autonomy.lastWakePingAt)
        : 'N/A';
    }

    if (overall) {
      const healthy = this.state.autonomy.monitorRunning && this.state.autonomy.masterClockRunning;
      overall.textContent = healthy ? '🟢 Healthy' : '🟡 Partial';
      overall.style.color = healthy ? '#00ff88' : '#ffb800';
    }
  }

  async controlService(action, service) {
    // Handle AI Studio specific actions
    if (service === 'ai-studio') {
      if (action === 'auth') {
        this.handleAIStudioAuth();
        return;
      } else if (action === 'signout') {
        this.handleAIStudioSignOut();
        return;
      } else if (action === 'process') {
        this.handleAIStudioProcess();
        return;
      } else if (action === 'history') {
        this.handleAIStudioHistory();
        return;
      } else if (action === 'export') {
        this.handleAIStudioExport('urls');
        return;
      }
    }

    if (!this.state.nativeHostAvailable) {
      this.showToast('Native host not available. Run the install script.');
      return;
    }

    this.showToast(`${action === 'start' ? 'Starting' : 'Stopping'} ${service}...`);

    try {
      const response = await this.sendNativeMessage({ action, service });

      if (response.result?.success || response.results) {
        this.showToast(response.result?.message || `${service} ${action} completed`);

        // Refresh status after action
        setTimeout(() => this.refreshServiceStatus(), 2000);
      } else {
        this.showToast(`Failed: ${response.result?.error || response.message || 'Unknown error'}`);
      }
    } catch (e) {
      this.showToast(`Error: ${e.message}`);
    }
  }

  async handleAIStudioAuth() {
    const authBtn = document.querySelector('[data-action="auth"][data-service="ai-studio"]');
    if (authBtn) authBtn.disabled = true;
    this.showToast('Signing in with your Google account...');
    try {
      chrome.runtime.sendMessage({ type: 'YOUTUBE_AUTHENTICATE' }, async (response) => {
        if (authBtn) authBtn.disabled = false;
        if (response?.success) {
          this.showToast('YouTube access granted.');
          this.updateAIStudioStatus('connected');
          await this.refreshAIVideoStats();
          await this.refreshAIVideoPlaylists();
          this.refreshServiceStatus();
        } else {
          const rawError = String(response?.error || 'Authentication failed');
          if (rawError.includes('redirect_uri_mismatch')) {
            const oauth = response?.oauth || {};
            const redirect = oauth.redirectUri || 'Unknown redirect URI';
            const clientId = oauth.clientId || 'Unknown client_id';
            console.error('[AIVI OAuth] redirect_uri_mismatch', {
              redirectUri: redirect,
              clientId,
              extensionId: oauth.extensionId,
            });
            this.showToast('OAuth redirect mismatch. Check console for exact redirect URI.');
          } else {
            this.showToast(rawError);
          }
        }
      });
    } catch (e) {
      if (authBtn) authBtn.disabled = false;
      this.showToast(`Auth error: ${e.message}`);
    }
  }

  async handleAIStudioSignOut() {
    this.showToast('Signing out YouTube account...');
    chrome.runtime.sendMessage({ type: 'YOUTUBE_SIGN_OUT' }, (response) => {
      if (response?.success) {
        this.showToast('Signed out. Re-authenticate to choose another account.');
        this.state.aiVideo.account = 'None';
        this.state.aiVideo.youtubeChannels = [];
        this.state.aiVideo.selectedYouTubeChannelId = '';
        this.state.aiVideo.requiresYouTubeChannelSelection = false;
        this.updateAIVideoChannelSelector();
        this.refreshServiceStatus();
      } else {
        this.showToast(response?.error || 'Sign out failed');
      }
    });
  }

  async handleAIStudioProcess() {
    this.showToast('Opening AI Studio panel...');
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]?.id) {
        chrome.tabs.sendMessage(
          tabs[0].id,
          {
            type: 'SHOW_PANEL',
            activeTab: 'services',
          },
          (response) => {
            if (response?.success) {
              this.showToast('Panel opened! Check the Services tab.');
              window.close();
            }
          }
        );
      }
    } catch (e) {
      this.showToast(`Error: ${e.message}`);
    }
  }

  async handleAIStudioHistory() {
    this.showToast('Generating watch history prompt...');
    try {
      chrome.runtime.sendMessage({ type: 'AI_VIDEO_GENERATE_HISTORY_PROMPT' }, (response) => {
        if (response?.prompt) {
          // Show prompt in a way user can copy it
          const textArea = document.createElement('textarea');
          textArea.value = response.prompt;
          document.body.appendChild(textArea);
          textArea.select();
          document.execCommand('copy');
          document.body.removeChild(textArea);
          this.showToast('Prompt copied to clipboard');
        } else {
          this.showToast('Failed to generate prompt');
        }
      });
    } catch (e) {
      this.showToast(`Error: ${e.message}`);
    }
  }

  async handleAIStudioExport(format = 'urls') {
    this.showToast('Preparing export...');
    try {
      chrome.runtime.sendMessage({ type: 'AI_VIDEO_EXPORT', format }, (response) => {
        if (response?.content) {
          const blob = new Blob([response.content], {
            type: format === 'json' ? 'application/json' : 'text/plain',
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download =
            format === 'json'
              ? `ai-video-export-${Date.now()}.json`
              : format === 'reports-md'
                ? `ai-video-reports-${Date.now()}.md`
                : `notebooklm-urls-${Date.now()}.txt`;
          a.click();
          URL.revokeObjectURL(url);
          this.showToast('Export complete!');
        } else {
          this.showToast('Export failed');
        }
      });
    } catch (e) {
      this.showToast(`Error: ${e.message}`);
    }
  }

  async openAIVideoPage(page) {
    chrome.runtime.sendMessage({ type: 'AI_VIDEO_OPEN_PAGE', page }, (response) => {
      if (!response?.success) {
        this.showToast('Failed to open page');
      }
    });
  }

  async saveAIVideoQueue() {
    const queueInput = document.getElementById('ai-video-queue-input');
    const text = queueInput?.value || '';
    chrome.runtime.sendMessage({ type: 'AI_VIDEO_SET_QUEUE', text }, (response) => {
      if (response?.success) {
        this.showToast(`Queue saved (${response.queueCount || 0})`);
        this.refreshServiceStatus();
      } else {
        this.showToast('Failed to save queue');
      }
    });
  }

  async clearAIVideoQueue() {
    chrome.runtime.sendMessage({ type: 'AI_VIDEO_CLEAR_QUEUE' }, (response) => {
      if (response?.success) {
        this.showToast('Queue cleared');
        const queueInput = document.getElementById('ai-video-queue-input');
        if (queueInput) queueInput.value = '';
        this.refreshServiceStatus();
      } else {
        this.showToast('Failed to clear queue');
      }
    });
  }

  async saveAIVideoPreferences() {
    const reverseOrder = !!document.getElementById('ai-video-reverse-order')?.checked;
    const segmentDuration = Number(
      document.getElementById('ai-video-segment-duration')?.value || 45
    );
    const processingLevel =
      document.getElementById('ai-video-processing-level')?.value || 'ai_studio';
    chrome.runtime.sendMessage(
      {
        type: 'AI_VIDEO_SET_PREFERENCES',
        reverseOrder,
        segmentDuration,
        processingLevel,
      },
      (response) => {
        if (response?.success) {
          this.showToast('Preferences saved');
          this.refreshServiceStatus();
        } else {
          this.showToast('Failed to save preferences');
        }
      }
    );
  }

  updateProcessingLevelDescription() {
    const level = String(
      document.getElementById('ai-video-processing-level')?.value || 'ai_studio'
    );
    const description = document.getElementById('ai-video-processing-description');
    if (!description) return;
    if (level === 'transcript') {
      description.textContent =
        'Extracts metadata and transcript only. Fastest mode, no external AI model calls.';
      return;
    }
    if (level === 'flash') {
      description.textContent =
        'Builds a quick local summary from transcript/metadata. Does not call external AI APIs.';
      return;
    }
    if (level === 'pro') {
      description.textContent =
        'Builds a more detailed local summary from transcript/metadata. Does not call external AI APIs.';
      return;
    }
    description.textContent =
      'Full video analysis using your Google AI Studio account. Best quality, uses segments for long videos.';
  }

  async refreshAIVideoPlaylists(options = {}) {
    const interactiveAuth = !!options.interactiveAuth;
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'AI_STUDIO_GET_PLAYLISTS' }, (response) => {
        const selectEl = document.getElementById('ai-video-playlist-select');
        const destinationSelectEl = document.getElementById('ai-video-destination-playlist-select');
        if (!selectEl) {
          resolve();
          return;
        }

        this.applyAIVideoChannelBundle(response);

        const playlists =
          response?.success && Array.isArray(response.playlists) ? response.playlists : [];
        const currentValue = selectEl.value;
        const destinationValue = destinationSelectEl?.value || '';
        selectEl.innerHTML = '<option value="">Select playlist...</option>';
        if (destinationSelectEl) {
          destinationSelectEl.innerHTML = '<option value="">Select destination...</option>';
        }

        playlists.forEach((playlist) => {
          const option = document.createElement('option');
          option.value = playlist.id;
          option.textContent = `${playlist.title} (${playlist.videoCount || 0})`;
          selectEl.appendChild(option);
          if (destinationSelectEl) {
            const destinationOption = document.createElement('option');
            destinationOption.value = playlist.id;
            destinationOption.textContent = `${playlist.title} (${playlist.videoCount || 0})`;
            destinationSelectEl.appendChild(destinationOption);
          }
        });
        if (currentValue) selectEl.value = currentValue;
        if (destinationSelectEl && destinationValue) destinationSelectEl.value = destinationValue;

        if (!response?.success && response?.error) {
          const authError =
            String(response.error).includes('Not authenticated') ||
            String(response.error).includes('Quota Protection');
          if (authError) {
            if (interactiveAuth) {
              this.handleAIStudioAuth();
            } else {
              this.showToast('Not authenticated. Click refresh to sign in.');
            }
          } else {
            this.showToast(response.error);
          }
        }
        resolve();
      });
    });
  }

  applyAIVideoChannelBundle(response = {}) {
    const channelsRaw = Array.isArray(response?.channels) ? response.channels : [];
    const channels = channelsRaw
      .map((channel) => {
        const id = String(channel?.id || '').trim();
        if (!id) return null;
        const title = String(channel?.title || channel?.name || id).trim();
        return {
          id,
          title,
          name: String(channel?.name || title).trim(),
          description: String(channel?.description || '').trim(),
          thumbnail: String(channel?.thumbnail || '').trim(),
        };
      })
      .filter(Boolean);

    this.state.aiVideo.youtubeChannels = channels;

    const selectedFromResponse = String(response?.selectedChannelId || '').trim();
    const selectedExists = channels.some((channel) => channel.id === selectedFromResponse);
    if (selectedFromResponse && selectedExists) {
      this.state.aiVideo.selectedYouTubeChannelId = selectedFromResponse;
    } else if (!selectedFromResponse) {
      this.state.aiVideo.selectedYouTubeChannelId = '';
    } else {
      this.state.aiVideo.selectedYouTubeChannelId = '';
    }

    this.state.aiVideo.requiresYouTubeChannelSelection =
      !!response?.requiresChannelSelection &&
      channels.length > 1 &&
      !this.state.aiVideo.selectedYouTubeChannelId;

    this.updateAIVideoChannelSelector();
  }

  updateAIVideoChannelSelector() {
    const selectEl = document.getElementById('ai-video-channel-select');
    const hintEl = document.getElementById('ai-video-channel-hint');
    if (!selectEl) return;

    const channels = Array.isArray(this.state.aiVideo.youtubeChannels)
      ? this.state.aiVideo.youtubeChannels
      : [];
    const selectedChannelId = String(this.state.aiVideo.selectedYouTubeChannelId || '').trim();

    selectEl.innerHTML = '<option value="">Current authorized channel</option>';
    channels.forEach((channel) => {
      const option = document.createElement('option');
      option.value = channel.id;
      option.textContent = channel.title;
      selectEl.appendChild(option);
    });

    if (selectedChannelId && channels.some((channel) => channel.id === selectedChannelId)) {
      selectEl.value = selectedChannelId;
    } else {
      selectEl.value = '';
    }

    if (!hintEl) return;
    if (channels.length === 0) {
      hintEl.textContent = 'No channels returned yet. Authenticate, then refresh.';
      return;
    }
    if (this.state.aiVideo.requiresYouTubeChannelSelection) {
      hintEl.textContent = 'Select the YouTube brand channel whose playlists you want to load.';
      return;
    }
    if (channels.length === 1 && !selectEl.value) {
      hintEl.textContent =
        'Only one YouTube channel is currently authorized. Use Sign Out + Auth to choose a different brand.';
      return;
    }
    if (selectEl.value) {
      const selected = channels.find((channel) => channel.id === selectEl.value);
      hintEl.textContent = `Using channel: ${selected?.title || selectEl.value}`;
      return;
    }
    hintEl.textContent = 'Using currently authorized YouTube channel context.';
  }

  async setAIVideoSourceChannel(channelId = '') {
    const nextChannelId = String(channelId || '').trim();
    const selectEl = document.getElementById('ai-video-channel-select');
    if (selectEl) selectEl.disabled = true;

    chrome.runtime.sendMessage(
      { type: 'AI_STUDIO_SET_CHANNEL', channelId: nextChannelId },
      async (response) => {
        if (selectEl) selectEl.disabled = false;

        if (!response?.success) {
          this.showToast(response?.error || 'Failed to switch YouTube channel');
          this.updateAIVideoChannelSelector();
          return;
        }

        this.applyAIVideoChannelBundle(response);
        await this.refreshAIVideoPlaylists();
        this.showToast(nextChannelId ? 'YouTube channel updated' : 'Using default channel context');
      }
    );
  }

  async loadSelectedPlaylistIntoQueue() {
    const playlistId = document.getElementById('ai-video-playlist-select')?.value || '';
    if (!playlistId) {
      this.showToast('Select a playlist first');
      return;
    }
    chrome.runtime.sendMessage(
      { type: 'AI_STUDIO_GET_PLAYLIST_VIDEOS', playlistId },
      (response) => {
        if (!response?.success || !Array.isArray(response.videos)) {
          const error = String(response?.error || 'Failed to load playlist videos');
          if (error.includes('Not authenticated') || error.includes('Quota Protection')) {
            this.handleAIStudioAuth();
          } else {
            this.showToast(error);
          }
          return;
        }
        const baseVideos = response.videos.map((v) => ({
          id: String(v.id || ''),
          title: String(v.title || 'Untitled'),
          channelTitle: String(v.channelTitle || ''),
          thumbnail: String(v.thumbnail || ''),
          url: String(v.url || ''),
          durationSeconds: 0,
          viewCount: 0,
        }));
        this.state.aiVideo.playlistVideos = baseVideos;
        this.state.aiVideo.selectedPlaylistVideoIds.clear();

        const ids = baseVideos.map((v) => v.id).filter(Boolean);
        if (ids.length === 0) {
          this.applyAIVideoPlaylistFilters();
          this.renderAIVideoPlaylistBrowser();
          this.showToast('No videos found in playlist');
          return;
        }

        chrome.runtime.sendMessage(
          { type: 'YOUTUBE_GET_VIDEO_DETAILS', videoIds: ids },
          (detailsResp) => {
            if (detailsResp?.success && Array.isArray(detailsResp.data)) {
              const byId = new Map(detailsResp.data.map((d) => [String(d.id || ''), d]));
              this.state.aiVideo.playlistVideos = baseVideos.map((video) => {
                const detail = byId.get(video.id);
                return {
                  ...video,
                  durationSeconds: this.parseIsoDurationToSeconds(
                    String(detail?.durationISO || '')
                  ),
                  viewCount: Number(detail?.viewCount || 0),
                };
              });
            }
            this.applyAIVideoPlaylistFilters();
            this.renderAIVideoPlaylistBrowser();
            this.showToast(
              `Loaded ${this.state.aiVideo.playlistVideos.length} videos for selection`
            );
          }
        );
      }
    );
  }

  parseIsoDurationToSeconds(isoDuration) {
    const match = String(isoDuration || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!match) return 0;
    const hours = Number(match[1] || 0);
    const minutes = Number(match[2] || 0);
    const seconds = Number(match[3] || 0);
    return hours * 3600 + minutes * 60 + seconds;
  }

  formatSeconds(seconds) {
    const total = Number(seconds || 0);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  applyAIVideoPlaylistFilters() {
    const term = String(document.getElementById('ai-video-search-filter')?.value || '')
      .trim()
      .toLowerCase();
    const onlyLong = !!document.getElementById('ai-video-filter-short')?.checked;
    const hideDuplicates = !!document.getElementById('ai-video-filter-duplicates')?.checked;
    const hideWatched = !!document.getElementById('ai-video-filter-watched')?.checked;

    let filtered = [...(this.state.aiVideo.playlistVideos || [])];
    if (term) {
      filtered = filtered.filter(
        (video) =>
          String(video.title || '')
            .toLowerCase()
            .includes(term) ||
          String(video.channelTitle || '')
            .toLowerCase()
            .includes(term)
      );
    }
    if (onlyLong) {
      filtered = filtered.filter((video) => Number(video.durationSeconds || 0) >= 600);
    }
    if (hideDuplicates) {
      const seen = new Set();
      filtered = filtered.filter((video) => {
        const id = String(video.id || '');
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    }
    if (hideWatched) {
      filtered = filtered.filter((video) => !video.watched);
    }
    this.state.aiVideo.filteredPlaylistVideos = filtered;
  }

  renderAIVideoPlaylistBrowser() {
    const listEl = document.getElementById('ai-video-browser-list');
    const emptyEl = document.getElementById('ai-video-browser-empty');
    const countEl =
      document.getElementById('videoCount') || document.getElementById('ai-video-browser-count');
    const selectedEl =
      document.getElementById('selectedCount') ||
      document.getElementById('ai-video-browser-selected');
    const addBtn = document.getElementById('ai-video-add-selected');
    const processBtn = document.getElementById('ai-video-process-selected');
    if (!listEl) return;

    const filtered = this.state.aiVideo.filteredPlaylistVideos || [];
    const selectedIds = this.state.aiVideo.selectedPlaylistVideoIds || new Set();
    if (countEl) countEl.textContent = String(filtered.length);
    if (selectedEl) selectedEl.textContent = String(selectedIds.size);
    if (addBtn) addBtn.disabled = selectedIds.size === 0;
    if (processBtn) {
      processBtn.disabled = selectedIds.size === 0;
      const selectedCountEl = document.getElementById('selectedCount');
      if (selectedCountEl) {
        selectedCountEl.textContent = String(selectedIds.size);
      } else {
        processBtn.textContent = `Process Selected Videos (${selectedIds.size})`;
      }
    }

    if (filtered.length === 0) {
      if (emptyEl) {
        emptyEl.style.display = 'block';
        emptyEl.textContent = this.state.aiVideo.playlistVideos.length
          ? 'No videos match current filters.'
          : 'Load a playlist to preview videos.';
      }
      listEl.querySelectorAll('.ai-video-browser-item').forEach((n) => n.remove());
      return;
    }
    if (emptyEl) emptyEl.style.display = 'none';

    listEl.innerHTML = filtered
      .map((video) => {
        const id = String(video.id || '');
        const checked = selectedIds.has(id) ? 'checked' : '';
        const thumb = this.escapeHtml(
          String(video.thumbnail || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`)
        );
        const title = this.escapeHtml(String(video.title || 'Untitled'));
        const channel = this.escapeHtml(String(video.channelTitle || 'Unknown'));
        const duration = this.formatSeconds(Number(video.durationSeconds || 0));
        return `
        <label class="ai-video-browser-item" data-video-id="${id}"
          style="display:flex; gap:8px; align-items:flex-start; padding:6px; border-bottom:1px solid rgba(255,255,255,0.08); cursor:pointer;">
          <input type="checkbox" data-video-id="${id}" ${checked} style="margin-top:2px;" />
          <img src="${thumb}" alt="${title}" style="width:72px; height:40px; object-fit:cover; border-radius:4px; background:#000;" />
          <div style="min-width:0; flex:1;">
            <div style="font-size:11px; font-weight:600; line-height:1.3;">${title}</div>
            <div style="font-size:10px; opacity:0.74; margin-top:2px;">${channel} • ${duration}</div>
          </div>
        </label>`;
      })
      .join('');

    listEl.querySelectorAll('input[type="checkbox"][data-video-id]').forEach((checkbox) => {
      checkbox.addEventListener('change', (e) => {
        const videoId = String(e.target?.dataset?.videoId || '');
        if (!videoId) return;
        if (e.target.checked) selectedIds.add(videoId);
        else selectedIds.delete(videoId);
        if (selectedEl) selectedEl.textContent = String(selectedIds.size);
        if (addBtn) addBtn.disabled = selectedIds.size === 0;
        if (processBtn) {
          processBtn.disabled = selectedIds.size === 0;
          const selectedCountEl = document.getElementById('selectedCount');
          if (selectedCountEl) {
            selectedCountEl.textContent = String(selectedIds.size);
          } else {
            processBtn.textContent = `Process Selected Videos (${selectedIds.size})`;
          }
        }
      });
    });
  }

  processSelectedPlaylistVideos() {
    this.addSelectedPlaylistVideosToQueue({ autoStart: true });
  }

  addSelectedPlaylistVideosToQueue(options = {}) {
    const autoStart = !!options.autoStart;
    const selectedIds = this.state.aiVideo.selectedPlaylistVideoIds || new Set();
    if (!selectedIds.size) {
      this.showToast('Select videos first');
      return;
    }
    const selectedUrls = (this.state.aiVideo.playlistVideos || [])
      .filter((v) => selectedIds.has(String(v.id || '')))
      .map((v) => String(v.url || '').trim())
      .filter(Boolean);
    if (!selectedUrls.length) {
      this.showToast('No valid video URLs selected');
      return;
    }
    chrome.runtime.sendMessage({ type: 'AI_VIDEO_SET_QUEUE', urls: selectedUrls }, (response) => {
      if (response?.success) {
        this.showToast(`Added ${selectedUrls.length} videos to queue`);
        this.refreshServiceStatus();
        if (autoStart) {
          this.controlAIVideoProcessing('start');
        }
      } else {
        this.showToast(response?.error || 'Failed to save selected videos');
      }
    });
  }

  sendChannelMessage(content, origin = 'aivi-services') {
    const channelId = this.state.selectedChannel;
    if (!channelId) {
      this.showToast('Select a channel first in Central tab');
      return false;
    }
    chrome.runtime.sendMessage(
      {
        type: 'BROADCAST_MESSAGE',
        channel: channelId,
        content,
        senderId: this.state.agentId || undefined,
        metadata: {
          senderId: this.state.agentId || undefined,
          origin,
        },
      },
      (response) => {
        if (response?.success) {
          this.showToast('Sent to channel');
        } else {
          this.showToast(response?.error || 'Failed to send to channel');
        }
      }
    );
    return true;
  }

  sendSelectedUrlsToChannel() {
    const selectedIds = this.state.aiVideo.selectedPlaylistVideoIds || new Set();
    let urls = [];
    if (selectedIds.size > 0) {
      urls = (this.state.aiVideo.playlistVideos || [])
        .filter((v) => selectedIds.has(String(v.id || '')))
        .map((v) => String(v.url || '').trim())
        .filter(Boolean);
    }
    if (urls.length === 0) {
      urls = (this.state.aiVideo.queue || []).map((u) => String(u || '').trim()).filter(Boolean);
    }
    if (urls.length === 0) {
      this.showToast('No selected or queued URLs to send');
      return;
    }
    const content = `TNF AIVI: YouTube URLs\n\n${urls.join('\n')}`;
    this.sendChannelMessage(content, 'aivi-services-urls');
  }

  sendRecentAnalysesToChannel() {
    chrome.runtime.sendMessage({ type: 'AI_VIDEO_GET_HISTORY' }, (response) => {
      const reports = response?.success && Array.isArray(response.reports) ? response.reports : [];
      if (!reports.length) {
        this.showToast('No analyses in history yet');
        return;
      }
      const top = reports.slice(0, 5);
      const sections = top.map((r, i) => {
        const title = String(r?.title || 'Untitled');
        const url = String(r?.url || '');
        const level = String(r?.processingLevel || 'ai_studio');
        const summary = String(r?.summary || r?.content || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 800);
        return `${i + 1}. ${title}\nLevel: ${level}\nURL: ${url}\nSummary: ${summary || 'No summary available.'}`;
      });
      const content = `TNF AIVI: Recent Analyses (latest ${top.length})\n\n${sections.join('\n\n')}`;
      this.sendChannelMessage(content, 'aivi-services-analysis');
    });
  }

  async createAIVideoPlaylist() {
    const input = document.getElementById('ai-video-new-playlist-title');
    const title = String(input?.value || '').trim();
    if (!title) {
      this.showToast('Enter a playlist title first');
      return;
    }

    chrome.runtime.sendMessage(
      {
        type: 'YOUTUBE_CREATE_PLAYLIST',
        title,
        description: 'Created by Fuse Connect AIVI',
      },
      (response) => {
        if (response?.success) {
          input.value = '';
          this.showToast('Playlist created');
          this.refreshAIVideoPlaylists();
        } else {
          const error = String(response?.error || 'Failed to create playlist');
          if (error.includes('Not authenticated') || error.includes('Quota Protection')) {
            this.handleAIStudioAuth();
          } else {
            this.showToast(error);
          }
        }
      }
    );
  }

  async controlAIVideoProcessing(action) {
    chrome.runtime.sendMessage({ type: 'AI_VIDEO_PROCESS_CONTROL', action }, (response) => {
      if (response?.success) {
        this.showToast(`Processing ${action}`);
        this.refreshServiceStatus();
      } else {
        this.showToast(response?.error || `Failed to ${action}`);
      }
    });
  }

  updateSingleVideoPreview() {
    const input = document.getElementById('ai-video-single-url');
    const preview = document.getElementById('ai-video-single-preview');
    if (!input || !preview) return;
    const url = String(input.value || '').trim();
    const match = url.match(/(?:v=|youtu\.be\/)([\w-]{11})/i);
    if (!url) {
      preview.textContent = 'No preview yet';
      return;
    }
    if (!match) {
      preview.textContent = 'Invalid YouTube URL format';
      return;
    }
    preview.textContent = `Video ID detected: ${match[1]}`;
  }

  addSingleVideoToQueue() {
    const input = document.getElementById('ai-video-single-url');
    if (!input) return;
    const url = String(input.value || '').trim();
    if (!url) return;
    const existing = Array.isArray(this.state.aiVideo.queue) ? [...this.state.aiVideo.queue] : [];
    if (!existing.includes(url)) existing.unshift(url);
    chrome.runtime.sendMessage({ type: 'AI_VIDEO_SET_QUEUE', urls: existing }, (response) => {
      if (response?.success) {
        input.value = '';
        this.updateSingleVideoPreview();
        this.showToast('Added single video');
        this.refreshServiceStatus();
      } else {
        this.showToast(response?.error || 'Failed to add single video');
      }
    });
  }

  dedupeQueueText() {
    const queueInput = document.getElementById('ai-video-queue-input');
    if (!queueInput) return;
    const lines = String(queueInput.value || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    queueInput.value = Array.from(new Set(lines)).join('\n');
    this.showToast('Queue deduped');
  }

  cleanQueueText() {
    const queueInput = document.getElementById('ai-video-queue-input');
    if (!queueInput) return;
    const lines = String(queueInput.value || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const cleaned = lines.filter((line) =>
      /^https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=[\w-]{11}[\w=&-]*|youtu\.be\/[\w-]{11}[\w?=&-]*)/i.test(
        line
      )
    );
    queueInput.value = cleaned.join('\n');
    this.showToast('Removed invalid URLs');
  }

  async refreshAIVideoHistory() {
    chrome.runtime.sendMessage({ type: 'AI_VIDEO_GET_HISTORY' }, (response) => {
      const listEl = document.getElementById('ai-video-history-list');
      if (!listEl) return;
      if (!response?.success || !Array.isArray(response.reports) || response.reports.length === 0) {
        listEl.textContent = 'No processed videos yet';
        return;
      }
      listEl.innerHTML = response.reports
        .slice(0, 30)
        .map((report) => {
          const title = this.escapeHtml(String(report.title || 'Untitled'));
          const url = this.escapeHtml(String(report.url || ''));
          const level = this.escapeHtml(String(report.processingLevel || 'ai_studio'));
          const ts = Number(report.processedAt || Date.now());
          return `<div style="padding:6px 0; border-bottom:1px solid rgba(255,255,255,0.08);">
            <div style="font-weight:600;">${title}</div>
            <div style="opacity:0.7; font-size:10px;">${level} • ${new Date(ts).toLocaleString()}</div>
            <div style="opacity:0.78; font-size:10px; word-break:break-all;">${url}</div>
          </div>`;
        })
        .join('');
    });
  }

  async clearAIVideoHistory() {
    chrome.runtime.sendMessage({ type: 'AI_VIDEO_CLEAR_HISTORY' }, (response) => {
      if (response?.success) {
        this.showToast('History cleared');
        this.refreshAIVideoHistory();
      } else {
        this.showToast('Failed to clear history');
      }
    });
  }

  updateAIStudioStatus(status) {
    const statusEl = document.getElementById('service-ai-studio-status');
    if (statusEl) {
      const dot = statusEl.querySelector('.status-dot');
      if (dot) {
        dot.className = `status-dot ${status === 'connected' ? 'connected' : 'disconnected'}`;
      }
    }
  }

  updateNativeHostIndicator() {
    const indicator = document.getElementById('native-host-indicator');
    const badge = document.getElementById('native-host-status-badge');

    if (indicator) {
      if (this.state.nativeHostAvailable) {
        indicator.textContent = '🟢 Connected';
        indicator.style.color = '#00ff88';
      } else {
        indicator.textContent = '🔴 Not Installed';
        indicator.style.color = '#ff3366';
      }
    }

    if (badge) {
      if (this.state.nativeHostAvailable) {
        badge.textContent = 'Native Host: Connected';
        badge.className = 'status-badge success';
      } else {
        badge.textContent = 'Native Host Required';
        badge.className = 'status-badge warning';
      }
    }
  }

  async refreshPortMonitor() {
    if (!this.state.nativeHostAvailable) {
      this.showToast('Native host required for port monitoring');
      return;
    }

    const portListEl = document.getElementById('port-list');
    if (portListEl) portListEl.innerHTML = '<div class="loading-spinner">Scanning system...</div>';

    chrome.runtime.sendMessage({ type: 'NATIVE_COMMAND', command: 'list_ports' }, (response) => {
      if (response?.success && Array.isArray(response.ports)) {
        this.updatePortListUI(response.ports);
      } else {
        this.showToast(response?.error || 'Failed to scan ports');
        if (portListEl) portListEl.innerHTML = '<div class="empty-state">Scan failed</div>';
      }
    });
  }

  updatePortListUI(ports) {
    const container = document.getElementById('port-list');
    if (!container) return;

    if (ports.length === 0) {
      container.innerHTML = '<div class="empty-state">No active ports found</div>';
      return;
    }

    container.innerHTML = ports
      .map(
        (p) => `
      <div class="port-item-card">
        <div class="port-number">:${p.port}</div>
        <div class="port-info">
          <div class="port-process">${p.name}</div>
          <div class="port-pid">PID: ${p.pid}</div>
        </div>
        <div class="port-actions">
          <button class="btn-tiny" onclick="window.open('http://localhost:${p.port}', '_blank')">🔗</button>
        </div>
      </div>
    `
      )
      .join('');
  }

  updateServiceUI() {
    const statusEl = document.getElementById('service-ai-studio-status');
    const statusDot = statusEl?.querySelector('.status-dot');
    if (statusDot) {
      const account = String(this.state.aiVideo.account || 'None').trim();
      const connected = account !== '' && account !== 'None';
      statusDot.className = `status-dot ${connected ? 'connected' : 'disconnected'}`;
    }
    const authState = document.getElementById('ai-video-auth-state');
    if (authState) {
      const account = String(this.state.aiVideo.account || 'None').trim();
      authState.textContent = account !== 'None' && account ? account : 'Not authenticated';
    }
    this.updateAIVideoChannelSelector();
    this.updateAIVideoChannelTarget();

    const pState = this.state.aiVideo.processingState || {};
    const processingStatusEl = document.getElementById('ai-video-processing-status');
    const processingProgressEl = document.getElementById('ai-video-processing-progress');
    if (processingStatusEl) {
      processingStatusEl.textContent = pState.isProcessing
        ? pState.isPaused
          ? 'Paused'
          : 'Running'
        : 'Idle';
    }
    if (processingProgressEl) {
      processingProgressEl.textContent = `${pState.currentIndex || 0}/${pState.totalCount || 0}`;
    }

    const startBtn = document.getElementById('ai-video-start');
    const pauseBtn = document.getElementById('ai-video-pause');
    const resumeBtn = document.getElementById('ai-video-resume');
    const stopBtn = document.getElementById('ai-video-stop');
    if (startBtn) startBtn.disabled = !!pState.isProcessing && !pState.isPaused;
    if (pauseBtn) pauseBtn.disabled = !pState.isProcessing || !!pState.isPaused;
    if (resumeBtn) resumeBtn.disabled = !pState.isProcessing || !pState.isPaused;
    if (stopBtn) stopBtn.disabled = !pState.isProcessing;
  }

  updateAIVideoChannelTarget() {
    const targetEl = document.getElementById('ai-video-channel-target');
    if (!targetEl) return;
    const selected = String(this.state.selectedChannel || '').trim();
    if (!selected) {
      targetEl.textContent = 'Channel target: none selected (set in Central tab)';
      return;
    }
    targetEl.textContent = `Channel target: ${this.getChannelName(selected)}`;
  }

  async refreshAIVideoStats() {
    const stats = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'AI_VIDEO_GET_STATS' }, (response) => {
        resolve(response || null);
      });
    });
    if (!stats) return;

    this.state.aiVideo.account = stats.account || 'None';

    const processedEl = document.getElementById('ai-video-processed');
    const totalEl = document.getElementById('ai-video-total');
    const costEl = document.getElementById('ai-video-cost');
    const accountEl = document.getElementById('ai-video-account');

    if (processedEl) processedEl.textContent = String(stats.processed || 0);
    if (totalEl) totalEl.textContent = String(stats.total || 0);
    if (costEl) costEl.textContent = `$${Number(stats.cost || 0).toFixed(2)}`;
    if (accountEl) accountEl.textContent = String(stats.account || 'None');
  }

  async refreshAIVideoQueueAndPreferences() {
    const queueResponse = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'AI_VIDEO_GET_QUEUE' }, (response) => {
        resolve(response || null);
      });
    });

    if (!queueResponse?.success) return;

    const queueItems = Array.isArray(queueResponse.queue) ? queueResponse.queue : [];
    const queue = queueItems.map((item) => item?.url).filter(Boolean);
    this.state.aiVideo.queue = queue;
    this.state.aiVideo.queueCount = Number(queueResponse.queueCount || queue.length);
    this.state.aiVideo.reverseOrder = !!queueResponse.reverseOrder;
    this.state.aiVideo.segmentDuration = Number(queueResponse.segmentDuration || 45);
    this.state.aiVideo.processingState = queueResponse.processingState || {
      isProcessing: false,
      isPaused: false,
      currentIndex: 0,
      totalCount: 0,
    };

    const queueInput = document.getElementById('ai-video-queue-input');
    if (queueInput && !queueInput.matches(':focus')) {
      queueInput.value = queue.join('\n');
    }
    const reverseOrderInput = document.getElementById('ai-video-reverse-order');
    if (reverseOrderInput) reverseOrderInput.checked = this.state.aiVideo.reverseOrder;
    const segmentDurationInput = document.getElementById('ai-video-segment-duration');
    if (segmentDurationInput)
      segmentDurationInput.value = String(this.state.aiVideo.segmentDuration);

    chrome.storage.local.get(['processingLevel'], (result) => {
      this.state.aiVideo.processingLevel = result.processingLevel || 'ai_studio';
      const processingLevelInput = document.getElementById('ai-video-processing-level');
      if (processingLevelInput) {
        processingLevelInput.value = this.state.aiVideo.processingLevel;
        this.updateProcessingLevelDescription();
      }
    });
  }

  applyStateResponse(response) {
    if (!response) return;

    this.state.connectionStatus = response.connectionStatus || 'disconnected';
    this.state.agents = response.agents || [];
    this.state.channels = response.channels || [];
    this.state.joinedChannels = response.joinedChannels || [];
    this.state.agentId = response.agentId || null;

    const responseSelected = response.selectedChannel || null;
    const settingsSelected = this.state.settings.popupSelectedChannel || null;
    this.state.selectedChannel = responseSelected || settingsSelected || null;

    if (typeof response.autoMonitor === 'boolean')
      this.state.settings.autoMonitor = response.autoMonitor;
    if (typeof response.autoMasterClock === 'boolean')
      this.state.settings.autoMasterClock = response.autoMasterClock;
    if (typeof response.autoWakePing === 'boolean')
      this.state.settings.autoWakePing = response.autoWakePing;
    if (response.relayUrl) this.setRelayUrlState(response.relayUrl);
    this.state.sidePanelPair = response.sidePanelPair || null;
    this.state.pageAgent = response.pageAgent || null;
    this.state.sidePanelAgent = response.sidePanelAgent || null;
    this.updateSidePanelCard();
  }

  requestState(timeoutMs = 250) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        resolve(payload);
      };
      const timer = setTimeout(() => finish({ response: null, err: 'timeout' }), timeoutMs);
      try {
        chrome.runtime.sendMessage({ type: 'GET_STATE' }, (response) => {
          clearTimeout(timer);
          finish({
            response: response || null,
            err: chrome.runtime.lastError?.message || null,
          });
        });
      } catch (e) {
        clearTimeout(timer);
        finish({ response: null, err: String(e?.message || e) });
      }
    });
  }

  async loadState() {
    // MV3 cold-starts the service worker on the first message; the wake race
    // can take ~1s. Retry with backoff before giving up so a healthy SW is
    // not reported as dead just because it was asleep.
    const RETRY_DELAYS_MS = [0, 400, 900];
    for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
      if (RETRY_DELAYS_MS[attempt] > 0) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
      }
      const result = await this.requestState(800);
      if (result.response) {
        this.applyStateResponse(result.response);
        return;
      }
      const retryable = /Receiving end does not exist|timeout/i.test(String(result.err || ''));
      if (!retryable || attempt === RETRY_DELAYS_MS.length - 1) {
        console.error('[FuseConnect] GET_STATE unavailable:', result.err || 'no response');
        return;
      }
    }
  }

  async loadSettings() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['fuse_settings'], (result) => {
        const runtimeRelayUrl = String(this.state.settings.relayUrl || '').trim();
        if (result.fuse_settings) {
          this.state.settings = { ...this.state.settings, ...result.fuse_settings };
          if (runtimeRelayUrl && this.state.connectionStatus === 'connected') {
            this.state.settings.relayUrl = runtimeRelayUrl;
          }

          // Defer UI updates to next tick to avoid blocking
          setTimeout(() => {
            // Update relay URL field (don't clobber while the user is typing)
            const relayUrl = document.getElementById('relay-url');
            if (relayUrl && relayUrl !== document.activeElement) {
              relayUrl.value = this.state.settings.relayUrl;
            }

            // Update toggles
            const autoReconnect = document.getElementById('auto-reconnect');
            if (autoReconnect) autoReconnect.checked = this.state.settings.autoReconnect;

            const showPanel = document.getElementById('show-panel');
            if (showPanel) showPanel.checked = this.state.settings.showPanel;

            const debugMode = document.getElementById('debug-mode');
            if (debugMode) debugMode.checked = this.state.settings.debugMode;

            const autoMonitor = document.getElementById('auto-monitor');
            if (autoMonitor) autoMonitor.checked = !!this.state.settings.autoMonitor;

            const autoMasterClock = document.getElementById('auto-master-clock');
            if (autoMasterClock) autoMasterClock.checked = !!this.state.settings.autoMasterClock;

            const autoWakePing = document.getElementById('auto-wake-ping');
            if (autoWakePing) autoWakePing.checked = !!this.state.settings.autoWakePing;

            // AI Video settings
            const aiviSegmentDuration = document.getElementById('aivi-segment-duration-settings');
            if (aiviSegmentDuration)
              aiviSegmentDuration.value = String(this.state.settings.aiviSegmentDuration || 45);
            const aiviConcurrent = document.getElementById('aivi-concurrent-processes');
            if (aiviConcurrent)
              aiviConcurrent.value = String(this.state.settings.aiviConcurrentProcesses || 1);
            const aiviAutoOpen = document.getElementById('aivi-auto-open-notebook');
            if (aiviAutoOpen) aiviAutoOpen.checked = !!this.state.settings.aiviAutoOpenNotebook;
            const aiviAutoAudio = document.getElementById('aivi-auto-audio-overview');
            if (aiviAutoAudio) aiviAutoAudio.checked = !!this.state.settings.aiviAutoAudioOverview;

            // Update selected channel if needed
            if (!this.state.selectedChannel && this.state.settings.popupSelectedChannel) {
              this.state.selectedChannel = this.state.settings.popupSelectedChannel;
            }

            // Update managed sites list
            this.updateManagedSitesList();
            this.updateAutoSendPermissionsUI();
          }, 0);
        }
        void loadAutoSendPermissions().then((store) => {
          this.state.autoSendPermissions = store;
          this.updateAutoSendPermissionsUI();
        });
        resolve();
      });
    });
  }

  async saveSettings() {
    this.state.settings.aiviSegmentDuration = Math.max(
      1,
      Math.min(120, Number(document.getElementById('aivi-segment-duration-settings')?.value || 45))
    );
    this.state.settings.aiviConcurrentProcesses = 1;
    this.state.settings.aiviAutoOpenNotebook =
      !!document.getElementById('aivi-auto-open-notebook')?.checked;
    this.state.settings.aiviAutoAudioOverview = !!document.getElementById(
      'aivi-auto-audio-overview'
    )?.checked;

    await chrome.storage.local.set({ fuse_settings: this.state.settings });
    await chrome.storage.local.set({
      segmentDuration: this.state.settings.aiviSegmentDuration,
      concurrentProcesses: this.state.settings.aiviConcurrentProcesses,
      preferences: {
        segmentDuration: this.state.settings.aiviSegmentDuration,
        concurrentProcesses: this.state.settings.aiviConcurrentProcesses,
        autoOpenNotebook: this.state.settings.aiviAutoOpenNotebook,
        autoAudioOverview: this.state.settings.aiviAutoAudioOverview,
      },
    });
    chrome.runtime.sendMessage(
      {
        type: 'SET_AUTONOMY_SETTINGS',
        autoMonitor: !!this.state.settings.autoMonitor,
        autoMasterClock: !!this.state.settings.autoMasterClock,
        autoWakePing: !!this.state.settings.autoWakePing,
      },
      () => {
        // Best-effort; older background bundles may not support this message yet.
      }
    );
    chrome.runtime.sendMessage(
      {
        type: 'SETTINGS_CHANGE',
        settings: {
          relayUrl: this.state.settings.relayUrl,
        },
      },
      () => {
        // Best-effort relay URL synchronization.
      }
    );
    this.showToast('Settings saved!');
  }

  async refreshAIVideoAccountSettings() {
    const settings = await chrome.storage.local.get(['userProfile', 'firstAuthAt']);
    const profile = settings.userProfile || {};
    const email = String(profile.email || this.state.aiVideo.account || '').trim();
    const emailEl = document.getElementById('settingsEmail');
    if (emailEl) emailEl.textContent = email || '-';
    const tierEl = document.getElementById('settingsTier');
    if (tierEl) tierEl.textContent = 'FREE';
    const memberSinceRaw = Number(profile.createdAt || settings.firstAuthAt || 0);
    const memberSinceEl = document.getElementById('settingsMemberSince');
    if (memberSinceEl) {
      memberSinceEl.textContent =
        Number.isFinite(memberSinceRaw) && memberSinceRaw > 0
          ? new Date(memberSinceRaw).toLocaleDateString()
          : '-';
    }
  }

  setupMessageListener() {
    chrome.runtime.onMessage.addListener((message) => {
      switch (message.type) {
        case 'CONNECTION_STATUS':
          if (message.node?.type === 'relay' && message.node?.url) {
            this.setRelayUrlState(message.node.url, true);
          }
          this.state.connectionStatus = message.status;
          this.updateUI();
          break;

        case 'AGENTS_UPDATE':
          this.state.agents = Array.isArray(message.agents) ? message.agents : [];
          this.updateAgentsList();
          this.updateStats();
          break;

        case 'NEW_MESSAGE':
          this.state.messages.unshift(this.normalizeRelayMessage(message.message || message));
          if (this.state.messages.length > 120) {
            this.state.messages = this.state.messages.slice(0, 120);
          }
          this.updateMessageList();
          this.updateCentralControlPanel();
          break;

        case 'CHANNELS_UPDATE':
          this.state.channels = Array.isArray(message.channels) ? message.channels : [];
          this.reconcileSelectedChannel();
          this.updateCentralControlPanel();
          break;

        case 'JOINED_CHANNELS_UPDATE':
          this.state.joinedChannels = Array.isArray(message.joinedChannels)
            ? message.joinedChannels
            : [];
          this.updateCentralControlPanel();
          break;

        case 'CHANNEL_SELECTED':
          if (!this.state.selectedChannel && message.channelId) {
            this.state.selectedChannel = message.channelId;
            this.updateCentralControlPanel();
          }
          break;

        case 'AI_VIDEO_PROCESSING_UPDATE':
          this.state.aiVideo.processingState = message.state || this.state.aiVideo.processingState;
          this.updateServiceUI();
          this.refreshAIVideoStats();
          break;

        case 'SIDE_PANEL_PAIR_UPDATE':
          this.state.sidePanelPair = message.pair || this.state.sidePanelPair;
          this.state.pageAgent = message.pageAgent || this.state.pageAgent;
          this.state.sidePanelAgent = message.sidePanelAgent || this.state.sidePanelAgent;
          this.updateSidePanelCard();
          break;

        case 'BOOKMARKS_ANALYZE_PROGRESS':
          this.state.bookmarks.progress = message.data || null;
          this.updateBookmarkProgressUI();
          break;

        case 'BOOKMARKS_REALTIME_FILED':
          this.showToast(`Auto-filed into ${message.data?.path || 'a folder'}`);
          break;
      }
    });
  }

  connect() {
    chrome.runtime.sendMessage({
      type: 'CONNECT',
      url: this.state.settings.relayUrl || DEFAULT_NODES.relay,
    });
    this.state.connectionStatus = 'connecting';
    this.updateUI();
  }

  disconnect() {
    chrome.runtime.sendMessage({ type: 'DISCONNECT' });
    this.state.connectionStatus = 'disconnected';
    this.updateUI();
  }

  updateUI() {
    this.updateConnectionStatus();
    this.updateAgentsList();
    this.updateStats();
    this.updateServiceUI();
    this.updateNativeHostIndicator();
    this.updateAutonomyStatusUI();
    this.updateQuickStartHelper();
    this.updateCentralControlPanel();
    this.updateSidePanelCard();
  }

  updateQuickStartHelper() {
    const helper = document.getElementById('quick-start-helper');
    if (!helper) return;

    // Hide helper if connected
    if (this.state.connectionStatus === 'connected') {
      helper.style.display = 'none';
    }
  }

  updateConnectionStatus() {
    const { connectionStatus } = this.state;

    // Update indicator dot
    const dot = document.querySelector('.status-dot');
    if (dot) {
      dot.className = `status-dot ${connectionStatus}`;
    }

    // Update connection icon
    const icon = document.getElementById('connection-icon');
    if (icon) {
      icon.className = `connection-icon ${connectionStatus}`;
    }

    // Update status text
    const statusText = document.getElementById('connection-status-text');
    if (statusText) {
      const texts = {
        connected: 'Connected',
        connecting: 'Connecting...',
        disconnected: 'Disconnected',
        reconnecting: 'Reconnecting...',
        error: 'Connection Error',
      };
      statusText.textContent = texts[connectionStatus] || 'Unknown';
    }

    const connectionUrl = document.getElementById('connection-url');
    if (connectionUrl) {
      connectionUrl.textContent = String(this.state.settings?.relayUrl || DEFAULT_NODES.relay);
    }

    // Update button
    const btn = document.getElementById('connect-btn');
    if (btn) {
      if (connectionStatus === 'connected') {
        btn.innerHTML = '<span class="btn-icon">🔌</span> Disconnect';
        btn.classList.add('disconnect');
      } else if (connectionStatus === 'connecting' || connectionStatus === 'reconnecting') {
        btn.innerHTML = '<span class="btn-icon">⏳</span> Connecting...';
        btn.disabled = true;
      } else {
        btn.innerHTML = '<span class="btn-icon">🔌</span> Connect to Relay';
        btn.classList.remove('disconnect');
        btn.disabled = false;
      }
    }
  }

  updateAutoSendPermissionsUI() {
    const store = this.state.autoSendPermissions || createDefaultAutoSendStore();
    const globalToggle = document.getElementById('auto-send-global');
    if (globalToggle) {
      globalToggle.checked = !!store.globalAutoSend;
    }

    const list = document.getElementById('auto-send-domains-list');
    if (!list) return;

    const entries = Object.values(store.domains || {});
    if (entries.length === 0) {
      list.innerHTML = '<div class="empty-sites">No per-site auto-send rules yet</div>';
      return;
    }

    list.innerHTML = entries
      .map((entry) => {
        const safeDomain = this.escapeHtml(entry.domain);
        const badgeColor = entry.granted ? '#00ff88' : '#ffb800';
        const label = entry.granted ? 'Allowed' : 'Draft Only';
        return `
          <div class="site-item">
            <span class="site-url">${safeDomain} <strong style="color:${badgeColor}; font-size:10px;">(${label})</strong></span>
            <div style="display:flex; gap:6px; align-items:center;">
              <button class="btn-secondary" data-autosend-action="toggle" data-domain="${safeDomain}" style="padding:2px 6px; font-size:10px;">Flip</button>
              <button class="delete-site-btn" data-autosend-action="remove" data-domain="${safeDomain}" title="Remove">✕</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  async addAutoSendDomainRule(granted) {
    const input = document.getElementById('auto-send-domain-input');
    const raw = input?.value?.trim();
    if (!raw) return;

    this.state.autoSendPermissions = await setDomainAutoSendPermission(
      raw,
      granted,
      'popup-settings'
    );
    if (input) input.value = '';
    this.updateAutoSendPermissionsUI();
    this.showToast(granted ? `Auto-send allowed for ${raw}` : `${raw} set to Draft Only`);
  }

  updateManagedSitesList() {
    const list = document.getElementById('sites-list');
    const sites = this.state.settings.allowedSites || [];

    if (list) {
      if (sites.length === 0) {
        list.innerHTML = '<div class="empty-sites">No custom sites added</div>';
      } else {
        list.innerHTML = sites
          .map(
            (site) => `
          <div class="site-item">
            <span class="site-url">${site}</span>
            <button class="delete-site-btn" data-site="${site}" title="Remove">✕</button>
          </div>
        `
          )
          .join('');
      }
    }
  }

  addManagedSite() {
    const input = document.getElementById('new-site-input');
    if (!input) return;

    const rawSite = input.value.trim().toLowerCase();
    if (!rawSite) return;

    // Basic clean up: remove http://, https://, www.
    let site = rawSite.replace(/^https?:\/\//, '').replace(/^www\./, '');

    // Remove path, keep only hostname
    site = site.split('/')[0];

    if (!site) return;

    if (!this.state.settings.allowedSites) {
      this.state.settings.allowedSites = [];
    }

    if (!this.state.settings.allowedSites.includes(site)) {
      this.state.settings.allowedSites.push(site);
      this.saveSettings();
      this.updateManagedSitesList();
      input.value = '';
    } else {
      this.showToast('Site already added');
    }
  }

  removeManagedSite(site) {
    if (!this.state.settings.allowedSites) return;

    this.state.settings.allowedSites = this.state.settings.allowedSites.filter((s) => s !== site);
    this.saveSettings();
    this.updateManagedSitesList();
  }

  updateAgentsList() {
    const container = document.getElementById('agents-list');
    if (!container) return;

    if (this.state.agents.length === 0) {
      const isConnected = this.state.connectionStatus === 'connected';
      container.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon">🤖</span>
          <p>${isConnected ? 'Waiting for agents...' : 'No agents connected'}</p>
          ${
            !isConnected
              ? `
            <button class="btn-secondary" id="go-to-connect" style="margin: 12px 0; width: 100%;">
              🔌 Connect to Relay First
            </button>
          `
              : `
            <p class="empty-hint" style="color: var(--neon-cyan);">
              Relay connected! Agents will appear here when they join.
            </p>
          `
          }
          <div style="margin-top: 12px; padding: 12px; background: rgba(255,255,255,0.03); border-radius: 8px; text-align: left;">
            <p style="font-size: 11px; color: var(--text-muted); margin: 0 0 8px 0;">Available agent types:</p>
            <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.6;">
              🔷 VS Code Extension<br>
              🖥️ Electron Desktop<br>
              🌐 Browser Extensions<br>
              🚀 API Gateway
            </div>
          </div>
        </div>
      `;

      // Add click handler for connect button
      document.getElementById('go-to-connect')?.addEventListener('click', () => {
        // Switch to Connect tab
        document.querySelector('[data-tab="connect"]')?.click();
      });
      return;
    }

    container.innerHTML = this.state.agents
      .map(
        (agent) => `
      <div class="agent-card" data-agent-id="${agent.id}">
        <div class="agent-avatar">${this.getAgentIcon(agent.platform)}</div>
        <div class="agent-info">
          <div class="agent-name">${agent.name}</div>
          <div class="agent-platform">${agent.platform}</div>
        </div>
        <div class="agent-status-indicator ${agent.status}"></div>
      </div>
    `
      )
      .join('');

    // Add click handlers for direct message
    container.querySelectorAll('.agent-card').forEach((card) => {
      card.addEventListener('click', () => {
        const agentId = card.dataset.agentId;
        this.showDirectMessagePrompt(agentId);
      });
    });
  }

  updateStats() {
    const agentsEl = document.getElementById('stat-agents');
    if (agentsEl) agentsEl.textContent = this.state.agents.length.toString();

    const messagesEl = document.getElementById('stat-messages');
    if (messagesEl) messagesEl.textContent = this.state.messages.length.toString();
  }

  updateMessageList() {
    const container = document.getElementById('message-list');
    if (!container) return;

    const messages = Array.isArray(this.state.messages) ? this.state.messages : [];

    if (messages.length === 0) {
      container.innerHTML = `
        <div class="empty-state small">
          <p>No recent messages</p>
        </div>
      `;
      return;
    }

    container.innerHTML = messages
      .slice(0, 10)
      .map(
        (msg) => `
      <div class="message-item">
        <div class="message-item-header">
          <span class="message-item-from">${this.escapeHtml(msg.from || 'Unknown')}</span>
          <span class="message-item-time">${this.formatTime(msg.timestamp)}</span>
        </div>
        <div class="message-item-content">${this.escapeHtml(this.truncate(msg.content, 80))}</div>
      </div>
    `
      )
      .join('');
  }

  setSelectedChannel(channelId) {
    this.state.selectedChannel = channelId;
    this.state.settings.popupSelectedChannel = channelId;
    const selected = this.state.channels.find((ch) => ch.id === channelId);
    if (selected?.name) {
      this.state.settings.popupSelectedChannelName = selected.name;
    }
    this.saveSettings();

    if (channelId) {
      chrome.runtime.sendMessage({
        type: 'CHANNEL_JOIN',
        channelId,
      });
    }

    this.updateCentralControlPanel();
  }

  createChannelFromPopup() {
    const input = document.getElementById('central-new-channel');
    if (!input) return;

    const normalizedName = input.value.trim().replace(/\s+/g, ' ');
    if (!normalizedName) return;

    const duplicate = this.state.channels.find(
      (ch) => ch.name?.trim().replace(/\s+/g, ' ').toLowerCase() === normalizedName.toLowerCase()
    );
    if (duplicate) {
      this.showToast(`Channel "${duplicate.name}" already exists`);
      this.setSelectedChannel(duplicate.id);
      input.value = '';
      return;
    }

    this.state.settings.popupSelectedChannelName = normalizedName;
    this.saveSettings();

    chrome.runtime.sendMessage(
      {
        type: 'CHANNEL_CREATE',
        name: normalizedName,
      },
      (response) => {
        if (response?.success && response.channel?.id) {
          // `pending` means the relay was not connected, so the channel exists
          // locally only until the link comes back. Do not call that "created".
          this.showToast(
            response.pending
              ? response.warning || `Channel "${normalizedName}" created locally (relay offline)`
              : `Channel "${normalizedName}" created`
          );
          this.setSelectedChannel(response.channel.id);
        } else if (response?.alreadyExists && response.channel?.id) {
          this.showToast(`Channel "${response.channel.name}" already exists`);
          this.setSelectedChannel(response.channel.id);
        } else {
          this.showToast(response?.error || 'Failed to create channel');
        }
      }
    );

    input.value = '';
  }

  normalizeChannelName(name) {
    return String(name || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  reconcileSelectedChannel() {
    const selectedId = this.state.selectedChannel;
    if (selectedId && this.state.channels.some((ch) => ch.id === selectedId)) {
      return;
    }

    const preferredName = this.state.settings.popupSelectedChannelName;
    if (!preferredName) return;

    const normalized = this.normalizeChannelName(preferredName);
    const byName = this.state.channels.find(
      (ch) => this.normalizeChannelName(ch.name) === normalized
    );

    if (byName?.id) {
      this.state.selectedChannel = byName.id;
      this.state.settings.popupSelectedChannel = byName.id;
      this.saveSettings();
    }
  }

  sendCentralMessage() {
    const input = document.getElementById('central-chat-input');
    const messageText = (input?.value || '').trim();
    const channelId = this.state.selectedChannel;

    if (!channelId) {
      this.showToast('Select a channel first');
      return;
    }
    if (!messageText) return;

    chrome.runtime.sendMessage(
      {
        type: 'BROADCAST_MESSAGE',
        channel: channelId,
        content: messageText,
        senderId: this.state.agentId || undefined,
        metadata: {
          senderId: this.state.agentId || undefined,
          origin: 'popup-central-control',
        },
      },
      (response) => {
        if (response?.success) {
          this.showToast('Message sent');
        } else {
          this.showToast(response?.error || 'Failed to send message');
        }
      }
    );

    input.value = '';
  }

  getChannelName(channelId) {
    const found = this.state.channels.find((ch) => ch.id === channelId);
    return found?.name || channelId || 'No channel';
  }

  buildChannelWorkspaceLink(channel) {
    const dashboardBase = String(API_URLS.tnfDashboard || 'https://connect.thenewfuse.com')
      .trim()
      .replace(/\/+$/, '');

    try {
      const url = new URL(`${dashboardBase}/workspace/overview`);
      url.searchParams.set('channelId', String(channel?.id || '').trim());
      url.searchParams.set('channelName', String(channel?.name || '').trim());
      return url.toString();
    } catch (_error) {
      return `${dashboardBase}/workspace/overview?channelId=${encodeURIComponent(
        String(channel?.id || '').trim()
      )}&channelName=${encodeURIComponent(String(channel?.name || '').trim())}`;
    }
  }

  buildChannelJoinPrompt(channel) {
    const channelId = String(channel?.id || '').trim();
    const channelName = String(channel?.name || channelId || 'unknown').trim();
    const relayUrl = String(this.state.settings?.relayUrl || DEFAULT_NODES.relay).trim();
    const workspaceLink = this.buildChannelWorkspaceLink(channel);

    return `Join TNF channel "${channelName}" on relay "${relayUrl}". Use CHANNEL_JOIN with payload {"channelId":"${channelId}"}. Discovery link: ${workspaceLink}`;
  }

  async copyText(text, successMessage = 'Copied') {
    try {
      await navigator.clipboard.writeText(String(text || ''));
      this.showToast(successMessage);
      return true;
    } catch (_error) {
      const fallback = document.createElement('textarea');
      fallback.value = String(text || '');
      fallback.style.position = 'fixed';
      fallback.style.opacity = '0';
      document.body.appendChild(fallback);
      fallback.focus();
      fallback.select();
      const copied = document.execCommand('copy');
      fallback.remove();

      if (copied) {
        this.showToast(successMessage);
        return true;
      }

      this.showToast('Clipboard copy failed');
      return false;
    }
  }

  renderChannelLinkDirectory() {
    const container = document.getElementById('channel-link-list');
    if (!container) return;

    const channels = Array.isArray(this.state.channels)
      ? [...this.state.channels]
          .filter((channel) => String(channel?.id || '').trim().length > 0)
          .sort((a, b) =>
            String(a?.name || a?.id || '')
              .toLowerCase()
              .localeCompare(String(b?.name || b?.id || '').toLowerCase())
          )
      : [];

    if (channels.length === 0) {
      container.innerHTML = `
        <div class="empty-state small">
          <p>No channels available yet</p>
        </div>
      `;
      return;
    }

    container.innerHTML = channels
      .map((channel) => {
        const channelId = String(channel.id || '').trim();
        const channelName = String(channel.name || channelId || 'Unnamed Channel').trim();
        const workspaceLink = this.buildChannelWorkspaceLink(channel);
        return `
          <div class="channel-link-item">
            <div class="channel-link-item-header">
              <span class="channel-link-name">${this.escapeHtml(channelName)}</span>
              <span class="channel-link-id">${this.escapeHtml(channelId)}</span>
            </div>
            <a class="channel-link-url" href="${workspaceLink}" target="_blank" rel="noreferrer">${this.escapeHtml(workspaceLink)}</a>
            <div class="channel-link-actions">
              <button class="btn-secondary channel-link-btn" data-channel-action="copy-link" data-channel-id="${encodeURIComponent(channelId)}">Copy Link</button>
              <button class="btn-secondary channel-link-btn" data-channel-action="copy-prompt" data-channel-id="${encodeURIComponent(channelId)}">Copy Prompt</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-channel-action]').forEach((button) => {
      button.addEventListener('click', async () => {
        const channelId = decodeURIComponent(String(button.dataset.channelId || '').trim());
        const action = String(button.dataset.channelAction || '').trim();
        const channel = channels.find(
          (candidate) => String(candidate?.id || '').trim() === channelId
        );
        if (!channel) return;

        if (action === 'copy-link') {
          await this.copyText(this.buildChannelWorkspaceLink(channel), 'Channel link copied');
          return;
        }

        if (action === 'copy-prompt') {
          await this.copyText(this.buildChannelJoinPrompt(channel), 'Join prompt copied');
        }
      });
    });
  }

  updateCentralControlPanel() {
    const channelSelect = document.getElementById('central-channel-select');
    const subtitle = document.getElementById('central-chat-subtitle');
    const stream = document.getElementById('central-chat-stream');

    const channels = Array.isArray(this.state.channels) ? this.state.channels : [];
    if (channelSelect) {
      const options = ['<option value="">Select channel...</option>']
        .concat(
          channels.map(
            (ch) =>
              `<option value="${ch.id}" ${ch.id === this.state.selectedChannel ? 'selected' : ''}>${ch.name}</option>`
          )
        )
        .join('');
      channelSelect.innerHTML = options;
      if (this.state.selectedChannel) {
        channelSelect.value = this.state.selectedChannel;
      }
    }

    if (subtitle) {
      subtitle.textContent = this.state.selectedChannel
        ? `Channel: ${this.getChannelName(this.state.selectedChannel)}`
        : 'No channel selected';
    }
    this.updateAIVideoChannelTarget();
    this.renderChannelLinkDirectory();

    if (!stream) return;

    const selectedChannel = this.state.selectedChannel;
    if (!selectedChannel) {
      stream.innerHTML = `
        <div class="empty-state small">
          <p>Select a channel to view stream</p>
        </div>
      `;
      return;
    }

    const messages = Array.isArray(this.state.messages) ? this.state.messages : [];
    const filtered = messages
      .filter((msg) => msg?.channel === selectedChannel)
      .slice(0, 25)
      .reverse();

    if (filtered.length === 0) {
      stream.innerHTML = `
        <div class="empty-state small">
          <p>No messages in ${this.getChannelName(selectedChannel)}</p>
        </div>
      `;
      return;
    }

    stream.innerHTML = filtered
      .map(
        (msg) => `
        <div class="central-chat-message">
          <div class="central-chat-message-header">
            <span class="central-chat-from">${this.escapeHtml(msg.from || 'Unknown')}</span>
            <span class="central-chat-meta">${this.formatTime(msg.timestamp)}</span>
          </div>
          <div class="central-chat-content">${this.escapeHtml(this.truncate(msg.content, 500))}</div>
        </div>
      `
      )
      .join('');

    stream.scrollTop = stream.scrollHeight;
  }

  escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  normalizeRelayMessage(message = {}) {
    const source = message && typeof message === 'object' ? message : { content: message };
    const metadata = source.metadata && typeof source.metadata === 'object' ? source.metadata : {};
    const content =
      source.content ??
      source.text ??
      source.body ??
      source.message ??
      metadata.content ??
      metadata.text ??
      '';

    return {
      ...source,
      content: this.toDisplayText(content),
      from: this.toDisplayText(
        source.from || source.sender || source.senderId || metadata.senderId || 'Unknown'
      ),
      timestamp: source.timestamp || source.ts || metadata.timestamp || Date.now(),
      channel: source.channel || source.channelId || metadata.channel || metadata.channelId || null,
    };
  }

  showDirectMessagePrompt(agentId) {
    const agent = this.state.agents.find((a) => a.id === agentId);
    if (!agent) return;

    const message = prompt(`Send message to ${agent.name}:`);
    if (message) {
      chrome.runtime.sendMessage({
        type: 'SEND_TO_AGENT',
        agentId,
        content: message,
      });
    }
  }

  async exportLogs() {
    // Get logs from storage
    const result = await chrome.storage.local.get(['fuse_logs']);
    const logs = result.fuse_logs || [];

    // Create download
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `fuse-connect-logs-${Date.now()}.json`;
    a.click();

    URL.revokeObjectURL(url);
    this.showToast('Logs exported!');
  }

  showToast(message) {
    // Simple toast notification
    const toast = document.createElement('div');
    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      padding: 8px 16px;
      background: linear-gradient(135deg, #00D9FF, #9D4EDD);
      color: white;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 500;
      z-index: 10000;
      animation: fadeInUp 0.3s ease;
    `;
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.animation = 'fadeOut 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 2000);
  }

  getAgentIcon(platform) {
    const icons = {
      'chrome-extension': '🌐',
      vscode: '🔷',
      antigravity: '🌌',
      claude: '🤖',
      chatgpt: '💬',
      gemini: '✨',
      'electron-desktop': '🖥️',
      'api-gateway': '🚀',
      'backend-service': '⚙️',
    };
    return icons[platform] || '🤖';
  }

  formatTime(timestamp) {
    const date = new Date(timestamp || Date.now());
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  toDisplayText(value) {
    if (value === null || value === undefined) return '';
    return typeof value === 'string' ? value : String(value);
  }

  truncate(text, length) {
    const safeText = this.toDisplayText(text);
    const maxLength = Number.isFinite(Number(length)) ? Number(length) : 0;
    return safeText.length > maxLength ? safeText.substring(0, maxLength) + '...' : safeText;
  }

  // ============================================
  // AI Bookmark Organizer
  // ============================================

  setupBookmarksTab() {
    document
      .getElementById('bm-analyze-btn')
      ?.addEventListener('click', () => this.runBookmarkAnalyze());
    document
      .getElementById('bm-cancel-btn')
      ?.addEventListener('click', () => this.cancelBookmarkAnalyze());
    document
      .getElementById('bm-apply-btn')
      ?.addEventListener('click', () => this.applyBookmarkPlanFromUI());
    document
      .getElementById('bm-undo-btn')
      ?.addEventListener('click', () => this.undoBookmarkPlan());
    document.getElementById('bm-open-manager-btn')?.addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('popup/bookmarks/index.html') });
    });

    document
      .getElementById('bm-search-btn')
      ?.addEventListener('click', () => this.runBookmarkSearch());
    document.getElementById('bm-search-input')?.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.runBookmarkSearch();
    });

    document.getElementById('bm-granularity')?.addEventListener('change', (e) => {
      this.saveBookmarkSetting({ granularity: e.target.value });
    });
    document.getElementById('bm-zero-folder-mode')?.addEventListener('change', (e) => {
      this.saveBookmarkSetting({ zeroFolderMode: e.target.checked });
    });
    document.getElementById('bm-full-page-content')?.addEventListener('change', (e) => {
      this.saveBookmarkSetting({ fullPageContentOptIn: e.target.checked });
    });
    // Real-time takes effect immediately — the toggle IS the action, unlike the
    // batched "Save Settings" button elsewhere on this tab.
    document.getElementById('bm-realtime-enabled')?.addEventListener('change', (e) => {
      chrome.runtime.sendMessage(
        { type: 'BOOKMARKS_SET_REALTIME', data: { enabled: e.target.checked } },
        (response) => {
          if (response?.success) {
            this.state.bookmarks.settings = response.data;
            this.showToast(
              e.target.checked ? 'Real-time auto-file enabled' : 'Real-time auto-file disabled'
            );
          }
        }
      );
    });
    document.getElementById('bm-target-agent')?.addEventListener('change', (e) => {
      this.saveBookmarkSetting({ targetAgentId: e.target.value || null });
    });
    document.getElementById('bm-target-channel')?.addEventListener('change', (e) => {
      this.saveBookmarkSetting({ targetChannel: e.target.value || null });
    });

    document
      .getElementById('bm-add-private-domain-btn')
      ?.addEventListener('click', () => this.addPrivateDomain());
    document.getElementById('bm-new-private-domain')?.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.addPrivateDomain();
    });
    document.getElementById('bm-private-domains-list')?.addEventListener('click', (e) => {
      if (e.target.classList.contains('delete-site-btn')) {
        this.removePrivateDomain(e.target.dataset.site);
      }
    });

    this.loadBookmarkSettings();
  }

  loadBookmarkSettings() {
    chrome.runtime.sendMessage({ type: 'BOOKMARKS_GET_SETTINGS' }, (response) => {
      if (response?.success) {
        this.state.bookmarks.settings = response.data;
        this.applyBookmarkSettingsToForm(response.data);
      }
    });
  }

  applyBookmarkSettingsToForm(settings) {
    if (!settings) return;
    const granularityEl = document.getElementById('bm-granularity');
    const zeroFolderEl = document.getElementById('bm-zero-folder-mode');
    const fullPageEl = document.getElementById('bm-full-page-content');
    const realtimeEl = document.getElementById('bm-realtime-enabled');
    if (granularityEl) granularityEl.value = settings.granularity || 'balanced';
    if (zeroFolderEl) zeroFolderEl.checked = !!settings.zeroFolderMode;
    if (fullPageEl) fullPageEl.checked = !!settings.fullPageContentOptIn;
    if (realtimeEl) realtimeEl.checked = !!settings.realtimeEnabled;

    this.populateBookmarkAgentChannelSelects(settings);
    this.renderPrivateDomainsList(settings.privateDomains || []);
  }

  populateBookmarkAgentChannelSelects(settings) {
    const agentSelect = document.getElementById('bm-target-agent');
    if (agentSelect) {
      const agents = Array.isArray(this.state.agents) ? this.state.agents : [];
      agentSelect.innerHTML =
        '<option value="">Auto (first capable agent)</option>' +
        agents
          .map((a) => `<option value="${a.id}">${this.toDisplayText(a.name || a.id)}</option>`)
          .join('');
      agentSelect.value = settings.targetAgentId || '';
    }

    const channelSelect = document.getElementById('bm-target-channel');
    if (channelSelect) {
      const channels = Array.isArray(this.state.channels) ? this.state.channels : [];
      channelSelect.innerHTML =
        '<option value="">None</option>' +
        channels
          .map((c) => `<option value="${c.id}">${this.toDisplayText(c.name || c.id)}</option>`)
          .join('');
      channelSelect.value = settings.targetChannel || '';
    }
  }

  saveBookmarkSetting(partial) {
    chrome.runtime.sendMessage(
      { type: 'BOOKMARKS_SET_SETTINGS', data: { settings: partial } },
      (response) => {
        if (response?.success) {
          this.state.bookmarks.settings = response.data;
        } else {
          this.showToast('Failed to save bookmark setting');
        }
      }
    );
  }

  renderPrivateDomainsList(domains) {
    const list = document.getElementById('bm-private-domains-list');
    if (!list) return;
    if (!domains || domains.length === 0) {
      list.innerHTML = '<div class="empty-sites">No private domains added</div>';
      return;
    }
    list.innerHTML = domains
      .map(
        (domain) => `
      <div class="site-item">
        <span class="site-url">${this.toDisplayText(domain)}</span>
        <button class="delete-site-btn" data-site="${this.toDisplayText(domain)}" title="Remove">✕</button>
      </div>
    `
      )
      .join('');
  }

  addPrivateDomain() {
    const input = document.getElementById('bm-new-private-domain');
    if (!input) return;
    const raw = input.value.trim().toLowerCase();
    if (!raw) return;
    const domain = raw
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0];
    if (!domain) return;

    const current = this.state.bookmarks.settings?.privateDomains || [];
    if (current.includes(domain)) {
      input.value = '';
      return;
    }
    const next = [...current, domain];
    this.renderPrivateDomainsList(next);
    input.value = '';
    this.saveBookmarkSetting({ privateDomains: next });
  }

  removePrivateDomain(domain) {
    const current = this.state.bookmarks.settings?.privateDomains || [];
    const next = current.filter((d) => d !== domain);
    this.renderPrivateDomainsList(next);
    this.saveBookmarkSetting({ privateDomains: next });
  }

  refreshBookmarksSummary() {
    chrome.runtime.sendMessage({ type: 'BOOKMARKS_GET_SUMMARY' }, (response) => {
      if (response?.success) {
        this.state.bookmarks.summary = response.data;
        this.updateBookmarkSummaryUI();
      }
    });
    chrome.runtime.sendMessage({ type: 'BOOKMARKS_GET_SETTINGS' }, (response) => {
      if (response?.success) {
        this.state.bookmarks.settings = response.data;
        this.applyBookmarkSettingsToForm(response.data);
      }
    });
    chrome.runtime.sendMessage({ type: 'BOOKMARKS_GET_PLAN' }, (response) => {
      if (response?.success && response.data) {
        this.state.bookmarks.plan = response.data;
        const applyBtn = document.getElementById('bm-apply-btn');
        if (applyBtn) applyBtn.disabled = !response.data.items?.some((i) => i.proposedPath);
      }
    });
  }

  updateBookmarkSummaryUI() {
    const summary = this.state.bookmarks.summary;
    if (!summary) return;
    const countBookmarksEl = document.getElementById('bm-count-bookmarks');
    const countFoldersEl = document.getElementById('bm-count-folders');
    const countDuplicatesEl = document.getElementById('bm-count-duplicates');
    const lastAnalyzedEl = document.getElementById('bm-last-analyzed');
    if (countBookmarksEl) countBookmarksEl.textContent = String(summary.totalBookmarks ?? '–');
    if (countFoldersEl) countFoldersEl.textContent = String(summary.totalFolders ?? '–');
    if (countDuplicatesEl) countDuplicatesEl.textContent = String(summary.duplicateCount ?? '–');
    if (lastAnalyzedEl) {
      lastAnalyzedEl.textContent = summary.lastAnalyzedAt
        ? `Last analyzed ${this.formatTime(summary.lastAnalyzedAt)}`
        : 'Never analyzed';
    }
  }

  runBookmarkAnalyze() {
    if (this.state.bookmarks.analyzing) return;
    this.state.bookmarks.analyzing = true;

    const granularityEl = document.getElementById('bm-granularity');
    const analyzeBtn = document.getElementById('bm-analyze-btn');
    const cancelBtn = document.getElementById('bm-cancel-btn');
    const progressWrap = document.getElementById('bm-progress-wrap');
    if (analyzeBtn) {
      analyzeBtn.disabled = true;
      analyzeBtn.textContent = 'Analyzing…';
    }
    if (cancelBtn) cancelBtn.style.display = '';
    if (progressWrap) progressWrap.style.display = '';

    chrome.runtime.sendMessage(
      { type: 'BOOKMARKS_ANALYZE', data: { granularity: granularityEl?.value } },
      (response) => {
        this.state.bookmarks.analyzing = false;
        if (cancelBtn) cancelBtn.style.display = 'none';
        if (analyzeBtn) {
          analyzeBtn.disabled = false;
          analyzeBtn.textContent = '✨ Analyze';
        }

        if (response?.success) {
          this.state.bookmarks.plan = response.data;
          const applyBtn = document.getElementById('bm-apply-btn');
          if (applyBtn) applyBtn.disabled = !response.data.items?.some((i) => i.proposedPath);
          this.showToast(
            response.data.complete
              ? 'Analysis complete — review and Apply'
              : 'Analysis stopped early'
          );
          this.refreshBookmarksSummary();
        } else {
          this.showToast(`Analyze failed: ${response?.error || 'no agent responded'}`);
        }
      }
    );
  }

  cancelBookmarkAnalyze() {
    chrome.runtime.sendMessage({ type: 'BOOKMARKS_CANCEL_ANALYZE' });
  }

  updateBookmarkProgressUI() {
    const progress = this.state.bookmarks.progress;
    const fill = document.getElementById('bm-progress-fill');
    const label = document.getElementById('bm-progress-label');
    if (!progress || !fill || !label) return;
    const pct =
      progress.total > 0 ? Math.min(100, Math.round((progress.cursor / progress.total) * 100)) : 0;
    fill.style.width = `${pct}%`;
    label.textContent = `${progress.cursor} / ${progress.total}`;
  }

  applyBookmarkPlanFromUI() {
    const plan = this.state.bookmarks.plan;
    chrome.runtime.sendMessage({ type: 'BOOKMARKS_APPLY_PLAN', data: { plan } }, (response) => {
      if (response?.success) {
        this.showToast(`Applied — ${response.data.moved} moved, ${response.data.skipped} skipped`);
        const undoBtn = document.getElementById('bm-undo-btn');
        if (undoBtn) undoBtn.disabled = false;
        const applyBtn = document.getElementById('bm-apply-btn');
        if (applyBtn) applyBtn.disabled = true;
        this.refreshBookmarksSummary();
      } else {
        this.showToast(`Apply failed: ${response?.error || 'unknown error'}`);
      }
    });
  }

  undoBookmarkPlan() {
    chrome.runtime.sendMessage({ type: 'BOOKMARKS_UNDO_LAST' }, (response) => {
      if (response?.success) {
        this.showToast(`Restored ${response.data.restored} bookmark(s)`);
        const undoBtn = document.getElementById('bm-undo-btn');
        if (undoBtn) undoBtn.disabled = true;
        this.refreshBookmarksSummary();
      } else {
        this.showToast('Nothing to undo');
      }
    });
  }

  runBookmarkSearch() {
    const input = document.getElementById('bm-search-input');
    const query = input?.value?.trim() || '';
    if (!query) return;
    chrome.runtime.sendMessage({ type: 'BOOKMARKS_SEARCH', data: { query } }, (response) => {
      if (response?.success) {
        this.state.bookmarks.searchResults = response.data || [];
        this.renderBookmarkSearchResults();
      }
    });
  }

  renderBookmarkSearchResults() {
    const container = document.getElementById('bm-search-results');
    if (!container) return;
    const results = this.state.bookmarks.searchResults || [];
    if (results.length === 0) {
      container.innerHTML = '<div class="bm-empty-note">No matches</div>';
      return;
    }
    container.innerHTML = results
      .slice(0, 20)
      .map((r) => {
        const tags = (r.tags || [])
          .map((t) => `<span class="bm-tag-chip">${this.toDisplayText(t)}</span>`)
          .join('');
        return `
        <div class="bm-result-item">
          <a class="bm-result-title" href="${r.bookmark.url}" target="_blank" rel="noopener">
            ${this.toDisplayText(r.bookmark.title)}
          </a>
          ${r.summary ? `<div class="bm-result-summary">${this.toDisplayText(r.summary)}</div>` : ''}
          ${tags}
        </div>
      `;
      })
      .join('');
  }
}

function bootPopup() {
  if (window.__fuseConnectPopupBooted) return;
  window.__fuseConnectPopupBooted = true;
  new FuseConnectPopup();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootPopup, { once: true });
} else {
  bootPopup();
}
