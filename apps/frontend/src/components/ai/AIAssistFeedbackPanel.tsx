import { ArrowLeft, FilePenLine } from 'lucide-react';
import React from 'react';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';

interface AIAssistFeedbackPanelProps {
  pathname: string;
  pageName?: string;
  feedbackText: string;
  replacementText: string;
  loading: boolean;
  onFeedbackTextChange: (value: string) => void;
  onReplacementTextChange: (value: string) => void;
  onSubmit: () => void;
  onBackToChat: () => void;
}

export const AIAssistFeedbackPanel: React.FC<AIAssistFeedbackPanelProps> = ({
  pathname,
  pageName,
  feedbackText,
  replacementText,
  loading,
  onFeedbackTextChange,
  onReplacementTextChange,
  onSubmit,
  onBackToChat,
}) => {
  return (
    <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 text-xs space-y-3">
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
          <span className="font-semibold text-slate-100 flex items-center gap-1.5">
            <FilePenLine className="h-3.5 w-3.5 text-blue-400" />
            Replace feedback
          </span>
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-slate-400">
        Tied to <span className="font-mono text-slate-200">{pathname}</span>
        {pageName ? ` (${pageName})` : ''} and queued for scrutiny review.
      </p>

      <div className="space-y-3 rounded-lg border border-white/10 bg-slate-900/50 p-3">
        <div className="space-y-1.5">
          <Label htmlFor="ai-assist-feedback-text" className="text-[11px] text-slate-200">
            What should change on this page?
          </Label>
          <Textarea
            id="ai-assist-feedback-text"
            rows={3}
            placeholder="Describe the copy, layout, or behavior that should be replaced…"
            value={feedbackText}
            onChange={(e) => onFeedbackTextChange(e.target.value)}
            className="min-h-[76px] text-xs bg-slate-950/70 border-white/10"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ai-assist-replacement-text" className="text-[11px] text-slate-200">
            Proposed replacement copy or behavior (optional)
          </Label>
          <Textarea
            id="ai-assist-replacement-text"
            rows={3}
            placeholder="Optional suggested copy or target behavior…"
            value={replacementText}
            onChange={(e) => onReplacementTextChange(e.target.value)}
            className="min-h-[76px] text-xs bg-slate-950/70 border-white/10"
          />
        </div>

        <Button
          type="button"
          size="sm"
          className="w-full text-xs"
          disabled={loading || !feedbackText.trim()}
          onClick={onSubmit}
        >
          {loading ? 'Submitting…' : 'Submit for scrutiny'}
        </Button>
      </div>
    </div>
  );
};
