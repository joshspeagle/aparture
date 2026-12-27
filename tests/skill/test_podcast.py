"""The podcast's files, made from a run that was saved in the memory folder."""

import json
import shutil
import subprocess
import sys
import types
import zipfile
from pathlib import Path

import pytest
from test_aparture import ap, make_memory, make_run

import podcast

ROOT = Path(__file__).resolve().parents[2]
PLAN = "# Episode plan\n\nOpen on A and others, “Paper 1” (2612.00001).\n"


@pytest.fixture
def saved(tmp_path):
    """The memory folder after one saved run, and the place for a podcast."""
    args, briefing = make_run(tmp_path)
    briefing["themes"][0]["papers"][0]["text"] = (
        "It extends [the other](2612.00002).\n\nThe figure has a slider.\n\n[[v-lead]]\n\n[[S3.F2]]\n\nWe find 72.7."
    )
    briefing["themes"][0]["papers"][0]["because"] = "You asked about stars."
    briefing["also"] = [{"id": "2612.00003", "line": "Worth a look."}]
    ap.save_json(args.run / "briefing.json", briefing)
    args.model = "m"
    ap.save(args)
    return args.memory, tmp_path / "podcast"


def start(memory_folder, folder, length="default", briefing=None):
    podcast.start(
        types.SimpleNamespace(memory=memory_folder, folder=folder, length=length, briefing=briefing)
    )
    return folder


def act(command, folder, **more):
    getattr(podcast, command)(types.SimpleNamespace(folder=folder, **more))


def test_start_writes_what_the_hosts_need(saved):
    memory_folder, folder = saved
    (memory_folder / "learned.md").write_text("## Podcast\n\n- Explain the priors.\n\n## Other\n\n- No.\n")
    start(memory_folder, folder, "long")
    first, second = sorted((folder / "papers").iterdir())
    assert first.name == "01-2612.00001-paper-x-1.md"
    text = first.read_text()
    assert "**Authors:** A, B, C, D\n**Read:** in full" in text
    assert "## Abstract" in text and "A value of 72.7" in text and "Run 2026" not in text
    assert "**Read:** abstract only" in second.read_text()

    briefing = (folder / "briefing.md").read_text()
    assert "A and others, “Paper $x$ 1” (arXiv:2612.00001)" in briefing
    assert "It extends the other.\n\nWe find 72.7." in briefing
    assert "Why it is here: You asked about stars." in briefing
    assert "(arXiv:2612.00003): Worth a look." in briefing
    focus = (folder / "focus-prompt.txt").read_text()
    assert "3,000 to 4,500 spoken words" in focus and focus.endswith("- Explain the priors.\n")
    assert "choose **Longer**" in (folder / "INSTRUCTIONS.md").read_text()
    # The profile is the reader's own text and stays in the memory folder.
    assert not any("I like stars" in p.read_text() for p in folder.rglob("*.*") if p.is_file())


def test_start_takes_the_reading_of_its_own_run(saved):
    memory_folder, folder = saved
    note = memory_folder / "notes/2612.00001.md"
    # FORMAT.md asks only that the lines below the title name the run.
    own = "# 2025-11-11 in the title\nRun 2026-12-24, model m. Read: part.\n\nFresh.\n\n[[S3.F2]]\n"
    old = "# Old\n\narXiv:1. Run 2025-11-11.\n\nStale.\n"
    second = "# Later\n\narXiv:1. Run 2026-12-24-2.\n\nLater.\n"
    note.write_text("\n---\n\n".join([second, own, old]))
    start(memory_folder, folder)
    text = next((folder / "papers").glob("01-*")).read_text()
    assert "**Read:** in part" in text and text.endswith("full text\n\nFresh.\n")


