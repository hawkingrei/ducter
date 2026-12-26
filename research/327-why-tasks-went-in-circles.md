# 327: Why a long piece of work went in circles

2026-12-27, for D1175. Read only, from the Log of the author's own server: three days (12-24 to 12-26) of one
mobile app built by one task, tried on phones by two others, on three computers. No message text here.

## What happened (VERIFIED, counted in the Log)

**The files never crossed.** The task that tries the Android app needed builds from the computer that makes them.

| Cards for the same delivery | The person said Go | Came whole | Came in part | Nothing came |
|---|---|---|---|---|
| 8, over 29 hours | 8 | 1 (a 5 KB file) | 2 | 5 |

- At 5 of the 8 Go's the log says the source computer "dropped; reconnecting" about 0.3 s before the card closed.
- A build is 24 MB, sent as one frame of about 34 MB. Both ends call a link dead after 45 s without a whole frame, so
  below about 6 Mbit/s the file cuts the link it travels on, and the tasks on it, every time.
- A failed read closed the card as not brought. The task's only way on was to ask again.

**The goal loop could not see that it was circling.** Two goals ran, each one long sentence, capped at 20 and 60 tries.

| Tries judged | "better" | "same" | How both ended |
|---|---|---|---|
| 80 | 72 | 8 | out of tries |

- "Not tried on an Android phone" stood in nearly every verdict from the first day to the last.
- Up to 20 tries an hour went into polish of what already worked, while what was left waited on another task.
- While a goal runs, its tries' reports don't wake the partner. 84 of the task's 203 reports fell there, 15 of the 30
  that asked for something to reach another task among them. One such stretch lasted 3 h 47 min.

**Several clocks drove one task.** 50 timer rounds, 78 goal rounds and the ends of its own waits each opened turns: 293
turns, 744M input tokens (735M from cache), 70 compactions.

**Tasks had no way to hand each other anything.** Every build, path, checksum and finding went task → report → partner
→ the other task, retold each time.

## The big file, tried between real processes (VERIFIED, `packages/cli/test/link-faults.test.ts`)

A 10 MB file from a worker to its home at 2 Mbit/s each way, over a proxy that buffers all it is given: in parts it
arrives in about a minute and the link never drops. In the unit test with a fake clock, a 25 MB file at 4 Mbit/s sent
whole leaves over 45 s of silence; in parts never 2 s, with pings between.

## A small model as the judge of parts (VERIFIED, haiku, 2 made-up goals, 8 reports, 2 runs each, twice)

- It split both goals sensibly at the first try, and told "waits on someone" from "still doing it myself" 16 of 16 times.
- Asked to mark the whole list again each time, it reopened finished parts the report didn't mention in 2 of 4 runs.
  Asked only for the marks that change, in none of 4.
- It knew a report that asks something of another task, each time.

## How others coordinate (DOCUMENTED, from their public docs; concepts only)

A shared record every worker writes and reads, in place of a coordinator's retelling; a message that wakes the one it
names; the coordinator woken when nobody has moved, not at each step; a child never allowed more than its parent.

## Implications for Ducter

1. Hand over the thing, not a description of it: files and a note go from task to task.
2. A Go is for the files. How often the link drops on the way is Ducter's business.
3. Progress is a part closed. A sentence that sounds better is not progress.
4. When all that is left waits on others, rest, and say so to the partner once.
5. One driver at a time: a task's timers hold while its goal opens its turns.
