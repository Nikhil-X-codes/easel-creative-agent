// The shapes shared by the server and the browser. The browser never sees raw SDK objects:
// turns.ts converts them into these, so an SDK change only touches one file.

export type Attachment = {
  /** "artifact" is something the agent already made in this chat; the others are the user's own. */
  type: "image" | "video" | "artifact";
  url: string;
  name: string;
  mime?: string;
  artifactId?: string;
};

export type Prompt = { text: string; attachments: Attachment[] };

export type Media = {
  id: string;
  kind: "image" | "video" | "audio" | "file";
  url: string;
  mime: string;
};

export type Question = {
  id: string;
  text: string;
  multiple: boolean;
  allowText: boolean;
  options: { id: string; label: string; description?: string }[];
};

export type Part =
  | { type: "text"; id: string; text: string }
  | { type: "media"; id: string; items: Media[] }
  | {
      type: "task";
      id: string;
      label: string;
      state: "running" | "failed";
      message?: string;
      progress?: { completed: number; total?: number };
    }
  | {
      type: "ask";
      id: string;
      kind: "clarification" | "approval";
      prompt: string;
      questions: Question[];
      open: boolean;
      /** What the user chose, once answered. */
      reply?: string;
    };

export type TurnState =
  | "queued"
  | "working"
  | "stopping"
  | "waiting" // the agent asked something and is paused
  | "blocked" // an answer was saved but the agent could not resume; needs a retry
  | "done"
  | "incomplete"
  | "failed"
  | "stopped";

export type Turn = {
  id: string;
  chatId: string;
  prompt: Prompt;
  state: TurnState;
  activity: string | null;
  parts: Part[];
  error: string | null;
};

export type ChatSummary = { id: string; title: string; updatedAt: number };

export type Answer =
  | { kind: "approval"; decision: "approve" | "reject" }
  | {
      kind: "answers";
      answers: { question_id: string; selected_option_ids: string[]; text?: string }[];
    };

export type Mode = "live" | "demo" | "unconfigured";

/** The agent is executing, so the browser should be listening for updates. */
export const isRunning = (state: TurnState) =>
  state === "queued" || state === "working" || state === "stopping";

/** The turn is not finished: a new message must wait until it is. */
export const isOpen = (state: TurnState) =>
  isRunning(state) || state === "waiting" || state === "blocked";
