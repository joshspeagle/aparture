"""The web app saves the reactions of a page as the skill does."""

import json
import random
import subprocess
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
# A page sends at most one line of each group.
GROUPS = [
    [
        "star 1 (2612.00001)",
        "skip 1 (2612.00001): Too incremental",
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


def save_in_app(folder, texts):
    asked = json.dumps({"dir": str(folder), "texts": texts})
    command = ["node", "--input-type=module", "-e", SAVE]
    return subprocess.run(
        command, cwd=ROOT, input=asked, capture_output=True, text=True
    )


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
        totals.append({"added": added, "notNew": len(found) - added, "unread": unread})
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
