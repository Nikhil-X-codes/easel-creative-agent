import { useRef, useState, type ClipboardEvent, type Dispatch, type Ref, type SetStateAction } from "react";
import type { Attachment, Prompt } from "@/lib/types";
import { linkToAttachment, MAX_UPLOAD_MB, UPLOAD_TYPES } from "@/lib/uploads";
import { api, messageOf } from "./api";
import { Icon } from "./Icon";

export function Composer({ ref, draft, onChange, onSend, onStop, onError, stopping, disabled, placeholder }: {
  ref: Ref<HTMLTextAreaElement>;
  draft: Prompt;
  onChange: Dispatch<SetStateAction<Prompt>>;
  onSend: () => void;
  /** Present while a turn is unfinished: shows Stop instead of Send. */
  onStop?: () => void;
  onError: (message: string | null) => void;
  stopping: boolean;
  disabled: boolean;
  placeholder: string;
}) {
  const [uploading, setUploading] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const ready = !disabled && !onStop && uploading.length === 0 && draft.text.trim().length > 0;

  const attach = (attachment: Attachment) =>
    onChange((now) => ({ ...now, attachments: [...now.attachments, attachment] }));

  async function upload(files: File[]) {
    onError(null);
    await Promise.all(
      files.map(async (file) => {
        // Check here too, so a large file is refused before it is sent.
        if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
          return onError(`${file.name} is over ${MAX_UPLOAD_MB} MB. Choose a smaller file.`);
        }
        setUploading((names) => [...names, file.name]);
        try {
          const form = new FormData();
          form.append("file", file);
          attach(await api<Attachment>("/api/uploads", form));
        } catch (e) {
          onError(messageOf(e));
        } finally {
          setUploading((names) => names.toSpliced(names.indexOf(file.name), 1));
        }
      }),
    );
  }

  function paste(event: ClipboardEvent) {
    const files = [...event.clipboardData.files];
    const link = linkToAttachment(event.clipboardData.getData("text"));
    if (files.length === 0 && !link) return; // ordinary text, including links for the agent to read
    event.preventDefault();
    if (files.length > 0) void upload(files);
    else if (link) attach(link);
  }

  return (
    <form
      className={dragging ? "composer dragging" : "composer"}
      onSubmit={(event) => { event.preventDefault(); if (ready) onSend(); }}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled) void upload([...event.dataTransfer.files]);
      }}
    >
      {(draft.attachments.length > 0 || uploading.length > 0) && (
        <ul className="chips">
          {draft.attachments.map((a, i) => (
            <li key={`${a.url}-${i}`}>
              {a.type === "video" || a.mime?.startsWith("video/") ? <video src={a.url} muted preload="metadata" /> : <img src={a.url} alt="" />}
              <span>{a.name}</span>
              <button
                type="button"
                aria-label={`Remove ${a.name}`}
                onClick={() => onChange((now) => ({ ...now, attachments: now.attachments.toSpliced(i, 1) }))}
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
          {uploading.map((name, i) => <li key={`${name}-${i}`}><span className="spinner" /><span>Uploading {name}</span></li>)}
        </ul>
      )}
      <textarea
        ref={ref}
        rows={1}
        aria-label="Message"
        placeholder={placeholder}
        value={draft.text}
        disabled={disabled}
        onChange={(event) => { const text = event.target.value; onChange((now) => ({ ...now, text })); }}
        onPaste={paste}
        onKeyDown={(event) => {
          // isComposing: Enter also confirms a word in Japanese, Chinese and other input methods.
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (ready) onSend();
          }
        }}
      />
      <div className="composer-row">
        <button type="button" className="round" disabled={disabled} aria-label="Attach photos or videos" title="Attach photos or videos" onClick={() => picker.current?.click()}>
          <Icon name="plus" />
        </button>
        <input
          ref={picker} type="file" hidden multiple accept={UPLOAD_TYPES.join(",")}
          onChange={(event) => { void upload([...(event.target.files ?? [])]); event.target.value = ""; }}
        />
        <span className="hint">Or paste an image or link</span>
        {onStop ? (
          <button type="button" className="round primary" disabled={stopping} aria-label="Stop" title="Stop" onClick={onStop}><Icon name="stop" /></button>
        ) : (
          <button className="round primary" disabled={!ready} aria-label="Send" title="Send"><Icon name="send" /></button>
        )}
      </div>
    </form>
  );
}
