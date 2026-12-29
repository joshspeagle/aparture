"""The memory folder that the web app writes is one that the skill can use."""

import json
import subprocess
import types
from pathlib import Path

import pytest
from test_aparture import ap

memory = ap.memory
ROOT = Path(__file__).resolve().parents[2]
COPY = """
import { copyFromApp } from './lib/memory/copyFromApp.js';
const [dir, app] = process.argv.slice(1);
await copyFromApp(dir, JSON.parse(app));
"""

WRITE = """
import { saveEditable, saveSettings } from './lib/memory/reader.js';
const [dir] = process.argv.slice(1);
await saveEditable(dir, 'profile.md', 'I study stars.', '');
await saveSettings(dir, { categories: ['stat.ME'] });
"""


def event(kind, paper_id=None, minute=0, **fields):
    """A feedback event as the web app stores it."""
    stamp = 1_780_000_000_000 + 60_000 * minute
    return {"type": kind, "arxivId": paper_id, "timestamp": stamp, **fields}


def copy_from_app(folder, events, notes=()):
    app = {
        "profile": "I study stars.",
        "notes": list(notes),
        "events": events,
        "categories": ["astro-ph.SR", "stat.ME"],
    }
    command = ["node", "--input-type=module", "-e", COPY, str(folder), json.dumps(app)]
    subprocess.run(command, cwd=ROOT, check=True)


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
def test_the_skill_reads_what_the_app_copied(tmp_path):
    folder = tmp_path / "aparture-memory"
    copy_from_app(
        folder,
        [
            event("star", "2606.00001"),
            event("dismiss", "2606.00002", 1),
            event("filter-override", "2606.00003", 2, originalVerdict="YES", newVerdict="NO"),
            event("paper-comment", "2606.00001", 3, text="Compare with SBI."),
            event("general-comment", minute=4, text="Shorter, please."),
            event("scoped-feedback", minute=5, scope={"kind": "run"}, text="A good day."),
            event("answer", minute=6, question="More surveys?", answer="Yes"),
        ],
        [{"scope": "selection", "text": "No benchmarks"}],
    )
    assert memory.check(folder) == []
    assert ap.read_memory(folder)["categories"] == ["astro-ph.SR", "stat.ME"]
    assert len(memory.read_events(folder)) == 7

    # A skip on the skill's page, then a later star in the app.
    message = tmp_path / "message.txt"
    message.write_text("My reactions to the aparture briefing of 2026-06-02:\nskip 1 (2606.00004)\n")
    ap.react(types.SimpleNamespace(memory=folder, file=message, chat=False))
    copy_from_app(folder, [event("star", "2606.00004", 10_000_000)])
    assert memory.check(folder) == []
    standing = memory.standing_reactions(memory.read_events(folder))["2606.00004"]
    assert [reaction["type"] for reaction in standing] == ["star"]

    # The skill's own commands go on from the same files.
    edit = {"file": "learned.md", "find": "", "section": "Selection", "replace": "- Prefer code"}
    rules = ap.edited((folder / "learned.md").read_text(), edit)
    assert "- Prefer code" in rules and "- No benchmarks" in rules


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
def test_the_skill_reads_a_folder_that_began_in_the_app(tmp_path):
    folder = tmp_path / "aparture-memory"
    subprocess.run(["node", "--input-type=module", "-e", WRITE, str(folder)], cwd=ROOT, check=True)
    assert ap.read_memory(folder)["categories"] == ["stat.ME"]
    assert (folder / "profile.md").read_text() == "I study stars.\n"
    assert memory.check(folder) == []
