"""Where the memory folder is, joining two copies, and closing a run out."""

import json
import os
import shutil
import subprocess
import types
from pathlib import Path

import pytest
from test_aparture import ap, make_memory, make_run

memory = ap.memory
ROOT = Path(__file__).resolve().parents[2]
PLACE = """
import { getMemoryDir, savePlace } from './lib/memory/folder.js';
const [folder] = process.argv.slice(1);
if (folder) await savePlace(folder);
console.log(getMemoryDir());
"""


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    """A computer of its own, with no memory folder near the working folder."""
    folder = tmp_path / "home"
    (folder / "work").mkdir(parents=True)
    monkeypatch.setenv("HOME", str(folder))
    monkeypatch.setenv("USERPROFILE", str(folder))
    monkeypatch.delenv("APARTURE_MEMORY_DIR", raising=False)
    monkeypatch.chdir(folder / "work")
    monkeypatch.setattr(memory, "SKILL_DIR", folder / "skills/aparture")
    return folder


def place(*folder):
    return memory.main(["place", *map(str, folder)])


# --- The place ---


def test_a_place_is_named_once_and_found_from_any_folder(tmp_path, home, capsys, monkeypatch):
    assert place() == 1 and "No memory folder was found" in capsys.readouterr().out
    folder = make_memory(tmp_path, covered="2026-12-23", screened=["2612.00001"])
    assert place(folder) == 0
    monkeypatch.chdir(tmp_path)
    capsys.readouterr()
    assert place() == 0
    out = capsys.readouterr().out
    assert out.startswith(f"{folder}\n") and "1 runs, the newest 2026-12-23" in out


def test_a_folder_near_the_work_or_in_the_skill_is_found(tmp_path, home):
    folder = make_memory(tmp_path)
    shutil.copytree(folder, home / "aparture-memory")
    assert memory.find_place()[0] == (home / "aparture-memory").resolve()
    own = home / "skills/aparture/aparture-memory"
    shutil.copytree(folder, own)
    assert memory.find_place()[0] == own


def test_a_named_folder_that_is_missing_is_not_replaced_by_another(tmp_path, home, capsys):
    folder = make_memory(tmp_path)
    place(folder)
    shutil.copytree(folder, home / "aparture-memory")
    folder.rename(tmp_path / "moved")
    capsys.readouterr()
    assert place() == 1
    out = capsys.readouterr().out
    assert out.startswith(f"{folder}\n") and "make no new one" in out


def test_a_damaged_folder_nearby_is_named_and_not_replaced(tmp_path, home, capsys):
    shutil.copytree(make_memory(tmp_path), home / "aparture-memory")
    (home / "aparture-memory/config.json").write_text('{"format":1,')
    assert place() == 1
    out = capsys.readouterr().out
    assert "damaged" in out and "make no new folder" in out


def test_only_a_memory_folder_can_be_named(tmp_path, home):
    (tmp_path / "old").mkdir()
    (tmp_path / "old/config.json").write_text('{"categories": []}')
    assert place(tmp_path / "old") == 1 and place(tmp_path / "none") == 1
    assert memory.saved_place() is None


@pytest.mark.parametrize("content", [b"aparture-memory\n", b"~nobody-here/x\n", "/tmp/x".encode("utf-16")])
def test_a_place_file_that_cannot_be_used_is_named(home, capsys, content):
    memory.place_file().parent.mkdir()
    memory.place_file().write_bytes(content)
    assert place() == 1
    assert "cannot be used" in capsys.readouterr().err


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_app_and_the_skill_name_the_place_for_each_other(tmp_path, home, monkeypatch):
    def app(*folder, **env):
        command = ["node", "--input-type=module", "-e", PLACE, *map(str, folder)]
        done = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, env={**os.environ, **env})
        return done.stdout.strip() or done.stderr

    folder = make_memory(tmp_path)
    assert app() == str(ROOT / "aparture-memory"), "A memory in this clone's skill would come first."
    place(folder)
    assert app() == str(folder)
    other = home / "notes/aparture-memory"
    shutil.copytree(folder, other)
    assert app("~/notes/aparture-memory") == str(other)
    assert memory.find_place()[0] == other
    assert "no memory folder at" in app(tmp_path / "none").lower()
    # The folder of an uploaded skill, before the skill opened it.
    packed = home / "packed/aparture-memory"
    shutil.copytree(folder, packed)
    (packed / "config.json").rename(packed / "history.tar.gz")
    assert "no config.json" in app(packed)
    # A setting comes first on both sides.
    assert app(APARTURE_MEMORY_DIR=str(folder)) == str(folder)
    monkeypatch.setenv("APARTURE_MEMORY_DIR", str(folder))
    assert memory.find_place()[0] == folder


