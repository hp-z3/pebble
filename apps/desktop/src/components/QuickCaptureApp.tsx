import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ClipboardPaste, ImagePlus, Loader2, X } from "lucide-react";
import type { ClipboardPreview, ItemType } from "../types/pebble";
import {
  captureItem,
  getConfig,
  hideQuickCapture,
  openMainWindow,
  readClipboardPreview,
} from "../lib/api";
import {
  ITEM_TYPE_ORDER,
  TYPE_META,
  applyThemeAndAccent,
  looksLikeUrl,
} from "../lib/theme";
import { PebbleLogo } from "./PebbleLogo";

function fileToBase64(
  file: File
): Promise<{ base64: string; ext: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const base64 = dataUrl.split(",")[1] || "";
      const mime = file.type || "image/png";
      const ext =
        mime.includes("jpeg") || mime.includes("jpg")
          ? "jpg"
          : mime.includes("webp")
            ? "webp"
            : mime.includes("gif")
              ? "gif"
              : "png";
      resolve({ base64, ext, dataUrl });
    };
    reader.readAsDataURL(file);
  });
}

export function QuickCaptureApp() {
  const [input, setInput] = useState("");
  const [note, setNote] = useState("");
  const [itemType, setItemType] = useState<ItemType | "auto">("auto");
  const [image, setImage] = useState<{
    base64: string;
    ext: string;
    dataUrl: string;
  } | null>(null);
  const [clipboardHint, setClipboardHint] = useState<ClipboardPreview | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadThemeAndClipboard = useCallback(async () => {
    try {
      const cfg = await getConfig();
      applyThemeAndAccent(cfg.theme, cfg.accent);
    } catch {
      applyThemeAndAccent("system", "amber");
    }

    try {
      const preview = await readClipboardPreview();
      if (preview.url || preview.imageBase64 || preview.text) {
        setClipboardHint(preview);
        setInput((prev) => {
          if (prev.trim()) return prev;
          if (preview.url) return preview.url;
          return prev;
        });
        if (preview.imageBase64) {
          setImage((prev) => {
            if (prev) return prev;
            const raw = preview.imageBase64!;
            const dataUrl = raw.startsWith("data:")
              ? raw
              : `data:image/png;base64,${raw}`;
            const base64 = raw.includes(",") ? raw.split(",")[1] : raw;
            return { base64, ext: "png", dataUrl };
          });
        }
      }
    } catch {
      // Clipboard may be empty or restricted
    }
  }, []);

  useEffect(() => {
    void loadThemeAndClipboard();
    const onFocus = () => {
      inputRef.current?.focus();
      void loadThemeAndClipboard();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadThemeAndClipboard]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void hideQuickCapture();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleApplyClipboard = () => {
    if (!clipboardHint) return;
    if (clipboardHint.url) {
      setInput(clipboardHint.url);
    } else if (clipboardHint.text) {
      setInput(clipboardHint.text);
    }
    if (clipboardHint.imageBase64) {
      const raw = clipboardHint.imageBase64;
      const dataUrl = raw.startsWith("data:")
        ? raw
        : `data:image/png;base64,${raw}`;
      const base64 = raw.includes(",") ? raw.split(",")[1] : raw;
      setImage({ base64, ext: "png", dataUrl });
    }
    setClipboardHint(null);
    inputRef.current?.focus();
  };

  const handleImageFile = async (file?: File) => {
    if (!file || !file.type.startsWith("image/")) return;
    const loaded = await fileToBase64(file);
    setImage(loaded);
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items);
    const imgItem = items.find((i) => i.type.startsWith("image/"));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        await handleImageFile(file);
      }
    }
  };

  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed && !image) return;

    setStatus("saving");
    setErrorMsg(null);
    try {
      const isUrl = looksLikeUrl(trimmed);
      await captureItem({
        itemType: itemType === "auto" ? undefined : itemType,
        url: isUrl ? trimmed : undefined,
        text: !isUrl && trimmed ? trimmed : undefined,
        note: note.trim() || undefined,
        imageBase64: image?.base64,
        imageExt: image?.ext,
        source: "desktop",
      });
      setStatus("saved");
      window.setTimeout(() => {
        setInput("");
        setNote("");
        setImage(null);
        setItemType("auto");
        setClipboardHint(null);
        setStatus("idle");
        void hideQuickCapture();
      }, 650);
    } catch (err) {
      setStatus("error");
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      className="w-screen h-screen p-2.5 bg-transparent flex items-center justify-center"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setIsDragging(false);
        await handleImageFile(e.dataTransfer.files?.[0]);
      }}
    >
      <div
        onPaste={handlePaste}
        className={`relative w-full h-full rounded-[20px] bg-bg-elevated backdrop-blur-3xl pebble-float flex flex-col overflow-hidden transition-all ${
          isDragging ? "ring-2 ring-accent" : ""
        }`}
      >
        {/* Top chrome bar */}
        <div
          data-tauri-drag-region
          className="group px-4 h-10 flex items-center justify-between gap-2 shrink-0 border-b border-border-subtle/60"
        >
          <div className="flex items-center gap-2">
            <PebbleLogo className="w-5.5 h-5.5" lit={status === "saving"} />
            <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-text-primary">
              灵光一闪
            </span>
            <span className="text-[11px] text-text-tertiary">随手记</span>
          </div>

          <div className="flex items-center gap-1.5">
            {clipboardHint && !input.trim() && clipboardHint.text && (
              <button
                type="button"
                onClick={handleApplyClipboard}
                className="inline-flex items-center gap-1 px-2 h-6 rounded-full bg-accent-soft text-accent text-[11px] font-medium hover:opacity-85 cursor-pointer"
              >
                <ClipboardPaste className="w-3 h-3" />
                填入剪贴板
              </button>
            )}
            <button
              type="button"
              onClick={() => void openMainWindow()}
              className="text-[11px] text-text-tertiary hover:text-text-primary px-1.5 py-0.5 rounded-md hover:bg-bg-hover cursor-pointer"
            >
              主窗口
            </button>
            <button
              type="button"
              onClick={() => void hideQuickCapture()}
              className="w-6 h-6 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-hover flex items-center justify-center cursor-pointer"
              aria-label="隐藏"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Spacious borderless input area */}
        <div className="flex-1 px-4 pt-3 pb-2 flex flex-col gap-2 min-h-0">
          <div className="flex-1 flex gap-3 min-h-0">
            <textarea
              ref={inputRef}
              autoFocus
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleSubmit();
                } else if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !input.includes("\n") &&
                  looksLikeUrl(input)
                ) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder="丢个链接、宝藏软件、截图，或突然冒出来的好点子…"
              className="flex-1 bg-transparent text-[15px] leading-[1.55] tracking-[-0.01em] text-text-primary placeholder:text-text-tertiary resize-none focus:outline-none select-text"
            />

            {image && (
              <div className="relative w-20 h-20 rounded-xl overflow-hidden bg-bg-well shrink-0 ring-1 ring-inset ring-black/8 dark:ring-white/10">
                <img
                  src={image.dataUrl}
                  alt="preview"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setImage(null)}
                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder="为什么收藏？（可选）"
            className="h-8 px-2.5 rounded-lg bg-bg-well/70 focus:bg-bg-well text-[12px] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-soft select-text transition-all"
          />

          {errorMsg && (
            <div className="text-[11px] text-rose-500 truncate">{errorMsg}</div>
          )}
        </div>

        {/* Sleek bottom action bar */}
        <div className="px-3.5 h-11 border-t border-border-subtle/60 bg-bg-well/35 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-0.5 overflow-x-auto">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleImageFile(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              title="添加图片"
              className="w-7 h-7 rounded-lg text-text-secondary hover:text-accent hover:bg-bg-hover flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
            </button>
            <span className="h-3.5 w-px bg-border-subtle mx-1 shrink-0" />
            <button
              type="button"
              onClick={() => setItemType("auto")}
              className={`px-2 h-6 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-all ${
                itemType === "auto"
                  ? "bg-white dark:bg-white/[0.11] text-text-primary pebble-nav-active"
                  : "text-text-tertiary hover:text-text-primary"
              }`}
            >
              自动
            </button>
            {ITEM_TYPE_ORDER.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setItemType(t)}
                className={`px-2 h-6 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-all ${
                  itemType === t
                    ? "bg-white dark:bg-white/[0.11] text-text-primary pebble-nav-active"
                    : "text-text-tertiary hover:text-text-primary"
                }`}
              >
                {TYPE_META[t].shortLabel}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-[10.5px] font-mono text-text-tertiary">
              Esc
            </span>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={
                (!input.trim() && !image) ||
                status === "saving" ||
                status === "saved"
              }
              className="pebble-btn-primary inline-flex items-center gap-1 px-3.5 h-7 rounded-[9px] text-[12px] font-semibold text-accent-text disabled:opacity-45 cursor-pointer"
            >
              {status === "saving" ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : status === "saved" ? (
                <Check className="w-3 h-3" />
              ) : null}
              <span>{status === "saved" ? "已收下" : "收下灵感 ⌘↵"}</span>
            </button>
          </div>
        </div>

        {/* Celebratory glowing lightbulb flare overlay */}
        {status === "saved" && (
          <div className="absolute inset-0 bg-bg-surface/94 backdrop-blur-xl flex flex-col items-center justify-center gap-2 animate-modal-in">
            <div className="animate-bulb-flare">
              <PebbleLogo className="w-14 h-14" lit />
            </div>
            <div className="text-[15px] font-semibold tracking-[-0.015em] text-text-primary">
              已收入灵感库！
            </div>
            <div className="text-[11.5px] text-text-tertiary">
              AI 正在后台整理摘要与标签
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
