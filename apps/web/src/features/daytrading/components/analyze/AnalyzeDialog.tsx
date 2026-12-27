import type { DtAnalysis } from "@pkb/contracts";
import { useRef, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Button, cx } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { uploadImages } from "@/shared/upload-images";
import { dtApi, useDtMutation } from "../../api";

const MAX_IMAGES = 20;

/**
 * Write an analysis over the whole window, or change one (`analysis`). Images: picked, pasted or dropped anywhere on it.
 * Closing with something unsaved asks first.
 */
export function AnalyzeDialog({ analysis, onClose }: { analysis?: DtAnalysis; onClose: () => void }) {
  const [text, setText] = useState(analysis?.text ?? "");
  const [images, setImages] = useState(analysis?.images ?? []);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const save = useDtMutation(() =>
    analysis ? dtApi.analysisUpdate({ id: analysis.id, text, images }) : dtApi.analysisAdd({ text, images }),
  );

  const dirty = text.trim() !== (analysis?.text ?? "") || images.join() !== (analysis?.images ?? []).join();
  const canSave = dirty && (!!text.trim() || images.length > 0) && !uploading && !save.isPending;
  const close = () => (dirty || uploading ? setLeaving(true) : onClose());
  const submit = () =>
    canSave &&
    save.mutate(undefined, {
      onSuccess: () => {
        toast("Analysis saved");
        onClose();
      },
      onError: (e) => toast(errorMessage(e), "error"),
    });

  const upload = async (files: File[]) => {
    const picked = files.filter((f) => f.type.startsWith("image/"));
    if (!picked.length || uploading) return;
    const room = MAX_IMAGES - images.length;
    if (picked.length > room) toast(`At most ${MAX_IMAGES} images`, "error");
    setUploading(true);
    try {
      // one at a time: those already up stay when a later one fails
      for (const f of picked.slice(0, room)) {
        const [img] = await uploadImages([f]);
        setImages((xs) => [...xs, img.url]);
      }
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open onClose={close} full>
      <div
        className="flex h-full min-h-0 flex-col"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void upload([...e.dataTransfer.files]);
        }}
      >
        <header className="flex items-center gap-2 border-b border-line px-3 py-2 sm:px-5 sm:py-3">
          <h2 className="flex-1 truncate text-base font-semibold">{analysis ? "Edit analysis" : "Analyze"}</h2>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={(e) => {
              void upload([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <Button size="sm" disabled={uploading || images.length >= MAX_IMAGES} onClick={() => file.current?.click()}>
            <Icon name="image" className="h-4 w-4" /> {uploading ? "Uploading…" : "Add images"}
          </Button>
          <Button size="sm" variant="primary" disabled={!canSave} onClick={submit}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
          <Button size="sm" variant="ghost" onClick={close} aria-label="Close">
            <Icon name="x" className="h-5 w-5" />
          </Button>
        </header>

        {leaving && (
          <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-line bg-warning-soft px-3 py-2 text-sm text-warning-text sm:px-5">
            <span className="flex-1">This analysis is not saved.</span>
            <Button size="sm" variant="danger" onClick={onClose}>
              Discard it
            </Button>
            <Button size="sm" onClick={() => setLeaving(false)}>
              Keep writing
            </Button>
          </div>
        )}

        <textarea
          autoFocus
          value={text}
          maxLength={50_000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && submit()}
          onPaste={(e) => {
            const files = [...e.clipboardData.files];
            if (!files.some((f) => f.type.startsWith("image/"))) return;
            e.preventDefault();
            void upload(files);
          }}
          aria-label="Your analysis"
          placeholder="What do you see, and what will you do? Paste or drop chart screenshots here too."
          className={cx(
            "min-h-0 w-full flex-1 resize-none bg-transparent px-3 py-3 text-[15px] leading-7 text-fg outline-none placeholder:text-fg-subtle sm:px-5 sm:py-4",
            dragging && "bg-accent-soft",
          )}
        />

        {images.length > 0 && (
          <ul className="flex shrink-0 gap-2 overflow-x-auto border-t border-line px-3 py-3 sm:px-5" aria-label="Images">
            {images.map((url, i) => (
              <li key={url} className="relative shrink-0">
                <a href={url} target="_blank" rel="noreferrer" title="Open the image">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={`Image ${i + 1}`} className="h-24 w-32 rounded-lg border border-line bg-subtle object-cover sm:h-28 sm:w-40" />
                </a>
                <button
                  type="button"
                  onClick={() => setImages((xs) => xs.filter((x) => x !== url))}
                  aria-label={`Remove image ${i + 1}`}
                  className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <Icon name="x" className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