# --- Joining ---


def star(paper_id, run, minute=0):
    at = f"2026-12-26T10:{minute:02}:00Z"
    return {"at": at, "run": run, "source": "chat", "type": "star", "id": paper_id}


def two_copies(tmp_path):
    """The skill and the app, each with a run of the same day."""
    folders = []
    for program in ("skill", "app"):
        (tmp_path / program).mkdir()
        args, _ = make_run(tmp_path / program)
        ap.save(args)
        memory.add_event(args.memory, star("2612.00001", "2026-12-24", len(folders)))
        folders.append(args.memory)
    return folders


def test_join_adds_what_only_the_other_copy_holds(tmp_path):
    mine, theirs = two_copies(tmp_path)
    (theirs / "profile-history").mkdir()
    (theirs / "profile-history/2026-12-01.md").write_text("I liked planets.\n")
    (theirs / "profile.md").write_text("I like galaxies.\n")
    before = (mine / "runs/2026-12-24/papers.jsonl").read_bytes()
    lines = "\n".join(memory.join(mine, theirs))

    assert memory.finished_runs(mine) == ["2026-12-24", "2026-12-24-2"]
    assert (mine / "runs/2026-12-24/papers.jsonl").read_bytes() == before
    assert ap.load_json(mine / "runs/2026-12-24-2/run.json")["run"] == "2026-12-24-2"
    assert [e["run"] for e in memory.read_events(mine)] == ["2026-12-24", "2026-12-24-2"]
    notes = (mine / "notes/2612.00001.md").read_text()
    assert notes.count("Run 2026-12-24,") == notes.count("Run 2026-12-24-2,") == 1
    assert (mine / "profile-history/2026-12-01.md").exists()
    # The profile is the reader's to settle.
    assert (mine / "profile.md").read_text() == "I like stars.\n"
    assert "profile.md differs" in lines and "learned.md" not in lines
    assert memory.check(mine) == []


def test_joining_again_adds_nothing(tmp_path):
    mine, theirs = two_copies(tmp_path)
    memory.join(mine, theirs)
    files = {path: path.read_bytes() for path in mine.rglob("*") if path.is_file()}
    memory.join(mine, theirs)
    assert {path: path.read_bytes() for path in mine.rglob("*") if path.is_file()} == files


def test_a_copy_of_the_reactions_alone_can_be_joined(tmp_path):
    mine, _ = two_copies(tmp_path)
    copy = tmp_path / "feedback (conflicted copy).jsonl"
    lines = [star("2612.00001", "2026-12-24"), star("2612.00002", "2026-12-24", 5), {"type": "?"}]
    copy.write_text("".join(json.dumps(line) + "\n" for line in lines))
    added, left_out = memory.join(mine, copy)
    assert added == "1 reactions were added." and "unknown type '?'" in left_out
    assert len(memory.read_events(mine)) == 2


