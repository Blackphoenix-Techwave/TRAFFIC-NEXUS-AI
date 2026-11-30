#!/usr/bin/env python3
"""Simple task claiming for a team that shares one git remote.

A claim is the branch claim/<ID> on origin, a finished task is done/<ID>. Git refuses to create a branch that already
exists, so two people cannot claim the same task. Neither command touches your files or your current branch.
"""
from __future__ import annotations

import argparse
import fnmatch
import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TASKS = {t["id"]: t for t in json.loads((ROOT / "docs/tasks/tasks.json").read_text(encoding="utf-8"))}
ME = ROOT / ".task-me.json"
EARLIEST = "0945"  # competition rule: no commit in the new repository before 09:45


def git(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    done = subprocess.run(["git", "-c", "core.quotepath=off", *args], cwd=ROOT, capture_output=True, text=True)
    if check and done.returncode:
        sys.exit(f"git {' '.join(args[:2])} ไม่สำเร็จ: {done.stderr.strip()}")
    return done


def me() -> dict:
    try:
        return json.loads(ME.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"name": "", "tasks": []}


def save(data: dict) -> None:
    ME.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def remote() -> dict:
    """{"claim": {id: who}, "done": {id: who}} as origin has it right now."""
    git("fetch", "--quiet", "--prune", "origin",
        "+refs/heads/claim/*:refs/remotes/origin/claim/*", "+refs/heads/done/*:refs/remotes/origin/done/*")
    state: dict = {"claim": {}, "done": {}}
    refs = git("for-each-ref", "--format=%(refname)\t%(contents:subject)",
               "refs/remotes/origin/claim", "refs/remotes/origin/done").stdout
    for line in refs.splitlines():
        ref, _, subject = line.partition("\t")
        kind, task_id = ref.split("/")[-2:]
        state[kind][task_id] = subject.partition(" by ")[2] or "?"
    return state


def task_of(task_id: str) -> dict:
    task = TASKS.get(task_id.upper())
    if not task:
        sys.exit(f"ไม่มีงาน {task_id} (ดู: task.py status)")
    return task


def waiting(task: dict, state: dict) -> list[str]:
    return [d for d in task["hard"] if d not in state["done"]]


def too_early() -> None:
    if datetime.now().strftime("%H%M") < EARLIEST:
        sys.exit("ยังไม่ถึง 09:45: คำสั่งนี้สร้าง commit บน remote ซึ่งผิดกติกา")


def mark(kind: str, task_id: str, name: str) -> bool:
    """Create the branch only if it does not exist yet."""
    tree = git("rev-parse", "HEAD^{tree}").stdout.strip()
    commit = git("commit-tree", tree, "-p", "HEAD", "-m", f"{kind} {task_id} by {name}").stdout.strip()
    ref = f"refs/heads/{kind}/{task_id}"
    pushed = git("push", "--quiet", f"--force-with-lease={ref}:", "origin", f"{commit}:{ref}", check=False)
    if pushed.returncode:
        print(pushed.stderr.strip(), file=sys.stderr)
    return pushed.returncode == 0


def line(task: dict, state: dict) -> str:
    i = task["id"]
    if i in state["done"]:
        status = f"เสร็จ ({state['done'][i]})"
    elif i in state["claim"]:
        status = f"กำลังทำ ({state['claim'][i]})"
    elif waiting(task, state):
        status = "รอ " + ", ".join(waiting(task, state))
    else:
        status = "พร้อมเริ่ม"
    return f"{i:5} {status:28} {task['title']}"


def cmd_status(args) -> int:
    state = remote()
    for task in TASKS.values():
        if args.role is None or task["role"] == args.role.upper():
            print(line(task, state))
    return 0


def cmd_next(args) -> int:
    state = remote()
    ready = [t for t in TASKS.values() if t["role"] == args.role.upper()
             and t["id"] not in state["done"] and t["id"] not in state["claim"] and not waiting(t, state)]
    print("\n".join(line(t, state) for t in ready) or "ยังไม่มีงานที่เริ่มได้ (ดู: task.py status " + args.role.upper() + ")")
    return 0


def cmd_show(args) -> int:
    t = task_of(args.id)
    print(f"{t['id']} {t['title']} ({t['minutes']} นาที)")
    print("ต้องรอ:", ", ".join(t["hard"]) or "-", "| ต่อทีหลัง:", ", ".join(t["soft"]) or "-")
    print("แก้ได้:", *t["files"], sep="\n  ")
    print("ขั้นตอน:", *t["steps"], sep="\n  - ")
    print("เสร็จเมื่อ:", t["done"])
    print("ส่งต่อ:", t["gives"])
    return 0


def cmd_claim(args) -> int:
    task, mine = task_of(args.id), me()
    i, name = task["id"], args.name or mine["name"]
    if not name:
        sys.exit("ครั้งแรกต้องบอกชื่อ: task.py claim " + i + " --name <ชื่อ>")
    too_early()
    state = remote()
    if i in state["done"]:
        sys.exit(f"{i} เสร็จแล้ว ({state['done'][i]})")
    if i in state["claim"]:
        if state["claim"][i] == name:
            print(f"{i} เป็นของคุณอยู่แล้ว")
            save({"name": name, "tasks": sorted(set(mine["tasks"] + [i]))})
            return 0
        sys.exit(f"{i} มีคนทำแล้ว ({state['claim'][i]}) เลือกงานอื่น: task.py next {task['role']}")
    blocked = waiting(task, state)
    if blocked and not args.force:
        sys.exit(f"{i} ยังเริ่มไม่ได้ ต้องรอ {', '.join(blocked)} (ถ้าตกลงกับทีมแล้วใช้ --force)")
    active = [t for t, who in state["claim"].items() if who == name and t not in state["done"]]
    if active and not args.force:
        sys.exit(f"คุณยังถืองาน {', '.join(active)} อยู่ ปิดหรือคืนก่อน (หรือใช้ --force)")
    if not mark("claim", i, name):
        sys.exit(f"จอง {i} ไม่สำเร็จ อาจมีคนจองก่อน ดู: task.py status")
    save({"name": name, "tasks": sorted(set(mine["tasks"] + [i]))})
    print(f"จอง {i} แล้ว โดย {name}\n")
    pending = [d for d in task["soft"] if d not in state["done"]]
    if pending:
        print("ยังไม่เสร็จแต่เริ่มได้โดยทำตามสัญญา:", ", ".join(pending), "\n")
    return cmd_show(args)


def cmd_done(args) -> int:
    task, mine = task_of(args.id), me()
    i, name = task["id"], args.name or mine["name"] or "?"
    too_early()
    state = remote()
    if i in state["done"]:
        print(f"{i} ปิดไว้แล้ว")
        return 0
    holder = state["claim"].get(i)
    if holder and holder != name and not args.force:
        sys.exit(f"{i} เป็นของ {holder} ให้เจ้าของปิดเอง (หรือใช้ --force)")
    git("fetch", "--quiet", "origin", "main")
    if git("merge-base", "--is-ancestor", "HEAD", "origin/main", check=False).returncode:
        sys.exit("commit ของคุณยังไม่ขึ้น origin/main ให้ push ก่อน แล้วค่อย done")
    dirty = [f for f in changed(("status", "--porcelain", "--untracked-files=all"), 3) if owned(f, task["files"])]
    if dirty and not args.force:
        sys.exit("ยังมีไฟล์ของงานนี้ที่ไม่ได้ commit:\n  " + "\n  ".join(dirty[:10]))
    if not mark("done", i, name):
        sys.exit(f"ปิด {i} ไม่สำเร็จ ดู: task.py status")
    print(f"{i} เสร็จ")
    now = remote()
    freed = [t["id"] for t in TASKS.values() if i in t["hard"] and not waiting(t, now) and t["id"] not in now["done"]]
    linked = [t["id"] for t in TASKS.values() if i in t["soft"] and t["id"] not in now["done"]]
    if freed:
        print("บอกทีม: เริ่มได้แล้ว", ", ".join(freed))
    if linked:
        print("บอกทีม: ต่อกับงานจริงได้แล้ว", ", ".join(linked))
    return 0


def cmd_ship(args) -> int:
    """check -> check-before-commit.sh -> commit -> pull --rebase -> push -> done, in one command.

    If nothing is staged, stage the changed files of this task only (never other people's files).
    """
    task, mine = task_of(args.id), me()
    i = task["id"]
    if not mine["name"]:
        sys.exit("ยังไม่ได้จองงานในเครื่องนี้: task.py claim " + i + " --name <ชื่อ>")
    too_early()
    if not changed(("diff", "--cached", "--name-only"), 0):
        mine_files = [f for f in changed(("status", "--porcelain", "--untracked-files=all"), 3)
                      if owned(f, task["files"])]
        if not mine_files:
            sys.exit(f"ไม่มีไฟล์ของ {i} ที่เปลี่ยน")
        git("add", "--", *mine_files)
        print(f"git add ไฟล์ของ {i}:", *mine_files, sep="\n  ")
    if cmd_check(args):
        return 1
    if subprocess.run(["bash", str(ROOT / "scripts/check-before-commit.sh")], cwd=ROOT).returncode:
        sys.exit("check-before-commit.sh ไม่ผ่าน ยังไม่ได้ commit")
    message = f"{i}: {args.message}"
    git("commit", "--quiet", "-m", message)
    print("commit:", message)
    # --autostash: other uncommitted files in this clone must not block the pull (they are restored after)
    pulled = git("pull", "--rebase", "--autostash", "--quiet", check=False)
    if pulled.returncode:
        err = pulled.stderr.strip()
        if "CONFLICT" in err or "conflict" in err:
            hint = "ชนกับงานของคนอื่น แก้ conflict แล้ว `git rebase --continue`"
        else:
            hint = "ไม่สำเร็จ ดูข้อความด้านล่าง แก้แล้วรัน `git pull --rebase --autostash`"
        sys.exit(f"commit อยู่ในเครื่องแล้ว แต่ pull --rebase {hint} "
                 f"จากนั้นรัน `git push` และ `task.py done {i}`\n{err}")
    pushed = git("push", "--quiet", check=False)
    if pushed.returncode:
        sys.exit(f"push ไม่สำเร็จ commit อยู่ในเครื่องแล้ว ลอง `git push` แล้ว `task.py done {i}`\n"
                 f"{pushed.stderr.strip()}")
    print("push แล้ว")
    if args.keep_open:
        print(f"ยังไม่ปิด {i} (--keep-open)")
        return 0
    return cmd_done(args)


def cmd_release(args) -> int:
    task, mine = task_of(args.id), me()
    i = task["id"]
    state = remote()
    if i not in state["claim"]:
        sys.exit(f"{i} ไม่มีคนจอง")
    if state["claim"][i] != mine["name"] and not args.force:
        sys.exit(f"{i} เป็นของ {state['claim'][i]} (ใช้ --force เมื่อเจ้าของตกลง)")
    git("push", "--quiet", "origin", f":refs/heads/claim/{i}")
    save({"name": mine["name"], "tasks": [t for t in mine["tasks"] if t != i]})
    print(f"คืน {i} แล้ว")
    return 0


def changed(command: tuple, skip: int) -> list[str]:
    return [l[skip:].split(" -> ")[-1] for l in git(*command).stdout.splitlines() if l.strip()]


def owned(path: str, patterns: list[str]) -> bool:
    return any(path.startswith(p[:-2]) if p.endswith("/**") else fnmatch.fnmatch(path, p) for p in patterns)


def cmd_check(_args) -> int:
    mine = me()
    roles = {TASKS[t]["role"] for t in mine["tasks"] if t in TASKS}
    if not roles:
        sys.exit("ยังไม่ได้จองงาน: task.py claim <รหัส> --name <ชื่อ>")
    patterns = [p for t in TASKS.values() if t["role"] in roles for p in t["files"]]
    staged = changed(("diff", "--cached", "--name-only"), 0)
    if not staged:
        sys.exit("ยังไม่มีไฟล์ที่ git add")
    outside = [f for f in staged if not owned(f, patterns)]
    if outside:
        print("ไฟล์นอกส่วนของคุณ ให้เอาออก (git restore --staged <ไฟล์>) หรือให้เจ้าของแก้:")
        print("\n".join("  " + f for f in outside))
        return 1
    print(f"ผ่าน: {len(staged)} ไฟล์อยู่ในส่วนของ {', '.join(sorted(roles))}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="รับงานและส่งงานของทีม")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status").add_argument("role", nargs="?")
    sub.add_parser("next").add_argument("role")
    sub.add_parser("show").add_argument("id")
    sub.add_parser("check")
    for name in ("claim", "done", "release"):
        p = sub.add_parser(name)
        p.add_argument("id")
        p.add_argument("--name")
        p.add_argument("--force", action="store_true")
    p = sub.add_parser("ship", help="check, commit, pull --rebase, push แล้ว done ในคำสั่งเดียว")
    p.add_argument("id")
    p.add_argument("-m", "--message", required=True, help='สรุปงาน commit จะเป็น "<รหัส>: <สรุป>"')
    p.add_argument("--keep-open", action="store_true", help="push แต่ยังไม่ done (ส่งงานบางส่วน)")
    p.add_argument("--name")
    p.add_argument("--force", action="store_true")
    args = parser.parse_args()
    return globals()["cmd_" + args.command](args)


if __name__ == "__main__":
    sys.exit(main())
