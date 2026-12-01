#!/usr/bin/env python3
# template-CLAUDE.md extras/command-guard/guard.py @ 3a20e94d8e17
"""PreToolUse hook on Bash refusing risky commands: see template-CLAUDE.md's extras/command-guard/README.md."""

from __future__ import annotations

import json
import os
import re
import shlex
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
KILL = "Refused: never pkill/killall/kill $(pgrep …): the pattern matches this shell itself (exit 144) and can hit another project's process. Stop a process by the PID or process group recorded at its start (`setsid cmd & echo $!`, then `kill -- -<pgid>`), or by its port: `fuser -k <port>/tcp`."  # fmt: skip
BYPASS = "Refused: --no-verify, commit's -n or another core.hooksPath skips the git hooks that check every commit: commit with them, and report a failure instead of bypassing it."  # fmt: skip
STASH = "Refused: git stash. Worktrees share one stash list, so a pop can take another session's entry: commit on your branch instead."  # fmt: skip

SHELLS = ("bash", "sh", "zsh")
# words before a command that the shell reads, not runs
KEYWORDS = {"if", "then", "do", "else", "elif", "while", "until", "{", "!"}
WITH_ARG = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"}
# Each wrapper's options taking a value as the next word.
WRAPPERS = {
    "env": {"-u", "--unset", "-C", "--chdir"},
    "command": set(),
    "sudo": {"-u", "-g", "-C", "-D", "-h", "-p", "-r", "-t", "-U"},
    "xargs": {"-a", "-d", "-E", "-I", "-L", "-n", "-P", "-s"},
    "timeout": {"-s", "--signal", "-k", "--kill-after"},
    "nohup": set(),
    "exec": {"-a"},
    "time": {"-f", "-o"},
    "setsid": set(),
}
# Command position: line start, after a separator, `$(` or a backtick, behind keywords, assignments and wrappers
# with their options (`sudo -u x`, `timeout 5`), then an optional path.
PREFIX = "|".join([*map(re.escape, KEYWORDS), r"\w+=\S*", rf"(?:\S*/)?(?:{'|'.join(WRAPPERS)})(?:\s+-\S+(?:\s+\w+)?|\s+\d\S*)*"])  # fmt: skip
AT = rf"(?:^|[;&|(`\n]|\$\()\s*(?:(?:{PREFIX})\s+)*(?:\S*/)?"
BY_NAME = [
    re.compile(rf"{AT}(?:pkill|killall)\b", re.M),
    re.compile(rf"{AT}kill\b.*(?:\$\(|`)\s*(?:pgrep|pidof)\b", re.M),
    re.compile(rf"{AT}(?:pgrep|pidof)\b.*\|\s*(?:\S*/)?xargs(?:\s+-\S+)*\s+(?:\S*/)?kill\b", re.M),
]
# subcommands where -n means --no-verify (elsewhere: dry run, no commit, no stat…)
N_IS_NO_VERIFY = {"commit", "am"}
# subcommands taking --no-verify; `git log -S --no-verify` searches for it
VERIFIED = {"commit", "am", "merge", "pull", "rebase", "push", "cherry-pick", "revert"}
# a short option whose value may follow it attached (-mnote): the rest of the cluster is that value; for
# commit and am, only -m and -F elsewhere
SHORT_VALUE = set("mFCct")
LONG_VALUE = {"--message", "--file", "--reuse-message", "--reedit-message", "--template", "--author", "--date", "--trailer", "--cleanup", "--fixup", "--squash"}  # fmt: skip
CONFIG_VARS = re.compile(r"\bGIT_CONFIG_(PARAMETERS|COUNT|KEY_\d+|VALUE_\d+)=")
CONFIG_READ = {"--get", "--get-all", "--get-regexp", "get", "-l", "--list", "list"}
SECTION_EDITS = {"remove-section", "rename-section"}
HOOKS = ["pre-commit", "prepare-commit-msg", "commit-msg", "post-commit", "pre-merge-commit", "pre-push", "pre-rebase", "post-checkout", "post-merge", "post-rewrite", "applypatch-msg", "pre-applypatch"]  # fmt: skip


