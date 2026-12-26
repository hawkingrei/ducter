# 326: What fills a computer that runs tasks

2026-12-26 and 27, for D1174. Read only, on the author's own three computers; sizes with `du`, one pass each.
Before: [D514](../design/tidy.md), D1000, D1107, D1111, D1140.

## What was there (VERIFIED)

The busiest server (937 GB disk) had 27 GB free. Its tasks' scratch folders, 213 of them, held about 283 GB:

| What | Size | Older than a day | Who clears it |
|---|---|---|---|
| Build folders (`target`, `node_modules`) | 3 GB | | D1000 and after: works |
| Working copies tasks cloned for themselves | 122 GB | 105 GB | D1140, in plan mode: nobody |
| Files outside any copy: built programs, disk images | 158 GB | 69 GB | nobody |

- Two tasks held 127 GB between them. The largest kept a dozen disk images of about 5 GB each, made in half a day, each
  round's beside the last one's.
- The other server had 27 of 150 GB free; the author's Mac held 208 GB of scratch on a disk with 3.1 TB free.

## Why the rules before didn't hold (INFERRED from the code)

Each rule knows one kind of thing and clears it by age. Nobody answered for the disk: running low only made build
folders go sooner, the sweep ran once an hour, choosing a computer looked at memory alone, and a start was refused only
under 2 GB. A task alone knows which of its images is the old one, and was never told how much it held.

## The copies rule, run without deleting (VERIFIED, 2026-12-27, the shipped code)

| Computer | Looked at | Would go | Of those, with work to save first | Kept: leaned on / can't tell / in use / recent | Took |
|---|---|---|---|---|---|
| busiest server | 241 | 110 (48 GB) | 42 | 5 / 36 / 3 / 87 | 20 s |
| other server | 55 | 46 (20 GB) | 16 | 0 / 4 / 0 / 5 | 30 s |

The youngest copies it would take had been idle 26 and 35 hours. Read copy by copy, none should have stayed. One thing was wrong:
six copies had been emptied of their files by their task (30,000 to 37,000 deletions each), and the saved patch of such a
copy is every file's whole text, larger than what clearing it frees.

## Implications for Ducter

1. The disk itself decides when, and one part of Ducter answers for it on every computer.
2. The copies rule can be on, once a deletion is saved as a name.
3. A task's own big files are the task's to judge while it lives. For a finished task nothing on disk says whether a file can be made
   again, so what would go is counted first and read by a person before a rule deletes it.

**Not verified:** Windows (it can't say what is in use, so its copies stay); how well a task clears up once told.
