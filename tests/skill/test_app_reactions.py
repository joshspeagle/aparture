"""The web app saves the reactions of a page as the skill does."""

import json
import random
import subprocess
import types
from pathlib import Path

import pytest
from test_aparture import ap

memory = ap.memory
ROOT = Path(__file__).resolve().parents[2]
RUN = "2026-12-24"
SAVE = """
import { saveFromPage } from './lib/memory/pageReactions.js';
import fs from 'node:fs';
const { dir, texts } = JSON.parse(fs.readFileSync(0, 'utf8'));
const found = [];
for (const text of texts) found.push(await saveFromPage(dir, text));
console.log(JSON.stringify(found));
"""
APPLY = """
import { applyAccepted } from './lib/memory/edits.js';
import fs from 'node:fs';
const { dir, run } = JSON.parse(fs.readFileSync(0, 'utf8'));
await applyAccepted(dir, run);
"""
PROFILE = "I study stars.\nI like surveys. I like maps.\n"
RULES = "\ufeff# Mine\r\n\r\n## Selection \r\n- No surveys\r\n\r\n## Writing\r\n"
# Each with what the last event has to be.
EDITS = {
    "find and replace": ({"file": "profile.md", "find": "surveys", "replace": "$& and $1"}, "applied"),
    "a new rule": ({"file": "learned.md", "section": "Selection", "replace": "- Prefer code"}, "applied"),
    "an added paragraph": ({"file": "profile.md", "find": "", "replace": "I like code."}, "applied"),
    "a removed rule": ({"file": "learned.md", "find": "No surveys", "replace": ""}, "applied"),
    "the start of a rule removed": ({"file": "learned.md", "find": "No", "replace": ""}, "applied"),
    "removed words": ({"file": "profile.md", "find": "surveys", "replace": ""}, "applied"),
    "a longer text that is there": ({"file": "learned.md", "find": "surveys", "replace": "No surveys"}, "stale"),
    "a text that stands twice": ({"file": "profile.md", "find": "I like", "replace": "I love"}, "stale"),
    "a text that is gone": ({"file": "learned.md", "find": "- No maps", "replace": "- Maps"}, "stale"),
    "a rule that is there": ({"file": "learned.md", "section": "Writing", "replace": "- No surveys"}, "stale"),
    "a missing heading": ({"file": "learned.md", "section": "Podcast", "replace": "- Slower"}, "stale"),
    "a rule without a heading": ({"file": "learned.md", "replace": "- Slower"}, "stale"),
}
# A page sends at most one line of each group.
GROUPS = [
    [
        "star 1 (2612.00001)",
        "skip 1 (2612.00001): Too incremental",
        "skip 1 (2612.00001): Not my topic",
        "skip 1 (2612.00001)",
        "unstar 1 (2612.00001)",
        "unskip 1 (2612.00001)",
    ],
    ["star 2 (hep-th/9901001)", "skip 2 (hep-th/9901001)", "unstar 2 (hep-th/9901001)"],
    ["knew 2 (hep-th/9901001)"],
    [
        "note 1 (2612.00001): Compare: with (SBI).",
        "note 1 (2612.00001): Too incremental",
    ],
    ["note: All good", "read 2 (hep-th/9901001)", "something else", "star 3", ""],
    [
        'accept the profile edit: add "- More"',
        "decline the profile edit",
        "Accept the profile edit.",
    ],
    [
        'answer to "More of these? (Yes / No)": Yes',
        'answer to "More of these? (Yes / No)": No',
    ],
]


def make_folder(place):
    run = place / "runs" / RUN
    run.mkdir(parents=True)
    (place / "config.json").write_text('{"format": 1}')
    (run / "run.json").write_text(json.dumps({"run": RUN, "coveredThrough": RUN}))
    return place


