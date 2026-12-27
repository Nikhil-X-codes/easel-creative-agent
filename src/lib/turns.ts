import type { AgentArtifact, AgentResponse } from "@fal-ai/client";
import type { Media, Part, Prompt, Turn, TurnState } from "./types";

/** Convert one SDK response snapshot into the turn the browser renders. */
export function toTurn(
  response: AgentResponse,
  prompt: Prompt,
  replies: Record<string, string> = {},
): Turn {
  const state = toState(response);
  const activities = response.fal.activities ?? [];
  const running = activities.findLast((a) => a.status === "running");

  return {
    id: response.id,
    chatId: response.fal.conversation_id,
    prompt,
    state,
    activity: running ? (running.kind === "reasoning" ? "Thinking" : running.label) : null,
    parts: toParts(response, state, replies),
    error: response.fal.pending_submission?.error.message ?? response.error?.message ?? null,
  };
}

function toState(response: AgentResponse): TurnState {
  switch (response.status) {
    case "completed":
      return "done";
    case "incomplete":
      return "incomplete";
    case "failed":
      return "failed";
    case "cancelled":
      return "stopped";
  }
  if (response.fal.pending_submission) return "blocked";
  if (response.fal.phase === "waiting_for_input") return "waiting";
  if (response.fal.phase === "cancelling") return "stopping";
  return response.status === "queued" ? "queued" : "working";
}

function toParts(
  response: AgentResponse,
  state: TurnState,
  replies: Record<string, string>,
): Part[] {
  const parts: Part[] = [];
  const finished = ["done", "incomplete", "failed", "stopped"].includes(state);

  for (const item of response.output) {
    switch (item.type) {
      case "message": {
        // Blocks we don't draw natively (plans, exports) come with a text version.
        const text = item.content
          .map((part) => (part.type === "output_text" ? part.text : part.fallback_text))
          .filter(Boolean)
          .join("\n\n");
        if (text.trim()) parts.push({ type: "text", id: item.id, text });
        break;
      }
      case "fal.operation": {
        // A completed operation is represented by the media it produced.
        const active = item.status === "queued" || item.status === "in_progress";
        if (active && !finished) {
          parts.push({
            type: "task",
            id: item.id,
            label: item.name,
            state: "running",
            message: item.progress?.message,
            progress: item.progress,
          });
        } else if (item.status === "failed") {
          parts.push({
            type: "task",
            id: item.id,
            label: item.name,
            state: "failed",
            message: item.error?.message,
          });
        }
        break;
      }
      case "fal.artifact": {
        const media = toMedia(item);
        if (!media) break;
        // Results that arrive back to back share one gallery.
        const last = parts.at(-1);
        if (last?.type === "media") last.items.push(media);
        else parts.push({ type: "media", id: item.id, items: [media] });
        break;
      }
      case "fal.input_request":
        parts.push({
          type: "ask",
          id: item.id,
          kind: item.kind,
          prompt: item.prompt,
          questions:
            item.kind === "clarification"
              ? item.questions.map(({ allow_text, ...q }) => ({ ...q, allowText: allow_text }))
              : [],
          open: item.status === "pending" && response.fal.pending_input_ids.includes(item.id),
          reply: replies[item.id],
        });
        break;
    }
  }
  return parts;
}

function toMedia(artifact: AgentArtifact): Media | null {
  const files = artifact.files ?? [];
  const type = artifact.media_type;
  // An artifact can also carry extras such as a thumbnail; prefer the file of the declared type.
  const file = files.find((f) => type && f.mime_type.startsWith(`${type}/`)) ?? files[0];
  if (!file) return null;
  const family = file.mime_type.split("/")[0];
  const kind = family === "image" || family === "video" || family === "audio" ? family : "file";
  return { id: artifact.id, kind, url: file.url, mime: file.mime_type };
}

/** Media links can expire. True when a saved snapshot needs re-reading from fal. */
export function hasExpiredMedia(response: AgentResponse, now = Date.now()): boolean {
  return response.output.some(
    (item) =>
      item.type === "fal.artifact" &&
      item.files?.some((f) => f.url_expires_at && Date.parse(f.url_expires_at) <= now),
  );
}
