import { useState } from "react";
import type { Answer, Part, Question } from "@/lib/types";
import { Icon } from "./Icon";

type Choice = { options: string[]; text: string };

/** The agent's question or approval, answered in place. */
export function AskCard({ ask, onAnswer }: {
  ask: Extract<Part, { type: "ask" }>;
  onAnswer: (answer: Answer) => Promise<void>;
}) {
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [busy, setBusy] = useState(false);

  async function submit(answer: Answer) {
    setBusy(true);
    await onAnswer(answer);
    setBusy(false);
  }

  if (!ask.open) {
    return (
      <div className="ask answered">
        <span>{ask.prompt}</span>
        {ask.reply && <strong><Icon name="check" /> {ask.reply}</strong>}
      </div>
    );
  }

  if (ask.kind === "approval") {
    return (
      <div className="ask">
        <p>{ask.prompt}</p>
        <div className="row">
          <button className="button primary" disabled={busy} onClick={() => submit({ kind: "approval", decision: "approve" })}>Approve</button>
          <button className="button" disabled={busy} onClick={() => submit({ kind: "approval", decision: "reject" })}>Decline</button>
        </div>
      </div>
    );
  }

  const choiceFor = (q: Question): Choice => choices[q.id] ?? { options: [], text: "" };
  const complete = ask.questions.every((q) => choiceFor(q).options.length > 0 || choiceFor(q).text.trim());

  function toggle(q: Question, option: string) {
    const { options, text } = choiceFor(q);
    const next = options.includes(option)
      ? options.filter((o) => o !== option)
      : q.multiple ? [...options, option] : [option];
    setChoices({ ...choices, [q.id]: { options: next, text } });
  }

  return (
    <form
      className="ask"
      onSubmit={(event) => {
        event.preventDefault();
        void submit({
          kind: "answers",
          answers: ask.questions.map((q) => {
            const { options, text } = choiceFor(q);
            return { question_id: q.id, selected_option_ids: options, ...(text.trim() && { text: text.trim() }) };
          }),
        });
      }}
    >
      <p>{ask.prompt}</p>
      {ask.questions.map((q) => (
        <fieldset key={q.id} disabled={busy}>
          {q.text !== ask.prompt && <legend>{q.text}{q.multiple && " (choose any)"}</legend>}
          <div className="options">
            {q.options.map((o) => (
              <button type="button" key={o.id} aria-pressed={choiceFor(q).options.includes(o.id)} onClick={() => toggle(q, o.id)}>
                <strong>{o.label}</strong>
                {o.description && <span>{o.description}</span>}
              </button>
            ))}
          </div>
          {q.allowText && (
            <input
              type="text"
              maxLength={2000}
              aria-label={`${q.text}: your own answer`}
              placeholder={q.options.length > 0 ? "Or say it in your own words" : "Your answer"}
              value={choiceFor(q).text}
              onChange={(e) => setChoices({ ...choices, [q.id]: { ...choiceFor(q), text: e.target.value } })}
            />
          )}
        </fieldset>
      ))}
      <div className="row"><button className="button primary" disabled={busy || !complete}>Continue</button></div>
    </form>
  );
}
