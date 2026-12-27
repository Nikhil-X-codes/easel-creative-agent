# Easel

Describe an image or video in a chat, and an agent makes it with you. It asks when something is unclear, shows its progress, and lets you keep changing the result. Built with Next.js, TypeScript and the [fal Agent SDK](https://fal.ai/docs/documentation/agent/sdk).

The one-page write-up is in [WRITEUP.md](WRITEUP.md).

> **Testing status:** the app hasn't generated real media yet, because my fal account has no credit. Everything has been tested in demo mode, which runs the real SDK against a stand-in for fal's API and returns sample files. Against the real API, I have tested only that requests arrive and that a refused key or an account without credit is explained clearly.

| Start | The agent asks a question |
| - | - |
| ![Home screen with example requests and a message box](docs/home.jpg) | ![The agent asking which visual style to use](docs/question.jpg) |

Both screenshots are from demo mode.

## Scope

**Version 1: in this repository**

1. **Chat to result.** Type a request, watch the reply arrive, get an image, video or audio clip in the thread.
2. **Live progress and Stop.** A card for each running generation. You can close the tab and come back: the work carries on.
3. **Questions and approvals in the thread.** Pick an option or type your own answer. Costly runs wait for a yes.
4. **Build on a result.** Edit, Animate and Download under every image.
5. **Your own material.** Attach, drop or paste photos and videos, or paste a link.
6. **History.** Past chats reopen with everything made in them.
7. **Failures that say what to do.** A failed send keeps your message, and resending never pays twice.

**Version 2: next, in priority order**

1. **Login.** Chats belong to one browser today, so clearing cookies or switching to a phone loses them.
2. **Format controls.** Social posts need exact shapes and lengths; picking one is quicker than describing it.
3. **Saved skills.** People who make the same kind of asset every week shouldn't rewrite the brief.
4. **Spend display.** Showing the cost of each chat lets people experiment without worrying.
5. **Rename, delete and search chats.** Needed once the list gets long.
6. **Model selection.** Useful to experts; most people don't know the names, and can already ask for one in words.
7. **OpenUI forms.** Richer inputs, such as sliders and colour pickers, for questions that options can't cover.
8. **3D previews.** 3D results can be downloaded today but not viewed.

## Run it

You need Node.js 22.22 or later.

```bash
npm install
cp .env.example .env.local
```

Set one of these in `.env.local`:

- **Real generations:** `FAL_KEY`, from the [fal dashboard](https://fal.ai/dashboard/keys). It needs the permissions of fal's **AGENT** preset. If your dashboard doesn't list that preset, as mine didn't, **Full access** passes fal's permission check. The **API** preset with Agent grants added does not. The account also needs credit: at $0, fal refuses every request.
- **Just the interface:** `DEMO_MODE=1`. No key or credit needed. Every result is a sample file and no AI runs. Leave it empty when using a real key, because it takes priority.

```bash
npm run dev
```

Open http://localhost:3000.

In demo mode, words in your message choose what happens: `poster` asks a question, `video` asks for approval, `fail` shows one failed generation, `crash` fails the whole task, and anything else makes two images.

### Environment variables

| Name | Needed | What it does |
| - | - | - |
| `FAL_KEY` | For real generations | fal API key with the AGENT preset's permissions. Only the server reads it. |
| `DEMO_MODE` | No | `1` uses sample media instead of fal. |
| `DATABASE_URL` | No | Defaults to the local file `./data/easel.db`. Also accepts a `libsql://` URL. |
| `DATABASE_AUTH_TOKEN` | With a hosted database | Token for that database. |
| `DAILY_LIMIT_PER_VISITOR` | No | Messages per visitor in 24 hours. Default 30. |
| `DAILY_LIMIT_TOTAL` | No | Messages from everyone in 24 hours. Default 200. |

### Checks

```bash
npm test
npm run typecheck
npm run build
```

The tests run the real SDK against a stand-in for fal's API ([demo-fal.ts](src/lib/demo-fal.ts)), so they cost nothing.

## How it works

```
Browser ── POST /api/messages ──────────► agent.ts ──► fal: responses.create
   ▲                                         │
   │                                         └──► database: who owns this chat
   └── GET /api/turns/:id/stream ◄── turns.ts ◄──── fal: responses.stream
```

1. `POST /api/messages` starts the task at fal and saves its ID with the visitor who asked.
2. The browser opens a stream for that ID. Every event is the whole turn, so the page replaces what it shows.
3. When the agent needs an answer, the stream ends. Answering resumes the same task and reopens the stream.
4. On reload, unfinished turns are read from fal again, so nothing that finished in the meantime is missed.

| File | Job |
| - | - |
| [src/lib/agent.ts](src/lib/agent.ts) | Everything the app does with the agent. Start reading here. |
| [src/lib/turns.ts](src/lib/turns.ts) | Turns an SDK response into what the page draws. |
| [src/lib/store.ts](src/lib/store.ts) | The two database tables: chats and turns. |
| [src/lib/errors.ts](src/lib/errors.ts) | Turns failures into sentences people can act on. |
| [src/components/Studio.tsx](src/components/Studio.tsx) | Page state. The other components only display it. |
| [src/components/useTurnUpdates.ts](src/components/useTurnUpdates.ts) | Follows a running turn and reconnects. |

### Decisions worth knowing

- **The SDK version is pinned to `1.11.0-alpha.4`.** The later `1.11.0-alpha.6` and `1.11.0` releases don't contain the Agent client, so upgrading breaks the app.
- **There is a database although fal stores conversations.** One key can read every conversation on the account. The app records who owns each chat and checks it on every request.
- **Each send carries an idempotency key.** Resending after a lost connection returns the same task instead of paying for a second one.

### Known limits

- Visitors are identified by a cookie, so the per-visitor limit is easy to reset. `DAILY_LIMIT_TOTAL` is the one that protects your credit.
- Uploads go through the app server, up to 50 MB each. Some hosts allow less; Vercel functions stop at 4.5 MB.

### Deploying

Any Node.js host with a persistent disk works as is. On a host without one, such as Vercel, point `DATABASE_URL` at a hosted libSQL database (for example Turso).
