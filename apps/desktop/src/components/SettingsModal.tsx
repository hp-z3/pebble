import { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  GitBranch,
  Loader2,
  Palette,
  RefreshCw,
  Save,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import type { AppConfig, CardDensity, ThemeMode } from "../types/pebble";
import { ACCENT_OPTIONS } from "../lib/theme";
import { rebuildIndex, testAiConnection } from "../lib/api";

type SettingsTab = "git" | "ai" | "appearance";

interface SettingsModalProps {
  open: boolean;
  config: AppConfig;
  onClose: () => void;
  onSave: (config: AppConfig) => Promise<void>;
  onPreviewConfig: (partial: Partial<AppConfig>) => void;
  onSyncNow: () => Promise<void>;
  onIndexRebuilt: (count: number) => void;
}

export function SettingsModal({
  open,
  config,
  onClose,
  onSave,
  onPreviewConfig,
  onSyncNow,
  onIndexRebuilt,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>("git");
  const [draft, setDraft] = useState<AppConfig>(config);
  const [showGitToken, setShowGitToken] = useState(false);
  const [showChatKey, setShowChatKey] = useState(false);
  const [showEmbedKey, setShowEmbedKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRebuilding, setIsRebuilding] = useState(false);
  const [testState, setTestState] = useState<{
    status: "idle" | "loading" | "ok" | "error";
    message?: string;
  }>({ status: "idle" });

  useEffect(() => {
    if (open) {
      setDraft(config);
      setTestState({ status: "idle" });
    }
  }, [open, config]);

  if (!open) return null;

  const update = <K extends keyof AppConfig>(key: K, value: AppConfig[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (key === "theme" || key === "accent" || key === "cardDensity") {
      onPreviewConfig({ [key]: value } as Partial<AppConfig>);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestAi = async () => {
    setTestState({ status: "loading" });
    try {
      const msg = await testAiConnection(
        draft.chatApiBaseUrl,
        draft.chatApiKey,
        draft.chatModel
      );
      setTestState({ status: "ok", message: msg });
    } catch (err) {
      setTestState({
        status: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await onSave(draft);
      await onSyncNow();
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRebuild = async () => {
    setIsRebuilding(true);
    try {
      const count = await rebuildIndex();
      onIndexRebuilt(count);
    } finally {
      setIsRebuilding(false);
    }
  };

  const isDark =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("dark");

  const inputClass =
    "w-full h-9 px-3 rounded-xl bg-bg-surface text-[13px] font-mono text-text-primary placeholder:text-text-tertiary ring-1 ring-inset ring-border-subtle focus:outline-none focus:ring-2 focus:ring-accent/45 transition-shadow";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/26 dark:bg-black/52 backdrop-blur-[3px]"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-[700px] h-[560px] max-h-[88vh] rounded-[22px] bg-bg-surface/96 backdrop-blur-2xl pebble-float flex flex-col overflow-hidden animate-modal-in">
        {/* Header */}
        <div className="px-6 h-14 border-b border-border-subtle/70 flex items-center justify-between shrink-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-text-primary">
            偏好设置
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex min-h-0">
          {/* Left macOS System Settings-style nav */}
          <nav className="w-44 shrink-0 bg-bg-well/55 border-r border-border-subtle/70 p-2.5 space-y-0.5">
            {(
              [
                { id: "git", label: "Git 仓库", Icon: GitBranch },
                { id: "ai", label: "AI 模型", Icon: Sparkles },
                { id: "appearance", label: "外观与快捷键", Icon: Palette },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`w-full flex items-center gap-2.5 h-8.5 px-3 rounded-[9px] text-[13px] transition-all cursor-pointer ${
                    active
                      ? "bg-white dark:bg-white/[0.09] text-text-primary font-medium pebble-nav-active"
                      : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 ${active ? "text-accent" : "opacity-70"}`}
                  />
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Right grouped preference panel */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {tab === "git" && (
              <>
                <div className="rounded-2xl bg-bg-well/65 p-4 space-y-3.5">
                  <div className="text-[11.5px] font-semibold text-text-secondary">
                    仓库位置与远端
                  </div>
                  <div>
                    <label className="block text-[11.5px] text-text-tertiary mb-1">
                      本地 Vault 路径
                    </label>
                    <input
                      type="text"
                      value={draft.vaultPath}
                      onChange={(e) => update("vaultPath", e.target.value)}
                      placeholder="~/PebbleVault"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] text-text-tertiary mb-1">
                      GitHub Remote URL
                    </label>
                    <input
                      type="text"
                      value={draft.gitRemoteUrl}
                      onChange={(e) => update("gitRemoteUrl", e.target.value)}
                      placeholder="https://github.com/username/pebble-vault.git"
                      className={inputClass}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11.5px] text-text-tertiary mb-1">
                        分支 (Branch)
                      </label>
                      <input
                        type="text"
                        value={draft.gitBranch}
                        onChange={(e) => update("gitBranch", e.target.value)}
                        placeholder="main"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] text-text-tertiary mb-1">
                        自动同步间隔（分钟）
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={draft.autoSyncMinutes}
                        onChange={(e) =>
                          update(
                            "autoSyncMinutes",
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        className={`${inputClass} tabular-nums font-sans`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11.5px] text-text-tertiary mb-1">
                      Personal Access Token (PAT)
                    </label>
                    <div className="relative">
                      <input
                        type={showGitToken ? "text" : "password"}
                        value={draft.gitToken}
                        onChange={(e) => update("gitToken", e.target.value)}
                        placeholder="ghp_xxxxxxxxxxxx"
                        className={`${inputClass} pr-9`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowGitToken((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary cursor-pointer"
                      >
                        {showGitToken ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleSync()}
                    disabled={isSyncing}
                    className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-bg-well hover:bg-bg-hover text-[12.5px] font-medium text-text-primary disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin text-accent" : ""}`}
                    />
                    {isSyncing ? "同步中…" : "立即同步"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRebuild()}
                    disabled={isRebuilding}
                    className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-bg-well hover:bg-bg-hover text-[12.5px] font-medium text-text-primary disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    <Database
                      className={`w-3.5 h-3.5 ${isRebuilding ? "animate-pulse text-accent" : ""}`}
                    />
                    {isRebuilding ? "重建中…" : "重建本地索引"}
                  </button>
                </div>
              </>
            )}

            {tab === "ai" && (
              <>
                <div className="rounded-2xl bg-bg-well/65 p-4 space-y-3.5">
                  <div className="text-[11.5px] font-semibold text-text-secondary">
                    对话与视觉解析（OpenAI 兼容端点）
                  </div>
                  <div>
                    <label className="block text-[11.5px] text-text-tertiary mb-1">
                      API Base URL
                    </label>
                    <input
                      type="text"
                      value={draft.chatApiBaseUrl}
                      onChange={(e) => update("chatApiBaseUrl", e.target.value)}
                      placeholder="https://api.openai.com/v1"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] text-text-tertiary mb-1">
                      API Key
                    </label>
                    <div className="relative">
                      <input
                        type={showChatKey ? "text" : "password"}
                        value={draft.chatApiKey}
                        onChange={(e) => update("chatApiKey", e.target.value)}
                        placeholder="sk-..."
                        className={`${inputClass} pr-9`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowChatKey((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary cursor-pointer"
                      >
                        {showChatKey ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11.5px] text-text-tertiary mb-1">
                        Chat Model
                      </label>
                      <input
                        type="text"
                        value={draft.chatModel}
                        onChange={(e) => update("chatModel", e.target.value)}
                        placeholder="gpt-4o-mini"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] text-text-tertiary mb-1">
                        Vision Model
                      </label>
                      <input
                        type="text"
                        value={draft.visionModel}
                        onChange={(e) => update("visionModel", e.target.value)}
                        placeholder="gpt-4o-mini"
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => void handleTestAi()}
                      disabled={testState.status === "loading"}
                      className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-bg-surface pebble-nav-active text-[12px] font-medium text-text-primary cursor-pointer"
                    >
                      {testState.status === "loading" && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                      )}
                      测试连接
                    </button>
                    {testState.status === "ok" && (
                      <span className="inline-flex items-center gap-1 text-[12px] text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {testState.message}
                      </span>
                    )}
                    {testState.status === "error" && (
                      <span className="inline-flex items-center gap-1 text-[12px] text-rose-600 dark:text-rose-400 truncate max-w-[290px]">
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{testState.message}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Optional Embedding toggle group */}
                <div className="rounded-2xl bg-bg-well/65 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-[12.5px] font-semibold text-text-primary">
                        向量检索（Embedding，可选）
                      </div>
                      <p className="text-[11.5px] text-text-tertiary mt-0.5 leading-relaxed">
                        关闭时仍可正常使用本地 FTS 全文检索与 AI 问答；开启后可进一步提升模糊语义召回。
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.embeddingEnabled}
                      onClick={() =>
                        update("embeddingEnabled", !draft.embeddingEnabled)
                      }
                      className={`relative w-10 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                        draft.embeddingEnabled ? "bg-accent" : "bg-border-strong"
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                          draft.embeddingEnabled ? "translate-x-5" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>

                  {draft.embeddingEnabled && (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label className="block text-[11.5px] text-text-tertiary mb-1">
                          Embedding API Base URL
                        </label>
                        <input
                          type="text"
                          value={draft.embeddingApiBaseUrl}
                          onChange={(e) =>
                            update("embeddingApiBaseUrl", e.target.value)
                          }
                          placeholder="https://api.openai.com/v1"
                          className={inputClass}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11.5px] text-text-tertiary mb-1">
                            API Key（留空复用上方）
                          </label>
                          <div className="relative">
                            <input
                              type={showEmbedKey ? "text" : "password"}
                              value={draft.embeddingApiKey}
                              onChange={(e) =>
                                update("embeddingApiKey", e.target.value)
                              }
                              placeholder="sk-..."
                              className={`${inputClass} pr-9`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowEmbedKey((v) => !v)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-tertiary cursor-pointer"
                            >
                              {showEmbedKey ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11.5px] text-text-tertiary mb-1">
                            Embedding Model
                          </label>
                          <input
                            type="text"
                            value={draft.embeddingModel}
                            onChange={(e) =>
                              update("embeddingModel", e.target.value)
                            }
                            placeholder="text-embedding-3-small"
                            className={inputClass}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === "appearance" && (
              <div className="space-y-4">
                {/* Theme segmented row */}
                <div className="rounded-2xl bg-bg-well/65 p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium text-text-primary">
                      外观主题
                    </div>
                    <div className="text-[11.5px] text-text-tertiary mt-0.5">
                      在暖纸浅色与曜石深色之间切换
                    </div>
                  </div>
                  <div className="p-0.5 rounded-[10px] bg-bg-surface/80 flex items-center gap-0.5 shrink-0 ring-1 ring-inset ring-border-subtle">
                    {(
                      [
                        { id: "system", label: "系统" },
                        { id: "light", label: "浅色" },
                        { id: "dark", label: "深色" },
                      ] as { id: ThemeMode; label: string }[]
                    ).map((opt) => {
                      const active = draft.theme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => update("theme", opt.id)}
                          className={`px-3 h-7 rounded-[8px] text-[12px] font-medium transition-all cursor-pointer ${
                            active
                              ? "bg-bg-well text-text-primary pebble-nav-active"
                              : "text-text-tertiary hover:text-text-primary"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Tactile circular accent swatches */}
                <div className="rounded-2xl bg-bg-well/65 p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium text-text-primary">
                      强调色
                    </div>
                    <div className="text-[11.5px] text-text-tertiary mt-0.5">
                      {ACCENT_OPTIONS.find((o) => o.id === draft.accent)?.label}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    {ACCENT_OPTIONS.map((opt) => {
                      const active = draft.accent === opt.id;
                      const color = isDark ? opt.darkSwatch : opt.swatch;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.label}
                          onClick={() => update("accent", opt.id)}
                          className={`relative w-7 h-7 rounded-full transition-transform cursor-pointer flex items-center justify-center ${
                            active
                              ? "scale-110 ring-2 ring-offset-2 ring-offset-bg-well ring-text-primary/40"
                              : "hover:scale-105 opacity-85 hover:opacity-100"
                          }`}
                          style={{ backgroundColor: color }}
                        >
                          {active && (
                            <Check
                              className={`w-3.5 h-3.5 stroke-[2.8] ${
                                opt.id === "amber" || (isDark && opt.id === "slate")
                                  ? "text-amber-950"
                                  : "text-white"
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Density segmented row */}
                <div className="rounded-2xl bg-bg-well/65 p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium text-text-primary">
                      卡片密度
                    </div>
                    <div className="text-[11.5px] text-text-tertiary mt-0.5">
                      调整瀑布流留白与预览行数
                    </div>
                  </div>
                  <div className="p-0.5 rounded-[10px] bg-bg-surface/80 flex items-center gap-0.5 shrink-0 ring-1 ring-inset ring-border-subtle">
                    {(
                      [
                        { id: "comfortable", label: "舒适" },
                        { id: "compact", label: "紧凑" },
                      ] as { id: CardDensity; label: string }[]
                    ).map((opt) => {
                      const active = draft.cardDensity === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => update("cardDensity", opt.id)}
                          className={`px-3.5 h-7 rounded-[8px] text-[12px] font-medium transition-all cursor-pointer ${
                            active
                              ? "bg-bg-well text-text-primary pebble-nav-active"
                              : "text-text-tertiary hover:text-text-primary"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Shortcut */}
                <div className="rounded-2xl bg-bg-well/65 p-4 space-y-2">
                  <div className="text-[13px] font-medium text-text-primary">
                    全局快速收藏快捷键
                  </div>
                  <input
                    type="text"
                    value={draft.shortcut}
                    onChange={(e) => update("shortcut", e.target.value)}
                    placeholder="CommandOrControl+Shift+S"
                    className={inputClass}
                  />
                  <p className="text-[11px] text-text-tertiary">
                    任意应用内按下即可唤出浮窗，例如 CommandOrControl+Shift+S
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-border-subtle/70 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 h-8.5 rounded-[10px] text-[12.5px] text-text-secondary hover:bg-bg-hover cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="pebble-btn-primary inline-flex items-center gap-1.5 px-4 h-8.5 rounded-[10px] text-[12.5px] font-medium text-accent-text disabled:opacity-45 cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            保存设置
          </button>
        </div>
      </div>
    </div>
  );
}
