import { ArrowUp, LayoutGrid, List, Plus, RefreshCw, Settings } from "lucide-react";
import type { SyncStatus } from "../types/pebble";
import { formatRelativeTime } from "../lib/theme";
import type { ViewMode } from "./SearchBar";

interface FloatingDockProps {
  syncStatus: SyncStatus | null;
  isSyncing: boolean;
  viewMode: ViewMode;
  showScrollTop: boolean;
  onQuickAdd: () => void;
  onToggleViewMode: () => void;
  onSyncNow: () => void;
  onOpenSettings: () => void;
  onScrollTop: () => void;
}

/**
 * Razor-sleek centered bottom Dynamic Island action dock.
 * Houses primary capture + compact view, sync, settings, and scroll-top controls.
 */
export function FloatingDock({
  syncStatus,
  isSyncing,
  viewMode,
  showScrollTop,
  onQuickAdd,
  onToggleViewMode,
  onSyncNow,
  onOpenSettings,
  onScrollTop,
}: FloatingDockProps) {
  const syncing = isSyncing || Boolean(syncStatus?.isSyncing);

  const syncDotClass = syncStatus?.lastError
    ? "bg-rose-500"
    : syncStatus && syncStatus.pendingChanges > 0
      ? "bg-amber-500"
      : syncStatus?.configured
        ? "bg-emerald-500"
        : "bg-text-tertiary/60";

  const syncTooltip = syncing
    ? "正在同步 Git 仓库…"
    : syncStatus?.lastError
      ? `同步异常：${syncStatus.lastError}（点击重试）`
      : syncStatus && syncStatus.pendingChanges > 0
        ? `${syncStatus.pendingChanges} 项待同步（点击立即同步）`
        : syncStatus?.configured
          ? `已同步 · ${formatRelativeTime(syncStatus.lastSyncedAt)}`
          : "未配置远端，点击同步";

  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 select-none">
      <div className="flex items-center gap-1 p-1.5 rounded-full bg-bg-surface/95 dark:bg-bg-surface/92 backdrop-blur-2xl pebble-float border border-border-subtle">
        {/* Primary luminous warm capture CTA */}
        <button
          type="button"
          onClick={onQuickAdd}
          className="pebble-btn-primary h-9 pl-3.5 pr-2.5 rounded-full inline-flex items-center gap-2 text-[13px] font-semibold text-accent-text cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.7]" />
          <span>记个灵感</span>
          <kbd className="px-1.5 py-[1px] rounded-full bg-black/10 text-[10px] font-mono leading-tight opacity-85">
            ⌘N
          </kbd>
        </button>

        <span className="w-px h-4 bg-border-subtle mx-0.5" />

        {/* Single smart View Mode toggle */}
        <button
          type="button"
          onClick={onToggleViewMode}
          title={viewMode === "masonry" ? "切换为列表视图" : "切换为瀑布流"}
          className="w-9 h-9 rounded-full inline-flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors cursor-pointer"
        >
          {viewMode === "masonry" ? (
            <List className="w-[15px] h-[15px]" />
          ) : (
            <LayoutGrid className="w-[15px] h-[15px]" />
          )}
        </button>

        {/* Single Git Sync icon with tiny corner status dot */}
        <button
          type="button"
          onClick={onSyncNow}
          disabled={syncing}
          title={syncTooltip}
          className="relative w-9 h-9 rounded-full inline-flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors cursor-pointer disabled:opacity-60"
        >
          <RefreshCw
            className={`w-[15px] h-[15px] ${syncing ? "animate-spin text-accent" : ""}`}
          />
          {!syncing && (
            <span
              className={`absolute top-2 right-2 w-1.5 h-1.5 rounded-full ring-2 ring-bg-surface ${syncDotClass}`}
            />
          )}
        </button>

        {/* Settings */}
        <button
          type="button"
          onClick={onOpenSettings}
          title="设置 (⌘,)"
          className="w-9 h-9 rounded-full inline-flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors cursor-pointer"
        >
          <Settings className="w-[15px] h-[15px]" />
        </button>

        {/* Optional subtle scroll-to-top button when scrolled */}
        {showScrollTop && (
          <>
            <span className="w-px h-4 bg-border-subtle mx-0.5" />
            <button
              type="button"
              onClick={onScrollTop}
              title="回到顶部"
              className="w-8 h-9 rounded-full inline-flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors cursor-pointer"
            >
              <ArrowUp className="w-[15px] h-[15px]" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
