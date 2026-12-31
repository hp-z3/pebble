import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Settings, Sparkles } from "lucide-react";
import type {
  AppConfig,
  AskAiResponse,
  CaptureInput,
  ItemType,
  PebbleItem,
  SearchHit,
  SyncStatus,
  VaultStats,
} from "./types/pebble";
import {
  askAi,
  captureItem,
  deleteItem,
  getConfig,
  getItem,
  getStats,
  getSyncStatus,
  listItems,
  openExternalUrl,
  reEnrichItem,
  saveConfig,
  searchItems,
  subscribeItemUpdated,
  syncNow,
  updateItem,
} from "./lib/api";
import { INITIAL_MOCK_CONFIG } from "./lib/mockData";
import { applyThemeAndAccent } from "./lib/theme";
import { SearchBar, type SearchMode, type ViewMode } from "./components/SearchBar";
import { FloatingDock } from "./components/FloatingDock";
import { AskAiPanel } from "./components/AskAiPanel";
import { PebbleCard } from "./components/PebbleCard";
import { DetailDrawer } from "./components/DetailDrawer";
import { QuickAddModal } from "./components/QuickAddModal";
import { SettingsModal } from "./components/SettingsModal";
import { PebbleLogo } from "./components/PebbleLogo";

interface ToastState {
  message: string;
  tone: "info" | "success" | "error";
}

const PAGE_SIZE = 24;

function getColumnCount(width: number, density: AppConfig["cardDensity"]): number {
  const compact = density === "compact";
  if (width < 640) return 1;
  if (width < 1024) return 2;
  if (width < 1280) return compact ? 4 : 3;
  return compact ? 5 : 4;
}

