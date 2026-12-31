"""The commands and flags that the skill's instructions name exist in its scripts."""

import re
import subprocess
import sys

import pytest
from test_aparture import ap

INSTRUCTIONS = "\n".join(path.read_text(encoding="utf-8") for path in sorted(ap.SKILL_DIR.rglob("*.md")))
CALLS = re.findall(r"(aparture|memory|podcast)\.py ([a-z]+)([^`\n]*)", INSTRUCTIONS)
# A code span can also start with the command alone, such as `related --run RUN`.
CALLS += [("aparture", *call) for call in re.findall(r"`([a-z]+)( --[a-z][^`\n]*)`", INSTRUCTIONS)]


def test_the_instructions_name_every_command_of_a_run():
    named = {command for script, command, _ in CALLS if script == "aparture"}
    assert named >= {"fetch", "shortlist", "text", "related", "build", "save", "react", "apply"}
    assert {command for script, command, _ in CALLS if script == "podcast"} == {"start", "rules", "pack", "check"}


@pytest.mark.parametrize(("script", "command"), sorted({call[:2] for call in CALLS}))
def test_each_command_has_the_flags_that_the_instructions_give_it(script, command):
    path = ap.SKILL_DIR / "scripts" / f"{script}.py"
    shown = subprocess.run([sys.executable, path, command, "--help"], capture_output=True, text=True)
    assert shown.returncode == 0, shown.stderr
    known = set(re.findall(r"--[a-z-]+", shown.stdout))
    passed = {
        flag
        for call in CALLS
        if call[:2] == (script, command)
        for flag in re.findall(r"--[a-z][a-z-]*", call[2])
    }
    assert passed <= known


def test_a_helper_finishes_one_paper_before_the_next_and_a_declined_pair_is_divided():
    rules = " ".join((ap.SKILL_DIR / "rules/helpers.md").read_text(encoding="utf-8").split())
    tell, declined = rules.split("## When a model declines a group")
    assert "to finish one piece before it opens the next: the grades of one file, or the notes on one paper" in tell
    assert "Give each of the other papers to a new helper of its own, once" in declined


def test_unattended_runs_are_told_how_to_avoid_questions_about_permission():
    rules = (ap.SKILL_DIR / "rules/places.md").read_text(encoding="utf-8")
    section = rules.split("## Unattended runs")[1].split("\n## ")[0]
    assert "Keep every script in a file, and start it with one short command" in section
    assert "Make a trial run while the reader is present" in section
