import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { PebbleItem } from "../types/pebble";
import { TYPE_META, extractDomain, formatRelativeTime } from "../lib/theme";

interface DetailDrawerProps {
  item: PebbleItem | null;
  onClose: () => void;
  onSave: (params: {
    id: string;
    title: string;
    summary: string;
    tags: string[];
    useCases: string[];
    note: string;
  }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onReEnrich: (id: string) => Promise<void>;
  onOpenExternal: (url: string) => void;
  onCopy: (text: string, label: string) => void;
}

export function DetailDrawer({
  item,
  onClose,
  onSave,
  onDelete,
  onReEnrich,
  onOpenExternal,
  onCopy,
}: DetailDrawerProps) {
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [useCases, setUseCases] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isReEnriching, setIsReEnriching] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    if (!item) return;
    setTitle(item.title);
    setSummary(item.summary);
    setTags(item.tags);
    setUseCases(item.useCases);
    setNote(item.note);
    setTagDraft("");
    setConfirmDelete(false);
    setJustSaved(false);
  }, [item?.id, item?.status, item?.updatedAt]);

  if (!item) return null;

  const meta = TYPE_META[item.itemType];
  const domain = extractDomain(item.url);
  const imageSrc =
    item.imageDataUrl || (item.image?.startsWith("http") ? item.image : null);
  const isEnriching =
    isReEnriching || item.status === "enriching" || item.status === "pending";

  const isDirty =
    title !== item.title ||
    summary !== item.summary ||
    note !== item.note ||
    tags.join("\0") !== item.tags.join("\0") ||
    useCases.join("\0") !== item.useCases.join("\0");

  const handleAddTag = () => {
    const clean = tagDraft.trim().replace(/^#/, "");
    if (!clean) return;
    if (!tags.includes(clean)) {
      setTags([...tags, clean]);
    }
    setTagDraft("");
  };

  const handleRemoveTag = (tag: string) => {
    setTags(tags.filter((t) => t !== tag));
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSave({
        id: item.id,
        title: title.trim() || item.title,
        summary: summary.trim(),
        tags,
        useCases: useCases.map((u) => u.trim()).filter(Boolean),
        note,
      });
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1600);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete(item.id);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleReEnrich = async () => {
    setIsReEnriching(true);
    try {
      await onReEnrich(item.id);
    } finally {
      setIsReEnriching(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40">
      {/* Subtle scrim */}
      <div
        className="absolute inset-0 bg-black/18 dark:bg-black/42 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
      />

      {/* Detached floating macOS inspector panel */}
      <aside className="fixed inset-y-3 right-3 z-10 w-[calc(100%-24px)] max-w-[470px] rounded-[20px] bg-bg-surface/95 backdrop-blur-2xl pebble-float flex flex-col overflow-hidden animate-drawer-in">
        {/* Top inspector bar */}
        <div className="h-13 px-5 flex items-center justify-between gap-3 shrink-0 border-b border-border-subtle/70">
          <div className="flex items-center gap-2 min-w-0 text-[12px] text-text-tertiary">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} />
            <span className="font-medium text-text-secondary">{meta.label}</span>
            <span className="opacity-40">·</span>
            <span>{item.source === "wecom" ? "微信" : "Mac"}</span>
            <span className="opacity-40">·</span>
            <span className="truncate tabular-nums">
              {formatRelativeTime(item.createdAt)}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors cursor-pointer"
            aria-label="关闭详情"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {imageSrc && (
            <div className="relative rounded-2xl overflow-hidden bg-bg-well max-h-60">
              <img
                src={imageSrc}
                alt={item.title}
                className="w-full h-full max-h-60 object-cover"
              />
              <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-black/6 dark:ring-white/8" />
            </div>
          )}

          {/* Editable Title & Link */}
          <div className="space-y-2.5">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full font-display text-[19px] font-semibold tracking-[-0.02em] leading-[1.32] text-text-primary bg-transparent rounded-xl px-2 py-1 -mx-2 hover:bg-bg-well/70 focus:bg-bg-well focus:outline-none transition-colors"
              placeholder="标题"
            />

            {item.url && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenExternal(item.url!)}
                  className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-accent-soft text-accent text-[12px] font-medium hover:opacity-85 transition-opacity cursor-pointer max-w-[300px]"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{domain || item.url}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onCopy(item.url!, "已复制链接")}
                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-bg-well text-[12px] text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  复制
                </button>
              </div>
            )}
          </div>

          {isEnriching && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-accent-soft/80 text-[12px] text-accent">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>AI 正在后台提炼摘要、标签与使用场景…</span>
            </div>
          )}

          {/* Unified AI Insight Callout */}
          <div className="rounded-2xl bg-bg-well/80 p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold tracking-wide text-text-secondary flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-accent" />
                AI 洞察
              </span>
              <button
                type="button"
                onClick={handleReEnrich}
                disabled={isEnriching}
                className="text-[11px] font-medium text-accent hover:opacity-80 disabled:opacity-45 cursor-pointer"
              >
                重新解析
              </button>
            </div>

            <textarea
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="还没有摘要，可手动输入或点击重新解析"
              className="w-full rounded-xl bg-bg-surface/85 px-3 py-2.5 text-[13px] leading-[1.65] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-soft resize-none transition-shadow"
            />

            {useCases.length > 0 && (
              <div className="space-y-1.5 pt-0.5">
                <div className="text-[11px] font-medium text-text-tertiary">
                  什么时候会用到
                </div>
                <ul className="space-y-1.5">
                  {useCases.map((uc, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 text-[12.5px] leading-[1.58] text-text-primary"
                    >
                      <span className="mt-[8px] w-1 h-1 rounded-full bg-accent shrink-0" />
                      <span className="flex-1">{uc}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Inline Tags */}
          <div className="space-y-2">
            <div className="text-[11.5px] font-medium text-text-tertiary">
              标签
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-lg bg-bg-well text-[12px] text-text-primary"
                >
                  <span className="text-text-tertiary font-mono text-[11px]">#</span>
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    className="p-0.5 rounded text-text-tertiary hover:text-text-primary cursor-pointer"
                    aria-label={`移除标签 ${tag}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <div className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-bg-hover/70 focus-within:ring-2 focus-within:ring-accent-soft transition-shadow">
                <Plus className="w-3 h-3 text-text-tertiary" />
                <input
                  type="text"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder="添加标签"
                  className="w-18 bg-transparent text-[12px] text-text-primary placeholder:text-text-tertiary focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Personal Note (borderless airy feel) */}
          <div className="space-y-1.5">
            <div className="text-[11.5px] font-medium text-text-tertiary">
              个人笔记
            </div>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="记下为什么收藏、准备用在什么场景里…"
              className="w-full rounded-xl bg-bg-well/70 focus:bg-bg-well px-3.5 py-2.5 text-[13px] leading-[1.65] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-soft resize-y transition-all"
            />
          </div>

          {/* Content Snapshot */}
          {item.content && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-medium text-text-tertiary">
                  内容快照
                </span>
                <button
                  type="button"
                  onClick={() => onCopy(item.content, "已复制内容快照")}
                  className="inline-flex items-center gap-1 text-[11px] text-text-tertiary hover:text-text-primary cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  复制
                </button>
              </div>
              <pre className="p-3.5 rounded-xl bg-bg-well text-[11.5px] font-mono text-text-secondary whitespace-pre-wrap break-words max-h-48 overflow-y-auto leading-[1.65]">
                {item.content}
              </pre>
            </div>
          )}

          <div className="text-[10.5px] text-text-tertiary font-mono pt-1 opacity-70">
            {item.id}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-border-subtle/70 flex items-center justify-between gap-3 shrink-0">
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 px-2.5 h-8.5 rounded-lg text-[12.5px] text-text-tertiary hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/8 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              删除
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="inline-flex items-center gap-1 px-3 h-8.5 rounded-lg text-[12px] font-medium bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {isDeleting ? "删除中…" : "确认删除"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-2.5 h-8.5 rounded-lg text-[12px] text-text-secondary hover:bg-bg-hover cursor-pointer"
              >
                取消
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || (!isDirty && !justSaved)}
            className="pebble-btn-primary inline-flex items-center gap-1.5 px-4 h-8.5 rounded-[10px] text-[12.5px] font-medium text-accent-text disabled:opacity-40 cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : justSaved ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{justSaved ? "已保存" : isSaving ? "保存中…" : "保存修改"}</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
