// D1180: a message's files as its cards: what there is to look at keeps its own, papers share one.
import { expect, test } from "bun:test";
import { fileGroups, glimpseKind } from "../src/filecard.tsx";

const f = (type: string, name: string) => ({ type, name });
const names = (g: { name: string }[][]) => g.map((s) => s.map((x) => x.name).join("+"));

test("a page, a change and an archive are never shown as code", () => {
  expect(["a.html", "b.patch", "c.zip", "d.json"].map((n, i) => glimpseKind(f(["text/html", "text/plain", "application/zip", "application/json"][i]!, n)))).toEqual(["page", "changes", "archive", "code"]);
});

test("two papers or more are one set where the first stood, a report leading", () => {
  const page = f("text/html", "a.html"), data = f("application/json", "b.json"), report = f("text/markdown", "c.md"), zip = f("application/zip", "d.zip"), video = f("video/mp4", "e.mp4");
  expect(names(fileGroups([page, data]))).toEqual(["a.html", "b.json"]);
  expect(names(fileGroups([page, data, video, report, zip]))).toEqual(["a.html", "c.md+b.json+d.zip", "e.mp4"]);
});
