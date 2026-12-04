import AISourceSelector from '@/components/ai/AISourceSelector';
import MarkdownRenderer from '@/components/MarkdownRenderer';
import { useAISource } from '@/hooks/useAISource';
import { useAuthorization } from '@/hooks/useAuthorization';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useAuth } from '@/providers/AuthProvider';
import { agentService } from '@/services/AgentService';
import {
  DEFAULT_AI_ASSIST_PREFS,
  focusModeLabel,
  readAIAssistPreferences,
  systemPromptForFocus,
  writeAIAssistPreferences,
  type AIAssistPreferences,
} from '@/services/aiAssistPreferences';
import { aiSourceService } from '@/services/aiSource.service';
import { formatBrowserTaskForChat, runBrowserTask } from '@/services/browserAgent.service';
import { submitReplaceFeedback } from '@/services/replaceFeedback';
import { resourcesService } from '@/services/resources.service';
import { bootstrapUserSessionFactors, readUserSessionFactors } from '@/services/userSessionFactors';
import { AI_ASSIST_OPEN_EVENT, type OpenAIAssistDetail } from '@/utils/aiAssistEvents';
import { capturePageContentSnapshot } from '@/utils/pageContextSnapshot';
import { filterByTenancyContext } from '@/utils/tenancy';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FilePenLine,
  Globe,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { AIAssistFeedbackPanel } from './AIAssistFeedbackPanel';
import {
  buildChatPayload,
  clearPersistedMessages,
  createMessageId,
  extractText,
  findPageInfo,
  getStarterPromptsForPage,
  readPersistedMessages,
  writePersistedMessages,
  type AIAssistMessage,
} from './aiAssistHelpers';
import { AIAssistSettingsPanel } from './AIAssistSettingsPanel';

interface FeatureAIAssistDockProps {
  /**
   * `dock` — FAB (default). `inline` — sidebar button.
   * `host` — no trigger; listens for `openAIAssist()` only (canvas layouts).
   */
  variant?: 'dock' | 'inline' | 'host';
  contextOverride?: { name: string; description?: string };
}

type ActiveView = 'chat' | 'settings' | 'feedback';

interface StatusBanner {
  tone: 'success' | 'error';
  text: string;
}

const CLEAR_VALUE = '__auto__';
const NONE_TEMPLATE_VALUE = '__none__';

