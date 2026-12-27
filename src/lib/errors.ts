import { AgentRequestError, ApiError } from "@fal-ai/client";

/** An error whose message is written for the person using the app. */
export class UserError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Turn any failure into a status and a sentence that says what happened and what to do next. */
export function explain(error: unknown): { status: number; message: string } {
  if (error instanceof UserError) return { status: error.status, message: error.message };

  // Agent calls throw AgentRequestError; file uploads throw ApiError.
  if (error instanceof AgentRequestError || error instanceof ApiError) {
    const { status, message } = error;
    if (status === 402 || /balance|credit|locked/i.test(message)) {
      return { status: 402, message: "The fal account behind this app is out of credit. Top it up, then send again." };
    }
    if (status === 401 || status === 403) {
      return {
        status: 502,
        message: "fal refused this app's API key. Check that FAL_KEY is correct and was created with the AGENT permission preset.",
      };
    }
    if (status === 404 || status === 410) {
      return { status: 404, message: "fal no longer has this result. Start a new chat to make it again." };
    }
    if (status === 409) {
      return { status: 409, message: "This chat moved on in the meantime. Reload the page to see where it is now." };
    }
    if (status === 400 || status === 422) {
      return { status: 422, message: `fal couldn't accept that request: ${message}` };
    }
    if (status === 429) {
      return { status: 429, message: "fal is getting too many requests right now. Wait a minute, then try again." };
    }
    return { status: 502, message: "Couldn't reach fal. Check your connection, then try again." };
  }

  return { status: 500, message: "Something went wrong on our side. Try again." };
}