def test_join_names_a_run_and_notes_that_differ(tmp_path):
    args, briefing = make_run(tmp_path)
    ap.save(args)
    copy = tmp_path / "copy"
    shutil.copytree(args.memory, copy)
    ap.save_json(args.run / "briefing.json", {**briefing, "headline": "Later"})
    (args.run / "notes/2612.00001.md").write_text("---\nread: full\n---\nCorrected.")
    ap.save(types.SimpleNamespace(run=args.run, memory=copy, model="test"))
    lines = "\n".join(memory.join(args.memory, copy))
    assert "0 runs were added" in lines and "Run 2026-12-24 differs" in lines
    assert "2612.00001.md has other notes of run 2026-12-24" in lines
    assert ap.load_json(args.memory / "runs/2026-12-24/briefing.json")["headline"] != "Later"


@pytest.mark.parametrize(("model", "text", "differ"), [("Other 5.6", "", False), ("Other 5.6", " More.", True)])
def test_join_is_silent_when_notes_differ_in_the_name_of_the_model_alone(tmp_path, model, text, differ):
    args, _ = make_run(tmp_path)
    ap.save(args)
    copy = tmp_path / "copy"
    shutil.copytree(args.memory, copy)
    notes = copy / "notes/2612.00001.md"
    changed = notes.read_text().replace(", model test.", f", model {model}.", 1)
    assert model in changed
    notes.write_text(changed.rstrip() + text + "\n")
    before = (args.memory / "notes/2612.00001.md").read_bytes()
    lines = "\n".join(memory.join(args.memory, copy))
    assert ("has other notes" in lines) == differ
    assert (args.memory / "notes/2612.00001.md").read_bytes() == before


@pytest.mark.parametrize(
    ("one", "other", "same"),
    [
        ("A. Read: full. Its numbers.", "B 5.6 (v. New). Read: full. Its numbers.", True),
        ("A. Read: full. Its numbers.", "B. Read: part. Its numbers.", False),
        ("A. Written by a model.", "Llama 4. Instruct. Written by a model.", True),
        ("A. 8 of 30 pages were read. The rest failed.", "B. 30 of 30 pages were read. All is well.", False),
    ],
)
def test_only_the_name_of_the_model_is_left_out_of_the_comparison(one, other, same):
    first, second = (memory._without_model(f"T\n\narXiv:1. Run 2026-12-24, model {m}\n\nN") for m in (one, other))
    assert (first == second) == same


@pytest.mark.parametrize("keyless", [False, True])
@pytest.mark.parametrize("stop_at", ["briefing.json", "2612.00001.md", "run.json"])
def test_an_interrupted_join_can_be_repeated(tmp_path, monkeypatch, stop_at, keyless):
    mine, theirs = two_copies(tmp_path)
    if keyless:
        run = ap.load_json(theirs / "runs/2026-12-24/run.json")
        ap.save_json(theirs / "runs/2026-12-24/run.json", {**run, "key": None})
    write = memory.write_bytes

    def stop(path, content):
        if path.name == stop_at and "app" not in path.parts:
            raise KeyboardInterrupt
        write(path, content)

    with monkeypatch.context() as patch:
        patch.setattr(memory, "write_bytes", stop)
        with pytest.raises(KeyboardInterrupt):
            memory.join(mine, theirs)
    memory.join(mine, theirs)
    memory.join(mine, theirs)
    assert memory.finished_runs(mine) == ["2026-12-24", "2026-12-24-2"]
    notes = (mine / "notes/2612.00001.md").read_text()
    assert len(memory.readings_in(notes)) == 2
    assert memory.check(mine) == [] and not list(mine.rglob("unfinished"))


def test_join_goes_on_past_damaged_files_and_names_them(tmp_path):
    mine, theirs = two_copies(tmp_path)
    (theirs / "runs/2026-12-20").mkdir()
    (theirs / "runs/2026-12-20/run.json").write_text('{"run": ')
    (theirs / "runs/2026-12-21").mkdir()
    with (theirs / "feedback.jsonl").open("a") as file:
        file.write('{"at": "2026-')
    lines = "\n".join(memory.join(mine, theirs))
    assert "1 runs were added" in lines and "1 reactions were added" in lines
    assert "runs/2026-12-20 in" in lines and "runs/2026-12-21 in" in lines
    assert "feedback.jsonl, line 2: not a JSON object" in lines


