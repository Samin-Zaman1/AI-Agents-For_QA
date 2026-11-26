---
name: reject
description: Human-only. Request changes on a QA stage (this also reopens an approved stage), e.g. /qa:reject plan "add performance risks".
argument-hint: "<stage> [--feature <name>] <reason>"
disable-model-invocation: true
---

The user typed `/qa:reject $ARGUMENTS`.

The QA approval hook already processed this command before you saw it. Find the context message that starts with `QA gate:`.

- **If it says CHANGES REQUESTED:**
  1. Restate the user's reason as a short list of concrete changes.
  2. Say which agent owns the stage. The stage's files can be edited again now.
  3. Offer to make the changes. Don't start until the user says yes.
- **If there is no `QA gate:` message:** the hook did not run, so **nothing was recorded**. Tell the user to check that the `qa` plugin is enabled (`/plugin`) and that hooks are allowed.

Never create or edit `state.json` or any approval record yourself.
