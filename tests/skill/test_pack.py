"""The memory inside the skill: opening it, and writing the skill for an upload."""

import errno
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest
from test_aparture import ap, make_memory, make_run
from test_place import home, place, star  # noqa: F401 - `home` is a fixture

memory = ap.memory
ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / ".claude/skills/aparture"


@pytest.fixture
def skill(tmp_path, home, monkeypatch):  # noqa: F811
    """An installed skill without a memory."""
    (tmp_path / "temporary").mkdir()
    monkeypatch.setattr(memory.tempfile, "tempdir", str(tmp_path / "temporary"))
    shutil.copytree(SKILL, memory.SKILL_DIR, ignore=shutil.ignore_patterns("aparture-memory", "__pycache__"))
    return memory.SKILL_DIR


@pytest.fixture
def folder(tmp_path):
    """A memory folder with one run, a reaction and an earlier profile."""
    args, _ = make_run(tmp_path)
    ap.save(args)
    memory.add_event(args.memory, star("2612.00001", "2026-12-24"))
    memory.write_text(args.memory / "profile-history/2026-12-01.md", "I liked planets.\n")
    memory.write_text(args.memory / "my-page.html", "<p>é</p>")
    return args.memory


def files(folder):
    return {str(p.relative_to(folder)): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


def install(package, place):
    """Unpack a packed skill as a product does, and return its folder."""
    with zipfile.ZipFile(package) as archive:
        archive.extractall(place)
    return place / "aparture"


def run_script(skill, *args, cwd):
    """Run the memory script of an installed skill as an agent does."""
    env = {k: v for k, v in os.environ.items() if k != "APARTURE_MEMORY_DIR"}
    command = [sys.executable, str(skill / "scripts/memory.py"), *map(str, args)]
    return subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True)


def test_the_memory_in_the_skill_comes_before_the_other_places(tmp_path, home, skill, folder, capsys):  # noqa: F811
    shutil.copytree(folder, home / "aparture-memory")
    app = tmp_path / "app"
    shutil.copytree(folder, app)
    memory.write_text(memory.place_file(), f"{app}\n")
    assert memory.find_place()[0] == app
    own = skill / "aparture-memory"
    shutil.copytree(folder, own)
    assert place() == 0
    out = capsys.readouterr().out
    assert out.startswith(f"{own}\n") and "1 runs, the newest 2026-12-24. 1 reactions." in out
    assert f"Another memory folder is at {home / 'aparture-memory'}" in out
    assert f"The app uses another memory folder, {app}" in out


def test_a_packed_skill_brings_the_whole_memory_back(tmp_path, home, skill, folder):  # noqa: F811
    before = files(folder)
    package = tmp_path / "aparture.skill"
    lines = memory.pack(folder, package)
    assert "1 runs, the newest 2026-12-24. 1 reactions." in lines[0]
    assert files(folder) == before
    installed = install(package, tmp_path / "new")
    done = run_script(installed, "place", cwd=home / "work")
    assert done.returncode == 0 and done.stdout.startswith(f"{installed / 'aparture-memory'}\n")
    assert files(installed / "aparture-memory") == before
    # The rest of the skill is the same too, and packing it again changes nothing.
    shutil.rmtree(installed / "scripts/__pycache__", ignore_errors=True)
    workflow = {k: v for k, v in files(installed).items() if not k.startswith("aparture-memory")}
    assert workflow == files(skill)
    again = tmp_path / "again.skill"
    assert run_script(installed, "pack", installed / "aparture-memory", again, cwd=home / "work").returncode == 0
    with zipfile.ZipFile(package) as one, zipfile.ZipFile(again) as two:
        assert {n: one.read(n) for n in one.namelist()} == {n: two.read(n) for n in two.namelist()}


