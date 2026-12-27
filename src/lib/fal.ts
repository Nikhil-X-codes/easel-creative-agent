import { createFalClient } from "@fal-ai/client";
import { demoFetch } from "./demo-fal";
import type { Mode } from "./types";
import { UserError } from "./errors";

export function getMode(): Mode {
  if (process.env.DEMO_MODE === "1") return "demo";
  return process.env.FAL_KEY ? "live" : "unconfigured";
}

type Fal = ReturnType<typeof createFalClient>;
let client: { mode: Mode; fal: Fal } | undefined;

/** The one fal client. Server only: the key must never reach the browser. */
export function getFal(): Fal {
  const mode = getMode();
  if (mode === "unconfigured") {
    throw new UserError(503, "This app has no FAL_KEY yet. Add one to .env.local and restart the server.");
  }
  if (client?.mode !== mode) {
    client = {
      mode,
      // Demo mode swaps only the network layer, so the real SDK code still runs.
      fal:
        mode === "demo"
          ? createFalClient({ credentials: "demo:demo", fetch: demoFetch })
          : createFalClient({ credentials: process.env.FAL_KEY }),
    };
  }
  return client.fal;
}
