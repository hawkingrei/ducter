// D1179: a video or a sound plays where it was opened, on Ducter's own controls. The tap that opens
// it is the tap that plays it: `primePlay` makes the element and calls play() inside that tap (a
// phone's browser lets sound start only from one), and the viewer takes the element over, so there
// is no second play button to find. The picture is always whole on the screen with its controls under
// it, never over it. Full screen is a choice, and leaving it goes on playing in place (iOS pauses there).
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { durationWords, type MediaRef } from "@ducter/protocol";
import { A } from "./app.ts";
import { Btn, IconBtn } from "./controls.tsx";
import { FileBadge } from "./filecard.tsx";
import { mediaUrl, refreshKeys } from "./media-fresh.ts";

const t = (key: string, ...args: unknown[]) => A.L.t(key, ...args);

type Media = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

let sounding: { pause(): void } | undefined;
/** One sound at a time: what starts now pauses what was playing (a card's sound, another video). */
export function solo(el: { pause(): void }) {
  if (sounding && sounding !== el) sounding.pause();
  sounding = el;
}

/** The frame the card already shows, so the viewer opens on the picture and never on an empty box. */
function frameOf(el?: HTMLElement): string | undefined {
  const v = el?.querySelector("video");
  if (!v || v.readyState < 2 || !v.videoWidth) return;
  try {
    const f = Math.min(1, 900 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * f);
    c.height = Math.round(v.videoHeight * f);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.8);
  } catch {
    return; // a frame this browser won't hand over: the video's own first frame comes soon enough
  }
}

function make(m: MediaRef, sound: boolean, poster?: string): Media {
  const el = document.createElement(sound ? "audio" : "video") as Media;
  el.preload = "auto";
  if (!sound) {
    el.playsInline = true;
    el.setAttribute("playsinline", "");
    el.setAttribute("webkit-playsinline", "");
    if (poster) el.poster = poster;
  }
  el.src = mediaUrl(m);
  return el;
}

/** Lets go of the file and the phone's decoder. */
function drop(el: HTMLMediaElement) {
  el.pause();
  if (sounding === el) sounding = undefined;
  el.removeAttribute("src");
  el.load();
}

let primed: { id: string; el: Media } | undefined;
/** Called inside the tap that opens a video or a sound: it starts there and the viewer takes it over. */
export function primePlay(m: MediaRef, sound: boolean, from?: HTMLElement) {
  if (primed) drop(primed.el);
  const el = make(m, sound, sound ? undefined : frameOf(from));
  primed = { id: m.id, el };
  solo(el);
  void el.play().catch(() => {}); // not allowed without a tap (a linked file that took a while): the play button stands
}

/** Where a drag at `x` in a track `w` wide lands, 0 to 1. */
export const scrubAt = (x: number, w: number): number => (w > 0 ? Math.max(0, Math.min(1, x / w)) : 0);
/** The time a key on the track moves to; nothing for a key that isn't its own. */
export function scrubKey(key: string, at: number, len: number): number | undefined {
  const to = { ArrowLeft: at - 5, ArrowDown: at - 5, ArrowRight: at + 5, ArrowUp: at + 5, PageDown: at - 30, PageUp: at + 30, Home: 0, End: len }[key];
  return to === undefined ? undefined : Math.max(0, Math.min(len, to));
}
export const SPEEDS = [1, 1.5, 2];
export const nextSpeed = (s: number) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length]!;
/** iOS pauses a video as its full screen closes; one paused by the person before that stays paused. */
export const resumes = (paused: boolean, pausedAt: number, now: number) => paused && now - pausedAt < 900;

