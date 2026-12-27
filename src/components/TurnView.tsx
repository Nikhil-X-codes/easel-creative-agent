import Markdown from "react-markdown";
import { isRunning, type Answer, type Media, type Part, type Prompt, type Turn } from "@/lib/types";
import { AskCard } from "./AskCard";
import { Icon } from "./Icon";
import { MediaCard } from "./MediaCard";

/** One exchange: what the user asked, and everything the agent did about it. */
export function TurnView(props: {
  turn: Turn;
  canBuildOn: boolean;
  onBuildOn: (media: Media, text: string) => void;
  onResend: () => void;
  onAnswer: (requestId: string, answer?: Answer) => Promise<void>;
}) {
  const { turn, canBuildOn, onBuildOn, onResend, onAnswer } = props;
  const making = turn.parts.some((p) => p.type === "task" && p.state === "running");
  const lastAsk = turn.parts.findLast((p) => p.type === "ask");

  return (
    <section className="turn">
      <UserMessage prompt={turn.prompt} />

      {turn.parts.map((part) => {
        switch (part.type) {
          case "text":
            return (
              <div key={part.id} className="reply">
                {/* Results already appear as cards, so skip images the agent embeds in its text. */}
                <Markdown disallowedElements={["img"]} components={{ a: (p) => <a href={p.href} target="_blank" rel="noreferrer">{p.children}</a> }}>
                  {part.text}
                </Markdown>
              </div>
            );
          case "media":
            return (
              <div key={part.id} className={part.items.length > 1 ? "gallery many" : "gallery"}>
                {part.items.map((m) => <MediaCard key={m.id} media={m} canBuildOn={canBuildOn} onBuildOn={onBuildOn} />)}
              </div>
            );
          case "task":
            return <TaskCard key={part.id} task={part} />;
          case "ask":
            return <AskCard key={part.id} ask={part} onAnswer={(answer) => onAnswer(part.id, answer)} />;
        }
      })}

      <div aria-live="polite">
        {/* A progress card already says what's happening, so don't repeat it. */}
        {isRunning(turn.state) && (!making || turn.state === "stopping") && (
          <p className="status">
            <span className="spinner" />
            {turn.state === "queued" ? "Waiting to start" : turn.state === "stopping" ? "Stopping" : (turn.activity ?? "Working")}
          </p>
        )}
        {turn.state === "blocked" && lastAsk && (
          <p className="alert">
            <Icon name="alert" /> <span>Your answer was saved, but the agent couldn&apos;t continue. {turn.error}</span>
            <button className="button" onClick={() => onAnswer(lastAsk.id)}>Try again</button>
          </p>
        )}
        {turn.state === "failed" && (
          <p className="alert">
            <Icon name="alert" />
            <span>This didn&apos;t work. {turn.error}</span>
            {canBuildOn && <button className="button" onClick={onResend}>Edit and resend</button>}
          </p>
        )}
        {turn.state === "incomplete" && <p className="status">The agent stopped early. Ask it to continue if something is missing.</p>}
        {turn.state === "stopped" && <p className="status">Stopped. Anything already made is still yours.</p>}
        {turn.state === "done" && turn.parts.length === 0 && <p className="status">The agent finished without a reply. Try adding more detail.</p>}
      </div>
    </section>
  );
}

export function UserMessage({ prompt }: { prompt: Prompt }) {
  return (
    <div className="user-message">
      {prompt.attachments.length > 0 && (
        <div className="thumbs">
          {prompt.attachments.map((a) =>
            a.type === "video" || a.mime?.startsWith("video/") ? (
              <video key={a.url} src={a.url} muted playsInline preload="metadata" aria-label={a.name} />
            ) : (
              <img key={a.url} src={a.url} alt={a.name} />
            ),
          )}
        </div>
      )}
      <p>{prompt.text}</p>
    </div>
  );
}

function TaskCard({ task }: { task: Extract<Part, { type: "task" }> }) {
  if (task.state === "failed") {
    return (
      <div className="task failed">
        <strong>{task.label} didn&apos;t work</strong>
        {task.message && <span>{task.message}</span>}
      </div>
    );
  }
  const { completed, total } = task.progress ?? {};
  return (
    <div className="task">
      <strong>{task.label}</strong>
      {/* Without a value the bar is indeterminate, which is honest when fal reports no total. */}
      <progress value={total ? completed : undefined} max={total || 1} aria-label={task.label} />
      <span>{task.message ?? "You can leave this page. It will be here when you come back."}</span>
    </div>
  );
}