def without_heredocs(cmd: str) -> str:
    """`cmd` without heredoc bodies (a commit message may quote commands), continuation lines joined."""
    lines, body, end, stack = [], [], None, []
    for line in cmd.replace("\\\n", "").splitlines():
        if end is not None:
            if line.strip() == end:
                end, body = None, []
            else:
                body.append(line)
            continue
        lines.append(line)
        # quoted text, $((1<<4)) and <<< start no heredoc
        code = re.sub(r"\$?\(\(.*?\)\)", lambda a: " " * len(a[0]), scan(line, stack)[0])
        if (m := re.search(r"(?<!<)<<(?!<)-?\s*", code)) and (marker := re.match(r"['\"\\]?(\w+)", line[m.end() :])):
            start = max(code.rfind(c, 0, m.start()) for c in ";&|(`\n") + 1
            if not reads_shell(line[start : m.start()]):  # a shell runs its heredoc: keep it
                end = marker[1]
    return "\n".join(lines + body)  # no end marker: no heredoc either


def reads_shell(command: str) -> bool:
    """Whether `command` (one simple command) is a shell reading commands from its input."""
    try:
        words = unwrap(shlex.split(command))
    except ValueError:
        return False
    return bool(words) and Path(words[0]).name in SHELLS and "-c" not in words


def scan(cmd: str, stack: list[tuple[str, int]] | None = None) -> tuple[str, list[str]]:
    """`cmd` with what the shell doesn't run blanked out (single-quoted text, double-quoted text outside `$(…)` and
    backticks), and the bodies of its backtick and `$(…)` substitutions. `stack` carries the quoting across lines."""
    out, bodies, i = list(cmd), [], 0
    stack = [] if stack is None else stack  # (context, where its body starts)
    while i < len(cmd):
        c, top = cmd[i], stack[-1][0] if stack else ""
        if top == "'":
            if c == "'":
                stack.pop()
            else:
                out[i] = " "
        elif top == '"' and c not in '"`' and not cmd.startswith("$(", i):
            out[i] = " "
            if c == "\\" and i + 1 < len(cmd):
                out[i + 1] = " "
                i += 1
        elif c == "\\":
            i += 1
        elif c in "'\"" and top != '"':
            stack.append((c, i))
        elif c == '"':
            stack.pop()
        elif c == "`":
            if top == "`":
                bodies.append(cmd[stack.pop()[1] : i])
            else:
                stack.append(("`", i + 1))
        elif cmd.startswith("$(", i):
            stack.append(("$(", i + 2))
            i += 1
        elif c == "(" and top in ("$(", "("):
            stack.append(("(", i))
        elif c == ")" and top in ("$(", "("):
            context, start = stack.pop()
            if context == "$(":
                bodies.append(cmd[start:i])
        i += 1
    return "".join(out), bodies


def unwrap(words: list[str]) -> list[str]:
    """`words` without leading shell keywords, assignments and wrappers (`env`, `sudo -u x`, `timeout 5`…) and
    their options."""
    while words:
        if re.match(r"\w+=", words[0]) or words[0] in KEYWORDS:
            words = words[1:]
            continue
        name = Path(words[0]).name
        if name not in WRAPPERS:
            break
        words = words[1:]
        while words and words[0].startswith("-"):
            opt, words = words[0], words[1:]
            if opt == "--":
                break
            if name == "env" and re.match(r"-S|--split-string", opt):  # its value is a command line
                value = re.sub(r"^(-S|--split-string=?)", "", opt) or (words.pop(0) if words else "")
                words = shlex.split(value) + words
                break
            if opt in WRAPPERS[name] and words:
                words = words[1:]
        if name == "timeout" and words:  # the duration
            words = words[1:]
    return words


