import { createHash } from "node:crypto";
import {
  AgentRequestError,
  isAgentStopped,
  isAgentTerminal,
  type AgentInputContent,
  type AgentResponse,
} from "@fal-ai/client";
import { UserError } from "./errors";
import { getFal } from "./fal";
import * as store from "./store";
import { hasExpiredMedia, toTurn } from "./turns";
import type { Answer, Attachment, Prompt, Turn } from "./types";

// Everything the app does with the agent. Every function takes the visitor's ID and checks that
// they own the chat first, because our API key could open anyone's.

const MAX_TEXT = 10_000;
const MAX_ATTACHMENTS = 10;

/** Start a turn: send the message to fal and remember who it belongs to. */
export async function sendMessage(
  owner: string,
  input: { chatId?: string; prompt: Prompt; key: string },
): Promise<Turn> {
  const prompt = checkPrompt(input.prompt);
  if (!/^[\w-]{8,100}$/.test(input.key ?? "")) throw new UserError(400, "That message was malformed. Reload and try again.");
  if (input.chatId && !(await store.ownsChat(owner, input.chatId))) throw notFound();
  await checkArtifacts(owner, input.chatId, prompt.attachments);
  await checkLimits(owner);

  const response = await getFal().agent.responses.create(
    { conversation: input.chatId, input: [{ role: "user", content: toContent(prompt) }] },
    // The same key means the same task: resending after a lost connection never pays twice.
    { idempotencyKey: `${owner}:${input.key}` },
  );
  await store.addTurn(owner, prompt, response);
  return toTurn(response, prompt);
}

/** Load a chat, catching up on anything that finished while nobody was watching. */
export async function openChat(owner: string, chatId: string): Promise<Turn[]> {
  const rows = await store.listTurns(owner, chatId);
  if (rows.length === 0) throw notFound();
  return Promise.all(
    rows.map(async (row) => {
      if (!isAgentTerminal(row.response) || hasExpiredMedia(row.response)) {
        try {
          row.response = await getFal().agent.responses.retrieve(row.id);
          await store.saveResponse(row.response);
        } catch (error) {
          // An old snapshot is more useful than no chat at all.
          console.warn("[easel] could not refresh", row.id, error);
        }
      }
      return view(row);
    }),
  );
}

/** Follow a turn until it finishes or needs the user. Stopping early does not stop the agent. */
export async function* watchTurn(owner: string, id: string, signal?: AbortSignal): AsyncGenerator<Turn> {
  const row = await ownedTurn(owner, id);
  for await (const response of getFal().agent.responses.stream(id, { signal })) {
    if (isAgentStopped(response)) await store.saveResponse(response);
    yield view({ ...row, response });
  }
}

/** Answer the agent's question. Omit `answer` to resend one that was saved but didn't resume. */
export async function answerTurn(
  owner: string,
  id: string,
  requestId: string,
  answer?: Answer,
): Promise<Turn> {
  const row = await ownedTurn(owner, id);
  const saved = answer ? { answer, label: describe(row.response, requestId, answer) } : row.answers[requestId];
  if (!saved) throw new UserError(400, "Choose an answer first.");

  let response: AgentResponse;
  try {
    response = await getFal().agent.responses.answer(
      id,
      { input_request_id: requestId, answer: saved.answer },
      { idempotencyKey: hash(id, requestId, JSON.stringify(saved.answer)) },
    );
    await store.saveAnswer(id, requestId, saved);
    row.answers[requestId] = saved;
  } catch (error) {
    // Already answered, perhaps in another tab: show where the turn is now.
    if (!(error instanceof AgentRequestError && error.status === 409)) throw error;
    response = await getFal().agent.responses.retrieve(id);
  }
  await store.saveResponse(response);
  return view({ ...row, response });
}

export async function stopTurn(owner: string, id: string): Promise<Turn> {
  const row = await ownedTurn(owner, id);
  const response = await getFal().agent.responses.cancel(id);
  await store.saveResponse(response);
  return view({ ...row, response });
}

