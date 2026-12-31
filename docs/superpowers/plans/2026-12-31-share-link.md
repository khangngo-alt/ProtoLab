# Share link Implementation Plan

> **For agentic workers:** Built natively in one session (superpowers:executing-plans). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A link and QR code that hold a whole project, and a page that shows it and makes a copy.

**Architecture:** `lib/share.ts` packs and unpacks links and knows nothing about React. `share/ShareWindow.tsx` makes them, `share/SharePage.tsx` opens them. Unpacked projects go through `parseProject`, like imported files.

**Tech Stack:** `CompressionStream("deflate")`, `uqr` 0.1.3 (MIT, no dependencies), React, Playwright, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-share-link-design.md`

## Global Constraints

- Address: `/share#1.<base64url>`. Links stop at 16,000 characters, unpacking at 2 MB.
- Never in a link: lab progress, checkpoints, email address.
- Nothing is saved until *Make my own copy*. No outside service sees the link.

## Review Focus

- A chat app adds a full stop or bracket after the link: it still opens.
- A chat app cuts the link: a plain message, not a wrong circuit.
- The student changes the project after opening the window: closing and reopening gives a new link.
- *Make my own copy* clicked twice: one copy.
- The browser refuses to copy: the link is selected, with a hint.

### Task 1: Links

**Files:** create `client/src/lib/share.ts`, `client/test/share.test.ts`; modify `client/src/lib/files.ts` (`UnknownPart` error class).

**Interfaces:** `MAX_LINK = 16_000`; `linkFor(site: string, name: string, doc: ProjectDoc): Promise<string | null>` (null when too big); `openLink(hash: string): Promise<{ name: string; doc: ProjectDoc }>`, throwing an Error that can be shown.

- [x] Tests: every template round trips; `lab` is left out; cut, changed, empty, newer, unknown-part and oversized links; trailing punctuation; a 3 MB payload is refused.
- [x] Run `npx vitest run test/share.test.ts`: fails, then implement, then passes.

### Task 2: The page and the window

**Files:** create `client/src/share/ShareWindow.tsx`, `client/src/share/SharePage.tsx`, `client/e2e/share.spec.ts`; modify `App.tsx` (route `/share`, lazy), `Workspace.tsx` (*Share* beside *Export*), `auth/Privacy.tsx`, `README.md`, `docs/expansion.md`.

**Interfaces:** `ShareWindow({ name, doc, close })`; `SharePage()`; `MAX_QR = 1700` characters (147 modules or fewer).

- [x] Browser tests on the public build: share, open in an empty browser, copy, original unchanged; signed in; phone size; damaged link; too big; no QR for a long link; accessibility; nothing of the project in any request.
- [x] Run `npx playwright test share`: fails, then implement, then passes.
- [x] Decode the QR code from a screenshot with a real reader.
- [x] Full suites, then commit and push the branch. The user tries it before any merge.
