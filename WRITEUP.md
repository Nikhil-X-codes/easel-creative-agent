# Easel: write-up

Easel is a chat app where you describe an image or video and an agent, built on the fal Agent SDK, makes it with you.

## The problems I focused on

I designed for someone who knows what they want to make but not which AI model makes it: a café owner who needs a poster, or a seller who needs product photos. Four things get in their way.

1. **The blank box.** They don't know what to ask for, or how.
2. **The wait.** A video can take minutes. Without feedback, they assume it broke, or close the tab and lose it.
3. **The almost-right result.** The first image is rarely the final one, and starting over throws away the good parts.
4. **Unclear failures.** "Error 422" doesn't tell them what to do, or whether they paid.

## Version 1: what I built, and why

- **Example requests and a plain composer**, for the blank box. Examples fill the box rather than send, so nobody spends credit by accident.
- **Questions and approvals in the thread.** The agent can ask one thing instead of guessing, and costly runs wait for a yes.
- **Live progress, Stop, and work that survives a reload**, for the wait. The task runs at fal, not in the page, so the app can always pick it back up.
- **Edit and Animate under every result, plus attachments**, for almost-right results. One click carries the image into the next message.
- **History**, so past work can be found and continued.
- **Failures that explain themselves.** The message is kept, and resending it never pays twice.

## Version 2: what I left out, in order

1. **Login:** chats are tied to one browser, so changing device loses them.
2. **Format controls:** social posts need exact shapes and lengths.
3. **Saved skills:** people who repeat a task shouldn't rewrite the brief.
4. **Spend display:** seeing the cost makes it easier to experiment.
5. **Rename, delete and search chats:** needed once the list grows.
6. **Model selection:** helps experts, but most people can't choose between model names.
7. **OpenUI forms:** richer inputs for questions that options can't cover.
8. **3D previews:** results can be downloaded today, but not viewed.

The hardest cut was model selection, because both reference products have it. I left it out because choosing the model is the agent's job, and anyone who cares can name one in their message.

## What isn't proven yet

I haven't generated real media with the app, because my fal account has no credit. I tested the full flow in demo mode, which runs the real SDK against a stand-in for fal's API. Against the real API, I confirmed that requests arrive and that a refused key or an empty balance is explained clearly. The first thing I would do with a funded key is run an image, an edit, an upload and a video, and fix whatever differs from the stand-in.

## What I learned

- **Check an alpha package, not only its docs.** The newest releases of `@fal-ai/client` don't include the Agent client at all. Only the version named in the docs does, so I pinned it. The "AGENT" key preset in the docs was also missing from my dashboard.
- **Full snapshots are easier than changes.** fal sends the whole state on every update. Replacing what's on screen made reloads, reconnects and second tabs work with the same code.
- **One API key sees everything.** fal stores the conversations, but the key can open all of them. A public app needs its own record of who owns what, which is why there is a small database.
- **Swapping only the network made testing cheap.** The demo mode imitates fal's API beneath the real SDK, so I could test questions, approvals and failures without spending credit.
