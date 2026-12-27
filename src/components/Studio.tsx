"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { isOpen, isRunning, type Answer, type ChatSummary, type Media, type Mode, type Prompt, type Turn } from "@/lib/types";
import { api, messageOf } from "./api";
import { Composer } from "./Composer";
import { Icon } from "./Icon";
import { TurnView, UserMessage } from "./TurnView";
import { useTurnUpdates } from "./useTurnUpdates";
import { Welcome } from "./Welcome";

const EMPTY: Prompt = { text: "", attachments: [] };

/** The whole app: owns the state, talks to our API, and hands everything else down as props. */
export function Studio({ mode }: { mode: Mode }) {
  const router = useRouter();
  const chatId = useSearchParams().get("chat");

  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<Prompt>(EMPTY);
  const [sending, setSending] = useState<Prompt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // The chat whose turns are in `turns`. Lets a brand-new chat skip loading what we already have.
  const shownChat = useRef<string | null>(null);
  // The last send that failed. Resending the same content reuses its key, so fal won't run it twice.
  const lastTry = useRef<{ content: string; key: string } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const main = useRef<HTMLElement>(null);
  // True while the view should follow the newest content. Scrolling up to look at something ends it.
  const following = useRef(false);

  const latest = turns.at(-1);
  const busy = Boolean(sending) || Boolean(latest && isOpen(latest.state));

  const refreshChats = useCallback(() => {
    api<ChatSummary[]>("/api/chats").then(setChats, () => {}); // the list is not worth an error
  }, []);
  useEffect(refreshChats, [refreshChats]);

  const updateTurn = useCallback((next: Turn) => {
    setTurns((all) => all.map((turn) => (turn.id === next.id ? next : turn)));
  }, []);
  const { problem, reconnect } = useTurnUpdates(latest, updateTurn);

  // Load the chat named in the address bar, so links, reloads and the back button all work.
  useEffect(() => {
    if (shownChat.current === chatId) return;
    shownChat.current = chatId;
    following.current = Boolean(chatId);
    setTurns([]);
    // The agent can only reuse results from the same chat, so don't carry them into this one.
    setDraft((now) => ({ ...now, attachments: now.attachments.filter((a) => a.type !== "artifact") }));
    setError(null);
    setMenuOpen(false);
    setLoading(Boolean(chatId));
    if (!chatId) return;
    api<Turn[]>(`/api/chats/${encodeURIComponent(chatId)}`)
      .then(
        (loaded) => shownChat.current === chatId && setTurns(loaded),
        (e) => shownChat.current === chatId && setError(messageOf(e)),
      )
      .finally(() => shownChat.current === chatId && setLoading(false));
  }, [chatId]);

  // Stay at the bottom as the thread grows. Watching its size also covers images that load late.
  useEffect(() => {
    const onScroll = () => {
      const { scrollHeight, scrollTop, clientHeight } = document.scrollingElement!;
      following.current = scrollHeight - scrollTop - clientHeight < 80;
    };
    const resized = new ResizeObserver(() => {
      if (following.current) window.scrollTo(0, document.scrollingElement!.scrollHeight);
    });
    resized.observe(main.current!);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      resized.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  async function send() {
    const prompt = draft;
    const from = chatId;
    const content = JSON.stringify([from, prompt]);
    const key = lastTry.current?.content === content ? lastTry.current.key : crypto.randomUUID();
    lastTry.current = { content, key };
    following.current = true;
    setError(null);
    setSending(prompt);
    setDraft(EMPTY);
    try {
      const turn = await api<Turn>("/api/messages", { chatId: from ?? undefined, prompt, key });
      lastTry.current = null;
      refreshChats();
      if (shownChat.current !== from) return; // the user opened another chat meanwhile
      setTurns((all) => [...all, turn]);
      shownChat.current = turn.chatId;
      if (!from) router.replace(`/?chat=${encodeURIComponent(turn.chatId)}`);
    } catch (e) {
      setError(messageOf(e));
      // Put the message back, unless something new has been typed.
      setDraft((now) => (now.text || now.attachments.length ? now : prompt));
    } finally {
      setSending(null);
    }
  }

  async function act(request: Promise<Turn>) {
    setError(null);
    try {
      updateTurn(await request);
    } catch (e) {
      setError(messageOf(e));
    }
  }
  const answer = (turn: Turn, requestId: string, value?: Answer) =>
    act(api(`/api/turns/${encodeURIComponent(turn.id)}/answer`, { requestId, answer: value }));
  const stop = (turn: Turn) => act(api(`/api/turns/${encodeURIComponent(turn.id)}/stop`, {}));

  /** Use a result as the starting point of the next message. */
  function buildOn(media: Media, text: string) {
    const attachment = { type: "artifact" as const, artifactId: media.id, url: media.url, name: `This ${media.kind}`, mime: media.mime };
    setDraft((now) => ({
      text: now.text || text,
      attachments: [...now.attachments.filter((a) => a.artifactId !== media.id), attachment],
    }));
    input.current?.focus();
  }

  const empty = !chatId && turns.length === 0 && !sending;

  return (
    <div className="app">
      <button className="menu-button" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-label="Chats">
        <Icon name={menuOpen ? "close" : "menu"} />
      </button>
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}

      <nav className={menuOpen ? "sidebar open" : "sidebar"} aria-label="Chats">
        <Link href="/" className="brand">Easel</Link>
        <Link href="/" className="new-chat" onClick={() => setMenuOpen(false)}>
          <Icon name="plus" /> New chat
        </Link>
        {chats.length > 0 ? (
          <ul>
            {chats.map((chat) => (
              <li key={chat.id}>
                <Link
                  href={`/?chat=${encodeURIComponent(chat.id)}`}
                  aria-current={chat.id === chatId ? "page" : undefined}
                  onClick={() => setMenuOpen(false)}
                >
                  {chat.title}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">Your chats will be saved here.</p>
        )}
      </nav>

      <main ref={main} className={empty ? "main empty" : "main"}>
        {mode === "demo" && (
          <p className="notice"><strong>Demo mode.</strong> No AI is running: every result is a sample file.</p>
        )}
        {mode === "unconfigured" && (
          <div className="notice">
            <strong>One step left: add a fal key.</strong> Put <code>FAL_KEY=…</code> in <code>.env.local</code> and
            restart. To look around without one, set <code>DEMO_MODE=1</code> instead.
          </div>
        )}

        {empty ? (
          <Welcome onPick={(text) => { setDraft((now) => ({ ...now, text })); input.current?.focus(); }} />
        ) : (
          <div className="thread">
            {loading && <p className="status"><span className="spinner" /> Opening chat</p>}
            {turns.map((turn) => (
              <TurnView
                key={turn.id}
                turn={turn}
                canBuildOn={!busy}
                onBuildOn={buildOn}
                onResend={() => { setDraft(turn.prompt); input.current?.focus(); }}
                onAnswer={(requestId, value) => answer(turn, requestId, value)}
              />
            ))}
            {sending && (
              <section className="turn">
                <UserMessage prompt={sending} />
                <p className="status"><span className="spinner" /> Sending</p>
              </section>
            )}
          </div>
        )}

        <div className="dock">
          {problem && (
            <p className="alert" role="alert">
              <Icon name="alert" /> <span>{problem} The agent may still be working.</span>
              <button className="button" onClick={reconnect}>Reconnect</button>
            </p>
          )}
          {error && <p className="alert" role="alert"><Icon name="alert" /> <span>{error}</span></p>}
          <Composer
            ref={input}
            draft={draft}
            onChange={setDraft}
            onSend={send}
            onError={setError}
            onStop={latest && isOpen(latest.state) ? () => stop(latest) : undefined}
            stopping={latest?.state === "stopping"}
            disabled={mode === "unconfigured"}
            placeholder={
              latest?.state === "waiting"
                ? "Answer the question above to continue"
                : latest && isRunning(latest.state)
                  ? "Write your next message while you wait"
                  : turns.length > 0
                    ? "What should change, or what's next?"
                    : "Describe an image or video, or drop in a photo to edit"
            }
          />
        </div>
      </main>
    </div>
  );
}