def expand(here: Path, d: str) -> Path:
    """Directory `d`, as `cd` or `git -C` in `here` would see it once the shell expanded `~` and variables."""
    return here / os.path.expanduser(os.path.expandvars(d))


def gits(cmd: str, cwd: Path) -> list[tuple[list[str], Path, list[tuple[str, str | None]]]]:
    """Each git invocation's subcommand with its arguments, the directory it runs in and its config options as
    (key, value; None when unknown), shell `-c` bodies and substitutions included."""
    lex = shlex.shlex(cmd.replace("\n", " ;\n"), posix=True, punctuation_chars=True)
    lex.whitespace_split = True
    try:
        tokens = list(lex)
    except ValueError:  # unbalanced quotes: bash will refuse it anyway
        return []
    found, words, here = [], [], cwd

    def flush() -> None:
        nonlocal here
        w = unwrap(words)
        if w[:1] == ["cd"] and len(w) > 1:
            here = expand(here, w[1])
        elif len(w) > 2 and Path(w[0]).name in SHELLS and w[1] == "-c":
            found.extend(gits(without_heredocs(w[2]), here))
        elif w and Path(w[0]).name == "git":
            d, args, config = here, w[1:], []
            while args and args[0].startswith("-"):
                opt = args[0]
                if opt.startswith("--config-env="):
                    opt, args = "--config-env", [opt, opt.partition("=")[2], *args[1:]]
                if opt == "-C" and len(args) > 1:
                    d = expand(d, args[1])
                if opt == "-c" and len(args) > 1:
                    key, eq, value = args[1].partition("=")
                    config.append((key, value if eq else None))
                if opt == "--config-env" and len(args) > 1:
                    config.append((args[1].partition("=")[0], None))
                args = args[2:] if opt in WITH_ARG else args[1:]
            found.append((args, d, config))
        words.clear()

    for t in tokens:
        if set(t) <= set(";&|()"):
            flush()
        else:
            words.append(t)
    flush()
    for body in scan(cmd)[1]:
        found.extend(gits(body, cwd))
    return found


def git(d: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(d), *args], capture_output=True, text=True, check=False).stdout.strip()  # fmt: skip


def common_dir(d: Path) -> str:
    """The repository's git common dir, the same from all its worktrees; "" outside one."""
    return git(d, "rev-parse", "--path-format=absolute", "--git-common-dir")


def no_verify(sub: str, args: list[str]) -> bool:
    """Whether `git <sub> <args>` skips the hooks: --no-verify, abbreviated or not, or commit's -n."""
    if sub not in VERIFIED:
        return False
    skip = False
    for a in args:
        if skip:
            skip = False
        elif a == "--":
            break
        elif a.startswith("--"):
            if len(a) >= len("--no-ve") and "--no-verify".startswith(a):
                return True
            skip = a in LONG_VALUE
        elif a.startswith("-"):
            n_skips = sub in N_IS_NO_VERIFY
            for i, c in enumerate(a[1:]):
                if c == "n" and n_skips:
                    return True
                if c in (SHORT_VALUE if n_skips else "mF"):
                    skip = i == len(a) - 2  # the value is the next word
                    break
                if c == "S":  # -S[<keyid>]: an optional value, attached only
                    break
    return False


def stash_action(args: list[str]) -> str:
    """The first word of `git stash <args>` that is neither an option nor a message (`-m list` is a push)."""
    words = iter(args)
    for a in words:
        if a in ("-m", "--message"):
            next(words, None)
        elif not a.startswith("-"):
            return a
    return ""