def test_start_chooses_among_runs(saved, tmp_path, capsys):
    memory_folder, _ = saved
    runs = memory_folder / "runs"
    for name in ("2026-12-24-2", "2026-12-23", "2026-12-25"):
        shutil.copytree(runs / "2026-12-24", runs / name)
    loaded = json.loads((runs / "2026-12-25/briefing.json").read_text()) | {"format": "app-2026"}
    ap.save_json(runs / "2026-12-25/briefing.json", loaded)
    for number, (asked, chosen) in enumerate(
        {None: "2026-12-24-2", "2026-12-24": "2026-12-24", "2026-12-23": "2026-12-23"}.items()
    ):
        start(memory_folder, tmp_path / str(number), briefing=asked)
        assert podcast.settings_of(tmp_path / str(number))["run"] == chosen
    printed = capsys.readouterr().out
    assert "more runs, for --briefing: 2026-12-24-2" in printed
    assert "2026-12-25 was made by another program" in printed
    with pytest.raises(ap.ApartureError, match="no briefing of this skill for 2026-12-25"):
        start(memory_folder, tmp_path / "x", briefing="2026-12-25")
    with pytest.raises(ap.ApartureError, match="no briefing of this skill for 2026"):
        start(memory_folder, tmp_path / "x", briefing="2026")


def test_an_old_arxiv_number_works_throughout(saved, capsys):
    memory_folder, folder = saved
    for path in [*memory_folder.glob("runs/*/*.json*"), *memory_folder.glob("notes/*")]:
        path.write_text(path.read_text().replace("2612.00001", "hep-th/9901001"))
    (memory_folder / "notes/2612.00001.md").rename(memory_folder / "notes/hep-th_9901001.md")
    start(memory_folder, folder)
    text = (folder / "papers/01-hep-th_9901001-paper-x-1.md").read_text()
    assert "**Read:** in full" in text
    guide = folder / "discussion-guide.md"
    guide.write_text("# Plan\n\n“Paper 1” (hep-th/9901001), at 1420.4058 MHz.")
    act("pack", folder)
    assert "names 1 of the 2 papers" in capsys.readouterr().out
    guide.write_text("# Plan\n\n(hep-th/9901001) and hep-th/9901002.")
    with pytest.raises(ap.ApartureError, match="leaves out: hep-th/9901002"):
        act("pack", folder)


def test_podcast_parity_and_script_validation(saved):
    memory_folder, folder = saved
    start(memory_folder, folder)
    assert podcast.unreadable("at 5 Ångström") is None
    assert podcast.unreadable("at 5000 Å") == "Å"
    assert podcast.unreadable("at 5\tÅ") == "Å"
    assert podcast.unreadable("at 1412.4058 MHz") is None
    assert podcast.unreadable("paper 2612.27730v2 MHz") == "2612.27730v2"
    assert podcast.unreadable("paper 2612.27730 says") == "2612.27730"

    guide = folder / "discussion-guide.md"
    guide.write_text("# Plan\n\nPaper 2612.00001 at 1412.4058 MHz.", encoding="utf-8")
    act("pack", folder)

    with pytest.raises(ap.ApartureError, match="does not exist yet"):
        act("check", folder)
    for bad, msg in [
        ("", "no chapters"),
        ("## \n\nA: Hello world.\n", "empty title"),
        ("## Intro\n\n", "no turns"),
        ("## Intro\n\nA: [[2612.00001]]\n", "no spoken words"),
    ]:
        (folder / "script.txt").write_text(bad, encoding="utf-8")
        with pytest.raises(ap.ApartureError, match=msg):
            act("check", folder)


def test_start_refuses_what_it_cannot_use(saved, tmp_path):
    memory_folder, folder = saved
    with pytest.raises(ap.ApartureError, match="no briefing of this skill for 2020-01-01"):
        start(memory_folder, folder, briefing="2020-01-01")
    lines = memory_folder / "runs/2026-12-24/papers.jsonl"
    whole = lines.read_text()
    lines.write_text(whole.replace("2612.00002", "2612.00008"))
    with pytest.raises(ap.ApartureError, match="no sound line for 2612.00002"):
        start(memory_folder, folder)
    assert not folder.exists()
    lines.write_text(whole)
    start(memory_folder, folder, briefing="2026-12-24")
    with pytest.raises(ap.ApartureError, match="already holds files"):
        start(memory_folder, folder)
    (tmp_path / "new").mkdir()
    with pytest.raises(ap.ApartureError, match="no briefing of this skill"):
        start(make_memory(tmp_path / "new"), tmp_path / "other")