def test_what_belongs_to_a_damaged_run_waits_for_it(tmp_path):
    mine, theirs = two_copies(tmp_path)
    run = theirs / "runs/2026-12-24/run.json"
    text = run.read_text()
    run.write_text("{")
    lines = "\n".join(memory.join(mine, theirs))
    # The same id is another run here, which the reader has not reacted to in this way.
    assert "0 readings" in lines and "0 reactions" in lines and "with its notes and reactions" in lines
    run.write_text(text)
    memory.join(mine, theirs)
    assert [e["run"] for e in memory.read_events(mine)] == ["2026-12-24", "2026-12-24-2"]


def test_join_refuses_to_add_to_a_folder_with_a_damaged_run(tmp_path, capsys):
    mine, theirs = two_copies(tmp_path)
    (mine / "runs/2026-12-24/run.json").write_text("{")
    assert memory.main(["join", str(mine), str(theirs)]) == 1
    assert "Repair it" in capsys.readouterr().err


@pytest.mark.parametrize("side", [0, 1])
def test_a_notes_file_that_was_cut_off_stops_nothing(tmp_path, side):
    folders = two_copies(tmp_path)
    path = folders[side] / "notes/2612.00001.md"
    damaged = path.read_bytes() + b"\xc3"
    path.write_bytes(damaged)
    lines = "\n".join(memory.join(*folders))
    assert "1 runs were added" in lines and "2612.00001.md is damaged" in lines
    assert path.read_bytes() == damaged


def test_a_reaction_with_half_an_emoji_stops_nothing(tmp_path):
    mine, theirs = two_copies(tmp_path)
    event = {"at": "2026-12-24T10:00:00Z", "run": None, "source": "page", "type": "comment", "text": "cut \ud83d"}
    (theirs / "feedback.jsonl").write_text(json.dumps(event) + "\n" + json.dumps({**event, "text": "b"}) + "\n")
    memory.join(mine, theirs)
    assert {"cut \ud83d", "b"} <= {e.get("text") for e in memory.read_events(mine)}


def test_join_names_the_other_files_and_ignores_strays_among_the_runs(tmp_path):
    mine, theirs = two_copies(tmp_path)
    (theirs / "my-page.html").write_text("x")
    (theirs / "runs/.DS_Store").write_text("x")
    lines = "\n".join(memory.join(mine, theirs))
    assert "my-page.html is only in" in lines and "DS_Store" not in lines


def test_notes_that_name_no_run_keep_the_other_readings(tmp_path):
    mine, theirs = two_copies(tmp_path)
    (theirs / "notes/2612.00001.md").write_text("# A title\n\nWritten by hand.\n")
    memory.join(mine, theirs)
    text = (mine / "notes/2612.00001.md").read_text()
    assert "Written by hand." in text and "Run 2026-12-24," in text


# --- Changes agreed in the chat ---


def ask_change(folder, tmp_path, declined=False, **edit):
    file = tmp_path / "change.json"
    ap.save_json(file, edit)
    ap.change(types.SimpleNamespace(memory=folder, file=file, declined=declined))
    return memory.read_events(folder)[-1]


def test_a_change_from_the_chat_is_made_and_recorded(tmp_path):
    folder = make_memory(tmp_path)
    event = ask_change(folder, tmp_path, file="profile.md", find="stars", replace="galaxies")
    assert (folder / "profile.md").read_text() == "I like galaxies.\n"
    assert [p.read_text() for p in (folder / "profile-history").iterdir()] == ["I like stars.\n"]
    assert (event["proposal"], event["decision"], event["text"]) == ("chat", "accept", "galaxies")
    assert memory.check(folder) == []
    # It is no answer to a briefing's own proposal.
    with pytest.raises(ap.ApartureError, match="not accepted"):
        ap.apply(types.SimpleNamespace(memory=folder))