def hooks_paths(args: list[str], config: list[tuple[str, str | None]], d: Path) -> list[str | None]:
    """Each value a git invocation run in `d` gives core.hooksPath (None: unset or unknown)."""
    values = [v for k, v in config if k.lower() == "core.hookspath"]
    if args[:1] == ["config"]:
        for i, a in enumerate(args):
            if a in ("-f", "--file") or a.startswith("--file="):
                f = a.partition("=")[2] or (args[i + 1] if i + 1 < len(args) else "")
                if (d / os.path.expanduser(f)).resolve() != (Path(common_dir(d)) / "config").resolve():
                    return values  # another file than the repository's config
        keyed = [i for i, a in enumerate(args) if a.lower() == "core.hookspath"]
        sections = [args[i + 1].lower() for i, a in enumerate(args[:-1]) if a.lstrip("-") in SECTION_EDITS]
        if {"--edit", "-e", "edit"} & set(args) or "core" in sections:
            values.append(None)
        elif keyed and {"--unset", "--unset-all", "unset"} & set(args):
            values.append(None)
        elif keyed and len(args) > keyed[0] + 1 and not CONFIG_READ & set(args):
            values.append(args[keyed[0] + 1])
    return values


def hooks_path_ok(value: str | None, d: Path) -> bool:
    """The value already set, or, when none is, a relative directory holding a tracked hook. An absolute path
    would pin one worktree's hooks for all."""
    if not value or value.startswith(("/", "~")) or "$" in value:
        return False
    value = value.rstrip("/")  # .githooks/ is .githooks
    if current := git(d, "config", "core.hooksPath"):
        return value == current.rstrip("/")
    return bool(git(d, "ls-files", "--", *(f":(top){value}/{h}" for h in HOOKS)))


def refused(cmd: str, cwd: Path, own: str) -> tuple[str, str] | None:
    """(check, reason) when `cmd` is refused."""
    cmd = without_heredocs(cmd)
    code = scan(cmd)[0]  # raw text, so `$(…)` and backticks count, but no string the shell doesn't run
    if any(r.search(code) for r in BY_NAME):
        return "kill_by_name", KILL
    repos = {cwd: own}
    for args, d, config in gits(cmd, cwd):
        if d not in repos:
            repos[d] = common_dir(d)
        if repos[d] and repos[d] != own:  # another repository; a failed lookup (a new directory) counts as ours
            continue
        sub = args[0] if args else ""
        if sub == "stash" and stash_action(args[1:]) not in ("list", "show"):
            return "stash", STASH
        where = d if repos[d] else cwd
        if (
            no_verify(sub, args[1:])
            or not all(hooks_path_ok(v, where) for v in hooks_paths(args, config, where))
            or (sub in VERIFIED and CONFIG_VARS.search(cmd))
        ):
            return "skip_hooks", BYPASS
    return None


def log(line: dict, start: float) -> None:
    """One line per run, for setup-review; never changes the verdict."""
    try:
        line["duration_ms"] = round((time.monotonic() - start) * 1000)
        d = Path(os.environ.get("CLAUDE_LOG_DIR") or Path.home() / ".claude/logs")
        d.mkdir(parents=True, exist_ok=True)
        with (d / "command-guard.jsonl").open("a") as f:
            f.write(json.dumps(line) + "\n")
    except Exception:
        pass


def main() -> None:
    start = time.monotonic()
    line = {"ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "repo": ""}
    try:
        event = json.load(sys.stdin)
        cmd = event["tool_input"]["command"]
        if not isinstance(cmd, str):
            raise TypeError("tool_input.command isn't a string")
        cwd = Path(event.get("cwd") or os.getcwd())
        own = common_dir(cwd)
        line["repo"] = Path(own).parent.name if own else ""
        verdict = refused(cmd, cwd, own)
    except Exception as e:
        line.update({"outcome": "error", "error": f"{type(e).__name__}: {e}"[:200]})
        log(line, start)
        return
    if verdict is None:
        line["outcome"] = "passed"
        log(line, start)
        return
    line.update({"outcome": "refused", "check": verdict[0], "command": cmd[:200]})
    log(line, start)
    print(verdict[1], file=sys.stderr)
    sys.exit(2)


if __name__ == "__main__":
    main()
