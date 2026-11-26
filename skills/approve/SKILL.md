---
name: approve
description: Human-only. Approve a QA stage after reviewing its files, e.g. /qa:approve requirements.
argument-hint: "<stage> [--feature <name>] [note]"
disable-model-invocation: true
---

The user typed `/qa:approve $ARGUMENTS`.

The QA approval hook already processed this command before you saw it. Find the context message that starts with `QA gate:`.

- **If it says APPROVED:**
  1. Confirm in one line what was approved and who approved it.
  2. Show the status block from that message in a code block.
  3. Say which stage is next and the command that starts it.
  4. Don't start the next stage yourself unless the user asks.
- **If there is no `QA gate:` message:** the hook did not run, so **nothing was recorded**. Tell the user to check that the `qa` plugin is enabled (`/plugin`) and that hooks are allowed. Do not try to record the approval any other way.

Never create or edit `state.json` or any approval record yourself.
