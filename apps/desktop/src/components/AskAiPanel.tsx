import { ArrowUpRight, Loader2, Sparkles, X } from "lucide-react";
import type { AskAiResponse, PebbleItem } from "../types/pebble";
import { TYPE_META } from "../lib/theme";

interface AskAiPanelProps {
  question: string;
  response: AskAiResponse | null;
  isLoading: boolean;
  error: string | null;
  onSelectSource: (item: PebbleItem) => void;
  onClose: () => void;
}

export function AskAiPanel({
  question,
  response,
  isLoading,
  error,
  onSelectSource,
  onClose,
}: AskAiPanelProps) {
  return (
    <section className="relative rounded-2xl bg-bg-surface pebble-float overflow-hidden animate-modal-in">
      {/* Subtle luminous golden-to-coral-violet top hairline */}
      <div className="h-[2px] w-full bg-gradient-to-r from-amber-400 via-rose-400 to-violet-500 opacity-80" />

      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4 mb-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold tracking-[-0.01em] text-text-primary">
                AI 解答
              </div>
              <div className="text-[12px] text-text-tertiary truncate">
                {question}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors cursor-pointer"
            aria-label="关闭 AI 回答"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isLoading && (
          <div className="space-y-2.5 py-2">
            <div className="h-3.5 w-3/4 rounded-full bg-bg-well animate-shimmer" />
            <div className="h-3.5 w-full rounded-full bg-bg-well animate-shimmer" />
            <div className="h-3.5 w-2/3 rounded-full bg-bg-well animate-shimmer" />
          </div>
        )}

        {!isLoading && error && (
          <div className="p-3.5 rounded-xl bg-rose-500/8 text-[13px] text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        {!isLoading && !error && response && (
          <div className="space-y-4">
            <div className="text-[14px] leading-[1.72] text-text-primary whitespace-pre-wrap">
              {response.answer}
            </div>

            {response.sources.length > 0 && (
              <div className="pt-3.5 border-t border-border-subtle">
                <div className="text-[11px] font-medium text-text-tertiary mb-2.5">
                  引用自 {response.sources.length} 条收藏
                </div>
                <div className="flex flex-wrap gap-2">
                  {response.sources.map((item) => {
                    const meta = TYPE_META[item.itemType];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectSource(item)}
                        className="group inline-flex items-center gap-2 pl-2.5 pr-2 py-1.5 rounded-xl bg-bg-well hover:bg-bg-hover transition-colors cursor-pointer max-w-[260px]"
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`}
                        />
                        <span className="text-[12px] font-medium text-text-primary truncate">
                          {item.title}
                        </span>
                        <ArrowUpRight className="w-3 h-3 text-text-tertiary group-hover:text-text-primary shrink-0 transition-colors" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
