"""The web app finds the same earlier papers for a new one as the skill does."""

import datetime
import json
import subprocess
from pathlib import Path

import pytest
from test_aparture import ap

ROOT = Path(__file__).resolve().parents[2]
LOOK_UP = """
import { createRecall } from './lib/memory/recall.js';
import { coveredThrough, rememberedPapers, screenedSince } from './lib/memory/papers.js';
const [dir, since, papers] = process.argv.slice(1);
const earlier = await rememberedPapers(dir);
const recall = createRecall(earlier);
console.log(JSON.stringify({
  lines: earlier.map(({ line }) => line),
  covered: await coveredThrough(dir),
  seen: [...(await screenedSince(dir, since))].sort(),
  similar: JSON.parse(papers).map((paper) =>
    recall(paper, 5).map((found) => [found.score, found.paper.line])),
}));
"""
TOPICS = [
    "Posterior sampling for log-concave targets with $\\mathcal{N}(0, 1)$ noise",
    "Stellar streams and the Milky Way's dark matter halo",
    "Sparse autoencoders find concepts in language models",
    "Conformal prediction under covariate shift in surveys",
    "Schr\u00f6dinger bridges for galaxy spectra at redshifts of 6",
]


def paper(number, day):
    title = TOPICS[number % len(TOPICS)]
    other = TOPICS[(number * 3 + 1) % len(TOPICS)]
    return {
        "id": f"26{day:02d}.{number:05d}",
        "title": f"{title}, part {'abcdefg'[number % 7]}",
        "authors": ["A. Author"],
        "categories": ["stat.ME"],
        "abstract": f"We study {other.lower()} and test {number} methods." if number % 4 else None,
        "verdict": None,
        "grades": None,
        "summary": "",
        "reason": "",
        "read": False,
        "shown": number % 3 == 0,
    }


def reaction(kind, paper_id, minute, **fields):
    at = f"2026-12-20T10:{minute:02d}:00Z"
    return {"at": at, "run": None, "source": "page", "type": kind, "id": paper_id, **fields}


@pytest.fixture
def folder(tmp_path):
    (tmp_path / "config.json").write_text('{"format": 1, "categories": ["stat.ME"]}')
    (tmp_path / "profile.md").write_text("Statistics.")
    runs = {"2026-08-01": 8, "2026-12-18": 12, "2026-12-18-2": 12, "2026-12-19": 11}
    for name, day in runs.items():
        place = tmp_path / "runs" / name
        place.mkdir(parents=True)
        # Some papers come back in a later run.
        lines = [json.dumps(paper(n, day)) for n in range(1, 25)] + ["{cut off"]
        (place / "papers.jsonl").write_text("\n".join(lines))
        (place / "run.json").write_text(json.dumps({"run": name, "coveredThrough": name[:10]}))
    events = [
        reaction("star", "2612.00001", 1),
        reaction("star", "2612.00002", 9),
        reaction("dismiss", "2612.00004", 2),
        reaction("undismiss", "2612.00004", 3),
        reaction("dismiss", "2612.00005", 3, text="One object"),
        reaction("already-knew", "2612.00005", 4),
        reaction("comment", "2612.00001", 5, text="Compare with SBI."),
        reaction("verdict-change", "2611.00007", 6, **{"from": "YES", "to": "NO"}),
        reaction("unstar", "2612.00002", 8),
        reaction("star", "2612.00001", 7),
        # Lines that the format does not allow.
        reaction("comment", "2612.00006", 10),
        reaction("liked", "2612.00009", 11),
    ]
    (tmp_path / "feedback.jsonl").write_text("\n".join(map(json.dumps, events)) + "\n")
    return tmp_path


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
def test_the_app_remembers_what_the_skill_remembers(folder):
    new = [{**paper(n, 13), "id": f"2701.{n:05d}"} for n in range(30)]
    new += [{"id": "x", "title": "Coral reef acoustics", "abstract": None}, paper(3, 12)]
    command = ["node", "--input-type=module", "-e", LOOK_UP, str(folder), "2026-09-01", json.dumps(new)]
    shown = subprocess.run(command, cwd=ROOT, check=True, capture_output=True, text=True)
    app = json.loads(shown.stdout)

    earlier = ap.remembered(folder)
    assert app["lines"] == [ap.recall.describe(record) for record in earlier]
    assert any("star on 2026-12-20" in line for line in app["lines"])
    assert app["covered"] == ap.read_memory(folder)["covered"].isoformat()
    assert app["seen"] == ap.memory.seen(folder, 90, datetime.date(2026, 11, 30))

    index = ap.recall.Memory(earlier)
    assert sum(map(len, app["similar"])) > 50
    for record, found in zip(new, app["similar"], strict=True):
        expected = index.similar(record, limit=5)
        assert [line for _, line in found] == [ap.recall.describe(r) for _, r in expected]
        assert [score for score, _ in found] == pytest.approx([score for score, _ in expected])
