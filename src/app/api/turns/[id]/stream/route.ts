import { watchTurn } from "@/lib/agent";
import { explain } from "@/lib/errors";
import { getOrCreateVisitor } from "@/lib/http";

// Hosts cut long requests off. That's fine: EventSource reconnects by itself and picks the same
// turn back up, because the work happens at fal and not in this request.
export const maxDuration = 300;

/** Live updates for one turn, as server-sent events. Each event is the whole turn, not a diff. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const visitor = await getOrCreateVisitor();
  const { id } = await params;
  const watching = new AbortController();
  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval>;

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (!watching.signal.aborted) {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        }
      };
      // Proxies drop connections that look idle, and a video can take minutes.
      heartbeat = setInterval(() => {
        if (!watching.signal.aborted) controller.enqueue(encoder.encode(": still here\n\n"));
      }, 15_000);
      try {
        for await (const turn of watchTurn(visitor, id, watching.signal)) send("turn", turn);
      } catch (error) {
        if (!watching.signal.aborted) {
          console.error("[easel] stream", id, error);
          send("problem", { error: explain(error).message });
        }
      } finally {
        clearInterval(heartbeat);
        if (!watching.signal.aborted) controller.close();
      }
    },
    cancel() {
      clearInterval(heartbeat);
      watching.abort();
    },
  });

  return new Response(body, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform" },
  });
}