def test_a_run_and_its_successors_stay_through_a_cycle_of_uploads(tmp_path, home, skill, folder, monkeypatch):  # noqa: F811
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    own = install(package, tmp_path / "chat") / "aparture-memory"
    memory.unpack(own)
    run = ap.load_json(own / "runs/2026-12-24/run.json")
    papers = memory.parse_jsonl(own / "runs/2026-12-24/papers.jsonl")[0]
    memory.save_run(own, {**run, "run": "2026-12-25", "key": "k"}, [{**p, "read": False} for p in papers], {})
    memory.pack(own, package)
    later = install(package, tmp_path / "later") / "aparture-memory"
    memory.unpack(later)
    assert memory.finished_runs(later) == ["2026-12-24", "2026-12-25"] and memory.check(later) == []


def test_an_uploaded_skill_stays_within_the_limits(tmp_path, skill, folder):
    for number in range(300):
        memory.write_text(folder / f"notes/2601.{number:05}.md", "# T\n")
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    with zipfile.ZipFile(package) as archive:
        names = archive.namelist()
    assert len(names) < 60 and {name.split("/")[0] for name in names} == {"aparture"}
    assert [name for name in names if name.endswith("SKILL.md")] == ["aparture/SKILL.md"]
    assert not any(name.endswith((".zip", ".skill")) for name in names)


def test_run_folders_and_earlier_packages_in_the_skill_are_left_out(tmp_path, skill, folder):
    memory.write_text(skill / "aparture-2026-12-24/papers.json", "[]")
    memory.write_text(skill / "aparture.skill", "x")
    memory.write_text(skill / "aparture-memory/config.json", '{"format": 1, "old": true}')
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    with zipfile.ZipFile(package) as archive:
        assert not any("2026-12-24" in n or n.endswith(".skill") for n in archive.namelist())
    own = install(package, tmp_path / "new") / "aparture-memory"
    memory.unpack(own)
    assert "old" not in json.loads((own / "config.json").read_text())


