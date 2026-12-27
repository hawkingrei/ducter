# What stays behind when work moves (2026-12-27)

For D1181. The author felt that words, permissions and results move badly between the partner's own session
and its tasks, and between tasks. This counts it in their real Log (read only).

- **Window:** 2026-12-22 23:19 to 2026-12-27 04:06 UTC. 0.1.298 and 0.1.299 (D1175, D1176) went live in the last
  seven hours, mostly at night: numbers "since" are thin.
- **Method:** scripts over the events, messages matched by text overlap, a sample read by hand.

## What isn't broken

- **What the person says to the partner about a task reaches it in their words.** 57 of 64 messages had a send within six
  minutes; in 44 one send held at least 90% of the text. Most of the others were read: status questions, or nothing to
  send. (VERIFIED by overlap)
- **Delivery is quick:** 7 to 16 s at the median until the task's next step; 2 of 931 carried messages came twice. (VERIFIED)
- 264 task compactions and 55 of the partner's: no complaint read traced back to one; recall wasn't tested. (INFERRED)

## What is

One cause under all five (INFERRED): a word, a permission or a hand-off is tied to one turn, one task or one open record.
When the work moves to a new task, a finished one or a new process, it stays behind.

| # | What | Count | Tag |
|---|---|---|---|
| 1 | A settled hand-off was handed again at every start: the replay of answered cards looked for an open record only | two old asks, 30 times each, at 30 starts; 31 sends to one finished task, 34 turns, 7.3M tokens, at least 16 "already merged" messages to the person | VERIFIED (count and code) |
| 2 | `pass_on` refused most real uses | 5 of 8 calls; in 4 the other task had finished its round; the three from a review Auto had no recorded link though both were on one pull request | VERIFIED, small |
| 3 | What the person typed into a task isn't in the brief of the one that takes over | 56 messages typed into tasks against 64 in the conversation. One research task held 10 of them (native, no web view, search scope, offline); the build task's brief had none, and the person sent 4 messages in 15 minutes asking for them to be passed on | VERIFIED; one severe case |
| 4 | A permission given once doesn't reach the next step of the same work | 49 task-step cards answered Go and none Hold; 5 more file cards after "always allow". D1135's silent check would have let 1 of about 105 through: 42 had no goal on record, 32 were a shape it doesn't read | counts VERIFIED, cause partly INFERRED |
| 5 | Reports wake the partner to retell them, "nothing changed" too | about 665 of 847 partner turns followed reports; about 352 only told, 170 ended with nothing said. One sync Auto: 57 messages, at least 36 saying nothing needed doing | approximate |

How often a new task names another in which the person had typed: 23 of 690 opens since 2026-12-10, at most 8,250
characters of theirs, usually under 400. (VERIFIED)

## Implications for Ducter

- 1 to 3 are code keeping what it already has: one Go hands once, a finished task can be woken by the one that works with
  it, the person's words travel word for word (D1181).
- 4 needs the 42 "no goal" cases listed by how the task was opened before anything is let through.
- 5: let a round say whether anything is new for the person, check that against facts (a question, a file, a pull request
  that moved, a failure), and log what would have been held back before holding anything back.

**Summary:** messages arrive; what is lost is what was said, allowed or settled before the work changed hands.
