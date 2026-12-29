"""A run that the web app saves is the one that the skill would have saved."""

import copy
import json
import os
import subprocess
from pathlib import Path

import pytest
from test_aparture import ap

memory = ap.memory
ROOT = Path(__file__).resolve().parents[2]
SAVE = """
import { freeRunId, saveRun } from './lib/memory/saveRun.js';
import fs from 'node:fs';
const { dir, run, papers, notes, briefing } = JSON.parse(fs.readFileSync(0, 'utf8'));
const id = await freeRunId(dir, run.run.slice(0, 10), run.key);
await saveRun(dir, run, { papers, notes: new Map(Object.entries(notes)), briefing });
console.log(id);
"""
OLDER = "# A title (2026-12-24)\n\narXiv:2612.00001. Run 2026-12-20, model m.\n\nAn older reading.\n"

pytestmark = pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")


def save_in_app(folder, key="k1", run_id="2026-12-24", text="First version."):
    paper = {
        "id": "2612.00001",
        "title": "A title (2026-12-24)",
        "authors": ["É. Author"],
        "categories": ["stat.ME"],
        "abstract": "Text.",
        "verdict": None,
        "grades": {"scale": "fit-strength", "fit": 8.5, "strength": 6},
        "summary": "",
        "reason": "Core topic",
        "read": True,
        "shown": True,
    }
    run = {
        "run": run_id,
        "key": key,
        "form": "app",
        "screened": 1,
        "coveredThrough": "2026-12-24",
        "categories": ["stat.ME"],
        "models": {"reading": "m"},
        "gaps": [],
        "source": None,
    }
    notes = {"2612.00001": f"# A title (2026-12-24)\n\narXiv:2612.00001. Run {run_id}, model m.\n\n{text}"}
    parts = {"run": run, "papers": [paper], "notes": notes, "briefing": {"headline": "H", "themes": []}}
    command = ["node", "--input-type=module", "-e", SAVE]
    asked = json.dumps({"dir": str(folder), **parts})
    done = subprocess.run(command, cwd=ROOT, input=asked, capture_output=True, text=True)
    return done, parts


def contents(folder):
    """Every file's text, and the values of a papers.jsonl, whose spaces can differ."""

    def read(path):
        text = path.read_text(encoding="utf-8")
        return [json.loads(line) for line in text.splitlines()] if path.suffix == ".jsonl" else text

    return {
        str(path.relative_to(folder)): read(path)
        for path in sorted(folder.rglob("*"))
        if path.is_file()
    }


def make_folder(place):
    (place / "notes").mkdir(parents=True)
    (place / "config.json").write_text('{"format": 1}')
    (place / "profile.md").write_text("I study stars.")
    (place / "learned.md").write_text("")
    (place / "notes/2612.00001.md").write_text(OLDER)
    return place


def test_the_app_writes_the_same_files_as_the_skill(tmp_path):
    app, skill = make_folder(tmp_path / "app"), make_folder(tmp_path / "skill")
    for text in ("First version.", "Second version."):
        done, parts = save_in_app(app, text=text)
        assert done.returncode == 0, done.stderr
        briefing = {"format": "briefing-2", **parts["briefing"]}
        memory.save_run(skill, copy.deepcopy(parts["run"]), parts["papers"], parts["notes"], briefing)
        assert contents(app) == contents(skill)
    assert memory.check(app) == []
    saved = (app / "notes/2612.00001.md").read_text()
    assert "First version" not in saved and saved.endswith(OLDER)


def test_another_run_of_the_day_gets_the_next_id(tmp_path):
    folder = make_folder(tmp_path / "app")
    save_in_app(folder)
    done, _ = save_in_app(folder, key="k2")
    assert "Another run is saved as 2026-12-24" in done.stderr
    done, _ = save_in_app(folder, key="k2", run_id="2026-12-24-2")
    assert done.stdout.strip() == "2026-12-24-2"
    assert memory.finished_runs(folder) == ["2026-12-24", "2026-12-24-2"]


def test_an_unfinished_run_is_left_alone_for_six_hours(tmp_path):
    folder = make_folder(tmp_path / "app")
    place = folder / "runs/2026-12-24"
    place.mkdir(parents=True)
    (place / "papers.jsonl").write_text("half")
    assert save_in_app(folder)[0].returncode == 1
    for path in (place, place / "papers.jsonl"):
        os.utime(path, (1, 1))
    assert save_in_app(folder)[0].returncode == 0
    assert memory.check(folder) == []


def test_the_run_that_stopped_goes_on_at_once(tmp_path):
    folder = make_folder(tmp_path / "app")
    place = folder / "runs/2026-12-24"
    place.mkdir(parents=True)
    (place / "unfinished").write_text("k1")
    assert save_in_app(folder, key="k2")[0].returncode == 1
    assert save_in_app(folder, key="k1")[0].stdout.strip() == "2026-12-24"
    assert sorted(path.name for path in place.iterdir()) == ["briefing.json", "papers.jsonl", "run.json"]


def test_both_wait_until_the_same_time_for_an_announcement():
    window = (ROOT / "lib/arxiv/window.js").read_text(encoding="utf-8")
    assert f"COMPLETE_FROM = '{ap.COMPLETE_FROM:%H:%M}'" in window
