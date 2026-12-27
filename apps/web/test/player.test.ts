// D1179: a video or a sound plays where it was opened: the track, its keys, the speeds, and the rules the look rests on.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { nextSpeed, resumes, scrubAt, scrubKey, solo } from "../src/player.tsx";
import { fileWords } from "../src/i18n-fileview.ts";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the track: a finger past either end stays on it; the keys move by 5 and 30 seconds and stop at the ends", () => {
  expect(scrubAt(50, 200)).toBe(0.25);
  expect(scrubAt(-9, 200)).toBe(0);
  expect(scrubAt(300, 200)).toBe(1);
  expect(scrubAt(3, 0)).toBe(0);
  expect(scrubKey("ArrowRight", 10, 12)).toBe(12);
  expect(scrubKey("ArrowLeft", 3, 12)).toBe(0);
  expect(scrubKey("PageUp", 10, 100)).toBe(40);
  expect(scrubKey("End", 1, 12)).toBe(12);
  expect(scrubKey("a", 1, 12)).toBeUndefined();
});

test("the speeds go round", () => {
  expect([1, 1.5, 2].map(nextSpeed)).toEqual([1.5, 2, 1]);
});

test("leaving full screen goes on playing when only the closing paused it, never when the person had", () => {
  expect(resumes(true, 1000, 1450)).toBe(true);
  expect(resumes(true, 1000, 9000)).toBe(false);
  expect(resumes(false, 1000, 1450)).toBe(false);
});

test("one sound at a time", () => {
  const stopped: string[] = [];
  const el = (n: string) => ({ pause: () => void stopped.push(n) });
  const a = el("a");
  solo(a);
  solo(a);
  expect(stopped).toEqual([]);
  solo(el("b"));
  expect(stopped).toEqual(["a"]);
});

test("the tap that opens a video plays it, in place, on Ducter's own controls", () => {
  const viewer = src("../src/fileview.tsx");
  const open = viewer.slice(viewer.indexOf("export function openFile("), viewer.indexOf("A.fileView = { ref: m"));
  expect(open).toContain("primePlay(");
  expect(viewer).not.toMatch(/<(video|audio)\b/);
  expect(src("../src/player.tsx")).toContain('setAttribute("playsinline"');
});

test("a tall video or picture is held whole by the sheet: its cell has a definite size", () => {
  const css = src("../static/app.css");
  for (const box of [".pl-stage {", ".fv-media {"]) {
    const rule = css.slice(css.indexOf(`\n${box}`));
    expect(rule.slice(0, rule.indexOf("}"))).toContain("grid-template: minmax(0, 1fr) / minmax(0, 1fr)");
  }
});

test("the words are in both languages", () => {
  for (const k of ["media.mute", "media.unmute", "media.fullscreen", "media.scrub", "media.speed", "media.playFailed"]) {
    expect(fileWords.zh[k]).toBeTruthy();
    expect(fileWords.en[k]).toBeTruthy();
  }
});
