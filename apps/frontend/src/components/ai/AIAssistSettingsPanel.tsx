import {
  DEFAULT_AI_ASSIST_PREFS,
  type AIAssistFocusMode,
  type AIAssistPreferences,
} from '@/services/aiAssistPreferences';
import { ArrowLeft, Globe, RotateCcw } from 'lucide-react';
import React from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Textarea } from '../ui/textarea';

interface AIAssistSettingsPanelProps {
  prefs: AIAssistPreferences;
  browserAgentMode: boolean;
  onToggleBrowserAgent: (enabled: boolean) => void;
  onPatchPrefs: (patch: Partial<AIAssistPreferences>) => void;
  onResetPrefs: () => void;
  onBackToChat: () => void;
}

export const AIAssistSettingsPanel: React.FC<AIAssistSettingsPanelProps> = ({
  prefs,
  browserAgentMode,
  onToggleBrowserAgent,
  onPatchPrefs,
  onResetPrefs,
  onBackToChat,
}) => {
  return (
    <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 text-xs space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-slate-300 hover:text-white"
            onClick={onBackToChat}
          >
            <ArrowLeft className="mr-1 h-3.5 w-3.5" />
            Back to chat
          </Button>
          <span className="font-semibold text-slate-100">Settings</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-[11px] text-slate-400 hover:text-white"
          onClick={onResetPrefs}
        >
          <RotateCcw className="mr-1 h-3 w-3" />
          Reset defaults
        </Button>
      </div>

      <div className="rounded-lg border border-white/10 bg-slate-900/50 p-3 space-y-3">
        <label
          htmlFor="ai-assist-browser-agent-toggle"
          className="flex items-center justify-between gap-3 cursor-pointer text-slate-200"
        >
          <span className="flex items-center gap-2 font-medium">
            <Globe className="h-3.5 w-3.5 text-blue-400 shrink-0" />
            Browser agent mode
          </span>
          <input
            id="ai-assist-browser-agent-toggle"
            type="checkbox"
            checked={browserAgentMode}
            onChange={(e) => onToggleBrowserAgent(e.target.checked)}
            className="h-4 w-4 rounded border-white/20 bg-slate-950 accent-blue-500"
          />
        </label>
        <p className="text-[11px] leading-relaxed text-slate-400">
          Boots agent-browser, opens URLs in your message, and snapshots the page. API must run on
          the operator machine.
        </p>

        <div className="border-t border-white/10 pt-3 space-y-2.5">
          <label
            htmlFor="ai-assist-include-page-content"
            className="flex items-center justify-between gap-3 cursor-pointer text-slate-200"
          >
            <span>Include visible page content</span>
            <input
              id="ai-assist-include-page-content"
              type="checkbox"
              checked={prefs.includePageContent}
              onChange={(e) => onPatchPrefs({ includePageContent: e.target.checked })}
              className="h-4 w-4 rounded border-white/20 bg-slate-950 accent-blue-500"
            />
          </label>

          <label
            htmlFor="ai-assist-include-user-factors"
            className="flex items-center justify-between gap-3 cursor-pointer text-slate-200"
          >
            <span>Include user profile factors</span>
            <input
              id="ai-assist-include-user-factors"
              type="checkbox"
              checked={prefs.includeUserFactors}
              onChange={(e) => onPatchPrefs({ includeUserFactors: e.target.checked })}
              className="h-4 w-4 rounded border-white/20 bg-slate-950 accent-blue-500"
            />
          </label>
        </div>
      </div>

      <div className="rounded-lg border border-white/10 bg-slate-900/50 p-3 space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="ai-assist-focus-mode" className="text-[11px] text-slate-300">
            Focus mode
          </Label>
          <Select
            value={prefs.focusMode}
            onValueChange={(v) => onPatchPrefs({ focusMode: v as AIAssistFocusMode })}
          >
            <SelectTrigger id="ai-assist-focus-mode" className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="platform-dev">Platform / codebase</SelectItem>
              <SelectItem value="personal">Personal</SelectItem>
              <SelectItem value="personal-professional">Personal · Professional</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="ai-assist-temperature" className="text-[11px] text-slate-300">
              Temperature ({prefs.temperature.toFixed(2)})
            </Label>
            <input
              id="ai-assist-temperature"
              type="range"
              min={0}
              max={1.2}
              step={0.05}
              value={prefs.temperature}
              onChange={(e) => onPatchPrefs({ temperature: Number(e.target.value) })}
              className="w-full accent-blue-500"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-assist-max-tokens" className="text-[11px] text-slate-300">
              Max tokens
            </Label>
            <Input
              id="ai-assist-max-tokens"
              type="number"
              className="h-8 text-xs"
              min={256}
              max={8192}
              value={prefs.maxTokens}
              onChange={(e) =>
                onPatchPrefs({
                  maxTokens: Number(e.target.value) || DEFAULT_AI_ASSIST_PREFS.maxTokens,
                })
              }
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ai-assist-system-prompt" className="text-[11px] text-slate-300">
            Custom system prompt override (optional)
          </Label>
          <Textarea
            id="ai-assist-system-prompt"
            rows={3}
            placeholder="Leave blank to use the active focus mode prompt…"
            value={prefs.systemPromptOverride || ''}
            onChange={(e) => onPatchPrefs({ systemPromptOverride: e.target.value })}
            className="min-h-[64px] text-xs bg-slate-950/70 border-white/10"
          />
        </div>
      </div>
    </div>
  );
};
