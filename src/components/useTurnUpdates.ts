import { useEffect, useState } from "react";
import { isRunning, type Turn } from "@/lib/types";

/**
 * Listen to a turn while the agent is working on it. The browser's EventSource reconnects by itself
 * after a dropped connection, and every event is the full turn, so nothing can be missed.
 */
export function useTurnUpdates(turn: Turn | undefined, onUpdate: (turn: Turn) => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const id = turn && isRunning(turn.state) ? turn.id : null;

  useEffect(() => {
    if (!id) return;
    setProblem(null);
    const source = new EventSource(`/api/turns/${encodeURIComponent(id)}/stream`);
    source.addEventListener("turn", (event) => {
      const next = JSON.parse(event.data) as Turn;
      if (!isRunning(next.state)) source.close();
      onUpdate(next);
    });
    source.addEventListener("problem", (event) => {
      source.close();
      setProblem(JSON.parse(event.data).error);
    });
    source.onerror = () => {
      // Only CLOSED means the browser gave up; otherwise it is already reconnecting.
      if (source.readyState === EventSource.CLOSED) setProblem("Lost the connection to this chat.");
    };
    return () => source.close();
  }, [id, attempt, onUpdate]);

  return { problem: id ? problem : null, reconnect: () => setAttempt((n) => n + 1) };
}
