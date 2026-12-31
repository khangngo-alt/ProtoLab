# E6, stage 6A: Share link

Status: approved 2026-12-31.

## Why

A project lives in one browser, or in one account. There is no way to show it to a friend or a teacher, or to open it on a phone, without sending a file. Stage 6B (see it on your desk with an iPhone) needs a way to get the project onto the phone, and E5 may need the same.

## What the student sees

**Sharing.** A *Share* button beside *Export* opens a small window with a link, *Copy link* and a QR code. The window says: "Anyone with this link can see this version of your project and copy it. It can't be taken back. If you change the project, share it again."

**Opening a link.** A page that also works on a phone:

    ProtoLab
    Night light
    Arduino Uno R3, 7 parts, 12 wires
    [ picture of the circuit ]
    [ Make my own copy ]   [ Go to ProtoLab ]
    > Parts      > Code

Nothing is saved until *Make my own copy* is clicked. The copy goes into the account of someone signed in, or into a guest's browser. The original never changes.

## Rules

- The link holds the project's name, parts, wires, shapes and code. It leaves out lab progress and checkpoints, and never holds an email address. Text the student typed, such as a name in a code comment, does go along.
- The project sits after the `#` in the address. Browsers don't send that part to the site, so Cloudflare never receives it.
- A link that is damaged, cut off, or made by a newer ProtoLab gets a plain message and a way to the dashboard.
- A project too big for a link gets an explanation and *Download the file* instead. This will mostly be projects with imported models.
- If the QR code would be too dense to scan, the window leaves it out and says to send the link.

## Approaches

1. **The project inside the link (recommended).** No database, account or cost, and it works for guests. Links are long, can't be taken back, and can't hold large imported models. Measured on 2026-12-31: the 35 templates pack into 567 to 2,288 characters, and half are under about 1,120.
2. **Short links kept in Supabase.** Short, and can be deleted. But guests would have to sign in or be allowed to write to the database, which needs protection against abuse, and it uses the free storage.
3. **Sending the file.** Already possible with *Export*. Awkward on a phone, and no use for 6B.

## Calls made while writing this

- The address is `/share#1.<data>`, where 1 is the format's version. The data is JSON, compressed by the browser's own `CompressionStream` (with a checksum, so a cut or changed link is noticed) and written as base64url.
- Links stop at 16,000 characters. What common chat apps do with long links still has to be checked, and may lower this.
- Unpacking stops at 2 MB, so a small link can't fill the memory. What comes out passes the same checks as an imported file (`readProject` in `lib/files.ts`).
- The QR code is made in the browser by a small library, so no outside service sees the link. The densest code that still scans is found by testing on real phones.
- The privacy page gets a paragraph about sharing.

## Not in 6A

Running the circuit on the shared page, 3D on the shared page (6B), editing together, comments, short links, and taking a link back.

## Checking it

- Every template goes into a link and comes out the same. Damaged, cut, oversized and newer links each get their message.
- In the browser: share as a guest, open in an empty browser, copy, and find the original unchanged. The same when signed in. The shared page at phone size, and the accessibility check.
- By the user: scan a small and a large QR code with a real phone, and send a link through the chat app they use.