def test_a_declined_change_is_recorded_and_not_made(tmp_path):
    folder = make_memory(tmp_path)
    rule = {"file": "learned.md", "section": "Selection", "replace": "- No surveys"}
    event = ask_change(folder, tmp_path, declined=True, **rule)
    assert event["decision"] == "decline" and "surveys" not in (folder / "learned.md").read_text()


def test_a_rule_can_be_removed_or_the_removal_declined(tmp_path):
    folder = make_memory(tmp_path)
    before = (folder / "learned.md").read_text()
    ask_change(folder, tmp_path, file="learned.md", section="Selection", replace="- No surveys")
    rule = {"file": "learned.md", "find": "- No surveys", "replace": ""}
    kept = ask_change(folder, tmp_path, declined=True, **rule)
    assert kept["text"] == "Remove: - No surveys" and "surveys" in (folder / "learned.md").read_text()
    ask_change(folder, tmp_path, **rule)
    assert (folder / "learned.md").read_text() == before
    with pytest.raises(ap.ApartureError, match="0 times"):
        ask_change(folder, tmp_path, **rule)


@pytest.mark.parametrize(
    "find, after",
    [
        ("No surveys.", "-  No maps.\n- Code\n\n\nEnd"),
        ("- No surveys. No maps.", "- Code\n\n\nEnd"),
        ("Code", "- No surveys. No maps.\n\n\nEnd"),
        ("\n\n\n", "- No surveys. No maps.\n- CodeEnd"),
        ("End", "- No surveys. No maps.\n- Code\n\n\n"),
        ("No maps.\n- Code", "- No surveys. \n\n\nEnd"),
    ],
)
def test_only_a_whole_line_takes_its_bullet_along(find, after):
    rules = "- No surveys. No maps.\n- Code\n\n\nEnd"
    assert ap.edited(rules, {"file": "learned.md", "find": find, "replace": ""}) == after


def test_the_same_change_is_not_made_twice(tmp_path):
    folder = make_memory(tmp_path)
    edit = {"file": "profile.md", "find": "stars", "replace": "stars and galaxies"}
    ask_change(folder, tmp_path, **edit)
    with pytest.raises(ap.ApartureError, match="already"):
        ask_change(folder, tmp_path, **edit)
    ask_change(folder, tmp_path, file="profile.md", find="stars and galaxies", replace="stars")
    assert (folder / "profile.md").read_text() == "I like stars.\n"


@pytest.mark.parametrize("edit", [{"file": "config.json", "replace": "x"}, {"file": "profile.md"}])
@pytest.mark.parametrize("declined", [True, False])
def test_a_change_needs_its_file_and_its_text(tmp_path, edit, declined):
    folder = make_memory(tmp_path)
    with pytest.raises(ap.ApartureError):
        ask_change(folder, tmp_path, declined=declined, **edit)
    assert memory.read_events(folder) == []


# --- The closeout ---


def test_the_closeout_names_what_waits_and_what_changed(tmp_path, capsys):
    edit = {"file": "profile.md", "find": "stars", "replace": "galaxies", "why": "w"}
    args, _ = make_run(tmp_path, edit=edit, question={"text": "More surveys?", "options": ["Yes"]})
    ap.name_run(args.run, args.memory, "2026-12-24")
    with pytest.raises(ap.ApartureError, match="does not hold run 2026-12-24"):
        ap.closeout(args)
    ap.save(args)
    capsys.readouterr()
    ap.closeout(args)
    out = capsys.readouterr().out
    assert "holds run 2026-12-24: 4 papers" in out and "Reactions to it: none" in out
    assert "not answered the proposed edit: galaxies" in out and "the question: More surveys?" in out
    assert "Problems in the folder: none" in out and "  runs/2026-12-24/briefing.json" in out

    accept = {"at": ap.now_utc(), "run": "2026-12-24", "source": "chat", "proposal": "p1"}
    memory.add_event(args.memory, {**accept, "type": "proposal-decision", "decision": "accept"})
    ap.closeout(args)
    assert "it is not made yet. Run `apply`" in capsys.readouterr().out
    ap.apply(args)
    capsys.readouterr()
    ap.closeout(args)
    out = capsys.readouterr().out
    assert "proposed edit" not in out