def test_too_many_files_are_refused_and_nothing_is_written(tmp_path, skill, folder, capsys):
    package = tmp_path / "count.skill"
    count = int(memory.pack(folder, package)[1].split()[0])
    # A folder counts as a file does.
    for number in range((200 - count) // 2 + 1):
        memory.write_text(skill / f"extra/{number}/x.md", "x")
    package = tmp_path / "aparture.skill"
    assert memory.main(["pack", str(folder), str(package)]) == 1
    assert "accept only 200" in capsys.readouterr().err and not package.exists()


def test_a_skill_that_cannot_be_changed_gets_a_working_copy(tmp_path, home, skill, folder, monkeypatch, capsys):  # noqa: F811
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    with zipfile.ZipFile(package) as archive:
        archive.extractall(skill.parent)
    own, before = skill / "aparture-memory", files(skill / "aparture-memory")
    # Root can write anywhere, so the test says what the system would.
    monkeypatch.setattr(memory, "can_change", lambda path: path != own)
    assert place() == 0
    copy = home / "work/aparture-memory-copy"
    out = capsys.readouterr().out
    assert out.startswith(f"{copy}\n") and "cannot be changed here" in out and "Another" not in out
    assert files(copy) == files(folder) and files(own) == before
    # The next conversation goes on with the copy, and names what the skill has.
    memory.add_event(copy, star("2612.00002", "2026-12-24", 5))
    assert place() == 0
    out = capsys.readouterr().out
    assert "2 reactions" in out and "Another" not in out
    # What another conversation saved in the skill since then is named.
    for name, text in (("feedback.jsonl", ""), ("profile.md", "I like galaxies.\n")):
        shutil.rmtree(copy)
        assert place() == 0
        capsys.readouterr()
        (copy / name).write_text(text)
        assert place() == 0
        assert f"Another memory folder is at {own}" in capsys.readouterr().out
    assert "0 runs were added." in memory.join(copy, own)


def test_an_interrupted_unpacking_can_be_repeated(tmp_path, skill, folder, monkeypatch):
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    own = install(package, tmp_path / "new") / "aparture-memory"
    write = memory.write_bytes

    def stop(path, content):
        if path.name == "run.json":
            raise KeyboardInterrupt
        write(path, content)

    with monkeypatch.context() as patch:
        patch.setattr(memory, "write_bytes", stop)
        with pytest.raises(KeyboardInterrupt):
            memory.unpack(own)
    assert memory.is_packed(own)
    memory.unpack(own)
    assert files(own) == files(folder)


def test_the_settings_are_written_last(tmp_path, monkeypatch):
    """They make a folder count, so a copy that was cut off must lack them."""
    written = []
    monkeypatch.setattr(memory, "write_bytes", lambda path, _: written.append(path.name))
    memory.write_files(tmp_path, dict.fromkeys(["a.html", "config.json", "runs/x/run.json"], b""))
    assert written[-1] == "config.json"


def test_the_same_memory_gives_the_same_file():
    content = memory.history_of({"config.json": b"{}"})
    assert content[4:8] == bytes(4), "The header of a gzip file can hold the time."


def test_a_packed_folder_is_not_used_as_an_empty_one(tmp_path, skill, folder, capsys):
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    own = install(package, tmp_path / "new") / "aparture-memory"
    for command in (["check"], ["find"], ["seen"], ["pack"], ["join"]):
        extra = [str(folder)] if command == ["join"] else []
        assert memory.main([*command, str(own), *extra]) == 2
        assert "still packed" in capsys.readouterr().err
    with pytest.raises(ap.ApartureError, match="still packed"):
        ap.read_memory(own)


def test_join_names_the_folder_that_is_no_memory_and_the_file_to_join(tmp_path, folder, capsys):
    part = tmp_path / "part"
    part.mkdir()
    assert memory.main(["join", str(folder), str(part)]) == 2
    message = capsys.readouterr().err
    assert str(part) in message and "feedback.jsonl" not in message
    (part / "feedback.jsonl").write_text("")
    assert memory.main(["join", str(folder), str(part)]) == 2
    assert str(part / "feedback.jsonl") in capsys.readouterr().err
    assert memory.main(["join", str(folder), str(part / "feedback.jsonl")]) == 0
    capsys.readouterr()

    for command in (["join", str(part), str(folder)], ["pack", str(part)]):
        assert memory.main(command) == 2
        message = capsys.readouterr().err
        assert str(part) in message and "To add" not in message, "The first folder is the one to keep."
    assert memory.main(["join", str(folder), str(tmp_path / "missing.skill")]) == 2
    assert "missing.skill does not exist" in capsys.readouterr().err


@pytest.mark.parametrize("damage", ["cut off", "one bit"])
def test_a_damaged_history_stops_the_opening_and_stays(tmp_path, home, skill, folder, capsys, damage):  # noqa: F811
    memory.pack(folder, tmp_path / "aparture.skill")
    own = install(tmp_path / "aparture.skill", home / "skills") / "aparture-memory"
    content = bytearray((own / "history.tar.gz").read_bytes())
    if damage == "one bit":
        content[len(content) // 2] ^= 1
    else:
        del content[len(content) // 2 :]
    (own / "history.tar.gz").write_bytes(content)
    before = files(own)
    assert place() == 1
    assert "is damaged" in capsys.readouterr().err and files(own) == before
    assert not (home / "work/aparture-memory-copy").exists()


def test_a_history_over_an_older_folder_is_joined(tmp_path, skill, folder):
    """The reader unpacks a file from the chat over the folder on the computer."""
    package = tmp_path / "aparture.skill"
    older = tmp_path / "older"
    shutil.copytree(folder, older)
    run = ap.load_json(folder / "runs/2026-12-24/run.json")
    papers = memory.parse_jsonl(folder / "runs/2026-12-24/papers.jsonl")[0]
    note = "# Title\n\nRun 2026-12-25, read in full.\n\nSecond reading."
    notes = {paper["id"]: note for paper in papers if paper["read"]}
    memory.save_run(folder, {**run, "run": "2026-12-25", "key": "k"}, papers, notes)
    memory.pack(folder, package)
    (older / "config.json").write_text('{"format": 1, "categories": ["stat.ME"]}')
    with zipfile.ZipFile(package) as archive:
        (older / "history.tar.gz").write_bytes(archive.read("aparture/aparture-memory/history.tar.gz"))
    lines = memory.unpack(older)
    assert "differs from" in lines[0] and not memory.is_packed(older)
    kept = tmp_path / "aparture-history.tar.gz"
    assert str(kept) in lines[0] and "config.json" in memory.tarfile.open(kept).getnames()
    text = (older / "notes/2612.00001.md").read_text()
    assert ap.read_memory(older)["categories"] == ["stat.ME"]
    assert "Second reading." in text and "Run 2026-12-24," in text
    assert memory.finished_runs(older) == ["2026-12-24", "2026-12-25"] and memory.check(older) == []


def test_only_a_missing_permission_leads_to_a_working_copy(tmp_path, home, skill, folder, monkeypatch):  # noqa: F811
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    own = install(package, home / "skills") / "aparture-memory"

    def fail(_):
        raise PermissionError(errno.EACCES, "in use")

    monkeypatch.setattr(memory, "unpack", fail)
    with pytest.raises(PermissionError):
        memory.opened(own)
    assert not (home / "work/aparture-memory-copy").exists()


@pytest.mark.skipif(not hasattr(os, "geteuid") or os.geteuid() == 0, reason="root can write anywhere")
def test_a_folder_without_permission_cannot_be_changed(tmp_path):
    tmp_path.chmod(0o500)
    assert not memory.can_change(tmp_path)


def test_conversations_that_open_the_skill_at_once_agree(tmp_path, home, skill, folder):  # noqa: F811
    for number in range(400):
        memory.write_text(folder / f"notes/2601.{number:05}.md", "# T\n")
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    installed = install(package, tmp_path / "new")
    command = [sys.executable, str(installed / "scripts/memory.py"), "place"]
    running = [subprocess.Popen(command, cwd=home / "work", stdout=subprocess.PIPE, text=True) for _ in range(4)]
    printed = {process.communicate()[0].splitlines()[0] for process in running}
    assert printed == {str(installed / "aparture-memory")}
    assert files(installed / "aparture-memory") == files(folder)


def test_a_working_copy_is_named_after_the_folder_was_allowed(tmp_path, home, skill, folder, capsys):  # noqa: F811
    shutil.copytree(folder, skill / "aparture-memory")
    copy = home / "work/aparture-memory-copy"
    shutil.copytree(folder, copy)
    assert place() == 0
    out = capsys.readouterr().out
    assert out.startswith(str(skill / "aparture-memory")) and f"Another memory folder is at {copy}" in out


def test_a_memory_without_its_settings_is_not_taken_for_none(home, skill, folder, capsys):  # noqa: F811
    own = skill / "aparture-memory"
    shutil.copytree(folder, own)
    (own / "config.json").unlink()
    assert place() == 1
    out = capsys.readouterr().out
    assert out.startswith(str(own)) and "missing, damaged" in out and "make no new folder" in out


def test_files_outside_the_folder_are_not_unpacked(tmp_path):
    folder = tmp_path / "a/aparture-memory"
    folder.mkdir(parents=True)
    names = ["../out", "/out", "runs/../../out", "notes/in.md"]
    (folder / "history.tar.gz").write_bytes(memory.history_of(dict.fromkeys(names, b"x")))
    memory.unpack(folder)
    assert list(files(tmp_path)) == ["a/aparture-memory/notes/in.md"]


@pytest.mark.skipif(os.name == "nt", reason="Windows has no such names")
def test_the_reader_can_name_a_file_as_they_like(tmp_path, skill, folder):
    memory.write_text(folder / "talks/ideas: SBI \\ NS.md", "x")
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    own = install(package, tmp_path / "new") / "aparture-memory"
    memory.unpack(own)
    assert files(own) == files(folder)


def test_a_link_to_a_drive_that_is_away_is_not_taken_for_none(tmp_path, home, skill, capsys):  # noqa: F811
    own = skill / "aparture-memory"
    own.symlink_to(tmp_path / "drive", target_is_directory=True)
    assert place() == 1
    out = capsys.readouterr().out
    assert out.startswith(str(own)) and "its drive is missing" in out


def test_a_package_that_would_lose_something_is_not_written(tmp_path, skill, folder, monkeypatch, capsys):
    history_of = memory.history_of
    monkeypatch.setattr(memory, "history_of", lambda f: history_of({k: v for k, v in f.items() if "notes" not in k}))
    package = tmp_path / "aparture.skill"
    assert memory.main(["pack", str(folder), str(package)]) == 1
    assert "would not hold all" in capsys.readouterr().err and not package.exists()


@pytest.mark.parametrize("damage", ["cut off", "one bit"])
def test_a_damaged_package_is_refused_and_changes_nothing(tmp_path, skill, folder, capsys, damage):
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    content = bytearray(package.read_bytes())
    if damage == "one bit":
        content[1000] ^= 1
    else:
        del content[len(content) // 2 :]
    package.write_bytes(content)
    before = files(folder)
    assert memory.main(["join", str(folder), str(package)]) == 1
    assert "is damaged" in capsys.readouterr().err and files(folder) == before
    assert list((tmp_path / "temporary").iterdir()) == []


def test_a_packed_skill_can_be_joined(tmp_path, skill, folder):
    package = tmp_path / "aparture.skill"
    memory.pack(folder, package)
    (tmp_path / "app").mkdir()
    other = make_memory(tmp_path / "app")
    (other / "profile.md").write_text("I like galaxies.\n")
    lines = memory.join(other, package)
    assert memory.finished_runs(other) == ["2026-12-24"] and memory.check(other) == []
    assert len(memory.read_events(other)) == 1
    # The reader can still compare the two profiles.
    named = next(line for line in lines if line.startswith("profile.md differs"))
    assert Path(named.split("take over from ")[1].rstrip(".")).read_text() == "I like stars.\n"


def test_a_package_without_a_memory_is_refused(tmp_path, folder, capsys):
    package = tmp_path / "other.skill"
    with zipfile.ZipFile(package, "w") as archive:
        archive.writestr("aparture/SKILL.md", "x")
    assert memory.main(["join", str(folder), str(package)]) == 1
    assert "holds no memory folder" in capsys.readouterr().err


def test_new_files_copied_over_the_old_ones_leave_the_memory(tmp_path, skill, folder):
    own = skill / "aparture-memory"
    shutil.copytree(folder, own)
    memory.write_text(skill / "SKILL.md", "old")
    fresh = tmp_path / "fresh"
    shutil.copytree(SKILL, fresh, ignore=shutil.ignore_patterns("aparture-memory", "__pycache__"))
    shutil.copytree(fresh, skill, dirs_exist_ok=True)
    assert files(own) == files(folder) and "name: aparture" in (skill / "SKILL.md").read_text()


def test_the_template_becomes_a_memory_folder(tmp_path):
    folder = tmp_path / "aparture-memory"
    shutil.copytree(SKILL / "memory-template", folder)
    assert memory.is_memory(folder) and memory.check(folder) == ["profile.md is missing"]
    (folder / "profile.md").write_text("I study stars.\n")
    assert memory.check(folder) == [] and ap.read_memory(folder)["covered"] is None


@pytest.mark.skipif(not shutil.which("git") or not (ROOT / ".git").exists(), reason="needs a clone")
def test_git_ignores_every_place_of_a_private_memory():
    private = [
        ".claude/skills/aparture/aparture-memory/profile.md",
        ".claude/skills/aparture/aparture.skill",
        ".claude/skills/aparture/aparture-2026-12-24/briefing.json",
        ".agents/skills-copy/aparture/aparture-memory/profile.md",
        "aparture-memory/profile.md",
        "aparture-memory-copy/profile.md",
        "aparture.skill",
        ".aparture.skill.abc.tmp",
    ]
    done = subprocess.run(["git", "check-ignore", *private], cwd=ROOT, capture_output=True, text=True)
    assert done.stdout.splitlines() == private
    listed = subprocess.run(["git", "ls-files", str(SKILL)], cwd=ROOT, capture_output=True, text=True)
    assert "aparture-memory/" not in listed.stdout
