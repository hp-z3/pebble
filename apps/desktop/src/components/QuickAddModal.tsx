import { useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import type { CaptureInput, ItemType } from "../types/pebble";
import { ITEM_TYPE_ORDER, TYPE_META, looksLikeUrl } from "../lib/theme";
import { PebbleLogo } from "./PebbleLogo";

interface QuickAddModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (input: CaptureInput) => Promise<void>;
}

function readImageFile(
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

export function QuickAddModal({ open, onClose, onCapture }: QuickAddModalProps) {
  const [content, setContent] = useState("");
  const [note, setNote] = useState("");
  const [itemType, setItemType] = useState<ItemType | "auto">("auto");
  const [imagePreview, setImagePreview] = useState<{
    base64: string;
    ext: string;
    dataUrl: string;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const reset = () => {
    setContent("");
    setNote("");
    setItemType("auto");
    setImagePreview(null);
    setIsDragging(false);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleFile = async (file?: File) => {
    if (!file || !file.type.startsWith("image/")) return;
    const loaded = await readImageFile(file);
    setImagePreview(loaded);
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items);
    const imgItem = items.find((i) => i.type.startsWith("image/"));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        await handleFile(file);
      }
    }
  };

  const handleSubmit = async () => {
    const trimmed = content.trim();
    if (!trimmed && !imagePreview) return;

    setIsSubmitting(true);
    try {
      const isUrl = looksLikeUrl(trimmed);
      await onCapture({
        itemType: itemType === "auto" ? undefined : itemType,
        url: isUrl ? trimmed : undefined,
        text: !isUrl && trimmed ? trimmed : undefined,
        note: note.trim() || undefined,
        imageBase64: imagePreview?.base64,
        imageExt: imagePreview?.ext,
        source: "desktop",
      });
      handleClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/24 dark:bg-black/48 backdrop-blur-[3px]"
        onClick={handleClose}
      />

      <div
        onPaste={handlePaste}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setIsDragging(false);
          const file = e.dataTransfer.files?.[0];
          await handleFile(file);
        }}
        className={`relative z-10 w-full max-w-[540px] rounded-[22px] bg-bg-surface/95 backdrop-blur-2xl pebble-float animate-modal-in overflow-hidden transition-all ${
          isDragging ? "ring-2 ring-accent" : ""
        }`}
      >
        <div className="px-5 pt-4 pb-3 flex items-center justify-between border-b border-border-subtle/70">
          <div className="flex items-center gap-2">
            <PebbleLogo className="w-6 h-6" lit={isSubmitting} />
            <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-text-primary">
              记个灵感
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-4 pb-3 space-y-3">
          <div className="flex gap-3">
            <textarea
              rows={4}
              autoFocus
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder="丢个链接、宝藏软件、截图，或突然冒出来的好点子…"
              className="flex-1 bg-transparent text-[15px] leading-[1.6] tracking-[-0.01em] text-text-primary placeholder:text-text-tertiary focus:outline-none resize-none"
            />

            {imagePreview && (
              <div className="relative w-24 h-24 rounded-xl overflow-hidden bg-bg-well shrink-0 ring-1 ring-inset ring-black/8 dark:ring-white/10">
                <img
                  src={imagePreview.dataUrl}
                  alt="preview"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setImagePreview(null)}
                  className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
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
            placeholder="为什么收藏？（可选，便于以后用自然语言找回）"
            className="w-full h-9 rounded-xl bg-bg-well/80 focus:bg-bg-well px-3 text-[12.5px] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-soft transition-all"
          />
        </div>

        {/* Bottom bar with segmented type pills + action */}
        <div className="px-4 py-3 border-t border-border-subtle/70 bg-bg-well/40 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="添加图片"
              className="w-7 h-7 rounded-lg text-text-secondary hover:text-accent hover:bg-bg-hover flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
            </button>

            <span className="h-3.5 w-px bg-border-subtle mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => setItemType("auto")}
              className={`px-2.5 h-6.5 rounded-full text-[11.5px] font-medium shrink-0 transition-all cursor-pointer ${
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
                className={`px-2.5 h-6.5 rounded-full text-[11.5px] font-medium shrink-0 transition-all cursor-pointer ${
                  itemType === t
                    ? "bg-white dark:bg-white/[0.11] text-text-primary pebble-nav-active"
                    : "text-text-tertiary hover:text-text-primary"
                }`}
              >
                {TYPE_META[t].shortLabel}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={(!content.trim() && !imagePreview) || isSubmitting}
            className="pebble-btn-primary inline-flex items-center gap-1.5 px-3.5 h-8 rounded-[10px] text-[12.5px] font-medium text-accent-text disabled:opacity-40 shrink-0 cursor-pointer"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{isSubmitting ? "收下中…" : "收下灵感 ⌘↵"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