def test_pack_needs_a_plan_that_names_papers_of_the_briefing(saved, capsys):
    folder = start(*saved)
    guide = folder / "discussion-guide.md"
    for text, problem in [
        (None, "still to be written"),
        ("Talk about stars.", "no paper by its arXiv number"),
        (PLAN + "See 2612.00009.", "the briefing leaves out: 2612.00009"),
    ]:
        if text:
            guide.write_text(text)
        with pytest.raises(ap.ApartureError, match=problem):
            act("pack", folder)
    guide.write_text(PLAN + "One line on 2612.00003.")
    act("pack", folder)
    assert "names 1 of the 2 papers" in capsys.readouterr().out
    with zipfile.ZipFile(next(folder.glob("*.zip"))) as archive:
        names = archive.namelist()
    assert len(names) == 6 and podcast.SETTINGS not in names


def test_check_reads_a_script(saved, capsys):
    folder = start(*saved, "short")

    def script(*turns, words=800):
        filler = "\n".join(["B: " + "word " * 100] * (words // 100))
        lines = "\n".join(turns)
        (folder / "script.txt").write_text(f"## One\n\n{lines}\n{filler}\n")
        act("check", folder)

    script("A: This is A and colleagues [[2612.00001]], on J0030+0451, at 36 percent.")
    assert "passes: 1 chapters" in capsys.readouterr().out
    for turn, problem in [
        ("A: This is [[2612.00009]].", "cites 2612.00009"),
        ("A: The error is ~5.", "has '~'"),
        ("A: It falls to 3e-21.", "has '3e-21'"),
        ("A: The $x$ axis.", r"has '\$'"),
        ("Then they talk.", "neither a `## ` title nor a turn"),
    ]:
        with pytest.raises(ap.ApartureError, match=problem):
            script(turn)
    with pytest.raises(ap.ApartureError, match="750 to 1,200 were asked for"):
        script("A: Short.", words=100)
    with pytest.raises(ap.ApartureError, match="The limit is 900"):
        script("A: Long.", words=1000)


@pytest.mark.parametrize("step", podcast.STEPS)
def test_rules_print_the_format_and_the_step(saved, step, capsys):
    folder = start(*saved)
    capsys.readouterr()
    act("rules", folder, step=step)
    printed = capsys.readouterr().out
    assert printed == podcast.fill("format.md", "default") + "\n" + podcast.fill(f"{step}.md", "default")


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_app_fills_the_shared_texts_in_the_same_way():
    names = sorted(p.name for p in podcast.SHARED.iterdir() if p.suffix != ".json")
    lengths = list(json.loads((podcast.SHARED / "lengths.json").read_text())["lengths"])
    code = (
        "import { sharedText } from './lib/podcast/prompts.js';"
        "const [names, lengths] = JSON.parse(process.argv[1]); const texts = [];"
        "for (const l of lengths) for (const n of names) texts.push((await sharedText(n, l)).trim());"
        "console.log(JSON.stringify(texts));"
    )
    command = ["node", "--input-type=module", "-e", code, json.dumps([names, lengths])]
    done = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    assert done.returncode == 0, done.stderr
    assert json.loads(done.stdout) == [podcast.fill(n, x).strip() for x in lengths for n in names]


def test_the_commands_run_from_a_shell(saved):
    memory_folder, folder = saved
    script = ap.SKILL_DIR / "scripts/podcast.py"
    command = [sys.executable, script, "start", "--memory", memory_folder, folder]
    assert subprocess.run(command, capture_output=True, text=True).returncode == 0
    refused = subprocess.run([sys.executable, script, "pack", folder], capture_output=True, text=True)
    assert refused.returncode == 1 and "still to be written" in refused.stderr


def test_the_symbols_that_a_voice_cannot_read_are_the_app_s():
    lines = json.loads((ROOT / "tests/fixtures/podcast/spoken.json").read_text(encoding="utf-8"))

    def refused(text):
        return podcast.unreadable(podcast.MARK.sub("", text))

    assert [text for text, _ in lines["refused"] if not refused(text)] == []
    assert [text for text in lines["accepted"] if refused(text)] == []