def test_the_closeout_finds_a_briefing_that_changed_after_it_was_saved(tmp_path):
    args, briefing = make_run(tmp_path)
    ap.save(args)
    ap.save_json(args.run / "briefing.json", {**briefing, "headline": "Another"})
    with pytest.raises(ap.ApartureError, match="changed after it was saved"):
        ap.closeout(args)


# --- A folder that lasts between sessions ---


def test_a_memory_can_name_the_folder_where_newer_runs_are(tmp_path, home, capsys):
    own = home / "skills/aparture/aparture-memory"
    shutil.copytree(make_memory(tmp_path, covered="2026-12-22"), own)
    kept = tmp_path / "project files/aparture-memory"
    settings = ap.load_json(own / "config.json")
    ap.save_json(own / "config.json", {**settings, "keptAt": str(kept)})
    # Without that folder, the skill's own copy is the one to use, and the reader hears of it.
    assert place() == 0
    out = capsys.readouterr().out
    assert out.startswith(f"{own}\n") and f"names {kept} as the place of newer runs" in out

    shutil.copytree(own, kept)
    assert place() == 0
    out = capsys.readouterr().out
    assert out.startswith(f"{kept}\n") and "holds nothing that this folder lacks" in out
    star = {"at": "2026-12-23T10:00:00Z", "run": None, "source": "chat", "type": "star", "id": "2612.00001"}
    memory.add_event(own, star)
    assert place() == 0
    assert "holds something that this folder lacks" in capsys.readouterr().out
    # A damaged folder is no reason to go on with the older copy.
    (kept / "config.json").write_text('{"format": 1, "categ')
    assert place() == 1
    assert "damaged" in capsys.readouterr().out


@pytest.mark.parametrize("named", ["", "aparture-memory", None, 3, "~nobody-here/x"])
def test_a_place_that_is_no_full_path_is_ignored(tmp_path, home, capsys, named):
    folder = make_memory(tmp_path)
    ap.save_json(folder / "config.json", {**ap.load_json(folder / "config.json"), "keptAt": named})
    assert memory.kept_at(folder) is None


# --- Searching ---


def test_find_ranks_papers_with_some_of_the_words(tmp_path, capsys):
    folder = make_memory(tmp_path)
    run = folder / "runs/2026-12-20"
    run.mkdir(parents=True)
    texts = {
        "2612.00001": "Bayes factor for kernels",
        "2612.00002": "Stellar streams in the halo",
        "2612.00003": "Stellar ages and a rare lithium line",
        "2612.00004": "Stellar winds",
    }
    lines = [
        {"id": i, "title": t, "authors": [], "categories": [], "abstract": None, "verdict": None, "grades": None,
         "summary": "", "reason": "", "read": False, "shown": True}
        for i, t in texts.items()
    ]  # fmt: skip
    (run / "papers.jsonl").write_text("".join(json.dumps(line) + "\n" for line in lines))
    ap.save_json(run / "run.json", {"run": "2026-12-20", "form": "skill", "screened": 4, "coveredThrough": "2026-12-20",
                                    "categories": [], "models": {}, "gaps": [], "source": None})  # fmt: skip

    def found(*words):
        assert memory.main(["find", str(folder), *words]) == 0
        return capsys.readouterr().out

    assert "2612.00001" in found("Bayes factor") and "No paper holds all" not in found("bayes", "factor")
    out = found("stellar lithium factorization")
    assert "No paper holds all of the words" in out and "Without: factorization" in out
    assert out.index("2612.00003") < out.index("2612.00002") and "2612.00001" not in out
    assert "0 found" in found("photonics")
