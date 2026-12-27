import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Attachment, Part, Turn } from "@/lib/types";

// These run the real service and the real fal SDK. Only the network is replaced, by demoFetch.
process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "easel-")), "test.db").replaceAll("\\", "/")}`;
process.env.DEMO_MODE = "1";
process.env.DEMO_PACE_MS = "5";
process.env.DAILY_LIMIT_TOTAL = "1000";

let agent: typeof import("@/lib/agent");
let store: typeof import("@/lib/store");
beforeAll(async () => {
  agent = await import("@/lib/agent");
  store = await import("@/lib/store");
});

const visitor = () => crypto.randomUUID();
const send = (owner: string, text: string, more: { chatId?: string; attachments?: Attachment[]; key?: string } = {}) =>
  agent.sendMessage(owner, {
    chatId: more.chatId,
    prompt: { text, attachments: more.attachments ?? [] },
    key: more.key ?? crypto.randomUUID(),
  });

async function watch(owner: string, id: string): Promise<Turn[]> {
  const seen: Turn[] = [];
  for await (const turn of agent.watchTurn(owner, id)) seen.push(turn);
  return seen;
}
const last = async (owner: string, id: string) => (await watch(owner, id)).at(-1)!;
const find = <T extends Part["type"]>(turn: Turn, type: T) =>
  turn.parts.filter((p): p is Extract<Part, { type: T }> => p.type === type);

describe("making something", () => {
  it("shows progress, then the images", async () => {
    const me = visitor();
    const { id } = await send(me, "a blue ceramic mug");
    const turns = await watch(me, id);
    expect(turns.some((t) => find(t, "task").some((p) => p.state === "running"))).toBe(true);
    const end = turns.at(-1)!;
    expect(end.state).toBe("done");
    expect(find(end, "task")).toEqual([]);
    expect(find(end, "media")[0].items).toHaveLength(2);
  });

  it("keeps the results when one generation fails", async () => {
    const me = visitor();
    const end = await last(me, (await send(me, "please fail once")).id);
    expect(end.state).toBe("done");
    expect(find(end, "task")[0]).toMatchObject({ state: "failed", message: expect.stringContaining("rejected") });
    expect(find(end, "media")).toHaveLength(1);
  });

  it("reports why a whole task failed", async () => {
    const me = visitor();
    const end = await last(me, (await send(me, "crash")).id);
    expect(end).toMatchObject({ state: "failed", error: "The model provider is unavailable." });
  });

  it("builds on an earlier result in the same chat", async () => {
    const me = visitor();
    const first = await last(me, (await send(me, "a mug")).id);
    const image = find(first, "media")[0].items[0];
    const attachment: Attachment = { type: "artifact", artifactId: image.id, url: image.url, name: "Result" };
    const next = await send(me, "warmer light", { chatId: first.chatId, attachments: [attachment] });
    expect(next.chatId).toBe(first.chatId);
    expect(find(await last(me, next.id), "media")[0].items).toHaveLength(1);
    await expect(send(me, "warmer light", { attachments: [attachment] })).rejects.toThrow("different chat");
  });
});

describe("questions and approvals", () => {
  it("pauses for a question, then continues with the answer", async () => {
    const me = visitor();
    const { id } = await send(me, "a poster for a jazz night");
    const paused = await last(me, id);
    const [ask] = find(paused, "ask");
    expect(paused.state).toBe("waiting");
    expect(ask).toMatchObject({ open: true, kind: "clarification" });

    await agent.answerTurn(me, id, ask.id, {
      kind: "answers",
      answers: [{ question_id: "style", selected_option_ids: ["bold"] }],
    });
    const end = await last(me, id);
    expect(end.state).toBe("done");
    expect(find(end, "ask")[0]).toMatchObject({ open: false, reply: "Bold and graphic" });
  });

  it("makes a video only after approval", async () => {
    const me = visitor();
    const { id } = await send(me, "a video of waves");
    const paused = await last(me, id);
    expect(find(paused, "media")).toEqual([]);
    await agent.answerTurn(me, id, find(paused, "ask")[0].id, { kind: "approval", decision: "approve" });
    expect(find(await last(me, id), "media")[0].items[0].kind).toBe("video");
  });

  it("makes nothing when declined, and ignores a late second answer", async () => {
    const me = visitor();
    const { id } = await send(me, "a video of waves");
    const ask = find(await last(me, id), "ask")[0];
    await agent.answerTurn(me, id, ask.id, { kind: "approval", decision: "reject" });
    const late = await agent.answerTurn(me, id, ask.id, { kind: "approval", decision: "approve" });
    expect(find(late, "ask")[0].reply).toBe("Declined");
    expect(find(await last(me, id), "media")).toEqual([]);
  });

  it("can be stopped", async () => {
    const me = visitor();
    const { id } = await send(me, "a mug");
    expect((await agent.stopTurn(me, id)).state).toBe("stopped");
    expect((await last(me, id)).state).toBe("stopped");
  });
});

describe("history", () => {
  it("catches up on work that finished while nobody was watching", async () => {
    const me = visitor();
    const { chatId } = await send(me, "a mug on a shelf");
    expect(await store.listChats(me)).toMatchObject([{ id: chatId, title: "a mug on a shelf" }]);
    await vi.waitFor(async () => expect((await agent.openChat(me, chatId))[0].state).toBe("done"), 5000);
  });

  it("hides chats from everyone else", async () => {
    const me = visitor();
    const stranger = visitor();
    const { id, chatId } = await send(me, "secret mug");
    expect(await store.listChats(stranger)).toEqual([]);
    await expect(agent.openChat(stranger, chatId)).rejects.toThrow("doesn't exist");
    await expect(send(stranger, "hi", { chatId })).rejects.toThrow("doesn't exist");
    await expect(agent.stopTurn(stranger, id)).rejects.toThrow("doesn't exist");
    await expect(watch(stranger, id)).rejects.toThrow("doesn't exist");
  });
});

describe("guard rails", () => {
  it("never starts the same message twice", async () => {
    const me = visitor();
    const key = crypto.randomUUID();
    const [a, b] = [await send(me, "a mug", { key }), await send(me, "a mug", { key })];
    expect(a.id).toBe(b.id);
    expect(await store.listTurns(me, a.chatId)).toHaveLength(1);
  });

  it("rejects empty messages and unusable links", async () => {
    await expect(send(visitor(), "   ")).rejects.toThrow("Describe");
    const attachments: Attachment[] = [{ type: "image", url: "javascript:alert(1)", name: "x" }];
    await expect(send(visitor(), "edit", { attachments })).rejects.toThrow("full web address");
  });

  it("stops a visitor at the daily limit", async () => {
    vi.stubEnv("DAILY_LIMIT_PER_VISITOR", "1");
    const me = visitor();
    await send(me, "one");
    await expect(send(me, "two")).rejects.toThrow("message limit");
    vi.unstubAllEnvs();
  });
});
