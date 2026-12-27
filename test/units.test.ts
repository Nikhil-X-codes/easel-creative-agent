import { AgentRequestError, type AgentResponse } from "@fal-ai/client";
import { describe, expect, it } from "vitest";
import { explain } from "@/lib/errors";
import { hasExpiredMedia, toTurn } from "@/lib/turns";
import { linkToAttachment } from "@/lib/uploads";

const response = (change: Partial<AgentResponse>, fal: Partial<AgentResponse["fal"]> = {}): AgentResponse => ({
  id: "r", status: "in_progress", output: [], error: null, usage: null, ...change,
  fal: {
    conversation_id: "c", phase: "running", sequence_number: 1, pending_input_ids: [], final_artifact_ids: [], ...fal,
  },
});
const prompt = { text: "hi", attachments: [] };

describe("toTurn", () => {
  it("offers a retry when an answer was saved but the agent couldn't resume", () => {
    const turn = toTurn(
      response({}, { pending_submission: { input_request_id: "q", action: "retry_input", error: { code: "x", message: "No credit" } } }),
      prompt,
    );
    expect(turn).toMatchObject({ state: "blocked", error: "No credit" });
  });

  it("shows the text version of blocks it doesn't know", () => {
    const block = { type: "fal.block" as const, id: "b", kind: "plan", revision: 1, fallback_text: "1. Shoot 2. Edit", data: {} };
    const turn = toTurn(response({ output: [{ id: "m", type: "message", role: "assistant", status: "completed", content: [block] }] }), prompt);
    expect(turn.parts).toEqual([{ type: "text", id: "m", text: "1. Shoot 2. Edit" }]);
  });

  it("shows the video, not its thumbnail", () => {
    const files = [
      { role: "thumbnail", url: "t.jpg", mime_type: "image/jpeg" },
      { role: "output", url: "v.mp4", mime_type: "video/mp4", url_expires_at: "2026-01-01T00:00:00Z" },
    ];
    const r = response({ output: [{ id: "a", type: "fal.artifact", kind: "media", media_type: "video", revision: 1, files }] });
    expect(toTurn(r, prompt).parts[0]).toMatchObject({ items: [{ kind: "video", url: "v.mp4" }] });
    expect(hasExpiredMedia(r, Date.parse("2025-12-31"))).toBe(false);
    expect(hasExpiredMedia(r, Date.parse("2026-01-02"))).toBe(true);
  });
});

describe("explain", () => {
  const failure = (status: number, message = "x") =>
    explain(new AgentRequestError(Object.assign(new Error(message), { status }))).message;
  it("says what to do about each kind of failure", () => {
    expect(failure(401)).toContain("AGENT permission");
    expect(failure(403, "Exhausted balance")).toContain("out of credit");
    expect(failure(429)).toContain("Wait a minute");
    expect(failure(422, "bad image")).toContain("bad image");
    expect(explain(new Error("secret detail")).message).not.toContain("secret");
  });
});

describe("linkToAttachment", () => {
  it("only accepts links straight to an image or video", () => {
    expect(linkToAttachment("https://x.com/a/My%20cat.PNG?w=2")).toMatchObject({ type: "image", name: "My cat.PNG" });
    expect(linkToAttachment("https://x.com/a.mov")).toMatchObject({ type: "video", mime: "video/quicktime" });
    for (const text of ["https://x.com/shop", "look https://x.com/a.png", "file:///a.png", "https://x.com/%E0%A4.png"]) {
      expect(linkToAttachment(text)).toBeNull();
    }
  });
});