// --- helpers ---

const notFound = () => new UserError(404, "That chat doesn't exist, or it was started in another browser.");

const hash = (...parts: string[]) => createHash("sha256").update(parts.join("\n")).digest("hex");

async function ownedTurn(owner: string, id: string) {
  const row = await store.getTurn(owner, id);
  if (!row) throw notFound();
  return row;
}

function view(row: store.TurnRow): Turn {
  const replies = Object.fromEntries(Object.entries(row.answers).map(([id, a]) => [id, a.label]));
  return toTurn(row.response, row.prompt, replies);
}

function checkPrompt(prompt: Prompt): Prompt {
  const text = typeof prompt?.text === "string" ? prompt.text.trim() : "";
  const attachments = Array.isArray(prompt?.attachments) ? prompt.attachments : [];
  if (!text) throw new UserError(400, "Describe what you want to make.");
  if (text.length > MAX_TEXT) throw new UserError(400, "That message is too long. Keep it under 10,000 characters.");
  if (attachments.length > MAX_ATTACHMENTS) throw new UserError(400, `Attach up to ${MAX_ATTACHMENTS} files at a time.`);
  for (const a of attachments) {
    if (!["image", "video", "artifact"].includes(a.type) || typeof a.url !== "string") {
      throw new UserError(400, "One of the attachments couldn't be read. Remove it and try again.");
    }
    if (a.type !== "artifact" && !/^https?:\/\//.test(a.url)) {
      throw new UserError(400, "Attachments need a full web address starting with https://.");
    }
  }
  return { text, attachments };
}

/** A referenced result must come from this same chat, not from another visitor's. */
async function checkArtifacts(owner: string, chatId: string | undefined, attachments: Attachment[]) {
  const wanted = attachments.filter((a) => a.type === "artifact");
  if (wanted.length === 0) return;
  const rows = chatId ? await store.listTurns(owner, chatId) : [];
  const known = new Set(rows.flatMap((r) => r.response.output.filter((o) => o.type === "fal.artifact").map((o) => o.id)));
  if (wanted.some((a) => !a.artifactId || !known.has(a.artifactId))) {
    throw new UserError(400, "That result belongs to a different chat. Remove it and try again.");
  }
}

async function checkLimits(owner: string) {
  const { mine, everyone } = await store.countRecent(owner);
  if (mine >= Number(process.env.DAILY_LIMIT_PER_VISITOR || 30)) {
    throw new UserError(429, "You've reached today's message limit. It frees up again over the next 24 hours.");
  }
  if (everyone >= Number(process.env.DAILY_LIMIT_TOTAL || 200)) {
    throw new UserError(429, "Easel has reached its limit for today. Please come back tomorrow.");
  }
}

function toContent(prompt: Prompt): AgentInputContent[] {
  return [
    { type: "input_text", text: prompt.text },
    ...prompt.attachments.map((a): AgentInputContent => {
      if (a.type === "artifact") return { type: "fal.input_artifact", artifact_id: a.artifactId! };
      if (a.type === "image") return { type: "input_image", image_url: a.url };
      return { type: "input_file", file_url: a.url, mime_type: a.mime };
    }),
  ];
}

/** The user's choice in words, for showing in the thread later. */
function describe(response: AgentResponse, requestId: string, answer: Answer): string {
  if (answer.kind === "approval") return answer.decision === "approve" ? "Approved" : "Declined";
  const request = response.output.find((item) => item.id === requestId);
  const questions = request?.type === "fal.input_request" && request.kind === "clarification" ? request.questions : [];
  return answer.answers
    .flatMap((a) => {
      const options = questions.find((q) => q.id === a.question_id)?.options ?? [];
      return [...a.selected_option_ids.map((id) => options.find((o) => o.id === id)?.label ?? id), a.text];
    })
    .filter(Boolean)
    .join(", ");
}
