// How a Chrome of Ducter's is started here (D-PENDING-BOX): the one place that may leave out Chrome's
// own sandbox, and only as root or in Ducter's container image (known by its mark, never guessed).
//
// Chrome's sandbox needs user namespaces, or a root helper that may make them. Docker gives a
// container neither unless the person hands out more rights (VERIFIED, Docker 28, its default
// profiles: "No usable sandbox!" with the helper too). So in the image, where namespaces really are
// refused, Chrome runs without it, and inside a fence of files instead: Landlock, which needs no
// rights, through the image's own setpriv. Chrome then opens its program, its profile, its temp
// folder and the folder downloads land in. Not the rest of /data (sign-ins, keys, the conversation),
// not another program's memory or environment. What the fence can't do: stop a page that has broken
// out of Chrome from talking to this container's own ports. A kernel before 5.13 has no Landlock:
// there the container alone is the wall.
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inImage } from "@ducter/protocol/src/image.ts";

const READ = ["read-file", "read-dir", "execute"];
const CHANGE = ["write-file", "remove-dir", "remove-file", "make-dir", "make-reg", "make-sock", "make-fifo", "make-sym"];
/** What Landlock knows, newest first: `truncate` came with Linux 6.2, `refer` with 5.19. A kernel refuses a word it lacks. */
const LATER = [["refer", "truncate"], ["refer"], []];
const SYSTEM = ["/usr", "/lib", "/lib64", "/bin", "/etc", "/proc", "/sys", "/var/cache/fontconfig"];
/** What Chrome is told of Ducter's environment inside the fence: never a key someone put in the compose file. */
const ENV = /^(PATH|LANG|LC_\w+|TZ|LD_LIBRARY_PATH|DBUS_SESSION_BUS_ADDRESS|(https?|all|no)_proxy|SSL_CERT_\w+)$/i;

export interface RunSys {
  image: boolean;
  /** Whether a command runs here and says yes. */
  works(argv: string[]): boolean;
  exists(p: string): boolean;
  real(p: string): string;
  tmp: string;
  env: Record<string, string | undefined>;
}

const known = new Map<string, boolean>();
const thisSystem = (): RunSys => ({
  image: inImage(),
  works(argv) {
    const key = argv.join(" ");
    let yes = known.get(key);
    if (yes === undefined) {
      try {
        yes = Bun.spawnSync(argv, { stdout: "ignore", stderr: "ignore", stdin: "ignore", timeout: 5_000 }).exitCode === 0;
      } catch {
        yes = false;
      }
      known.set(key, yes);
    }
    return yes;
  },
  exists: existsSync,
  real: realpathSync,
  tmp: tmpdir(),
  env: process.env,
});

/** setpriv's words for the fence: `read` can be opened and run, `write` changed too, all else refused. */
export function fence(read: string[], write: string[], later: string[]): string[] {
  const all = [...READ, ...CHANGE, ...later, "make-char", "make-block"];
  const rule = (words: string[], path: string) => ["--landlock-rule", `path-beneath:${words.join(",")}:${path}`];
  return [
    "setpriv",
    "--no-new-privs",
    "--landlock-access",
    `fs:${all.join(",")}`,
    ...read.flatMap((p) => rule(READ, p)),
    ...rule(["read-file", "read-dir", "write-file"], "/dev"),
    ...write.flatMap((p) => rule([...READ, ...CHANGE, ...later], p)),
  ];
}

export interface ChromeRun {
  argv: string[];
  /** The whole environment to start it with; absent: Ducter's own. */
  env?: Record<string, string>;
}

/** The command that starts `chrome` with these flags here. `write`: the folders it may change (they exist). */
export function chromeRun(chrome: string, args: string[], o: { root?: boolean; write: string[]; sys?: RunSys }): ChromeRun {
  const sys = o.sys ?? thisSystem();
  const root = o.root ? ["--no-sandbox"] : [];
  if (!sys.image) return { argv: [chrome, ...root, ...args] };
  // Docker gives 64 MB of shared memory, less than one heavy page wants: Chrome uses its temp folder.
  const shm = "--disable-dev-shm-usage";
  if (!o.root && sys.works(["unshare", "--user", "--map-root-user", "--pid", "--net", "--fork", "true"])) return { argv: [chrome, shm, ...args] };
  const tmp = join(sys.tmp, "ducter-browser");
  mkdirSync(tmp, { recursive: true, mode: 0o700 });
  const env = Object.fromEntries(Object.entries(sys.env).filter((e): e is [string, string] => e[1] !== undefined && ENV.test(e[0])));
  const run = [chrome, "--no-sandbox", shm, ...args];
  const read = [...SYSTEM, dirname(sys.real(chrome))].filter((p) => sys.exists(p));
  for (const later of LATER) {
    const walls = fence(read, [...o.write, tmp], later);
    if (sys.works([...fence(read, [tmp], later), "true"])) return { argv: [...walls, ...run], env: { ...env, HOME: tmp, TMPDIR: tmp } };
  }
  return { argv: run, env: { ...env, HOME: tmp, TMPDIR: tmp } };
}
