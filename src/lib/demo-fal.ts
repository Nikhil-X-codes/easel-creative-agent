import type {
  AgentArtifact,
  AgentInputRequest,
  AgentOperation,
  AgentRequest,
  AgentResponse,
} from "@fal-ai/client";

// A small stand-in for fal's Agent API, used by DEMO_MODE and the tests. It is a `fetch`
// replacement, so the real SDK still builds requests, parses the event stream and validates every
// snapshot. No AI runs here: it returns the sample files in public/demo.
//
// Words in the message pick the scenario: "video"/"animate" asks for approval first, "poster"/"ad"
// asks a question, "fail" shows a failed generation, "crash" fails the whole task.

type Run = {
  response: AgentResponse;
  watchers: Set<() => void>;
  answer?: (value: { decision?: string }) => void;
};

type Demo = { runs: Map<string, Run>; keys: Map<string, string>; files: Map<string, File> };
// Kept on globalThis so it survives hot reloads and is shared between routes.
const demo: Demo = ((globalThis as { easelDemo?: Demo }).easelDemo ??= {
  runs: new Map(),
  keys: new Map(),
  files: new Map(),
});

export const demoFiles = demo.files;

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
const pace = () => Number(process.env.DEMO_PACE_MS || 700);
const sleep = (steps = 1) => new Promise((resolve) => setTimeout(resolve, pace() * steps));

export const demoFetch: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const method = init?.method ?? "GET";
  const path = url.pathname.replace("/api/agent-v2/sdk", "");
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
  const key = new Headers(init?.headers).get("idempotency-key") ?? "";

  if (method === "POST" && path === "/responses") {
    const existing = demo.runs.get(demo.keys.get(key) ?? "");
    if (existing) return Response.json(existing.response);
    const run = start(body);
    if (key) demo.keys.set(key, run.response.id);
    return Response.json(run.response);
  }

  const [, id, action] = path.match(/^\/responses\/([^/]+)(?:\/(\w+))?$/) ?? [];
  const run = demo.runs.get(id);
  if (!run) return fail(404, "Response not found");

  if (method === "GET") return url.searchParams.has("stream") ? stream(run) : Response.json(run.response);
  if (action === "cancel") {
    finish(run, "cancelled");
    return Response.json(run.response);
  }
  if (action === "input") {
    if (demo.keys.has(key)) return Response.json(run.response);
    const request = run.response.output.find((item) => item.id === body.input_request_id);
    if (request?.type !== "fal.input_request" || request.status !== "pending") {
      return fail(409, "This question was already answered");
    }
    demo.keys.set(key, id);
    update(run, (r) => {
      request.status = body.answer.decision === "reject" ? "rejected" : "answered";
      r.fal.pending_input_ids = [];
      r.fal.phase = "running";
    });
    run.answer?.(body.answer);
    return Response.json(run.response);
  }
  return fail(404, "Not part of the demo");
};

const fail = (status: number, message: string) => Response.json({ error: { message } }, { status });

function start(request: AgentRequest): Run {
  const run: Run = {
    watchers: new Set(),
    response: {
      id: newId("resp"),
      status: "queued",
      output: [],
      error: null,
      usage: null,
      fal: {
        conversation_id: request.conversation ?? newId("conv"),
        phase: "queued",
        sequence_number: 0,
        pending_input_ids: [],
        final_artifact_ids: [],
        activities: [],
      },
    },
  };
  demo.runs.set(run.response.id, run);
  void play(run, request);
  return run;
}

/** Apply a change and tell everyone watching, unless the run is already over. */
function update(run: Run, change: (response: AgentResponse) => void) {
  if (["completed", "failed", "cancelled"].includes(run.response.status)) return;
  change(run.response);
  run.response.fal.sequence_number += 1;
  run.watchers.forEach((notify) => notify());
}

function finish(run: Run, status: "completed" | "failed" | "cancelled", message?: string) {
  update(run, (r) => {
    r.status = status;
    r.fal.phase = "finished";
    r.fal.pending_input_ids = [];
    r.error = message ? { code: "demo", message } : null;
    for (const item of r.output) {
      if (item.type === "fal.operation" && item.status === "in_progress") item.status = "cancelled";
      if (item.type === "fal.input_request" && item.status === "pending") item.status = "cancelled";
    }
    r.fal.activities?.forEach((a) => (a.status = "completed"));
  });
}

