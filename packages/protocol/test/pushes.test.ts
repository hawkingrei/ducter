// D-PENDING-FIN: a push is what a shell runs, never what a text says.
import { expect, test } from "bun:test";
import { pushesIn, toolPushes } from "../src/pushes.ts";

const yes = [
  "git push", "cd /w && git -C /w -c x=y push origin HEAD:fix/a", "git add . && git commit -m 'x' && git push -u origin fix/a", "GIT_SSH=x git push --force-with-lease", "timeout 60 git push", "rtk git push", "rtk proxy git push",
  "bash -lc 'git push origin main'", "bash <<EOF\ngit push\nEOF", "echo $(git push 2>&1 | tail -1)", "x=`git push`", "if true; then git push; fi", "(cd a; git push)", "{ git push; }", "git -c alias.p=push p", "/usr/bin/git push", "echo a | xargs git push origin",
  "cat > p.sh <<'EOF'\ngit push\nEOF\nbash p.sh", "eval \"git push\"", "python3 -c 'import subprocess; subprocess.run([\"git\", \"push\"])'", "$GIT push origin x", "git push 2>&1 | tail", "true ||\\\n git push",
  "gh pr create --fill", "gh pr merge 41 --squash", "gh pr update-branch 41", "gh api -X PUT repos/acme/board/contents/a.ts -f branch=fix/a", "gh api repos/acme/board/git/refs -f ref=refs/heads/x", "gh api graphql -f query='mutation{createCommitOnBranch(input:{}){clientMutationId}}'",
  "curl -X PATCH https://api.github.com/repos/acme/board/git/refs/heads/x -d '{}'", "gt submit", "jj git push", "sudo -u me git push",
];
const no = [
  "git stash push -u -m before-review", "git diff main...HEAD -- packages/core/src/push.ts", "rg -n 'git push' packages", "git log --oneline --grep push", "gh pr diff 41 | head; echo 'never git push'", "git push --dry-run", "# git push\ngit status", "echo git push",
  "cat > notes.md <<EOF\nthen run git push\nEOF\ngit status", "git commit -m 'git push later'", "gh pr view 41 --json title", "gh api repos/acme/board/contents/a.ts", "gh api repos/acme/board/pulls/41/comments -f body='please git push'", "gh pr review 41 --comment -b 'push it'",
  "gh api graphql -f query='query{viewer{login}}'", "grep -rn \"git push\" . | wc -l", "bun test push.test.ts", "git fetch origin && git checkout push-fix", "printf '%s' \"$(git log -1)\"", "sed -n '/git push/p' a.sh", "git remote -v; git config push.default",
];
for (const c of yes) test(`pushes: ${c}`, () => expect(pushesIn(c)).toBe(true));
for (const c of no) test(`doesn't: ${c}`, () => expect(pushesIn(c)).toBe(false));

test("a tool call: a shell's in any shape, GitHub's own tools by name, a prompt never; cut off isn't known, unless it was noted whole", () => {
  expect(toolPushes({ name: "Bash", input: { command: "git push" } })).toBe("yes");
  expect(toolPushes({ name: "exec_command", input: { cmd: "git push" } })).toBe("yes");
  expect(toolPushes({ name: "shell", input: { command: ["bash", "-lc", "git push"] } })).toBe("yes");
  expect(toolPushes({ name: "shell", input: { command: ["git", "push"] } })).toBe("yes");
  expect(toolPushes({ name: "write_stdin", input: { chars: "git push\n" } })).toBe("yes");
  expect(toolPushes({ name: "mcp__github__push_files", input: {} })).toBe("yes");
  expect(toolPushes({ name: "mcp__github__get_file_contents", input: { path: "push" } })).toBe("no");
  expect(toolPushes({ name: "Agent", input: { prompt: "do not run git push" } })).toBe("no");
  expect(toolPushes({ name: "Write", input: { content: "git push" } })).toBe("no");
  const cut = '{"command":"cd /w && git add . && git commit -m x\n…[truncated 900 chars]';
  expect(toolPushes({ name: "Bash", input: '{"command":"cd /w && git status && cat > a.ts <<EOF\\nx\n…[truncated 900 chars]' })).toBe("no");
  expect(toolPushes({ name: "Bash", input: cut })).toBe("cut");
  expect(toolPushes({ name: "Bash", input: cut, pushes: false })).toBe("no");
  expect(toolPushes({ name: "Bash", input: '{"command":"git push && cat > a.ts <<EOF\\nx\n…[truncated 900 chars]' })).toBe("yes");
});