export const FeatureAIAssistDock: React.FC<FeatureAIAssistDockProps> = ({
  variant = 'dock',
  contextOverride,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();
  const { workspace } = useWorkspace();
  const { isSuperAdmin, isAnyAgencyAdmin } = useAuthorization();

  const [open, setOpen] = useState(false);
  const [activeView, setActiveView] = useState<ActiveView>('chat');
  const [showSetup, setShowSetup] = useState(false);
  const [agents, setAgents] = useState<{ id: string; name: string; description?: string }[]>([]);
  const [templates, setTemplates] = useState<{ id: string; name: string; description?: string }[]>(
    []
  );
  const [selectedAgent, setSelectedAgent] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [prompt, setPrompt] = useState('');
  const [feedbackText, setFeedbackText] = useState('');
  const [replacementText, setReplacementText] = useState('');
  const [messages, setMessages] = useState<AIAssistMessage[]>(() => readPersistedMessages());
  const [loading, setLoading] = useState(false);
  const [prefs, setPrefs] = useState<AIAssistPreferences>(() => readAIAssistPreferences());
  const [browserAgentMode, setBrowserAgentMode] = useState(false);
  const [pageSnapshotChars, setPageSnapshotChars] = useState(0);
  const [pageRedactions, setPageRedactions] = useState(0);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<StatusBanner | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pressedOutsideRef = useRef(false);
  const wasOpenRef = useRef(false);

  const { selectedSource } = useAISource();
  const [relayModels, setRelayModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const isLocalRelay = selectedSource?.kind === 'local-relay';

  const pageInfo = useMemo(() => {
    if (contextOverride) return contextOverride;
    return (
      findPageInfo(location.pathname) || {
        name: 'This Page',
        description: 'Get AI help for the current feature.',
      }
    );
  }, [contextOverride, location.pathname]);

  const starterPrompts = useMemo(
    () => getStarterPromptsForPage(pageInfo?.name, location.pathname),
    [pageInfo?.name, location.pathname]
  );

  const selectedAgentRecord = useMemo(
    () => agents.find((a) => a.id === selectedAgent) || null,
    [agents, selectedAgent]
  );

  const selectedTemplateRecord = useMemo(
    () => templates.find((t) => t.id === selectedTemplate) || null,
    [templates, selectedTemplate]
  );

  const activeModeLabel = useMemo(() => {
    if (browserAgentMode) return 'Browser Agent';
    if (selectedAgent) return selectedAgentRecord?.name || 'Agent Engine';
    if (selectedSource?.kind === 'fuse-connect') {
      return `Fuse Connect #${selectedSource.fuseChannelId || 'general'}`;
    }
    if (isLocalRelay) return selectedModel ? `Relay · ${selectedModel}` : 'Local Relay';
    if (selectedSource?.isUserKey) return `BYOK · ${selectedSource.label}`;
    return selectedSource?.label || 'TNF Cloud';
  }, [
    browserAgentMode,
    selectedAgent,
    selectedAgentRecord,
    selectedSource,
    isLocalRelay,
    selectedModel,
  ]);

  const resizeComposer = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }
  }, []);

  // Persist conversation across route changes
  useEffect(() => {
    writePersistedMessages(messages);
  }, [messages]);

  // Bootstrap personal factors as soon as auth is ready
  useEffect(() => {
    if (isAuthenticated && user) {
      bootstrapUserSessionFactors(user);
    }
  }, [isAuthenticated, user]);

  const refreshSnapshotCounts = useCallback(() => {
    if (!prefs.includePageContent) {
      setPageSnapshotChars(0);
      setPageRedactions(0);
      return null;
    }
    const snap = capturePageContentSnapshot();
    setPageSnapshotChars(snap.charCount);
    setPageRedactions(snap.redactionCount);
    return snap;
  }, [prefs.includePageContent]);

  const buildPageContext = useCallback(() => {
    const factors = prefs.includeUserFactors ? readUserSessionFactors() : null;
    const snapshot = refreshSnapshotCounts();

    return {
      page: pageInfo?.name,
      path: location.pathname,
      description: pageInfo?.description,
      workspaceId: workspace?.id,
      workspaceName: workspace?.name,
      tenantId: user?.tenantId,
      agencyId: user?.agencyId,
      userId: user?.id,
      focusMode: prefs.focusMode,
      userFactors: factors
        ? {
            name: factors.name,
            email: factors.email,
            role: factors.role,
            activeProfile: factors.activeProfile,
            goals: factors.goals,
            domains: factors.domains,
          }
        : undefined,
      pageContent: snapshot
        ? {
            title: snapshot.title,
            headings: snapshot.headings,
            text: snapshot.text,
            charCount: snapshot.charCount,
            capturedAt: snapshot.capturedAt,
          }
        : undefined,
    };
  }, [
    location.pathname,
    pageInfo?.description,
    pageInfo?.name,
    prefs.focusMode,
    prefs.includeUserFactors,
    refreshSnapshotCounts,
    user?.agencyId,
    user?.id,
    user?.tenantId,
    workspace?.id,
    workspace?.name,
  ]);

  // Keep open state synced to native <dialog>
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open || dialog.hasAttribute('open')) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [open]);

  // Listen for native <dialog> close (Esc / close() / form method="dialog")
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleNativeClose = () => setOpen(false);
    dialog.addEventListener('close', handleNativeClose);
    return () => dialog.removeEventListener('close', handleNativeClose);
  }, []);

  // Fallback Escape handler when native showModal() is unavailable (e.g. jsdom)
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.showModal === 'function') return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  // Listen to global Ask AI triggers
  useEffect(() => {
    const handleOpen = (event: Event) => {
      const custom = event as CustomEvent<OpenAIAssistDetail | undefined>;
      if (custom.detail?.prompt) {
        setPrompt(custom.detail.prompt);
      }
      if (custom.detail?.openSetup) {
        setShowSetup(true);
      }
      setActiveView('chat');
      setOpen(true);
    };
    window.addEventListener(AI_ASSIST_OPEN_EVENT, handleOpen);
    return () => window.removeEventListener(AI_ASSIST_OPEN_EVENT, handleOpen);
  }, []);

  // Focus composer & snapshot page ONLY when opening (never hijack focus during active reading/settings)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setStatusBanner(null);
      refreshSnapshotCounts();
      const focusTimer = window.setTimeout(() => {
        if (activeView === 'chat') {
          textareaRef.current?.focus();
          resizeComposer(textareaRef.current);
        }
      }, 0);
      wasOpenRef.current = true;
      return () => window.clearTimeout(focusTimer);
    }
    if (!open) {
      wasOpenRef.current = false;
    }
  }, [open, activeView, refreshSnapshotCounts, resizeComposer]);

  // Update snapshot summary when route changes while dialog stays open
  useEffect(() => {
    if (open) {
      refreshSnapshotCounts();
    }
  }, [open, location.pathname, refreshSnapshotCounts]);

  // Smooth-scroll chat stream when new messages arrive
  useEffect(() => {
    if (open && activeView === 'chat') {
      messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
    }
  }, [open, activeView, messages.length, loading]);

  // Resize composer textarea on programmatic prompt updates
  useEffect(() => {
    resizeComposer(textareaRef.current);
  }, [prompt, resizeComposer]);

  useEffect(() => {
    if (!open || !isLocalRelay) {
      setRelayModels([]);
      return;
    }
    let cancelled = false;
    void aiSourceService.listRelayModels(selectedSource?.relayBaseUrl).then((models) => {
      if (cancelled) return;
      setRelayModels(models);
      setSelectedModel((current) =>
        current && models.includes(current) ? current : selectedSource?.model || models[0] || ''
      );
    });
    return () => {
      cancelled = true;
    };
  }, [open, isLocalRelay, selectedSource?.relayBaseUrl, selectedSource?.model]);

  useEffect(() => {
    const fetchAgents = async () => {
      try {
        const [agentList, templateList] = await Promise.all([
          agentService.getAgents(),
          resourcesService.getTemplates(),
        ]);
        const filteredAgents = filterByTenancyContext(agentList, {
          user,
          workspaceId: workspace?.id,
          isSuperAdmin,
          isAnyAgencyAdmin,
        });
        const filteredTemplates = filterByTenancyContext(templateList, {
          user,
          workspaceId: workspace?.id,
          isSuperAdmin,
          isAnyAgencyAdmin,
        });

        setAgents(
          filteredAgents.map((agent) => ({
            id: agent.id,
            name: agent.name,
            description: agent.description,
          }))
        );
        setTemplates(
          filteredTemplates.map((template) => ({
            id: template.id,
            name: template.name,
            description: template.description,
          }))
        );
      } catch (error) {
        console.error('Failed to load agents/templates', error);
      }
    };

    if (open) void fetchAgents();
  }, [open, user, workspace?.id, isSuperAdmin, isAnyAgencyAdmin]);

  const handleModelChange = async (model: string) => {
    setSelectedModel(model);
    await aiSourceService.setRelayModel(model, selectedSource?.relayBaseUrl);
  };

  const patchPrefs = (patch: Partial<AIAssistPreferences>) => {
    setPrefs(writeAIAssistPreferences(patch));
  };

  const handleResetPrefs = () => {
    setPrefs(writeAIAssistPreferences(DEFAULT_AI_ASSIST_PREFS));
    setBrowserAgentMode(false);
    setStatusBanner({ tone: 'success', text: 'AI Assist settings restored to defaults.' });
  };

  const handleClearConversation = () => {
    setMessages([]);
    clearPersistedMessages();
    setStatusBanner(null);
    textareaRef.current?.focus();
  };

  const handleCopyMessage = async (msg: AIAssistMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMessageId(msg.id);
      window.setTimeout(() => {
        setCopiedMessageId((prev) => (prev === msg.id ? null : prev));
      }, 1800);
    } catch {
      toast.error('Unable to copy to clipboard.');
    }
  };

  const handleAsk = async (overridePrompt?: string) => {
    const rawPrompt = overridePrompt ?? prompt;
    if (!rawPrompt.trim() || loading) return;

    const userMessage = rawPrompt.trim();
    if (overridePrompt === undefined) {
      setPrompt('');
    }
    setStatusBanner(null);
    setActiveView('chat');
    setLoading(true);

    const priorMessages = messages;
    const outgoingUserMsg: AIAssistMessage = {
      id: createMessageId(),
      role: 'user',
      content: userMessage,
      createdAt: new Date().toISOString(),
      pageName: pageInfo?.name,
      pagePath: location.pathname,
    };
    setMessages((prev) => [...prev, outgoingUserMsg]);

    const pageContext = buildPageContext();
    const systemPrompt =
      prefs.systemPromptOverride?.trim() || systemPromptForFocus(prefs.focusMode);

    try {
      if (browserAgentMode) {
        const task = await runBrowserTask(userMessage);
        setMessages((prev) => [
          ...prev,
          {
            id: createMessageId(),
            role: 'assistant',
            content: formatBrowserTaskForChat(task),
            createdAt: new Date().toISOString(),
            pageName: pageInfo?.name,
            pagePath: location.pathname,
            sourceLabel: 'Browser Agent',
            screenshotDataUrl: task.screenshotDataUrl,
          },
        ]);
        return;
      }

      if (selectedAgent) {
        const execution = await agentService.executeAgent(selectedAgent, userMessage, {
          context: pageContext,
          systemPrompt,
        });
        const executionText = extractText(execution);
        setMessages((prev) => [
          ...prev,
          {
            id: createMessageId(),
            role: 'assistant',
            content: executionText || 'Agent task started. Check agent logs for detailed output.',
            createdAt: new Date().toISOString(),
            pageName: pageInfo?.name,
            pagePath: location.pathname,
            sourceLabel: selectedAgentRecord?.name || 'Agent Engine',
          },
        ]);
        return;
      }

      const contentBits = [
        `You are assisting inside "${pageInfo?.name}" (${location.pathname}).`,
        pageInfo?.description || '',
        prefs.includePageContent && pageContext.pageContent?.text
          ? `\nVisible page content:\n${pageContext.pageContent.text}`
          : '\n(Page DOM content was not included — enable it in AI Assist settings.)',
        prefs.includeUserFactors && pageContext.userFactors
          ? `\nUser factors: ${JSON.stringify(pageContext.userFactors)}`
          : '',
        `\nFocus mode: ${prefs.focusMode}`,
        `\nUser request: ${userMessage}`,
      ]
        .filter(Boolean)
        .join(' ');

      const { messages: chatMessages, singleTurnMessage } = buildChatPayload({
        priorMessages,
        promptContentBits: contentBits,
        rawUserMessage: userMessage,
        systemPrompt,
      });

      const result = await aiSourceService.chat({
        message: singleTurnMessage,
        messages: chatMessages,
        systemPrompt,
        context: pageContext,
        model: isLocalRelay ? selectedModel || undefined : undefined,
        temperature: prefs.temperature,
        maxTokens: prefs.maxTokens,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: createMessageId(),
          role: 'assistant',
          content: result.text,
          createdAt: new Date().toISOString(),
          pageName: pageInfo?.name,
          pagePath: location.pathname,
          sourceLabel: result.source?.label || activeModeLabel,
        },
      ]);
    } catch (error: any) {
      console.error('AI request failed', error);
      const errorMessage = error?.message || 'AI request failed.';
      toast.error(errorMessage);
      setMessages((prev) => [
        ...prev,
        {
          id: createMessageId(),
          role: 'assistant',
          content: `Sorry, I could not complete that request (${errorMessage}). Please try again.`,
          createdAt: new Date().toISOString(),
          pageName: pageInfo?.name,
          pagePath: location.pathname,
          sourceLabel: activeModeLabel,
          isError: true,
          retryPrompt: userMessage,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleReplaceFeedback = async () => {
    if (!feedbackText.trim()) {
      toast.error('Describe what should be replaced.');
      setStatusBanner({ tone: 'error', text: 'Describe what should be replaced first.' });
      return;
    }
    setLoading(true);
    setStatusBanner(null);
    try {
      const snap = capturePageContentSnapshot({ maxChars: 2000 });
      const result = await submitReplaceFeedback({
        pagePath: location.pathname,
        pageName: pageInfo?.name,
        message: feedbackText.trim(),
        proposedReplacement: replacementText.trim() || undefined,
        userId: user?.id,
        userEmail: user?.email,
        snapshotExcerpt: snap.text,
      });
      const confirmation = result.queuedLocally
        ? 'Feedback queued locally for scrutiny pickup.'
        : 'Replace feedback submitted for review.';
      toast.success(confirmation);
      setStatusBanner({ tone: 'success', text: confirmation });
      setFeedbackText('');
      setReplacementText('');
      setActiveView('chat');
    } catch (err: any) {
      const message = err?.message || 'Failed to submit feedback';
      toast.error(message);
      setStatusBanner({ tone: 'error', text: message });
    } finally {
      setLoading(false);
    }
  };

  const handleUseTemplatePrompt = () => {
    if (!selectedTemplateRecord) return;
    const starter = selectedTemplateRecord.description
      ? `Using the "${selectedTemplateRecord.name}" template (${selectedTemplateRecord.description}), help me with ${pageInfo?.name}: `
      : `Using the "${selectedTemplateRecord.name}" template, help me with ${pageInfo?.name}: `;
    setPrompt((prev) => (prev.trim() ? `${prev.trim()}\n${starter}` : starter));
    setShowSetup(false);
    setActiveView('chat');
    textareaRef.current?.focus();
  };

  const handleUseTemplate = () => {
    if (!selectedTemplate) return;
    const query = new URLSearchParams({
      templateId: selectedTemplate,
      context: location.pathname,
      workspaceId: workspace?.id || '',
    });
    setOpen(false);
    navigate(`/agents/new?${query.toString()}`);
  };

  const handleCreateAgent = () => {
    const query = new URLSearchParams({
      context: location.pathname,
      workspaceId: workspace?.id || '',
    });
    setOpen(false);
    navigate(`/agents/new?${query.toString()}`);
  };

  const handleOpenAgents = () => {
    setOpen(false);
    navigate('/agents');
  };

  const handleOpenComputerUse = () => {
    setOpen(false);
    navigate('/computer-use');
  };

  const isBackdropEvent = (event: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current;
    if (!dialog || event.target !== dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  const triggerButton =
    variant === 'host' ? null : variant === 'inline' ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full justify-start gap-2 border-white/10 bg-slate-900/60 text-slate-100 hover:bg-slate-800/80"
        onClick={() => setOpen(true)}
        aria-label={`Ask AI about ${pageInfo?.name}`}
      >
        <MessageSquare className="h-4 w-4 text-blue-400" />
        <span>Ask AI</span>
        {messages.length > 0 && (
          <span className="ml-auto rounded-full bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
            {messages.length}
          </span>
        )}
      </Button>
    ) : (
      <Button
        id="ai-assistant"
        type="button"
        size="lg"
        className="relative h-14 w-14 rounded-full bg-gradient-to-br from-blue-600 to-sky-500 p-0 text-white shadow-lg shadow-blue-500/25 transition-transform hover:scale-105 hover:from-blue-500 hover:to-sky-400"
        onClick={() => setOpen(true)}
        aria-label={`Ask AI about ${pageInfo?.name}`}
        title={`Ask AI about ${pageInfo?.name}`}
      >
        <Sparkles className="h-6 w-6" />
        {(messages.length > 0 || browserAgentMode) && (
          <span
            aria-hidden="true"
            className={`absolute right-1 top-1 h-2.5 w-2.5 rounded-full ring-2 ring-slate-950 ${
              browserAgentMode ? 'bg-amber-400' : 'bg-emerald-400'
            }`}
          />
        )}
      </Button>
    );

  return (
    <>
      {triggerButton}

      <dialog
        ref={dialogRef}
        aria-labelledby="ai-assist-title"
        {...({ closedby: 'any' } as Record<string, string>)}
        onPointerDown={(e) => {
          pressedOutsideRef.current = isBackdropEvent(e);
        }}
        onPointerUp={(e) => {
          if (pressedOutsideRef.current && isBackdropEvent(e)) {
            setOpen(false);
          }
          pressedOutsideRef.current = false;
        }}
        className={`ai-assist-dialog fixed z-50 flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-950/95 p-0 text-slate-100 shadow-2xl shadow-black/70 ${
          variant === 'inline'
            ? 'm-auto w-[min(540px,calc(100vw-1.5rem))] h-[min(760px,calc(100dvh-2rem))]'
            : 'm-auto sm:m-0 sm:left-auto sm:top-auto sm:right-6 sm:bottom-6 w-[min(520px,calc(100vw-1.5rem))] h-[min(760px,calc(100dvh-2rem))]'
        }`}
      >
        {open && (
          <>
            <header className="flex items-start justify-between gap-3 border-b border-white/10 bg-slate-950/90 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="ai-assist-title"
                    className="flex items-center gap-2 text-sm font-semibold text-white"
                  >
                    <Sparkles className="h-4 w-4 shrink-0 text-sky-400" />
                    AI Assist
                  </h2>
                  <span className="inline-flex max-w-[230px] items-center gap-1 truncate rounded-full border border-white/10 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-200">
                    <Lock className="h-2.5 w-2.5 shrink-0 text-sky-400" />
                    <span className="truncate">{activeModeLabel}</span>
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-400">
                  <span className="truncate max-w-[180px] text-slate-300 font-medium">
                    {pageInfo?.name}
                  </span>
                  <span aria-hidden="true">·</span>
                  {prefs.includePageContent ? (
                    <span className="inline-flex items-center gap-1">
                      <span>
                        {pageSnapshotChars > 0 ? `${pageSnapshotChars} chars` : 'Page context'}
                      </span>
                      <button
                        type="button"
                        onClick={refreshSnapshotCounts}
                        className="inline-flex items-center rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
                        aria-label="Refresh page snapshot"
                        title="Refresh page snapshot"
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ) : (
                    <span>Catalog only</span>
                  )}
                  {prefs.includePageContent && pageRedactions > 0 ? (
                    <span className="inline-flex items-center gap-0.5 text-emerald-400">
                      <ShieldCheck className="h-3 w-3" />
                      {pageRedactions} redacted
                    </span>
                  ) : null}
                  <span aria-hidden="true">·</span>
                  <span>{focusModeLabel(prefs.focusMode)}</span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {messages.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0 text-slate-400 hover:bg-white/10 hover:text-white"
                    onClick={handleClearConversation}
                    aria-label="Clear conversation"
                    title="New chat (clear conversation)"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`h-8 w-8 p-0 hover:bg-white/10 ${
                    showSetup || selectedAgent || selectedTemplate
                      ? 'text-sky-400 bg-sky-500/10'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  onClick={() => {
                    setActiveView('chat');
                    setShowSetup((v) => !v);
                  }}
                  aria-label="Toggle AI source and agent setup"
                  aria-expanded={showSetup}
                  title="AI source, models & agents"
                >
                  <Sliders className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`h-8 w-8 p-0 hover:bg-white/10 ${
                    activeView === 'feedback'
                      ? 'text-sky-400 bg-sky-500/10'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  onClick={() => setActiveView((v) => (v === 'feedback' ? 'chat' : 'feedback'))}
                  aria-label="Replace feedback"
                  aria-pressed={activeView === 'feedback'}
                  title="Replace feedback"
                >
                  <FilePenLine className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`h-8 w-8 p-0 hover:bg-white/10 ${
                    activeView === 'settings'
                      ? 'text-sky-400 bg-sky-500/10'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  onClick={() => setActiveView((v) => (v === 'settings' ? 'chat' : 'settings'))}
                  aria-label="AI Assist settings"
                  aria-pressed={activeView === 'settings'}
                  title="AI Assist settings"
                >
                  <Settings2 className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-slate-400 hover:bg-white/10 hover:text-white"
                  onClick={() => setOpen(false)}
                  aria-label="Close AI Assist"
                  title="Close (Esc)"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </header>

            {statusBanner && (
              <div
                role={statusBanner.tone === 'error' ? 'alert' : 'status'}
                className={`flex items-center justify-between gap-2 border-b px-4 py-2 text-xs ${
                  statusBanner.tone === 'error'
                    ? 'border-red-500/20 bg-red-950/50 text-red-200'
                    : 'border-emerald-500/20 bg-emerald-950/50 text-emerald-200'
                }`}
              >
                <span>{statusBanner.text}</span>
                <button
                  type="button"
                  onClick={() => setStatusBanner(null)}
                  className="rounded p-0.5 opacity-70 hover:opacity-100"
                  aria-label="Dismiss notice"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {activeView === 'settings' && (
                <AIAssistSettingsPanel
                  prefs={prefs}
                  browserAgentMode={browserAgentMode}
                  onToggleBrowserAgent={setBrowserAgentMode}
                  onPatchPrefs={patchPrefs}
                  onResetPrefs={handleResetPrefs}
                  onBackToChat={() => setActiveView('chat')}
                />
              )}

              {activeView === 'feedback' && (
                <AIAssistFeedbackPanel
                  pathname={location.pathname}
                  pageName={pageInfo?.name}
                  feedbackText={feedbackText}
                  replacementText={replacementText}
                  loading={loading}
                  onFeedbackTextChange={setFeedbackText}
                  onReplacementTextChange={setReplacementText}
                  onSubmit={() => void handleReplaceFeedback()}
                  onBackToChat={() => setActiveView('chat')}
                />
              )}

              {activeView === 'chat' && (
                <>
                  <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3">
                    {messages.length === 0 && (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3.5 text-xs text-slate-300 space-y-1.5">
                          <p className="font-medium text-slate-100">
                            Ask anything about{' '}
                            <span className="text-sky-300">{pageInfo?.name}</span>
                          </p>
                          <p className="text-slate-400 leading-relaxed">
                            {pageInfo?.description}{' '}
                            {prefs.includePageContent
                              ? 'Visible page content is attached automatically with secret redaction.'
                              : 'Only route catalog metadata is attached (enable page content in Settings for deeper context).'}
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <p className="text-[11px] font-medium text-slate-400">
                            Suggested prompts
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {starterPrompts.map((starter) => (
                              <button
                                key={starter}
                                type="button"
                                onClick={() => void handleAsk(starter)}
                                disabled={loading}
                                className="rounded-lg border border-white/10 bg-slate-900/80 px-2.5 py-1.5 text-left text-xs text-slate-200 transition-colors hover:border-sky-400/40 hover:bg-slate-800/90 hover:text-white disabled:opacity-50"
                              >
                                {starter}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {messages.map((msg) => {
                      const isOtherPage = msg.pagePath && msg.pagePath !== location.pathname;
                      return (
                        <div
                          key={msg.id}
                          className={`group flex flex-col gap-1 ${
                            msg.role === 'user' ? 'items-end' : 'items-start'
                          }`}
                        >
                          <div
                            className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                              msg.role === 'user'
                                ? 'bg-blue-600/85 text-white whitespace-pre-wrap'
                                : msg.isError
                                  ? 'w-full border border-red-500/30 bg-red-950/35 text-red-100'
                                  : 'w-full border border-white/10 bg-slate-900/85 text-slate-200'
                            }`}
                          >
                            {msg.role === 'user' ? (
                              msg.content
                            ) : (
                              <>
                                <MarkdownRenderer
                                  content={msg.content}
                                  className="text-[13px] leading-relaxed text-slate-200 [&_p]:text-[13px] [&_p]:leading-relaxed [&_p]:text-slate-200 [&_h1]:text-base [&_h1]:mb-2 [&_h2]:text-sm [&_h2]:mb-1.5 [&_h3]:text-xs [&_h3]:mb-1 [&_ul]:space-y-1 [&_ol]:space-y-1 [&_a]:text-sky-400 [&_pre]:my-2 [&_pre]:rounded-lg [&_pre]:text-xs [&_pre]:overflow-x-auto [&_table]:text-xs [&_th]:border-white/15 [&_td]:border-white/15"
                                />
                                {msg.screenshotDataUrl && (
                                  <div className="mt-2.5 space-y-1.5 border-t border-white/10 pt-2">
                                    <img
                                      src={msg.screenshotDataUrl}
                                      alt="Browser agent capture"
                                      className="max-h-40 w-full rounded-md border border-white/10 object-cover"
                                    />
                                    <button
                                      type="button"
                                      onClick={handleOpenComputerUse}
                                      className="text-[11px] font-medium text-sky-400 hover:underline"
                                    >
                                      Open /computer-use for live takeover →
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-2 px-1 text-[10px] text-slate-500">
                            {isOtherPage && msg.pageName && (
                              <span className="rounded bg-white/5 px-1.5 py-0.5 text-slate-400">
                                from {msg.pageName}
                              </span>
                            )}
                            {msg.role === 'assistant' && msg.sourceLabel && (
                              <span>{msg.sourceLabel}</span>
                            )}
                            {msg.role === 'assistant' && !msg.isError && (
                              <button
                                type="button"
                                onClick={() => void handleCopyMessage(msg)}
                                className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-slate-400 hover:bg-white/10 hover:text-slate-200"
                                aria-label="Copy response"
                              >
                                {copiedMessageId === msg.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-400" />
                                    <span className="text-emerald-400">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            )}
                            {msg.isError && msg.retryPrompt && (
                              <button
                                type="button"
                                onClick={() => void handleAsk(msg.retryPrompt)}
                                disabled={loading}
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-sky-400 hover:bg-sky-500/10"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Retry
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {loading && (
                      <div className="mr-6 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900/80 px-3.5 py-2 text-xs text-slate-300">
                        <span className="h-2 w-2 rounded-full bg-sky-400 animate-pulse" />
                        Thinking…
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </div>

                  {showSetup && (
                    <div className="max-h-[280px] overflow-y-auto overscroll-contain border-t border-white/10 bg-slate-900/60 px-4 py-3 space-y-3">
                      {!selectedAgent ? (
                        <AISourceSelector compact label="AI Source" />
                      ) : (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-500/30 bg-sky-950/30 px-2.5 py-2 text-xs">
                          <span className="truncate text-sky-200">
                            Routing via agent:{' '}
                            <strong>{selectedAgentRecord?.name || selectedAgent}</strong>
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-[11px] text-sky-300 hover:text-white"
                            onClick={() => setSelectedAgent('')}
                          >
                            Use AI Source
                          </Button>
                        </div>
                      )}

                      {!selectedAgent && selectedSource?.kind === 'fuse-connect' ? (
                        <p className="text-[11px] text-cyan-300/90">
                          Connected via Fuse Connect (#{selectedSource.fuseChannelId || 'general'})
                          — prompts route to active relay/browser agents.
                        </p>
                      ) : null}

                      {!selectedAgent && isLocalRelay && relayModels.length > 0 ? (
                        <div className="space-y-1">
                          <Label
                            htmlFor="ai-assist-relay-model"
                            className="text-[10px] text-slate-400"
                          >
                            Local relay model
                          </Label>
                          <Select value={selectedModel} onValueChange={handleModelChange}>
                            <SelectTrigger id="ai-assist-relay-model" className="h-8 text-xs">
                              <SelectValue placeholder="Select model" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectLabel>Local models</SelectLabel>
                                {relayModels.map((model) => (
                                  <SelectItem key={model} value={model}>
                                    {model}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </div>
                      ) : null}

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label
                            htmlFor="ai-assist-template"
                            className="text-[10px] text-slate-400"
                          >
                            Premade template
                          </Label>
                          <Select
                            value={selectedTemplate}
                            onValueChange={(v) =>
                              setSelectedTemplate(v === NONE_TEMPLATE_VALUE ? '' : v)
                            }
                          >
                            <SelectTrigger id="ai-assist-template" className="h-8 text-xs">
                              <SelectValue placeholder="None" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectLabel>Templates</SelectLabel>
                                <SelectItem value={NONE_TEMPLATE_VALUE}>None</SelectItem>
                                {templates.map((template) => (
                                  <SelectItem key={template.id} value={template.id}>
                                    {template.name}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="ai-assist-agent" className="text-[10px] text-slate-400">
                            Agent override
                          </Label>
                          <Select
                            value={selectedAgent}
                            onValueChange={(v) => setSelectedAgent(v === CLEAR_VALUE ? '' : v)}
                          >
                            <SelectTrigger id="ai-assist-agent" className="h-8 text-xs">
                              <SelectValue placeholder="Auto (AI Source)" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectLabel>Agents</SelectLabel>
                                <SelectItem value={CLEAR_VALUE}>Auto (use AI Source)</SelectItem>
                                {agents.map((agent) => (
                                  <SelectItem key={agent.id} value={agent.id}>
                                    {agent.name}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {selectedTemplateRecord && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-slate-950/70 p-2 text-[11px]">
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-slate-200 truncate">
                              {selectedTemplateRecord.name}
                            </p>
                            {selectedTemplateRecord.description && (
                              <p className="text-slate-400 truncate">
                                {selectedTemplateRecord.description}
                              </p>
                            )}
                          </div>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            onClick={handleUseTemplatePrompt}
                          >
                            Use in prompt
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            onClick={handleUseTemplate}
                          >
                            <Wand2 className="mr-1 h-3 w-3" />
                            Customize
                          </Button>
                        </div>
                      )}

                      <div className="flex gap-2 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="flex-1 h-8 text-xs border-white/10 bg-slate-950/60"
                          onClick={handleCreateAgent}
                        >
                          <Bot className="mr-1.5 h-3.5 w-3.5 text-sky-400" />
                          Create Agent
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="flex-1 h-8 text-xs border-white/10 bg-slate-950/60"
                          onClick={handleOpenAgents}
                        >
                          Browse Agents
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="border-t border-white/10 bg-slate-950/95 px-4 py-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSetup((v) => !v)}
                        aria-expanded={showSetup}
                        className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-white/10 bg-slate-900/90 px-2 py-1 text-[11px] text-slate-300 transition-colors hover:border-white/20 hover:text-white"
                      >
                        <Sliders className="h-3 w-3 shrink-0 text-sky-400" />
                        <span className="truncate max-w-[230px]">{activeModeLabel}</span>
                        {showSetup ? (
                          <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                        ) : (
                          <ChevronUp className="h-3 w-3 shrink-0 text-slate-400" />
                        )}
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {selectedAgent && (
                          <button
                            type="button"
                            onClick={() => setSelectedAgent('')}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-500/20"
                            aria-label="Clear selected agent"
                            title="Return to AI Source"
                          >
                            <span>Clear agent</span>
                            <X className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setBrowserAgentMode((v) => !v)}
                          aria-pressed={browserAgentMode}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors ${
                            browserAgentMode
                              ? 'border-blue-400/50 bg-blue-500/20 text-blue-200'
                              : 'border-white/10 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                          }`}
                          title="Toggle browser automation agent"
                        >
                          <Globe className="h-3 w-3" />
                          <span>Browser</span>
                        </button>
                      </div>
                    </div>

                    {browserAgentMode && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-500/25 bg-blue-950/40 px-2.5 py-1.5 text-[11px] text-blue-200">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <Globe className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                          <span className="truncate">
                            Browser agent active — tasks execute in a local/operator browser.
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setBrowserAgentMode(false)}
                          className="shrink-0 font-medium text-blue-300 hover:text-white"
                        >
                          Turn off
                        </button>
                      </div>
                    )}

                    <div className="flex items-end gap-2">
                      <label htmlFor="ai-assist-prompt" className="sr-only">
                        Prompt for {pageInfo?.name}
                      </label>
                      <textarea
                        ref={textareaRef}
                        id="ai-assist-prompt"
                        rows={1}
                        placeholder={`Ask about ${pageInfo?.name}…`}
                        value={prompt}
                        onChange={(e) => {
                          setPrompt(e.target.value);
                          resizeComposer(e.currentTarget);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            void handleAsk();
                          }
                        }}
                        disabled={loading}
                        className="min-h-[42px] max-h-[160px] flex-1 resize-none rounded-xl border border-white/15 bg-slate-900/90 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 disabled:cursor-not-allowed disabled:opacity-50"
                      />
                      <Button
                        type="button"
                        onClick={() => void handleAsk()}
                        disabled={loading || !prompt.trim()}
                        size="sm"
                        className="h-[42px] shrink-0 rounded-xl px-3.5 bg-blue-600 text-white hover:bg-blue-500"
                        aria-label="Send message"
                      >
                        <Send className="h-4 w-4" />
                        <span className="ml-1.5">{loading ? '…' : 'Ask'}</span>
                      </Button>
                    </div>

                    <p className="text-[10px] text-slate-500 flex items-center justify-between">
                      <span>Enter to send · Shift+Enter for new line</span>
                      <span>Esc to close</span>
                    </p>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
};

export default FeatureAIAssistDock;