function stream(run: Run): Response {
  let notify: () => void;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      notify = () => {
        const { response } = run;
        const event = {
          type: "response.updated",
          sequence_number: response.fal.sequence_number,
          response_id: response.id,
          response,
        };
        controller.enqueue(encoder.encode(`event: response.updated\ndata: ${JSON.stringify(event)}\n\n`));
      };
      run.watchers.add(notify);
      notify();
    },
    cancel() {
      run.watchers.delete(notify);
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

// --- the scripted agent ---

async function play(run: Run, request: AgentRequest) {
  const content = typeof request.input === "string" ? [] : request.input[0].content;
  const text = content.map((c) => (c.type === "input_text" ? c.text : "")).join(" ").toLowerCase();
  const editing = content.some((c) => c.type !== "input_text");

  await sleep();
  update(run, (r) => {
    r.status = "in_progress";
    r.fal.phase = "running";
  });
  await step(run, "Reading your request");
  if (text.includes("crash")) return finish(run, "failed", "The model provider is unavailable.");

  if (/\b(poster|ad)\b/.test(text)) {
    await say(run, "Happy to. One quick question so I get the look right.");
    await ask(run, {
      kind: "clarification",
      prompt: "Which direction should I take?",
      questions: [
        {
          id: "style",
          text: "Visual style",
          multiple: false,
          allow_text: true,
          options: [
            { id: "bold", label: "Bold and graphic", description: "Flat colour, big shapes" },
            { id: "photo", label: "Photographic", description: "Studio light, real textures" },
            { id: "drawn", label: "Hand-drawn", description: "Ink lines, paper grain" },
          ],
        },
      ],
    });
  }

  await step(run, "Choosing a model");

  if (/\b(video|animate|clip)\b/.test(text)) {
    const { decision } = await ask(run, {
      kind: "approval",
      prompt: "This is a 5-second video, estimated at $0.90. Go ahead?",
    });
    if (decision === "reject") {
      await say(run, "No problem, I haven't generated anything. Want a still image instead?");
      return finish(run, "completed");
    }
    await say(run, "Making your video now. Videos usually take a minute or two.");
    await generate(run, "Generating video", "video", ["/demo/sample.mp4"], 5);
  } else {
    await say(run, editing ? "Applying that to your image." : "Making two options so you can compare.");
    if (text.includes("fail")) await generate(run, "Generating image", "image", null, 2);
    const files = editing ? ["/demo/sample-3.svg"] : ["/demo/sample-1.svg", "/demo/sample-2.svg"];
    await generate(run, editing ? "Editing image" : "Generating images", "image", files, 4);
  }

  await say(run, "Here you go. **Tell me what to change**, or use the buttons under a result to build on it.");
  finish(run, "completed");
}

async function step(run: Run, label: string) {
  const id = newId("act");
  update(run, (r) => {
    r.fal.activities!.push({
      id, label, kind: "tool", node: "demo", turn_id: "demo", status: "running", started_at: Date.now(),
    });
  });
  await sleep();
  update(run, (r) => (r.fal.activities!.find((a) => a.id === id)!.status = "completed"));
}

async function say(run: Run, text: string) {
  const id = newId("msg");
  const words = text.split(" ");
  for (let i = 4; i < words.length + 4; i += 4) {
    update(run, (r) => {
      const part = { type: "output_text" as const, text: words.slice(0, i).join(" "), annotations: [] };
      const message = r.output.find((item) => item.id === id);
      if (message?.type === "message") message.content = [part];
      else r.output.push({ id, type: "message", role: "assistant", status: "completed", content: [part] });
    });
    await sleep(0.15);
  }
}

type NewRequest = Pick<AgentInputRequest, "kind" | "prompt"> &
  Partial<Pick<Extract<AgentInputRequest, { kind: "clarification" }>, "questions">>;

function ask(run: Run, request: NewRequest): Promise<{ decision?: string }> {
  const id = newId("ask");
  return new Promise((resolve) => {
    run.answer = resolve;
    update(run, (r) => {
      r.output.push({
        id,
        type: "fal.input_request",
        status: "pending",
        ...(request.kind === "approval"
          ? { target: { item_id: "demo", revision: 1 }, accepted_answers: ["approve", "reject"] }
          : {}),
        ...request,
      } as AgentInputRequest);
      r.fal.pending_input_ids = [id];
      r.fal.phase = "waiting_for_input";
    });
  });
}

async function generate(run: Run, name: string, type: "image" | "video", files: string[] | null, steps: number) {
  const operation: AgentOperation = {
    id: newId("op"), type: "fal.operation", kind: "generation", name, status: "in_progress", artifact_ids: [], error: null,
  };
  update(run, (r) => r.output.push(operation));
  for (let i = 1; i <= steps; i++) {
    await sleep();
    update(run, () => (operation.progress = { completed: i, total: steps }));
  }
  update(run, (r) => {
    if (!files) {
      operation.status = "failed";
      operation.error = { code: "demo", message: "The model rejected this prompt. Trying another one." };
      return;
    }
    operation.status = "completed";
    for (const url of files) {
      const artifact: AgentArtifact = {
        id: newId("art"), type: "fal.artifact", kind: "media", media_type: type, revision: 1,
        files: [{ role: "output", url, mime_type: type === "video" ? "video/mp4" : "image/svg+xml" }],
      };
      operation.artifact_ids.push(artifact.id);
      r.output.push(artifact);
    }
  });
}