def run_node(code, folder, **asked):
    command = ["node", "--input-type=module", "-e", code]
    asked = json.dumps({"dir": str(folder), **asked})
    return subprocess.run(
        command, cwd=ROOT, input=asked, capture_output=True, text=True, check=False
    )


def save_in_app(folder, texts):
    return run_node(SAVE, folder, texts=texts)


def events(folder):
    path = folder / "feedback.jsonl"
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    return [
        {key: value for key, value in json.loads(line).items() if key != "at"}
        for line in lines
    ]


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
def test_the_app_and_the_skill_save_the_same_reactions(tmp_path):
    choose = random.Random(1)
    folders = [make_folder(tmp_path / name) for name in ("app", "skill")]
    start = f"My reactions to the aparture briefing of {RUN}, run {RUN}:\n"
    picks = [
        [choose.choice(group) for group in GROUPS if choose.random() < 0.5]
        for _ in range(300)
    ]
    texts = [start + "\n".join(lines) for lines in picks]

    done = save_in_app(folders[0], texts)
    assert done.returncode == 0, done.stderr

    totals = []
    for number, text in enumerate(texts):
        _, run_id, found, unread = ap.read_reactions(text)
        added = 0
        for event in found:
            new = ap.changes({"run": run_id, **event}, memory.read_events(folders[1]))
            added += bool(new)
            for change in new:
                at = f"2026-12-24T{number // 60:02}:{number % 60:02}:00Z"
                memory.add_event(folders[1], {"at": at, "source": "page", **change})
        totals.append({"added": added, "notNew": len(found) - added, "unread": unread, "edit": None})
    assert json.loads(done.stdout) == totals
    assert events(folders[0]) == events(folders[1])
    assert len(events(folders[0])) > 100


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
def test_reactions_to_an_unknown_run_are_refused(tmp_path):
    folder = make_folder(tmp_path / "app")
    text = "My reactions to the aparture briefing of 2026-12-23, run 2026-12-23:\nstar 1 (2612.00001)"
    done = save_in_app(folder, [text])
    assert done.returncode == 1 and "holds no run 2026-12-23" in done.stderr
    assert not (folder / "feedback.jsonl").exists()


def contents(folder):
    return {
        path.relative_to(folder).as_posix(): path.read_bytes()
        for path in folder.rglob("*")
        if path.is_file() and path.name != "feedback.jsonl"
    }


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
@pytest.mark.parametrize("name", EDITS)
def test_the_app_and_the_skill_make_the_same_edit(tmp_path, name):
    edit, result = EDITS[name]
    accept = {"run": RUN, "source": "page", "type": "proposal-decision", "proposal": "p1", "decision": "accept"}
    folders = [make_folder(tmp_path / program) for program in ("app", "skill")]
    for folder in folders:
        (folder / "profile.md").write_text(PROFILE, encoding="utf-8", newline="")
        (folder / "learned.md").write_text(RULES, encoding="utf-8", newline="")
        (folder / "runs" / RUN / "briefing.json").write_text(json.dumps({"edit": edit}))
    app, skill = folders
    before = contents(app)

    # The second yes is to an edit that has been made, or that never fitted.
    for expected in (result, "stale"):
        for folder in folders:
            memory.add_event(folder, {"at": ap.now_utc(), **accept})
        # Nothing happens the second time, because no yes is open.
        for _ in range(2):
            done = run_node(APPLY, app, run=RUN)
            assert done.returncode == 0, done.stderr
        ap.apply(types.SimpleNamespace(memory=skill))
        with pytest.raises(ap.ApartureError, match="already applied"):
            ap.apply(types.SimpleNamespace(memory=skill))

        assert contents(app) == contents(skill)
        assert [e["type"] for e in events(app)] == [e["type"] for e in events(skill)]
        assert events(app)[-1]["type"] == f"proposal-{expected}"
    assert (contents(app) != before) == (result == "applied")
    assert (app / "profile-history").exists() == (result == "applied" and edit["file"] == "profile.md")