const PlayMark = ({ on, size }: { on: boolean; size: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
    {on ? <path d="M8 6.5h2.6v11H8zM13.4 6.5H16v11h-2.6z" /> : <path d="M8.8 6.4v11.2l9-5.6z" />}
  </svg>
);
const line = { fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" } as const;
const SoundMark = ({ off }: { off: boolean }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" {...line}>
    <path d="M4.5 9.8v4.4h3l4 3.3v-11l-4 3.3z" fill="currentColor" />
    <path d={off ? "M15.5 9.7l4.6 4.6M20.1 9.7l-4.6 4.6" : "M15 9.3a4 4 0 0 1 0 5.4M17.7 6.8a7.6 7.6 0 0 1 0 10.4"} />
  </svg>
);
const FullMark = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" {...line}>
    <path d="M5 9.5V5h4.5M19 9.5V5h-4.5M5 14.5V19h4.5M19 14.5V19h-4.5" />
  </svg>
);

/** `pull`: a finger moving down on the picture takes the sheet with it, as in the picture viewer. */
export function Player({ m, name, sound, pull }: { m: MediaRef; name: string; sound?: boolean; pull?: { down(e: PointerEvent): void; move(e: PointerEvent): void; up(): void } }) {
  const stage = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const media = useRef<Media>();
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const [len, setLen] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [canFull, setCanFull] = useState(false);
  const [again, setAgain] = useState(0);
  const scrub = useRef<{ on: boolean; was: boolean }>({ on: false, was: false });
  const press = useRef<{ x: number; y: number; moved: boolean }>();

  useLayoutEffect(() => {
    const el = primed?.id === m.id ? primed.el : make(m, !!sound);
    primed = undefined;
    media.current = el;
    if (sound) el.hidden = true;
    else el.setAttribute("aria-label", name);
    stage.current!.prepend(el);
    let renewed = false;
    let pausedAt = 0;
    let raf = 0;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const paint = () => {
      const d = el.duration;
      if (Number.isFinite(d) && d > 0) track.current?.style.setProperty("--f", String(el.currentTime / d));
      if (!el.paused && el.isConnected) raf = requestAnimationFrame(paint);
    };
    const moved = () => {
      setAt(el.currentTime);
      if (el.paused) paint();
    };
    const known = () => {
      if (Number.isFinite(el.duration)) setLen(el.duration);
      if (!sound) setCanFull(!!(document.fullscreenEnabled || el.webkitEnterFullscreen));
      moved();
    };
    const ready = () => (clearTimeout(wait), setBusy(false));
    const on: [string, () => void][] = [
      ["loadedmetadata", known],
      ["durationchange", known],
      ["timeupdate", moved],
      ["seeked", moved],
      ["loadeddata", ready],
      ["canplay", ready],
      ["playing", () => (ready(), solo(el), cancelAnimationFrame(raf), paint())],
      ["play", () => (setPlaying(true), solo(el))],
      ["pause", () => ((pausedAt = Date.now()), setPlaying(false))],
      // A short wait says nothing; a longer one turns.
      ["waiting", () => (clearTimeout(wait), (wait = setTimeout(() => setBusy(true), 300)))],
      ["volumechange", () => setMuted(el.muted)],
      [
        "error",
        () => {
          if (!el.getAttribute("src")) return;
          if (renewed) return void (setBusy(false), setFailed(true));
          // Its key may have run out while the page stood open (D242): once more with a new one.
          renewed = true;
          const go = !el.paused;
          const from = el.currentTime;
          void refreshKeys([m.id]).then(() => {
            if (media.current !== el) return;
            el.src = mediaUrl(m);
            if (from) el.currentTime = from;
            if (go) void el.play().catch(() => {});
          });
        },
      ],
      ["webkitendfullscreen", () => void setTimeout(() => media.current === el && resumes(el.paused, pausedAt, Date.now()) && void el.play().catch(() => {}), 450)],
    ];
    for (const [k, f] of on) el.addEventListener(k, f);
    // The browser's own full screen brings no controls of ours: its own stand there, and only there.
    const full = () => (el.controls = document.fullscreenElement === el);
    document.addEventListener("fullscreenchange", full);
    // What happened between the tap and here.
    setPlaying(!el.paused);
    if (el.readyState >= 1) known();
    if (el.readyState >= 2) ready();
    if (!el.paused) paint();
    return () => {
      for (const [k, f] of on) el.removeEventListener(k, f);
      document.removeEventListener("fullscreenchange", full);
      clearTimeout(wait);
      cancelAnimationFrame(raf);
      media.current = undefined;
      drop(el);
      el.remove();
    };
  }, [m.id, again]);

  const toggle = () => {
    const el = media.current;
    if (!el || failed) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };
  const to = (s: number) => {
    const el = media.current;
    if (!el || !len) return;
    el.currentTime = s;
    setAt(s);
    track.current?.style.setProperty("--f", String(s / len));
  };
  const full = () => {
    const el = media.current;
    if (!el) return;
    if (document.fullscreenEnabled && el.requestFullscreen) void el.requestFullscreen().catch(() => el.webkitEnterFullscreen?.());
    else el.webkitEnterFullscreen?.();
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== " " || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.closest?.("button, input, textarea, a")) return;
      e.preventDefault();
      toggle();
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  });

  const drag = (e: PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    to(scrubAt(e.clientX - r.left, r.width) * len);
  };
  const letGo = () => {
    if (!scrub.current.on) return;
    scrub.current.on = false;
    if (scrub.current.was) void media.current?.play().catch(() => {});
  };
  return (
    <div class={`player${sound ? " sound" : ""}`}>
      <div
        ref={stage}
        class="pl-stage"
        onPointerDown={(e) => {
          press.current = { x: e.clientX, y: e.clientY, moved: false };
          if (e.pointerType === "touch" && !(e.target as HTMLElement).closest("button")) pull?.down(e);
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) p.moved = true;
          if (p?.moved) pull?.move(e);
        }}
        onPointerUp={() => pull?.up()}
        onPointerCancel={() => pull?.up()}
        onClick={(e) => !(e.target as HTMLElement).closest("button") && !press.current?.moved && toggle()}
      >
        {sound && <FileBadge m={m} size={56} />}
        {failed ? (
          <div class="pl-over pl-failed" role="status">
            <p>{t("media.playFailed")}</p>
            <Btn kind="secondary" size="sm" label={t("media.retry")} onClick={() => (setFailed(false), setBusy(true), setAgain((n) => n + 1))} />
          </div>
        ) : busy ? (
          <span class="pl-over pl-wait" role="status" aria-label={t("file.loading")}>
            <span class="spin" />
          </span>
        ) : (
          !playing && !sound && (
            <span class="pl-over pl-big" aria-hidden="true">
              <PlayMark on={false} size={26} />
            </span>
          )
        )}
      </div>
      <div class="pl-bar">
        <div
          ref={track}
          class="pl-track"
          role="slider"
          tabIndex={0}
          aria-label={t("media.scrub")}
          aria-valuemin={0}
          aria-valuemax={Math.round(len)}
          aria-valuenow={Math.round(at)}
          aria-valuetext={durationWords(at)}
          onKeyDown={(e) => {
            const s = scrubKey(e.key, at, len);
            if (s !== undefined) e.preventDefault(), to(s);
          }}
          onPointerDown={(e) => {
            const el = media.current;
            if (!el || !len) return;
            scrub.current = { on: true, was: !el.paused };
            el.pause();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag(e);
          }}
          onPointerMove={(e) => scrub.current.on && drag(e)}
          onPointerUp={letGo}
          onPointerCancel={letGo}
        >
          <span class="groove" aria-hidden="true">
            <i />
          </span>
          <span class="thumb" aria-hidden="true" />
        </div>
        <div class="pl-keys">
          <IconBtn cls="pl-play" label={t(playing ? "media.pause" : "media.play")} disabled={failed} onClick={toggle}>
            <PlayMark on={playing} size={24} />
          </IconBtn>
          <span class="pl-time">
            <b>{durationWords(at)}</b>
            <span>{len ? durationWords(len) : ""}</span>
          </span>
          <span class="grow" />
          <Btn
            kind="text"
            size="sm"
            class="pl-speed"
            label={`${speed}×`}
            about={t("media.speed")}
            onClick={() => {
              const s = nextSpeed(speed);
              setSpeed(s);
              if (media.current) media.current.defaultPlaybackRate = media.current.playbackRate = s;
            }}
          />
          {!sound && (
            <IconBtn label={t(muted ? "media.unmute" : "media.mute")} pressed={muted} onClick={() => media.current && (media.current.muted = !media.current.muted)}>
              <SoundMark off={muted} />
            </IconBtn>
          )}
          {canFull && (
            <IconBtn label={t("media.fullscreen")} onClick={full}>
              <FullMark />
            </IconBtn>
          )}
        </div>
      </div>
    </div>
  );
}
