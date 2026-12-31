import { memo, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Sparkles,
} from "lucide-react";
import type { CardDensity, PebbleItem } from "../types/pebble";
import {
  TYPE_META,
  extractDomain,
  formatRelativeTime,
  getDomainMonogram,
} from "../lib/theme";
import type { ViewMode } from "./SearchBar";
import { TypeIcon } from "./TypeIcon";

interface PebbleCardProps {
  item: PebbleItem;
  density: CardDensity;
  viewMode: ViewMode;
  matchInfo?: {
    score: number;
    matchType: "hybrid" | "fts" | "vector" | "recent";
  };
  onOpen: (item: PebbleItem) => void;
  onOpenExternal: (url: string) => void;
  onCopy: (text: string, label: string) => void;
  onReEnrich: (id: string) => void;
}

export const PebbleCard = memo(function PebbleCard({
  item,
  density,
  viewMode,
  matchInfo,
  onOpen,
  onOpenExternal,
  onCopy,
  onReEnrich,
}: PebbleCardProps) {
  const [copied, setCopied] = useState(false);
  const meta = TYPE_META[item.itemType];
  const domain = extractDomain(item.url);
  const monogram = getDomainMonogram(item.url, item.title);
  const imageSrc =
    item.imageDataUrl || (item.image?.startsWith("http") ? item.image : null);
  const isGif = Boolean(item.image?.toLowerCase().endsWith(".gif"));
  const isCompact = density === "compact";
  const isEnriching = item.status === "enriching" || item.status === "pending";

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = item.url || item.content || item.title;
    onCopy(text, item.url ? "已复制链接" : "已复制内容");
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  // -------- Hover Quick Actions Pill (zero idle GPU backdrop layer) --------
  const quickActions = (
    <div className="flex items-center gap-0.5 p-1 rounded-xl bg-white/95 dark:bg-[#1a1d24]/95 border border-black/[0.06] dark:border-white/[0.1] shadow-[0_6px_16px_-6px_rgba(0,0,0,0.22)] opacity-0 group-hover:opacity-100 transition-opacity duration-150">
      {item.url && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenExternal(item.url!);
          }}
          title="打开原链接"
          className="w-6.5 h-6.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-hover flex items-center justify-center cursor-pointer transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={handleCopy}
        title={item.url ? "复制链接" : "复制内容"}
        className="w-6.5 h-6.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-hover flex items-center justify-center cursor-pointer transition-colors"
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-emerald-500" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onReEnrich(item.id);
        }}
        title="重新 AI 解析"
        className="w-6.5 h-6.5 rounded-lg text-text-secondary hover:text-accent hover:bg-bg-hover flex items-center justify-center cursor-pointer transition-colors"
      >
        <Sparkles className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  // -------- List View Row (Linear / Raycast style) --------
  if (viewMode === "list") {
    return (
      <article
        onClick={() => onOpen(item)}
        className="pebble-card-list group px-4 py-3 rounded-xl flex items-center gap-3.5 cursor-pointer"
      >
        {imageSrc ? (
          <div className="w-12 h-9 rounded-lg overflow-hidden shrink-0 ring-1 ring-inset ring-black/8 dark:ring-white/10">
            <img
              src={imageSrc}
              alt={item.title}
              className="w-full h-full object-cover"
              loading="lazy"
              decoding="async"
            />
          </div>
        ) : (
          <div
            className={`w-9 h-9 rounded-xl shrink-0 flex items-center justify-center ${meta.tintBg}`}
          >
            <TypeIcon type={item.itemType} className="w-4 h-4" />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-[13.5px] font-medium tracking-[-0.01em] text-text-primary truncate">
              {item.title}
            </h3>
            {domain && (
              <span className="text-[11px] text-text-tertiary truncate hidden sm:inline shrink-0">
                {domain}
              </span>
            )}
            {matchInfo && matchInfo.matchType !== "recent" && (
              <span className="text-[10.5px] font-mono text-accent bg-accent-soft px-1.5 py-0.5 rounded-md tabular-nums shrink-0">
                {Math.round(matchInfo.score * 100)}%
              </span>
            )}
          </div>
          <p className="text-[12px] text-text-secondary truncate mt-0.5">
            {item.summary || item.note || item.content}
          </p>
        </div>

        <div className="hidden md:flex items-center gap-1.5 shrink-0">
          {item.tags.slice(0, 2).map((tag) => (
            <span
              key={tag}
              className="px-2 py-0.5 rounded-md bg-bg-well text-[11px] text-text-secondary"
            >
              {tag}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0 w-[108px] justify-end">
          <div className="group-hover:hidden flex items-center gap-1.5 text-[11px] text-text-tertiary tabular-nums">
            {isEnriching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
            ) : (
              <>
                <span>{item.source === "wecom" ? "微信" : "Mac"}</span>
                <span className="opacity-40">·</span>
                <span>{formatRelativeTime(item.createdAt)}</span>
              </>
            )}
          </div>
          <div className="hidden group-hover:flex">{quickActions}</div>
        </div>
      </article>
    );
  }

  // -------- Masonry Editorial Cards (mymind / Things 3 / Linear) --------
  const isImageCard = item.itemType === "image" && Boolean(imageSrc);
  const isArticle = item.itemType === "article" && !imageSrc;
  const isSnippet = item.itemType === "snippet" && !imageSrc;

  return (
    <article
      onClick={() => onOpen(item)}
      className="pebble-card group relative rounded-[18px] bg-bg-surface overflow-hidden cursor-pointer"
    >
      {/* Enriching ambient shimmer */}
      {isEnriching && (
        <div className="absolute inset-0 bg-bg-surface/30 animate-shimmer pointer-events-none z-20" />
      )}

      {/* Media Cover (clean frameless artwork — no noisy permanently stamped badges) */}
      {imageSrc && (
        <div
          className={`relative w-full overflow-hidden bg-bg-well ${
            isImageCard ? "aspect-[6/5]" : "aspect-[16/10]"
          }`}
        >
          <img
            src={imageSrc}
            alt={item.title}
            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            loading="lazy"
            decoding="async"
          />
          <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-black/6 dark:ring-white/8" />
          <div className="absolute top-2.5 right-2.5 z-10">{quickActions}</div>
          {isGif && (
            <span className="pointer-events-none absolute bottom-2 right-2 z-10 bg-black/55 text-white text-[10px] font-mono leading-none px-1.5 py-0.5 rounded-md">
              GIF
            </span>
          )}
        </div>
      )}

      {/* Card Body */}
      <div
        className={`relative ${
          isCompact ? "px-3.5 py-3" : "px-4 py-3.5"
        }`}
      >
        {/* Top Metadata Strip for non-image cards */}
        {!imageSrc && (
          <div className="flex items-center justify-between gap-2 mb-2.5 min-h-[26px]">
            <div className="flex items-center gap-2 min-w-0">
              {item.itemType === "website" || item.itemType === "software" ? (
                <>
                  <span
                    className={`w-6 h-6 rounded-[7px] flex items-center justify-center text-[11px] font-semibold shrink-0 ${meta.tintBg}`}
                  >
                    {monogram}
                  </span>
                  <span className="text-[11.5px] font-medium text-text-secondary truncate">
                    {domain || meta.label}
                  </span>
                </>
              ) : (
                <>
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`}
                  />
                  <span className="text-[11px] font-medium text-text-tertiary tracking-wide">
                    {domain ? `${meta.label} · ${domain}` : meta.label}
                  </span>
                </>
              )}
            </div>

            <div className="shrink-0">{quickActions}</div>
          </div>
        )}

        {/* Snippet inset well */}
        {isSnippet && item.content && (
          <pre
            className={`mb-3 rounded-xl bg-bg-well px-3 py-2.5 font-mono text-[11.5px] leading-[1.6] text-text-primary/90 overflow-x-auto whitespace-pre-wrap break-words ring-1 ring-inset ring-black/[0.04] dark:ring-white/[0.05] ${
              isCompact ? "line-clamp-3" : "line-clamp-5"
            }`}
          >
            {item.content}
          </pre>
        )}

        {/* Article editorial vertical accent bar */}
        {isArticle ? (
          <div className="flex gap-3">
            <span
              className={`w-[2.5px] rounded-full shrink-0 mt-1 mb-0.5 ${meta.accentBar}`}
            />
            <div className="min-w-0 flex-1">
              <h3
                className={`font-display font-semibold tracking-[-0.018em] text-text-primary leading-[1.35] ${
                  isCompact ? "text-[14px]" : "text-[15.5px]"
                }`}
              >
                {item.title}
              </h3>
              {(item.summary || item.note) && (
                <p
                  className={`mt-2 text-text-secondary leading-[1.6] ${
                    isCompact ? "text-[12px] line-clamp-2" : "text-[13px] line-clamp-3"
                  }`}
                >
                  {item.summary || item.note}
                </p>
              )}
            </div>
          </div>
        ) : (
          <>
            <h3
              className={`font-display font-semibold tracking-[-0.015em] text-text-primary leading-[1.38] ${
                isCompact ? "text-[13.5px]" : "text-[14.5px]"
              }`}
            >
              {item.title}
            </h3>

            {(item.summary || item.note) && !isImageCard && (
              <p
                className={`mt-1.5 text-text-secondary leading-[1.58] ${
                  isCompact
                    ? "text-[12px] line-clamp-2"
                    : "text-[12.5px] line-clamp-3"
                }`}
              >
                {item.summary || item.note}
              </p>
            )}
          </>
        )}

        {/* Quiet hairline-free tags */}
        {item.tags.length > 0 && !isImageCard && (
          <div className="mt-3 flex items-center flex-wrap gap-1.5">
            {item.tags.slice(0, isCompact ? 2 : 3).map((tag) => (
              <span
                key={tag}
                className="px-2 py-[3px] rounded-md bg-bg-well text-text-secondary text-[11px] truncate max-w-[120px]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* Airy borderless footer metadata */}
        <div className="mt-3 flex items-center justify-between text-[11px] text-text-tertiary">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="shrink-0">
              {item.source === "wecom" ? "微信" : "Mac"}
            </span>
            <span className="opacity-35">·</span>
            <span className="truncate tabular-nums">
              {formatRelativeTime(item.createdAt)}
            </span>
            {matchInfo && matchInfo.matchType !== "recent" && (
              <>
                <span className="opacity-35">·</span>
                <span className="font-mono text-accent tabular-nums">
                  {Math.round(matchInfo.score * 100)}%
                </span>
              </>
            )}
          </div>

          {isEnriching ? (
            <span className="inline-flex items-center gap-1 text-accent font-medium shrink-0">
              <Loader2 className="w-3 h-3 animate-spin" />
              整理中
            </span>
          ) : item.status === "error" ? (
            <span className="text-rose-500 font-medium shrink-0">需重试</span>
          ) : isImageCard && item.tags[0] ? (
            <span className="text-text-tertiary truncate max-w-[90px]">
              #{item.tags[0]}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
});