export function App() {
  const [config, setConfig] = useState<AppConfig>(INITIAL_MOCK_CONFIG);
  const [stats, setStats] = useState<VaultStats>({
    total: 0,
    byType: {},
    tags: [],
  });
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [items, setItems] = useState<PebbleItem[]>([]);
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null);

  const [selectedType, setSelectedType] = useState<ItemType | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchMode, setSearchMode] = useState<SearchMode>("search");
  const [viewMode, setViewMode] = useState<ViewMode>("masonry");
  const [isSearching, setIsSearching] = useState(false);

  const [askQuestion, setAskQuestion] = useState("");
  const [askResponse, setAskResponse] = useState<AskAiResponse | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  const [activeItem, setActiveItem] = useState<PebbleItem | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [windowWidth, setWindowWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280
  );
  const [toast, setToast] = useState<ToastState | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const activeItemIdRef = useRef<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (message: string, tone: ToastState["tone"] = "info") => {
      setToast({ message, tone });
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 2400);
    },
    []
  );

  // Reset incremental page window whenever filters or query change
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [selectedType, selectedTag, query]);

  // Track viewport width for reliable JS grid-column masonry (avoids WKWebView CSS columns bugs)
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Apply theme & accent + listen for OS preference changes
  useEffect(() => {
    applyThemeAndAccent(config.theme, config.accent);
    if (config.theme !== "system") return;

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => applyThemeAndAccent("system", config.accent);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [config.theme, config.accent]);

  const refreshStatsAndSync = useCallback(async () => {
    try {
      const [nextStats, nextSync] = await Promise.all([
        getStats(),
        getSyncStatus(),
      ]);
      setStats(nextStats);
      setSyncStatus(nextSync);
    } catch (err) {
      console.error("Failed to refresh stats/sync:", err);
    }
  }, []);

  const reloadItems = useCallback(
    async (type = selectedType, tag = selectedTag) => {
      try {
        const list = await listItems({
          itemType: type ?? undefined,
          tag: tag ?? undefined,
          limit: 120,
        });
        setItems(list);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "加载灵感列表失败",
          "error"
        );
      }
    },
    [selectedType, selectedTag, showToast]
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [cfg, list, nextStats, nextSync] = await Promise.all([
          getConfig(),
          listItems({ limit: 120 }),
          getStats(),
          getSyncStatus(),
        ]);
        if (!mounted) return;
        setConfig(cfg);
        setItems(list);
        setStats(nextStats);
        setSyncStatus(nextSync);
      } catch (err) {
        if (mounted) {
          showToast(
            err instanceof Error ? err.message : "初始化失败",
            "error"
          );
        }
      } finally {
        if (mounted) setIsBootstrapping(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [showToast]);

  useEffect(() => {
    if (isBootstrapping) return;
    void reloadItems(selectedType, selectedTag);
  }, [selectedType, selectedTag, isBootstrapping, reloadItems]);

  // Debounced hybrid search
  useEffect(() => {
    if (searchMode !== "search" || !query.trim()) {
      setSearchHits(null);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const hits = await searchItems({
          query: query.trim(),
          itemType: selectedType ?? undefined,
          tag: selectedTag ?? undefined,
          limit: 50,
        });
        if (!cancelled) setSearchHits(hits);
      } catch (err) {
        if (!cancelled) {
          showToast(
            err instanceof Error ? err.message : "搜索失败",
            "error"
          );
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, searchMode, selectedType, selectedTag, showToast]);

  // Live updates when background AI enrichment finishes
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void subscribeItemUpdated((updated) => {
      setItems((prev) => {
        const exists = prev.some((i) => i.id === updated.id);
        if (exists) {
          return prev.map((i) => (i.id === updated.id ? updated : i));
        }
        return [updated, ...prev];
      });
      setSearchHits((prev) =>
        prev
          ? prev.map((hit) =>
              hit.item.id === updated.id ? { ...hit, item: updated } : hit
            )
          : prev
      );
      setActiveItem((prev) =>
        prev && prev.id === updated.id ? updated : prev
      );
      void refreshStatsAndSync();
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, [refreshStatsAndSync]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (mod && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setQuickAddOpen(true);
      } else if (mod && e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      } else if (e.key === "Escape") {
        if (quickAddOpen) setQuickAddOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (activeItem) setActiveItem(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [quickAddOpen, settingsOpen, activeItem]);

  const displayedCards = useMemo<
    Array<{
      item: PebbleItem;
      matchInfo?: { score: number; matchType: SearchHit["matchType"] };
    }>
  >(() => {
    if (searchMode === "search" && query.trim() && searchHits) {
      return searchHits.map((hit) => ({
        item: hit.item,
        matchInfo: { score: hit.score, matchType: hit.matchType },
      }));
    }
    return items.map((item) => ({ item }));
  }, [searchMode, query, searchHits, items]);

  const handleAskSubmit = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) return;
    setAskQuestion(q);
    setAskError(null);
    setAskResponse(null);
    setIsAsking(true);
    try {
      const resp = await askAi(q, 5);
      setAskResponse(resp);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsAsking(false);
    }
  };

  const handleCapture = async (input: CaptureInput) => {
    try {
      const created = await captureItem(input);
      setItems((prev) =>
        prev.some((i) => i.id === created.id)
          ? prev.map((i) => (i.id === created.id ? created : i))
          : [created, ...prev]
      );
      showToast("💡 已收下，正在后台整理", "success");
      void refreshStatsAndSync();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存失败", "error");
      throw err;
    }
  };

  const handleSaveItem = async (params: {
    id: string;
    title: string;
    summary: string;
    tags: string[];
    useCases: string[];
    note: string;
  }) => {
    try {
      const updated = await updateItem(params);
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      setSearchHits((prev) =>
        prev
          ? prev.map((h) =>
              h.item.id === updated.id ? { ...h, item: updated } : h
            )
          : prev
      );
      setActiveItem(updated);
      showToast("已保存修改", "success");
      void refreshStatsAndSync();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存失败", "error");
      throw err;
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await deleteItem(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
      setSearchHits((prev) =>
        prev ? prev.filter((h) => h.item.id !== id) : prev
      );
      setActiveItem(null);
      showToast("已删除灵感", "info");
      void refreshStatsAndSync();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const handleReEnrich = useCallback(
    async (id: string) => {
      try {
        const updated = await reEnrichItem(id);
        setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
        setActiveItem((prev) =>
          prev && prev.id === updated.id ? updated : prev
        );
        showToast("已重新触发 AI 解析", "info");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "重新解析失败", "error");
      }
    },
    [showToast]
  );

  const handleReEnrichCard = useCallback(
    (id: string) => {
      void handleReEnrich(id);
    },
    [handleReEnrich]
  );

  const handleSyncNow = async () => {
    setIsSyncing(true);
    try {
      const next = await syncNow();
      setSyncStatus(next);
      if (next.lastError) {
        showToast(`同步失败：${next.lastError}`, "error");
      } else {
        showToast("Git 仓库同步完成", "success");
      }
      await reloadItems();
      void refreshStatsAndSync();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "同步失败", "error");
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveConfig = async (nextConfig: AppConfig) => {
    try {
      const saved = await saveConfig(nextConfig);
      setConfig(saved);
      showToast("设置已保存", "success");
      void refreshStatsAndSync();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存设置失败", "error");
      throw err;
    }
  };

  const handleCopy = useCallback(
    (text: string, label: string) => {
      void navigator.clipboard
        .writeText(text)
        .then(() => showToast(label, "success"))
        .catch(() => showToast("复制失败，请检查剪贴板权限", "error"));
    },
    [showToast]
  );

  const handleOpenExternal = useCallback(
    (url: string) => {
      void openExternalUrl(url).catch((err) => {
        showToast(err instanceof Error ? err.message : "打开链接失败", "error");
      });
    },
    [showToast]
  );

  const handleOpenItem = useCallback((item: PebbleItem) => {
    activeItemIdRef.current = item.id;
    setActiveItem(item);
    void getItem(item.id)
      .then((fullItem) => {
        if (activeItemIdRef.current === item.id) {
          setActiveItem(fullItem);
        }
      })
      .catch(() => {
        // Keep the already-displayed summary card open on transient errors
      });
  }, []);

  const handleCloseDrawer = useCallback(() => {
    activeItemIdRef.current = null;
    setActiveItem(null);
  }, []);

  const visibleEntries = useMemo(
    () => displayedCards.slice(0, visibleCount),
    [displayedCards, visibleCount]
  );
  const hasMore = displayedCards.length > visibleCount;

  // Seamless infinite scroll expansion (+24 cards per batch)
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) => prev + PAGE_SIZE);
        }
      },
      {
        root: scrollContainerRef.current,
        rootMargin: "400px",
      }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, visibleCount, viewMode]);

  const columnCount = getColumnCount(windowWidth, config.cardDensity);
  const masonryColumns = useMemo(() => {
    type CardEntry = (typeof displayedCards)[number];
    const cols: CardEntry[][] = Array.from({ length: columnCount }, () => []);
    visibleEntries.forEach((entry, index) => {
      cols[index % columnCount].push(entry);
    });
    return cols;
  }, [visibleEntries, columnCount]);
  const masonryGapClass = config.cardDensity === "compact" ? "gap-4" : "gap-5";

  const showEmptyVault = !isBootstrapping && stats.total === 0 && !query.trim();
  const showEmptyFiltered =
    !isBootstrapping &&
    !showEmptyVault &&
    displayedCards.length === 0 &&
    !isSearching;

  return (
    <div
      ref={scrollContainerRef}
      onScroll={(e) => {
        setShowScrollTop(e.currentTarget.scrollTop > 220);
      }}
      className="pebble-canvas-ambient h-screen w-screen overflow-y-auto bg-bg-base text-text-primary relative"
    >
      {/* Pure empty draggable top strip — traffic lights breathe in open space */}
      <div data-tauri-drag-region className="h-7 w-full shrink-0 select-none" />

      {/* Centered Hero Brand Lockup + Spotlight Command & Filter Stage */}
      <SearchBar
        ref={searchInputRef}
        query={query}
        mode={searchMode}
        stats={stats}
        selectedType={selectedType}
        selectedTag={selectedTag}
        isLoading={isSearching || isAsking}
        resultCount={displayedCards.length}
        onQueryChange={setQuery}
        onModeChange={(nextMode) => {
          setSearchMode(nextMode);
          if (nextMode === "search") {
            setAskResponse(null);
            setAskError(null);
          }
        }}
        onSelectType={setSelectedType}
        onSelectTag={setSelectedTag}
        onSubmitAsk={(overrideQuery) => void handleAskSubmit(overrideQuery)}
        onResetAll={() => {
          setQuery("");
          setSelectedType(null);
          setSelectedTag(null);
          setAskResponse(null);
          setAskError(null);
          scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        }}
        onClearAll={() => {
          setSelectedType(null);
          setSelectedTag(null);
        }}
      />

      {/* Full-Bleed Open Canvas Masonry Wall */}
      <main className="max-w-[1380px] mx-auto px-6 sm:px-10 pb-28 space-y-6">
        {/* Ask AI Answer Panel */}
        {(isAsking || askResponse || askError) && (
          <div className="max-w-[820px] mx-auto">
            <AskAiPanel
              question={askQuestion}
              response={askResponse}
              isLoading={isAsking}
              error={askError}
              onSelectSource={handleOpenItem}
              onClose={() => {
                setAskResponse(null);
                setAskError(null);
                setAskQuestion("");
              }}
            />
          </div>
        )}

        {/* Empty Vault State */}
        {showEmptyVault && (
          <div className="py-20 flex flex-col items-center justify-center text-center max-w-md mx-auto">
            <PebbleLogo className="w-16 h-16 mb-5" lit />
            <h2 className="font-display text-[21px] font-semibold tracking-[-0.02em] text-text-primary mb-2">
              等待你的第一个灵光一闪
            </h2>
            <p className="text-[13.5px] text-text-secondary leading-[1.68] mb-6">
              丢个酷网站、宝藏软件、灵感截图或随手想法进来，AI 会自动帮你整理摘要与使用场景，全部以纯净 Markdown 存在你的 Git 仓库里。
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setQuickAddOpen(true)}
                className="pebble-btn-primary inline-flex items-center gap-1.5 px-4 h-9.5 rounded-full text-accent-text text-[13px] font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                记个灵感
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 h-9.5 rounded-full bg-bg-surface pebble-nav-active text-[13px] font-medium text-text-primary cursor-pointer hover:bg-bg-hover transition-colors"
              >
                <Settings className="w-4 h-4 opacity-75" />
                配置仓库与 AI
              </button>
            </div>
          </div>
        )}

        {/* Empty Filter / Search State */}
        {showEmptyFiltered && (
          <div className="py-20 flex flex-col items-center justify-center text-center">
            <div className="w-11 h-11 rounded-2xl bg-bg-surface pebble-nav-active flex items-center justify-center text-amber-500 mb-3">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="text-[14px] font-medium text-text-primary mb-1">
              没有找到匹配的灵感
            </div>
            <div className="text-[12.5px] text-text-tertiary mb-4">
              换个关键词、清除筛选，或切换「问 AI」语义找找看
            </div>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSelectedType(null);
                setSelectedTag(null);
              }}
              className="px-4 h-8 rounded-full bg-bg-surface pebble-nav-active text-[12px] font-medium text-text-primary cursor-pointer hover:bg-bg-hover transition-colors"
            >
              重置筛选
            </button>
          </div>
        )}

        {/* Gallery Masonry (JS Grid-Column tracks — WKWebView safe) / Centered List */}
        {visibleEntries.length > 0 &&
          (viewMode === "masonry" ? (
            <div
              className={`grid items-start ${masonryGapClass}`}
              style={{
                gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
              }}
            >
              {masonryColumns.map((colItems, colIdx) => (
                <div
                  key={colIdx}
                  className={`min-w-0 flex flex-col ${masonryGapClass}`}
                >
                  {colItems.map(({ item, matchInfo }) => (
                    <PebbleCard
                      key={item.id}
                      item={item}
                      density={config.cardDensity}
                      viewMode="masonry"
                      matchInfo={matchInfo}
                      onOpen={handleOpenItem}
                      onOpenExternal={handleOpenExternal}
                      onCopy={handleCopy}
                      onReEnrich={handleReEnrichCard}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="max-w-[820px] mx-auto space-y-1">
              {visibleEntries.map(({ item, matchInfo }) => (
                <PebbleCard
                  key={item.id}
                  item={item}
                  density={config.cardDensity}
                  viewMode="list"
                  matchInfo={matchInfo}
                  onOpen={handleOpenItem}
                  onOpenExternal={handleOpenExternal}
                  onCopy={handleCopy}
                  onReEnrich={handleReEnrichCard}
                />
              ))}
            </div>
          ))}

        {/* Incremental Scroll Sentinel */}
        {hasMore && (
          <div
            ref={sentinelRef}
            className="pt-2 pb-4 flex items-center justify-center text-[11.5px] text-text-tertiary tabular-nums"
          >
            已展示 {visibleEntries.length} / {displayedCards.length} 条，下拉加载更多…
          </div>
        )}
      </main>

      {/* Razor-sleek Centered Bottom Dynamic Island Dock */}
      <FloatingDock
        syncStatus={syncStatus}
        isSyncing={isSyncing}
        viewMode={viewMode}
        showScrollTop={showScrollTop}
        onQuickAdd={() => setQuickAddOpen(true)}
        onToggleViewMode={() =>
          setViewMode((prev) => (prev === "masonry" ? "list" : "masonry"))
        }
        onSyncNow={() => void handleSyncNow()}
        onOpenSettings={() => setSettingsOpen(true)}
        onScrollTop={() =>
          scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" })
        }
      />

      {/* Detached Floating Inspector Drawer */}
      <DetailDrawer
        item={activeItem}
        onClose={handleCloseDrawer}
        onSave={handleSaveItem}
        onDelete={handleDeleteItem}
        onReEnrich={handleReEnrich}
        onOpenExternal={handleOpenExternal}
        onCopy={handleCopy}
      />

      {/* Quick Add Modal */}
      <QuickAddModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        onCapture={handleCapture}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        config={config}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveConfig}
        onPreviewConfig={(partial) =>
          setConfig((prev) => ({ ...prev, ...partial }))
        }
        onSyncNow={handleSyncNow}
        onIndexRebuilt={(count) => {
          showToast(`已重建索引，共 ${count} 个灵感`, "success");
          void reloadItems();
          void refreshStatsAndSync();
        }}
      />

      {/* Crisp Floating Toast */}
      {toast && (
        <div
          className={`fixed bottom-20 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full text-[12.5px] font-medium pebble-float backdrop-blur-xl animate-modal-in ${
            toast.tone === "error"
              ? "bg-rose-600 text-white"
              : "bg-bg-elevated text-text-primary border border-border-subtle"
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
