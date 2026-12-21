"""A stand-in coding agent for the film: it prints a scripted run, and reports
its state and asks its question through the same tmuxy commands real agents use."""

import pathlib
import subprocess
import sys
import time

DIM, BOLD, RED, GREEN, CYAN, OFF = (f"\033[{c}m" for c in (90, 1, "97;41", "97;42", 36, 0))


def tmuxy(*args):
    return subprocess.run(["tmuxy", *args], capture_output=True, text=True).stdout.strip()


def say(text, pause=0.35):
    print(text, flush=True)
    time.sleep(pause)


def prompt(text):
    print(f"{CYAN}❯{OFF} {BOLD}", end="", flush=True)
    for char in text:
        print(char, end="", flush=True)
        time.sleep(0.03)
    say(f"{OFF}\n", 0.3)


def fix():
    prompt("the test fails. fix todo.py")
    tmuxy("pane", "state", "working")
    say(f"● Read {CYAN}todo.py{OFF}")
    say(f"● Read {CYAN}test_todo.py{OFF}\n")
    say(f"● Edit {CYAN}todo.py{OFF}", 0.2)
    say(f"  {DIM}12{OFF}   def complete(self, n):", 0.1)
    say(f"  {DIM}13{OFF} {RED}-   self.items[n].done = True      {OFF}", 0.1)
    say(f"  {DIM}13{OFF} {GREEN}+   self.items[n - 1].done = True  {OFF}\n", 0.9)
    say(f"● Run {CYAN}pytest{OFF}", 0.8)
    say(f"  {GREEN} 12 passed {OFF}\n", 0.5)
    answer = tmuxy("pane", "ask", "Tests pass. Commit the fix?", "--choice", "Commit", "--choice", "Not yet")
    say(f"● {answer}: {BOLD}fix off-by-one in complete(){OFF}")


def plan():
    path = pathlib.Path("plan.md")
    prompt("add reminders to the plan")
    tmuxy("pane", "state", "working")
    say(f"● Read {CYAN}plan.md{OFF}", 1.0)
    text = path.read_text()
    say(f"● Edit {CYAN}plan.md{OFF}", 0.6)
    text = text.replace("\n\n```", "\n- [ ] email a reminder\n\n```").replace(
        "  late -- no", "  late -- yes --> mail[email a reminder]\n  late -- no"
    )
    path.write_text(text)
    say(f"  {GREEN}+ [ ] email a reminder  {OFF}", 0.6)
    say("\n● The plan has a new step.")


def deploy():
    prompt("run the tests, then deploy")
    tmuxy("pane", "state", "working")
    say(f"● Run {CYAN}pytest{OFF}", 0.6)
    say(f"  {GREEN} 12 passed {OFF}\n", 0.4)
    answer = tmuxy("pane", "ask", "Tests pass. Deploy todo-api?", "--choice", "Deploy", "--choice", "Wait")
    say(f"● {answer} {CYAN}todo-api{OFF}", 0.4)
    say("  building", 0.4)
    say("  uploading", 0.4)
    say(f"  {GREEN} live {OFF} in 1.2 s\n")


{"fix": fix, "plan": plan, "deploy": deploy}[sys.argv[1]]()
tmuxy("pane", "state", "idle")
time.sleep(60)
