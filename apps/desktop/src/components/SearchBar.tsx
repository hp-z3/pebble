import { forwardRef, useState } from "react";
import { ChevronDown, Hash, Search, Sparkles, X } from "lucide-react";
import type { ItemType, VaultStats } from "../types/pebble";
import { ITEM_TYPE_ORDER, TYPE_META } from "../lib/theme";
import { PebbleLogo } from "./PebbleLogo";

export type SearchMode = "search" | "ask";
export type ViewMode = "masonry" | "list";

interface SearchBarProps {
  query: string;
  mode: SearchMode;
  stats: VaultStats;
  selectedType: ItemType | null;
  selectedTag: string | null;
  isLoading: boolean;
  resultCount: number;
  onQueryChange: (q: string) => void;
  onModeChange: (mode: SearchMode) => void;
  onSelectType: (type: ItemType | null) => void;
  onSelectTag: (tag: string | null) => void;
  onSubmitAsk: (overrideQuery?: string) => void;
  onResetAll: () => void;
  onClearAll: () => void;
}

const ASK_PROMPTS = [
  "💡 找个配色或设计工具",
  "⚡️ 之前存过什么效率软件",
  "✨ 总结最近收集的好点子",
];

export const SearchBar = forwardRef<HTMLInputElement, SearchBarProps>(
  function SearchBar(
    {
      query,
      mode,
      stats,
      selectedType,
      selectedTag,
      isLoading,
      resultCount,
      onQueryChange,
      onModeChange,
      onSelectType,
      onSelectTag,
      onSubmitAsk,
      onResetAll,
      onClearAll,
    },
    ref
  ) {
    const [tagsOpen, setTagsOpen] = useState(false);
    const hasFilters = Boolean(selectedType || selectedTag);
    const allTags = stats.tags;

    return (
      <section className="px-6 sm:px-10 pt-3 pb-7">
        <div className="max-w-[780px] mx-auto flex flex-col items-center">
          {/* Delicate Centered Brand Lockup */}
          <button
            type="button"
            onClick={onResetAll}
            title={`共 ${stats.total} 个灵感 · 点击回到全部`}
            className="group flex items-center justify-center gap-2.5 mb-5 cursor-pointer rounded-2xl px-2 py-1 hover:bg-bg-hover/50 transition-colors select-none"
          >
            <PebbleLogo className="w-8 h-8 shrink-0" lit={isLoading} />
            <span className="font-display text-[19px] font-semibold tracking-[-0.025em] text-text-primary leading-none">
              Pebble
            </span>
          </button>

          {/* Centered Sculpted Hero Command Pill */}
          <div
            className={`w-full max-w-[640px] h-[52px] pl-4.5 pr-1.5 rounded-[20px] bg-bg-surface/96 backdrop-blur-xl flex items-center gap-2.5 ${
              mode === "ask"
                ? "pebble-command-pill-ask"
                : "pebble-command-pill"
            }`}
          >
            {mode === "ask" ? (
              <Sparkles
                className={`w-[18px] h-[18px] shrink-0 text-amber-500 transition-transform ${
                  isLoading ? "animate-pulse scale-110" : ""
                }`}
              />
            ) : (
              <Search className="w-[18px] h-[18px] shrink-0 text-text-tertiary" />
            )}

            <input
              ref={ref}
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && mode === "ask" && query.trim()) {
                  e.preventDefault();
                  onSubmitAsk();
                }
              }}
              placeholder={
                mode === "ask"
                  ? "直接问 AI：比如「之前存过哪个好用的免费配色工具？」"
                  : "脑子里闪过什么？搜搜标题、标签、场景或随手记…"
              }
              className="flex-1 bg-transparent text-[14.5px] tracking-[-0.01em] text-text-primary placeholder:text-text-tertiary focus:outline-none min-w-0"
            />

            {query && (
              <button
                type="button"
                onClick={() => onQueryChange("")}
                className="p-1.5 rounded-full text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors cursor-pointer"
                aria-label="清空"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {mode === "search" ? (
              <kbd className="hidden sm:inline-flex items-center px-1.5 h-5 rounded-[6px] bg-bg-well text-[10px] font-mono text-text-tertiary shrink-0 mr-1">
                ⌘K
              </kbd>
            ) : (
              <button
                type="button"
                onClick={() => onSubmitAsk()}
                disabled={!query.trim() || isLoading}
                className="pebble-btn-primary px-3 h-8 rounded-[12px] text-[12px] font-semibold text-accent-text disabled:opacity-40 cursor-pointer shrink-0 mr-0.5"
              >
                {isLoading ? "思考中…" : "提问 ↵"}
              </button>
            )}

            {/* Embedded compact segmented switcher */}
            <div className="p-[3px] rounded-[13px] bg-bg-well flex items-center shrink-0">
              <button
                type="button"
                onClick={() => onModeChange("search")}
                className={`h-8 px-2.5 rounded-[10px] text-[12px] font-medium transition-all cursor-pointer ${
                  mode === "search"
                    ? "bg-white dark:bg-white/[0.12] text-text-primary pebble-nav-active"
                    : "text-text-tertiary hover:text-text-primary"
                }`}
              >
                检索
              </button>
              <button
                type="button"
                onClick={() => onModeChange("ask")}
                className={`h-8 px-2.5 rounded-[10px] text-[12px] font-medium transition-all cursor-pointer flex items-center gap-1 ${
                  mode === "ask"
                    ? "bg-white dark:bg-white/[0.12] text-accent pebble-nav-active"
                    : "text-text-tertiary hover:text-text-primary"
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>问 AI</span>
              </button>
            </div>
          </div>

          {/* One-click inspiration prompts when Ask AI input is empty */}
          {mode === "ask" && !query.trim() && (
            <div className="mt-3 flex items-center justify-center flex-wrap gap-2">
              {ASK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => {
                    onQueryChange(prompt);
                    onSubmitAsk(prompt);
                  }}
                  className="px-3 py-1 rounded-full text-[11.5px] text-text-secondary bg-bg-surface/90 pebble-nav-active hover:text-text-primary hover:-translate-y-0.5 transition-all cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          {/* Centered Horizontal Filter Ribbon */}
          <div className="mt-4 flex items-center justify-center flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onSelectType(null)}
              className={`h-8 px-3 rounded-full text-[12.5px] transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                selectedType === null
                  ? "bg-bg-surface text-text-primary font-semibold pebble-nav-active"
                  : "text-text-secondary hover:text-text-primary hover:bg-bg-hover"
              }`}
            >
              <span>全部</span>
              <span className="text-[11px] tabular-nums text-text-tertiary font-normal">
                {stats.total}
              </span>
            </button>

            {ITEM_TYPE_ORDER.map((type) => {
              const meta = TYPE_META[type];
              const count = stats.byType[type] ?? 0;
              const active = selectedType === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => onSelectType(active ? null : type)}
                  className={`h-8 px-3 rounded-full text-[12.5px] transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? "bg-bg-surface text-text-primary font-semibold pebble-nav-active"
                      : "text-text-secondary hover:text-text-primary hover:bg-bg-hover"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full transition-transform ${
                      active ? "scale-125" : "opacity-80"
                    } ${meta.dotClass}`}
                  />
                  <span>{meta.label}</span>
                  <span className="text-[11px] tabular-nums text-text-tertiary font-normal">
                    {count}
                  </span>
                </button>
              );
            })}

            <span className="w-px h-3.5 bg-border-subtle mx-1 hidden sm:inline-block" />

            {/* Sleek # 标签 Dropdown Toggle */}
            <button
              type="button"
              onClick={() => setTagsOpen((v) => !v)}
              className={`h-8 px-3 rounded-full text-[12.5px] transition-all cursor-pointer inline-flex items-center gap-1 ${
                selectedTag || tagsOpen
                  ? "bg-bg-surface text-text-primary font-medium pebble-nav-active"
                  : "text-text-secondary hover:text-text-primary hover:bg-bg-hover"
              }`}
            >
              <Hash className="w-3.5 h-3.5 text-text-tertiary" />
              <span className="truncate max-w-[110px]">
                {selectedTag || "标签"}
              </span>
              {!selectedTag && allTags.length > 0 && (
                <span className="text-[11px] tabular-nums text-text-tertiary font-normal ml-0.5">
                  {allTags.length}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-text-tertiary transition-transform duration-200 ${
                  tagsOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {selectedTag && (
              <button
                type="button"
                onClick={() => onSelectTag(null)}
                title="清除标签筛选"
                className="w-6 h-6 rounded-full bg-bg-well text-text-tertiary hover:text-text-primary flex items-center justify-center cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Centered Floating Tag Cloud Tray */}
          {tagsOpen && (
            <div className="mt-3 w-full max-w-[680px] p-3 rounded-2xl bg-bg-surface/95 backdrop-blur-2xl pebble-float border border-border-subtle animate-modal-in">
              {allTags.length === 0 ? (
                <div className="text-center py-2 text-[12px] text-text-tertiary">
                  收藏灵感后将自动生成 AI 标签
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {allTags.map(({ tag, count }) => {
                    const active = selectedTag === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          onSelectTag(active ? null : tag);
                          setTagsOpen(false);
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] transition-all cursor-pointer ${
                          active
                            ? "bg-accent text-accent-text font-medium"
                            : "bg-bg-well text-text-secondary hover:text-text-primary hover:bg-bg-hover"
                        }`}
                      >
                        <span className="opacity-55 font-mono text-[11px]">#</span>
                        <span>{tag}</span>
                        <span className="text-[10.5px] tabular-nums opacity-60">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Subtle contextual result hint when searching/filtering */}
          {(query.trim() || hasFilters) && (
            <div className="mt-2.5 flex items-center gap-2 text-[11.5px] text-text-tertiary">
              <span className="tabular-nums">
                {mode === "ask"
                  ? "语义问答 · 附引用来源"
                  : `匹配到 ${resultCount} 个灵感`}
              </span>
              {hasFilters && (
                <>
                  <span className="opacity-40">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setTagsOpen(false);
                    }}
                    className="hover:text-text-primary cursor-pointer"
                  >
                    清除筛选
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }
);
