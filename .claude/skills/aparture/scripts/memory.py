#!/usr/bin/env python3
"""Check, search and write an Aparture memory folder (see FORMAT.md).

Commands:
    place  Open the memory folder and show where it is, or save its place.
    pack   Write the skill with the memory folder inside as one file.
    join   Add what another copy of the folder holds.
    check  Test a folder against the format.
    find   Search every paper ever screened.
    seen   List the papers that need no second screening.

Needs Python 3.10 or later and no other packages.
"""

import argparse
import collections
import datetime
import gzip
import hashlib
import io
import json
import math
import os
import pathlib
import re
import shutil
import sys
import tarfile
import tempfile
import time
import zipfile
import zlib
from collections.abc import Callable, Collection
from typing import Any

FORMAT = 1
SKILL_NAME = "aparture"
FOLDER_NAME = "aparture-memory"
SKILL_DIR = pathlib.Path(__file__).resolve().parent.parent
# Everything but the files that a reader opens, in one file for an upload.
HISTORY = "history.tar.gz"
LOOSE = ("README.md", "feedback.jsonl", "learned.md", "profile.md")
PACKED = "{} is still packed. Run `memory.py place`, and use the folder that it prints."
# A working copy, where the product lets nobody change the skill's own folder.
COPY_NAME = "aparture-memory-copy"
# The smallest limits known for an uploaded skill, both Claude's. The first is
# the text of its error message, and the second is in the guide to its API.
MAX_FILES = 200
MAX_MB = 30
VERDICTS = frozenset({"YES", "MAYBE", "NO", None})
SCALES = {
    "fit-strength": ("fit", "strength"),
    "single-2026": ("abstract", "full"),
    "single-2025": ("abstract", "full"),
}
# Fields that each type of reaction carries besides at, run and source.
EVENT_FIELDS = {
    "star": ("id",),
    "unstar": ("id",),
    "dismiss": ("id",),
    "undismiss": ("id",),
    "already-knew": ("id",),
    "verdict-change": ("id", "from", "to"),
    "comment": ("text",),
    "answer": ("question", "answer"),
    "proposal-decision": ("proposal", "decision"),
    "proposal-applied": ("proposal",),
    "proposal-stale": ("proposal",),
}
SHOWN_REACTIONS = (
    "star",
    "dismiss",
    "already-knew",
    "verdict-change",
    "comment",
)
UNDOES = {"unstar": "star", "undismiss": "dismiss"}
RUN_TYPES: dict[str, type | tuple[type, ...]] = {
    "run": str,
    "form": str,
    "screened": (int, type(None)),
    "coveredThrough": (str, type(None)),
    "categories": list,
    "models": dict,
    "gaps": list,
    "source": (str, type(None)),
}
PAPER_TYPES: dict[str, type | tuple[type, ...]] = {
    "id": str,
    "title": str,
    "authors": list,
    "categories": list,
    "abstract": (str, type(None)),
    "verdict": (str, type(None)),
    "grades": (dict, type(None)),
    "summary": str,
    "reason": str,
    "read": bool,
    "shown": bool,
}
PAPER_ID = re.compile(r"\d{4}\.\d{4,5}|[a-z-]+(\.[A-Z]{2})?/\d{7}")
RUN_ID = re.compile(r"(\d{4}-\d{2}-\d{2})(-\d+)?")
# How long an unfinished run may still belong to a program that is working.
UNFINISHED_S = 6 * 3600
# Between two readings of one paper. Each reading starts with a title.
BETWEEN_READINGS = "\n\n---\n\n# "

Record = dict[str, Any]


# --- Where the folder is ---------------------------------------------------


def place_file() -> pathlib.Path:
    """Return the file that names the memory folder of this computer.

    The app reads and writes it too (lib/memory/folder.js).
    """
    return pathlib.Path.home() / ".aparture" / "memory-folder"


def with_home(text: str | pathlib.Path) -> pathlib.Path:
    """Return a path with the home folder in place of a leading `~`."""
    try:
        return pathlib.Path(text).expanduser()
    except RuntimeError as error:  # `~name` of nobody on this computer.
        raise ValueError(str(error)) from error


def saved_place() -> pathlib.Path | None:
    """Return the folder that the reader named once, or None.

    Raises:
        ValueError: If the file holds no whole path, or is no UTF-8 text.
    """
    try:
        text = place_file().read_text(encoding="utf-8-sig").strip()
    except FileNotFoundError:
        return None
    if not text:
        return None
    folder = with_home(text)
    if not folder.is_absolute():
        raise ValueError("it holds no whole path")
    return folder


def is_memory(folder: pathlib.Path) -> bool:
    """Return whether a folder is a memory folder of this format."""
    return (read_object(folder / "config.json") or {}).get("format") == FORMAT


def holds_memory(folder: pathlib.Path) -> bool:
    """Return whether a folder holds any of a reader's memory.

    It counts when it is packed, or lacks a sound `config.json`, because a new
    folder in its place would overwrite the reader's history. So does a link to
    a folder that is not there now, such as one on a drive.
    """
    return (folder.is_symlink() and not folder.exists()) or any((folder / name).exists() for name in ("config.json", HISTORY, "runs", *LOOSE[1:]))


def kept_at(folder: pathlib.Path) -> pathlib.Path | None:
    """Return the folder that `keptAt` in a memory's config.json names, or None.

    A skill in a cloud session starts from the copy that the reader uploaded.
    With this setting, it finds the folder where later runs were saved.
    """
    named = (read_object(folder / "config.json") or {}).get("keptAt")
    if not isinstance(named, str) or not named.strip():
        return None
    try:
        place = with_home(named.strip())
    except ValueError:
        return None
    return place if place.is_absolute() and place.resolve() != folder.resolve() else None


def nearby() -> list[pathlib.Path]:
    """Return the memory folders in or above the working folder and the skill."""
    here = pathlib.Path.cwd()
    bases = [here, *here.parents, SKILL_DIR, *SKILL_DIR.parents]
    places = [*(base / FOLDER_NAME for base in bases), working_copy()]
    places = [place for place in places if holds_memory(place)]
    if is_memory(here):
        places.insert(0, here)
    return list(dict.fromkeys(place.resolve() for place in places))


def find_place() -> tuple[pathlib.Path | None, str]:
    """Find the reader's memory folder.

    Returns:
        The folder, or None when there is none, and what named it. A folder
        that the reader named is returned even when it is missing now, because
        another one would split their history in two.
    """
    setting = os.environ.get("APARTURE_MEMORY_DIR")
    if setting:
        return with_home(setting).absolute(), "APARTURE_MEMORY_DIR names it."
    own = SKILL_DIR / FOLDER_NAME
    if holds_memory(own):
        return own, "It is inside this skill."
    saved = saved_place()
    if saved:
        return saved, f"{place_file()} names it, for the skill and the app."
    found = nearby()
    if found:
        return found[0], "It was found from the working folder or the skill's folder."
    return None, "No memory folder was found."


# --- Reading ---------------------------------------------------------------


def read_object(path: pathlib.Path) -> Record | None:
    """Return the object in a JSON file, or None when it is missing or damaged."""
    try:
        value = json.loads(path.read_text("utf-8-sig"))
    except (OSError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def file_stem(paper_id: str) -> str:
    """Return the file name, without extension, that a paper's notes use."""
    if "\\" in paper_id or not PAPER_ID.fullmatch(paper_id):
        raise ValueError(f"invalid paper id: {paper_id!r}")
    return paper_id.replace("/", "_")


def is_date(value: Any) -> bool:
    """Return whether a value is a real date written as YYYY-MM-DD."""
    try:
        return datetime.date.fromisoformat(value).isoformat() == value
    except (TypeError, ValueError):
        return False


def parse_jsonl(path: pathlib.Path) -> tuple[list[Record], list[str]]:
    """Read one JSON object from each line of a file.

    Args:
        path: The file. A missing file counts as empty.

    Returns:
        The objects in file order, and one message for each line that is not
        a JSON object.
    """
    if not path.exists():
        return [], []
    records, problems = [], []
    # A line cut off inside a character must not hide the other lines.
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    for number, line in enumerate(text.split("\n"), start=1):
        if not line.strip():
            continue
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            record = None
        if isinstance(record, dict):
            records.append(record)
        else:
            problems.append(f"{path.name}, line {number}: not a JSON object")
    return records, problems


def run_folders(folder: pathlib.Path) -> list[pathlib.Path]:
    """Return the folders of the finished and unfinished runs."""
    return sorted(path for path in folder.glob("runs/*") if path.is_dir())


def finished_runs(folder: pathlib.Path) -> list[str]:
    """Return the ids of the finished runs, oldest first."""
    names = [path.parent.name for path in folder.glob("runs/*/run.json")]
    return sorted(
        (name for name in names if RUN_ID.fullmatch(name)),
        key=lambda name: (name[:10], int(name[11:] or 1)),
    )


def read_papers(folder: pathlib.Path, run_id: str) -> list[Record]:
    """Return the sound paper lines of one run, each with its run id."""
    lines, _ = parse_jsonl(folder / "runs" / run_id / "papers.jsonl")
    return [{**x, "run": run_id} for x in lines if not paper_problems(x)]


def read_events(folder: pathlib.Path) -> list[Record]:
    """Return the well-formed reactions in the order they were made."""
    events, _ = parse_jsonl(folder / "feedback.jsonl")
    sound = [event for event in events if event_problem(event) is None]
    # Without the Z, a time in whole seconds sorts before its fractions.
    return sorted(sound, key=lambda event: event["at"].rstrip("Z"))


# --- Writing ---------------------------------------------------------------


def write_text(path: pathlib.Path, text: str) -> None:
    """Write a UTF-8 file so that a reader never sees half of it."""
    write_bytes(path, text.encode("utf-8"))


def write_bytes(path: pathlib.Path, content: bytes) -> None:
    """Write a file so that a reader never sees half of it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    tmp_path = pathlib.Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(content)
        os.replace(tmp_path, path)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise


def free_name(folder: pathlib.Path, day: str) -> pathlib.Path:
    """Return the first of DAY.md, DAY-2.md, DAY-3.md that is free."""
    path, number = folder / f"{day}.md", 1
    while path.exists():
        number += 1
        path = folder / f"{day}-{number}.md"
    return path


def write_json(path: pathlib.Path, value: Any) -> None:
    """Write a value as indented JSON."""
    write_text(path, json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def run_conflict(place: pathlib.Path, key: str | None = None) -> str | None:
    """Return why a run folder may not be written now, or None.

    Args:
        place: The folder of the run, such as `runs/2026-12-26`.
        key: The key of the run that wants to write there. A saved run with
            the same key is an earlier version of it.
    """
    if not place.exists():
        return None
    if (place / "run.json").exists():
        saved = read_object(place / "run.json")
        if saved and key and saved.get("key") == key:
            return None
        return f"run {place.name} is already saved"
    unfinished = place / "unfinished"
    if unfinished.is_file():
        try:
            if key and unfinished.read_text("utf-8-sig") == key:
                return None
        except OSError:
            pass
    mtimes: list[float] = []
    for candidate in (place, *place.rglob("*")):
        try:
            mtimes.append(candidate.stat().st_mtime)
        except FileNotFoundError:
            continue
    newest = max(mtimes, default=0.0)
    if time.time() - newest < UNFINISHED_S:
        return f"another program may still be writing run {place.name}"
    return None


def free_run_id(folder: pathlib.Path, day: str, key: str) -> str:
    """Return the first of DAY, DAY-2, DAY-3 that a run can be saved under."""
    run_id, number = day, 1
    while run_conflict(folder / "runs" / run_id, key):
        number += 1
        run_id = f"{day}-{number}"
    return run_id


def save_run(
    folder: pathlib.Path,
    run: Record,
    papers: list[Record],
    notes: dict[str, str],
    briefing: Record | None = None,
) -> None:
    """Save a finished run.

    It replaces a saved run with the same id and `key`, and an unfinished one
    that nobody has written to for six hours.

    Args:
        folder: The memory folder.
        run: The contents of `run.json`.
        papers: The lines of `papers.jsonl`.
        notes: Notes by paper id, for the papers read in full.
        briefing: The contents of `briefing.json`, if there was a briefing.

    Raises:
        FileExistsError: If another run has the id, or may still be using it.
        ValueError: If the run or a paper does not follow the format.
    """
    problems = run_problems(run, run["run"])
    noted = {paper_id for paper_id, text in notes.items() if text.strip()}
    bad_note = [paper_id for paper_id in notes if "\\" in paper_id or not PAPER_ID.fullmatch(paper_id)]
    if bad_note:
        problems.append(f"invalid note paper id: {bad_note[0]!r}")
    problems = problems or list_problems(run, papers, noted)
    if problems:
        raise ValueError("; ".join(problems[:10]))
    place = folder / "runs" / run["run"]
    conflict = run_conflict(place, run.get("key"))
    if conflict:
        raise FileExistsError(conflict)
    if place.exists() and not (place / "run.json").exists():
        shutil.rmtree(place)
    lines = [json.dumps(p, ensure_ascii=False) + "\n" for p in papers]
    write_text(place / "papers.jsonl", "".join(lines))
    if briefing is not None:
        write_json(place / "briefing.json", briefing)
    for paper_id, text in notes.items():
        add_reading(folder, paper_id, text.strip(), run["run"])
    write_json(place / "run.json", run)


def readings_in(notes: str) -> list[str]:
    """Return the readings in a notes file, without the `# ` of their titles."""
    parts = notes.strip().removeprefix("# ").split(BETWEEN_READINGS)
    return [part for part in parts if part]


def _run_sort_key(run_id: str) -> tuple[str, int]:
    return (run_id[:10], int(run_id[11:] or 1)) if RUN_ID.fullmatch(run_id) else ("", 0)


def _reading_run_id(reading: str) -> str:
    header = "\n".join(reading.split("\n")[1:5])
    match = re.search(r"(?<![\d-])(\d{4}-\d\d-\d\d(?:-\d+)?)(?!-?\d)", header)
    return match.group(1) if match else ""


def add_reading(
    folder: pathlib.Path, paper_id: str, text: str, run_id: str
) -> None:
    """Put notes above older readings of a paper, keeping chronological order.

    An earlier version of the same run's reading is replaced.

    Args:
        folder: The memory folder.
        paper_id: The paper.
        text: The notes, which start with a title line.
        run_id: The run that wrote them.
    """
    path = folder / "notes" / f"{file_stem(paper_id)}.md"
    older = path.read_text(encoding="utf-8-sig") if path.exists() else ""
    kept = [r for r in readings_in(older) if not is_from(r, run_id)]
    target = _run_sort_key(run_id)
    index = next(
        (i for i, r in enumerate(kept) if _run_sort_key(_reading_run_id(r)) < target),
        len(kept),
    )
    kept.insert(index, text.strip().removeprefix("# "))
    write_text(path, "# " + BETWEEN_READINGS.join(kept) + "\n")


def is_from(reading: str, run_id: str) -> bool:
    """Return whether a run wrote a reading, by the lines below its title."""
    if not run_id:
        return False
    # The title can hold a date too.
    header = "\n".join(reading.split("\n")[1:5])
    return bool(re.search(rf"(?<![\d-]){run_id}(?!-?\d)", header))


def add_event(folder: pathlib.Path, event: Record) -> None:
    """Add one reaction to `feedback.jsonl`, unless the same line is there.

    Args:
        folder: The memory folder.
        event: The reaction.

    Raises:
        ValueError: If the reaction does not follow the format.
    """
    problem = event_problem(event)
    if problem:
        raise ValueError(problem)
    _append_events(folder, [event])


def _append_events(folder: pathlib.Path, events: list[Record]) -> int:
    """Append the reactions that `feedback.jsonl` lacks, and return their number."""
    path = folder / "feedback.jsonl"
    known = {json.dumps(event, sort_keys=True) for event in parse_jsonl(path)[0]}
    lines = []
    for event in events:
        name = json.dumps(event, sort_keys=True)
        if name not in known:
            known.add(name)
            line = json.dumps(event, ensure_ascii=False)
            try:
                line.encode()
            except UnicodeEncodeError:  # Half of an emoji.
                line = json.dumps(event)
            lines.append(line + "\n")
    if not lines:
        return 0
    before = path.read_bytes() if path.exists() else b""
    cut_off = bool(before) and not before.endswith(b"\n")
    with path.open("a", encoding="utf-8", newline="\n") as f:
        f.write("\n" if cut_off else "")
        f.writelines(lines)
    return len(lines)


# --- Packing ---------------------------------------------------------------


def is_packed(folder: pathlib.Path) -> bool:
    """Return whether the history of a memory folder is still in one file."""
    return (folder / HISTORY).is_file()


def read_history(folder: pathlib.Path) -> dict[str, bytes]:
    """Return the files in the packed history of a folder.

    Raises:
        FileNotFoundError: If there is no packed history.
        ValueError: If it is damaged.
    """
    packed = (folder / HISTORY).read_bytes()
    files = {}
    try:
        # All at once, because only the end of the file shows whether it is sound.
        with tarfile.open(fileobj=io.BytesIO(gzip.decompress(packed))) as archive:
            for member in archive:
                name = pathlib.PurePosixPath(member.name)
                outside = name.is_absolute() or ".." in name.parts
                if os.name == "nt":
                    outside = outside or bool({"\\", ":"} & {*member.name})
                content = archive.extractfile(member) if member.isfile() else None
                if content and not outside:
                    files[str(name)] = content.read()
    except (OSError, EOFError, zlib.error, tarfile.TarError) as err:
        raise ValueError(f"{folder / HISTORY} is damaged ({err}).") from err
    return files


def unpack(folder: pathlib.Path) -> list[str]:
    """Put the history of a packed memory folder back into its files.

    The packed file goes last, so that an interrupted unpacking can be
    repeated. A folder that already holds other versions of the files is
    joined with the history, and keeps its own. The packed file then moves next
    to the folder.

    Returns:
        What the reader has to know about files that differ, one line each.

    Raises:
        OSError: If the folder cannot be changed.
        ValueError: If the packed file is damaged.
    """
    lines: list[str] = []
    if not is_packed(folder):
        return lines
    try:
        files = read_history(folder)
    except FileNotFoundError:  # Another process has just finished.
        return lines
    differ = [n for n, content in files.items() if (folder / n).exists() and (folder / n).read_bytes() != content]
    if differ:
        write_files(folder, {name: files[name] for name in files if name == "config.json"})
        with tempfile.TemporaryDirectory() as place:
            write_files(pathlib.Path(place), files)
            lines = join(folder, pathlib.Path(place))
        kept, number = folder.parent / f"{SKILL_NAME}-{HISTORY}", 1
        while kept.exists():
            number += 1
            kept = folder.parent / f"{SKILL_NAME}-{number}-{HISTORY}"
        os.replace(folder / HISTORY, kept)
        lines = [
            f"The packed history differs from {len(differ)} files here, such as {differ[0]}. It was joined, "
            f"and is kept as {kept} until the reader has settled what differs.",
            *(line.replace(place, str(kept)) for line in lines),
        ]
    else:
        write_files(folder, files)
        (folder / HISTORY).unlink(missing_ok=True)
    return lines


def write_files(folder: pathlib.Path, files: dict[str, bytes]) -> None:
    """Write files into a memory folder, unless they are there already.

    `config.json` goes last, because it makes the folder count as a memory folder.
    """
    for name in sorted(files, key=lambda name: name == "config.json"):
        if not (folder / name).exists():
            write_bytes(folder / name, files[name])


def working_copy() -> pathlib.Path:
    """Return the place of the copy for a skill that cannot be changed here."""
    return pathlib.Path.cwd() / COPY_NAME


def can_change(folder: pathlib.Path) -> bool:
    """Return whether files can be made in a folder, by making one."""
    try:
        with tempfile.TemporaryFile(dir=folder):
            return True
    except OSError:
        return False


def opened(folder: pathlib.Path) -> tuple[pathlib.Path, list[str]]:
    """Return a memory folder that can be read and changed.

    Args:
        folder: The memory folder, packed or not.

    Returns:
        `folder`, or a working copy where `folder` cannot be changed, and the
        lines of `unpack`. A copy that an earlier conversation made in this
        working folder is used again.

    Raises:
        OSError: If the folder cannot be opened, or no copy can be made.
        ValueError: If the packed history is damaged.
    """
    if can_change(folder):
        return folder, unpack(folder)
    copy = working_copy()
    if not is_memory(copy):
        write_files(copy, lasting_files(folder))
    return copy, unpack(copy)


def lasting_files(folder: pathlib.Path) -> dict[str, bytes]:
    """Return the files of a folder by their path in it.

    Hidden files, temporary ones, and packed skills are left out.
    """
    return {
        path.relative_to(folder).as_posix(): path.read_bytes()
        for path in sorted(folder.rglob("*"))
        if path.is_file()
        and path.suffix not in (".tmp", ".skill")
        and not any(part.startswith((".", "__")) for part in path.relative_to(folder).parts)
    }


def history_of(files: dict[str, bytes]) -> bytes:
    """Return files as one compressed file. The same files always give the same bytes."""
    buffer = io.BytesIO()
    with (
        gzip.GzipFile(filename="", fileobj=buffer, mode="wb", mtime=0) as zipped,
        tarfile.open(fileobj=zipped, mode="w") as archive,
    ):
        for name, content in files.items():
            member = tarfile.TarInfo(name)
            member.size = len(content)
            archive.addfile(member, io.BytesIO(content))
    return buffer.getvalue()


def pack(folder: pathlib.Path, file: pathlib.Path) -> list[str]:
    """Write this skill with a memory folder inside as one file for an upload.

    Args:
        folder: The memory folder.
        file: The ZIP file to write, by custom with the ending `.skill`.

    Returns:
        What the file holds, read back from it, one line each.

    Raises:
        ValueError: If there are more files than products accept, or the file
            does not give the memory back.
    """
    # Run folders and the memory begin with the skill's name too.
    contents = {
        name: content
        for name, content in lasting_files(SKILL_DIR).items()
        if not name.startswith(SKILL_NAME)
    }
    history = {}
    for name, content in lasting_files(folder).items():
        if name in LOOSE:
            contents[f"{FOLDER_NAME}/{name}"] = content
        else:
            history[name] = content
    # `config.json` is in the history too, so that no program, old or new,
    # takes a packed folder for one without runs.
    contents[f"{FOLDER_NAME}/{HISTORY}"] = history_of(history)
    # Some products count the folders too.
    folders = {parent for name in contents for parent in pathlib.PurePosixPath(name).parents}
    count = len(contents) + len(folders)
    if count > MAX_FILES:
        raise ValueError(
            f"The skill holds {count} files and folders, and some products accept only {MAX_FILES}. "
            f"Move what does not belong to it out of {SKILL_DIR}."
        )
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, content in contents.items():
            entry = zipfile.ZipInfo(f"{SKILL_NAME}/{name}")
            entry.external_attr = 0o644 << 16
            archive.writestr(entry, content, zipfile.ZIP_DEFLATED)
    with tempfile.TemporaryDirectory() as place:
        trial = pathlib.Path(place) / "trial"
        trial.write_bytes(buffer.getvalue())
        if lasting_files(opened_copy(trial, pathlib.Path(place))) != lasting_files(folder):
            raise ValueError(f"{file} was not written, because it would not hold all of {folder}.")
    write_bytes(file, buffer.getvalue())
    size = sum(map(len, contents.values())) / 1e6
    lines = [
        f"{file} holds the skill and its memory: {describe(folder)}",
        f"{count} files and folders, {size:.1f} MB before the compression.",
    ]
    if size > MAX_MB:
        lines.append(f"Some products accept no more than {MAX_MB} MB.")
    return lines


def opened_copy(source: pathlib.Path, place: pathlib.Path) -> pathlib.Path:
    """Copy the memory folder of a packed skill, and return the open copy.

    Args:
        source: A file that `pack` wrote, or a packed memory folder.
        place: The folder to put the copy in.

    Raises:
        ValueError: If `source` is damaged or holds no memory folder.
    """
    if source.is_dir():
        write_files(place / FOLDER_NAME, lasting_files(source))
    else:
        try:
            with zipfile.ZipFile(source) as archive:
                archive.extractall(place)
        except (zipfile.BadZipFile, zlib.error, EOFError) as err:
            raise ValueError(f"{source} is damaged ({err}).") from err
    for folder in place.rglob(FOLDER_NAME):
        unpack(folder)
        if is_memory(folder):
            return folder
    raise ValueError(f"{source} holds no memory folder of format {FORMAT}.")


def adds_to(source: pathlib.Path, folder: pathlib.Path) -> bool:
    """Return whether another memory folder, packed or not, holds something that `folder` lacks.

    A change of the profile or the rules leaves a reaction. So when `folder` has
    every reaction of `source` and more, its profile and rules are the newer ones.
    """
    with tempfile.TemporaryDirectory() as place:
        other = opened_copy(source, pathlib.Path(place))
        runs, theirs = ({run_key(*run) for run in _run_records(f)[0].items()} for f in (folder, other))
        events, their_events = read_events(folder), read_events(other)
        if theirs - runs or any(event not in events for event in their_events):
            return True
        texts = ("profile.md", "learned.md", "config.json")
        return len(events) == len(their_events) and any(_comparable(folder / n) != _comparable(other / n) for n in texts)


def describe(folder: pathlib.Path) -> str:
    """Return how much an open memory folder holds, as one line."""
    runs, events = finished_runs(folder), read_events(folder)
    newest = f", the newest {runs[-1]}" if runs else ""
    return f"{len(runs)} runs{newest}. {len(events)} reactions."


# --- Joining ---------------------------------------------------------------


def run_key(name: str, run: Record) -> str:
    """Return what tells a run from the others in any copy of the folder."""
    if run.get("key"):
        return str(run["key"])
    # A run without a key is known by its day and everything that it says.
    facts = json.dumps({**run, "run": name[:10]}, sort_keys=True)
    return hashlib.sha256(facts.encode()).hexdigest()[:16]


def _run_records(folder: pathlib.Path) -> tuple[dict[str, Record], list[str]]:
    """Return `run.json` of every sound finished run by id, and the ids of the others."""
    found = {name: read_object(folder / "runs" / name / "run.json") for name in finished_runs(folder)}
    runs = {name: run for name, run in found.items() if run is not None}
    others = [path.name for path in run_folders(folder) if path.name not in runs]
    return runs, others


def join(folder: pathlib.Path, other: pathlib.Path) -> list[str]:
    """Add the runs, notes and reactions that only another copy holds.

    Nothing in `folder` is replaced, so joining again adds nothing, and an
    interrupted join can be repeated.

    Args:
        folder: The memory folder to keep.
        other: Another memory folder, a file that `pack` wrote, or a copy of
            `feedback.jsonl` alone.

    Returns:
        What was added, what was left out, and what the reader has to decide,
        one line each.

    Raises:
        ValueError: If a finished run of `folder` is damaged, because the same
            run would then be added a second time.
    """
    if is_packed(other) or other.suffix in (".skill", ".zip") or zipfile.is_zipfile(other):
        place = pathlib.Path(tempfile.mkdtemp(prefix="aparture-"))
        lines: list[str] = []
        try:
            lines = join(folder, opened_copy(other, place))
        finally:
            # The copy stays when the reader has to compare its profile.
            if not any(str(place) in line for line in lines):
                shutil.rmtree(place)
        return lines
    if other.is_file():
        return _join_events(folder, other, {}, set())
    mine, _ = _run_records(folder)
    for name in finished_runs(folder):
        if name not in mine:
            raise ValueError(
                f"{folder / 'runs' / name / 'run.json'} is damaged. Repair it, or move that run away first."
            )
    theirs, unsound = _run_records(other)
    readings, lines = _readings_by_run(other)
    known = {run_key(name, run): name for name, run in mine.items()}
    names: dict[str, str] = {}
    added: list[str] = []
    note_count = 0
    for name, run in theirs.items():
        key = run_key(name, run)
        if key in known:
            names[name] = known[key]
            if _run_content(folder, known[key]) != _run_content(other, name):
                lines.append(f"Run {known[key]} differs in the two folders, and the one in {folder} was kept.")
            continue
        new_name = known[key] = names[name] = _copy_run(folder, other / "runs" / name, key)
        note_count += _join_readings(folder, readings.pop(name, []), name, new_name, lines)
        place = folder / "runs" / new_name
        write_json(place / "run.json", {**run, "run": new_name})  # Last, as in `save_run`.
        (place / "unfinished").unlink(missing_ok=True)
        added.append(new_name)
    for name, found in readings.items():
        if name not in unsound:
            note_count += _join_readings(folder, found, name, names.get(name, name), lines)
    lines += [
        f"runs/{name} in {other} is damaged or did not finish, so it was left out with its notes and reactions."
        for name in unsound
    ]
    compared = ("profile.md", "learned.md", "config.json")
    for name in compared:
        if (other / name).is_file() and _comparable(other / name) != _comparable(folder / name):
            lines.append(
                f"{name} differs, and the one in {folder} was kept. Ask the reader "
                f"what to take over from {other / name}."
            )
    lines += [
        f"{path.name} is only in {other}. Copy it to {folder} if the reader still needs it."
        for path in sorted(other.iterdir())
        if path.is_file()
        and path.name not in (*compared, "feedback.jsonl")
        and not path.name.startswith(".")
        and _comparable(path) != _comparable(folder / path.name)
    ]
    return [
        f"{len(added)} runs were added{': ' if added else ''}{', '.join(added)}.",
        f"{note_count} readings of papers were added.",
        *_join_events(folder, other / "feedback.jsonl", names, set(unsound)),
        _join_history(folder, other),
        *lines,
    ]


def _comparable(path: pathlib.Path) -> str:
    """Return a file's text for a comparison, or "" without a file."""
    return path.read_text(encoding="utf-8-sig", errors="replace").strip() if path.is_file() else ""


def _run_content(folder: pathlib.Path, name: str) -> list[Any]:
    """Return what a run says about its papers, to compare two copies of it."""
    place = folder / "runs" / name
    return [parse_jsonl(place / "papers.jsonl"), _comparable(place / "briefing.json")]


def _copy_run(folder: pathlib.Path, source: pathlib.Path, key: str) -> str:
    """Copy a run's files except `run.json`, and return the id that it got.

    The file `unfinished` holds the key, so that a repeated join finds the
    place that an interrupted one has begun.
    """
    run_id = source.name
    if run_conflict(folder / "runs" / run_id, key):
        run_id = free_run_id(folder, source.name[:10], key)
    place = folder / "runs" / run_id
    if place.exists():
        shutil.rmtree(place)
    write_text(place / "unfinished", key)
    for path in sorted(source.iterdir()):
        if path.is_file() and path.name not in ("run.json", "unfinished"):
            write_bytes(place / path.name, path.read_bytes())
    return run_id


Reading = tuple[pathlib.Path, str]


def _readings_by_run(folder: pathlib.Path) -> tuple[dict[str, list[Reading]], list[str]]:
    """Return the file and text of every reading by run, and a line for each unusable file."""
    found: dict[str, list[Reading]] = {}
    lines = []
    for path in sorted(folder.glob("notes/*.md")):
        try:
            text = path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            lines.append(f"{path} is damaged, so it was left out.")
            continue
        if not PAPER_ID.fullmatch(_paper_id(path)):
            lines.append(f"{path} is not named for a paper, so it was left out.")
            continue
        for reading in reversed(readings_in(text)):
            found.setdefault(_reading_run_id(reading), []).append((path, reading.strip()))
    return found, lines


def _paper_id(notes: pathlib.Path) -> str:
    """Return the paper that a notes file is named for, as `file_stem` names it."""
    return notes.stem.replace("_", "/", 1)


def _without_model(reading: str) -> str:
    """Return a reading without the name of its model, for comparing two copies of it.

    The name ends where the sentences begin that the skill and the app write
    after it. A line in other words stays whole, so that no difference is hidden.
    """
    line = r"^(arXiv:.*?), model .+?\.(?= (?:Read: |Written by ))"
    return re.sub(line, r"\1.", reading, count=1, flags=re.MULTILINE).strip()


def _join_readings(
    folder: pathlib.Path, found: list[Reading], run_id: str, new_id: str, lines: list[str]
) -> int:
    """Add readings of one run that `folder` lacks, and return their number.

    Args:
        folder: The memory folder to keep.
        found: The file and the text of each reading.
        run_id: The run that the readings name.
        new_id: The id of that run in `folder`.
        lines: Gets a line for each reading that was left out.
    """
    count = 0
    for path, reading in found:
        if new_id != run_id:
            title, _, rest = reading.partition("\n")
            reading = f"{title}\n{rest.replace(run_id, new_id, 1)}"
        notes = folder / "notes" / path.name
        try:
            mine = readings_in(notes.read_text(encoding="utf-8-sig")) if notes.exists() else []
        except UnicodeDecodeError:
            lines.append(f"{notes} is damaged, so the notes in {path} were not added.")
            continue
        if reading in map(str.strip, mine):
            continue
        same_run = [r for r in mine if is_from(r, new_id)]
        if any(_without_model(r) == _without_model(reading) for r in same_run):
            continue
        if same_run:
            lines.append(f"{path} has other notes of run {new_id}, and yours were kept.")
            continue
        add_reading(folder, _paper_id(path), f"# {reading}", new_id)
        count += 1
    return count


def _join_events(
    folder: pathlib.Path, file: pathlib.Path, names: dict[str, str], unsound: set[str]
) -> list[str]:
    """Add the reactions of a file that `folder` lacks, and say what happened.

    Reactions to an unsound run wait for it, because its id can belong to
    another run in `folder`.
    """
    events, broken = parse_jsonl(file)
    sound = []
    for event in events:
        problem = event_problem(event)
        if problem:
            broken.append(f"{file.name}, {event.get('at')}: {problem}")
        elif event["run"] not in unsound:
            sound.append({**event, "run": names.get(event["run"], event["run"])})
    return [
        f"{_append_events(folder, sound)} reactions were added.",
        *(f"Left out: {problem}" for problem in broken),
    ]


def _join_history(folder: pathlib.Path, other: pathlib.Path) -> str:
    """Add the earlier profiles that only `other` holds, and say how many."""
    count = 0
    here = folder / "profile-history"
    known = {_comparable(path) for path in here.glob("*.md")}
    for path in sorted(other.glob("profile-history/*.md")):
        if _comparable(path) not in known:
            write_bytes(free_name(here, path.stem[:10]), path.read_bytes())
            known.add(_comparable(path))
            count += 1
    return f"{count} earlier profiles were added."


# --- Checking --------------------------------------------------------------


def type_problems(
    record: Record, types: dict[str, type | tuple[type, ...]]
) -> list[str]:
    """Return the fields that are missing or have the wrong type."""
    return [
        f"{name} is missing or has the wrong type"
        for name, kind in types.items()
        if name not in record or not isinstance(record[name], kind)
    ]


def run_problems(run: Record, name: str) -> list[str]:
    """Return what is wrong with a run, given the name of its folder."""
    problems = type_problems(run, RUN_TYPES)
    if problems:
        return problems
    match = RUN_ID.fullmatch(name)
    if not match or not is_date(match.group(1)):
        problems.append("the folder's name is not a run id")
    elif run["run"] != name:
        problems.append("run differs from the folder's name")
    if run["coveredThrough"] and not is_date(run["coveredThrough"]):
        problems.append("coveredThrough is not a date")
    return problems


def grade_problem(grades: Record) -> str | None:
    """Return what is wrong with a paper's grades, or None."""
    if grades.get("scale") not in SCALES:
        return "unknown grade scale"
    fields = SCALES[grades["scale"]]
    if set(grades) - {"scale", *fields}:
        return "grade field from another scale"
    values = [grades[name] for name in fields if grades.get(name) is not None]
    if not values:
        return "grades without a number"
    if grades["scale"] == "fit-strength" and len(values) < len(fields):
        return "fit and strength go together"
    for value in values:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return "grade is not a number"
        if not 0 <= value <= 10:
            return "grade outside 0 to 10"
    return None


def paper_problems(paper: Record) -> list[str]:
    """Return what is wrong with one paper line."""
    problems = type_problems(paper, PAPER_TYPES)
    if problems:
        return problems
    if not PAPER_ID.fullmatch(paper["id"]):
        problems.append("id is not an arXiv number without version")
    if not paper["title"].strip():
        problems.append("empty title")
    if paper["verdict"] not in VERDICTS:
        problems.append("unknown verdict")
    grade = None if paper["grades"] is None else grade_problem(paper["grades"])
    if grade:
        problems.append(grade)
    return problems


def event_problem(event: Record) -> str | None:
    """Return what is wrong with one reaction, or None."""
    fields = EVENT_FIELDS.get(str(event.get("type")))
    if fields is None:
        return f"unknown type {event.get('type')!r}"
    missing = [
        name
        for name in ("at", "source", "run", *fields)
        if event.get(name) in (None, "")
        and not (name in ("run", "from") and name in event)
    ]
    if missing:
        return f"missing {', '.join(missing)}"
    try:
        whole_seconds = re.sub(r"\.\d+Z$", "Z", event["at"])
        datetime.datetime.strptime(whole_seconds, "%Y-%m-%dT%H:%M:%SZ")
    except (TypeError, ValueError):
        return "at is not a time such as 2026-12-26T13:05:00Z"
    return None


def list_problems(
    run: Record, papers: list[Record], noted: set[str]
) -> list[str]:
    """Return what is wrong with the papers of a run.

    Args:
        run: The contents of `run.json`.
        papers: The lines of `papers.jsonl`.
        noted: Ids or file stems of the papers that have notes.
    """
    problems: list[str] = []
    for paper in papers:
        found = paper_problems(paper)
        if (
            not found
            and paper["read"]
            and not noted & {paper["id"], file_stem(paper["id"])}
        ):
            found.append("read, but has no notes")
        problems.extend(f"{paper.get('id')}: {problem}" for problem in found)
    counts = collections.Counter(paper.get("id") for paper in papers)
    problems.extend(
        f"{i}: listed {n} times" for i, n in counts.items() if n > 1
    )
    screened = run.get("screened")
    if screened is not None and screened < len(papers):
        problems.append("screened is less than the number of papers")
    elif screened is not None and screened > len(papers) and not run["gaps"]:
        problems.append("papers are missing, and gaps does not say so")
    return problems


def check_run(place: pathlib.Path, noted: set[str]) -> list[str]:
    """Return what is wrong with the folder of one run."""
    if not (place / "run.json").is_file():
        return ["did not finish"]
    try:
        run = json.loads((place / "run.json").read_text("utf-8-sig"))
        problems = run_problems(run, place.name)
    except (ValueError, TypeError) as err:
        return [f"run.json: {err}"]
    papers, broken = parse_jsonl(place / "papers.jsonl")
    if not problems:
        problems = list_problems(run, papers, noted)
    return problems + broken


def check(folder: pathlib.Path) -> list[str]:
    """Test a memory folder against the format.

    Args:
        folder: The memory folder.

    Returns:
        One line for each problem. An empty list means that the folder is
        sound.
    """
    problems = [
        f"{name} is missing"
        for name in ("config.json", "profile.md", "learned.md")
        if not (folder / name).is_file()
    ]
    try:
        config = json.loads((folder / "config.json").read_text("utf-8-sig"))
        if config.get("format") != FORMAT:
            problems.append(f"config.json: format is not {FORMAT}")
    except (OSError, ValueError, AttributeError) as err:
        problems.append(f"config.json: {err}")
    problems.extend(
        f"{path.relative_to(folder)}: two programs or computers wrote this "
        "file at once. `join` adds what a copy of feedback.jsonl holds"
        for path in sorted(folder.rglob("*conflicted copy*"))
    )
    noted = {path.stem for path in folder.glob("notes/*.md")}
    for place in run_folders(folder):
        found = check_run(place, noted)
        problems.extend(f"runs/{place.name}: {problem}" for problem in found)
    events, broken = parse_jsonl(folder / "feedback.jsonl")
    problems.extend(broken)
    for event in events:
        problem = event_problem(event)
        if problem:
            problems.append(f"feedback.jsonl, {event.get('at')}: {problem}")
    return problems


# --- Searching -------------------------------------------------------------


def standing_reactions(events: list[Record]) -> dict[str, list[Record]]:
    """Return the reactions to each paper that were not undone or repeated."""
    found: dict[str, list[Record]] = {}
    for event in events:
        if not event.get("id"):
            continue
        kept = found.setdefault(event["id"], [])
        kind = event["type"]
        if kind != "comment":
            replaced = UNDOES.get(kind, kind)
            kept[:] = [e for e in kept if e["type"] != replaced]
        if kind not in UNDOES:
            kept.append(event)
    return found


def show_reaction(event: Record) -> str:
    """Return a reaction as short text with its day."""
    kind = event["type"]
    if kind == "verdict-change":
        kind = f"changed {event['from'] or 'no verdict'} to {event['to']}"
    elif kind == "dismiss" and event.get("text"):
        kind = f'dismiss: "{event["text"]}"'
    elif kind == "comment":
        kind = f'"{event["text"]}"'
    return f"{kind} on {event['at'][:10]}"


def show_grades(grades: Record | None) -> str:
    """Return grades as short text that names their scale."""
    if not grades:
        return "no grade"
    fields = SCALES[grades["scale"]]
    parts = [f"{n} {grades[n]}" for n in fields if grades.get(n) is not None]
    return f"{', '.join(parts)} ({grades['scale']})"


def find(
    folder: pathlib.Path,
    words: list[str],
    *,
    since: str = "",
    until: str = "9999",
    reaction: str | None = None,
    reacted_since: str = "",
    in_notes: bool = False,
    without: Collection[str] = (),
) -> list[Record]:
    """Search the papers of all finished runs.

    Args:
        folder: The memory folder.
        words: Terms to look for, in any case, in the id, title, authors,
            abstract, summary or reason. Without a paper that holds all of
            them, those with some are returned.
        since: First run date to include, as YYYY-MM-DD.
        until: Last run date to include.
        reaction: Keep only papers with a standing reaction of this type, or
            with any reaction if "any".
        reacted_since: First day of a reaction to count, as YYYY-MM-DD.
        in_notes: Whether to search the notes on papers read in full too.
        without: Runs to leave out.

    Returns:
        One entry for each matching paper: its newest line, with `reactions`,
        the ids of its `runs`, and `missing`, the words that it lacks. The
        newest come first, and for a partial match the ones whose words are
        the rarest.
    """
    if reacted_since and reaction is None:
        reaction = "any"
    reactions = standing_reactions(read_events(folder))
    wanted = [word.casefold() for word in words]
    papers: dict[str, Record] = {}
    # The words of each paper in the one of its lines that holds the most.
    held: dict[str, set[str]] = {}
    for run_id in finished_runs(folder):
        if not since <= run_id[:10] <= until or run_id in without:
            continue
        for paper in read_papers(folder, run_id):
            text = searchable_text(folder, paper, in_notes=in_notes)
            here = {word for word in wanted if word in text}
            held[paper["id"]] = max(held.get(paper["id"], set()), here, key=len)
            runs = papers.pop(paper["id"], {}).get("runs", [])
            papers[paper["id"]] = {
                **paper,
                "reactions": reactions.get(paper["id"], []),
                "runs": [*runs, run_id],
            }
    found = [
        {**paper, "missing": [word for word in wanted if word not in held[paper["id"]]]}
        for paper in reversed(papers.values())
        if reaction is None
        or any(
            reaction in ("any", event["type"])
            and event["at"][:10] >= reacted_since
            for event in paper["reactions"]
        )
    ]
    complete = [paper for paper in found if not paper["missing"]]
    if complete or not wanted:
        return complete
    parts = [part for word in wanted for part in word.split()]
    if parts != wanted:  # A phrase that no paper holds.
        return find(
            folder, parts, since=since, until=until, reaction=reaction,
            reacted_since=reacted_since, in_notes=in_notes, without=without,
        )  # fmt: skip
    counts = collections.Counter(word for words_of in held.values() for word in words_of)
    rarity = {word: math.log((1 + len(held)) / counts[word]) for word in counts}
    partial = [paper for paper in found if held[paper["id"]]]
    return sorted(partial, key=lambda paper: -sum(rarity[word] for word in held[paper["id"]]))


def searchable_text(
    folder: pathlib.Path, paper: Record, *, in_notes: bool
) -> str:
    """Return the words of a paper that a search looks at."""
    fields = ("id", "title", "abstract", "summary", "reason")
    parts = [paper[name] or "" for name in fields] + paper["authors"]
    note = folder / "notes" / f"{file_stem(paper['id'])}.md"
    if in_notes and note.is_file():
        parts.append(note.read_text(encoding="utf-8-sig"))
    return " ".join(parts).casefold()


def seen(folder: pathlib.Path, days: int, today: datetime.date) -> list[str]:
    """Return the ids of papers screened in the last `days` days."""
    since = (today - datetime.timedelta(days=days)).isoformat()
    ids: set[str] = set()
    for run_id in finished_runs(folder):
        if run_id[:10] >= since:
            ids.update(paper["id"] for paper in read_papers(folder, run_id))
    return sorted(ids)


# --- Commands --------------------------------------------------------------


def date_argument(text: str) -> str:
    """Return a date from the command line, or explain what is wrong."""
    if not is_date(text):
        raise argparse.ArgumentTypeError("write the date as 2026-05-01")
    return text


def non_negative_int(text: str) -> int:
    """Return a non-negative integer from the command line."""
    try:
        value = int(text)
    except ValueError as err:
        raise argparse.ArgumentTypeError("enter a whole number") from err
    if value < 0:
        raise argparse.ArgumentTypeError("must not be negative")
    return value


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    """Return the command line arguments."""
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    commands = parser.add_subparsers(dest="command", required=True)
    place = commands.add_parser(
        "place",
        help="Open the memory folder and show where it is, or save its place.",
        description="Open the memory folder and show where it is. With a folder, "
        "save its place for the app and for a skill without a memory of its own.",
    )
    place.add_argument(
        "folder", nargs="?", type=pathlib.Path, help="the folder to use from now on"
    )
    packed = commands.add_parser(
        "pack",
        help="Write the skill with the memory folder inside as one file.",
        description="Write this skill with the memory folder inside as one file, "
        "for a product that has to be given the skill again to keep a change.",
    )
    packed.add_argument("folder", type=pathlib.Path, help="the memory folder")
    packed.add_argument(
        "file",
        nargs="?",
        type=pathlib.Path,
        default=pathlib.Path(f"{SKILL_NAME}.skill"),
        help=f"the file to write (default: {SKILL_NAME}.skill)",
    )
    joined = commands.add_parser(
        "join",
        help="Add what another copy of the folder holds.",
        description="Add the runs, notes, and reactions that only another copy "
        "holds. Nothing in the first folder is replaced.",
    )
    joined.add_argument("folder", type=pathlib.Path, help="the memory folder to keep")
    joined.add_argument(
        "other",
        type=pathlib.Path,
        help="another memory folder, a file from `pack`, or a copy of feedback.jsonl",
    )
    descriptions = {
        "check": "Check a memory folder for format and consistency errors.",
        "find": "Search screened papers by words, dates, and reader reactions.",
        "seen": "List paper IDs screened within the last --days days.",
    }
    for name in ("check", "find", "seen"):
        command = commands.add_parser(
            name, help=descriptions[name], description=descriptions[name]
        )
        command.add_argument(
            "folder", type=pathlib.Path, help="path to the memory folder"
        )
        if name == "find":
            command.add_argument(
                "words", nargs="*", help="put them before the options"
            )
            command.add_argument(
                "--since", type=date_argument, help="first day of the run"
            )
            command.add_argument(
                "--until", type=date_argument, help="last day of the run"
            )
            command.add_argument(
                "--reaction",
                choices=["any", *SHOWN_REACTIONS],
                help="filter to papers with this reaction type",
            )
            command.add_argument(
                "--reacted-since",
                type=date_argument,
                help="first day of the reaction, whenever the paper was found",
            )
            command.add_argument(
                "--notes",
                action="store_true",
                help="also search full-read notes files",
            )
            command.add_argument(
                "--limit",
                type=non_negative_int,
                default=20,
                help="maximum number of matches to print (default: 20)",
            )
        elif name == "seen":
            command.add_argument(
                "--days",
                type=non_negative_int,
                default=90,
                help="lookback window in days (default: 90)",
            )
    return parser.parse_args(argv)


def print_matches(matches: list[Record], limit: int) -> None:
    """Print the first papers of a search and how many there are."""
    if matches and matches[0]["missing"]:
        print("No paper holds all of the words. These hold some of them, the rarest first.")
    for paper in matches[:limit]:
        print(f"{paper['run']}  {paper['id']}  {paper['title']}")
        facts = [paper["verdict"] or "no verdict", show_grades(paper["grades"])]
        if paper["read"]:
            facts.append("read in full")
        facts.append("in the briefing" if paper["shown"] else "left out")
        print(f"    {', '.join(facts)}")
        if paper["reactions"]:
            shown = "; ".join(show_reaction(e) for e in paper["reactions"])
            print(f"    You: {shown}")
        if paper["missing"]:
            print(f"    Without: {', '.join(paper['missing'])}")
        print(f"    {paper['reason']}")
    print(f"{len(matches)} found, {min(len(matches), limit)} listed.")


def show_place(folder: pathlib.Path | None) -> int:
    """Open the memory folder and print where it is, after saving a new place if one is given."""
    if folder is not None:
        try:
            folder = with_home(folder).absolute()
        except ValueError:
            pass  # No memory folder is at such a place either.
        if not is_memory(folder):
            print(
                f"{folder} is not a memory folder of format {FORMAT}, so its place was not saved.",
                file=sys.stderr,
            )
            return 1
        try:
            write_text(place_file(), f"{folder}\n")
        except OSError as err:
            print(
                f"{place_file()} cannot be written here ({err.strerror}). Keep the "
                "place where the next session reads it, as rules/places.md says.",
                file=sys.stderr,
            )
            return 1
    try:
        found, source = find_place()
    except (OSError, ValueError) as err:
        print(
            f"{place_file()} cannot be used ({err}). Ask the reader where the "
            "memory folder is, and save the place again.",
            file=sys.stderr,
        )
        return 1
    if found is None:
        print(source)
        return 1
    if not (is_memory(found) or is_packed(found)):
        print(f"{found}\n{source}")
        if found.exists() and holds_memory(found):
            print(
                "Its config.json is missing, damaged or of another format. Show the reader "
                "what `check` says, and make no new folder before they answer."
            )
        else:
            print(
                "There is no memory folder at that place now. Ask the reader whether it has "
                "moved or its drive is missing, and make no new one before they answer."
            )
        return 1
    others = nearby()
    try:
        memory, lines = opened(found)
        behind = memory != found and adds_to(found, memory)
    except (OSError, ValueError) as err:
        print(
            f"The memory folder {found} cannot be opened: {err}\nIf the skill cannot be "
            "changed here, run this from a folder that can, with the full path of the script.",
            file=sys.stderr,
        )
        return 1
    # A folder that the reader or the app named by itself is the one to use.
    kept = kept_at(memory) if found == SKILL_DIR / FOLDER_NAME else None
    if kept and not is_memory(kept) and holds_memory(kept):
        print(
            f"{kept}\n`keptAt` in the config.json of {found} names it.\nIts config.json is missing, damaged or of "
            "another format. Show the reader what `check` says, and use no other folder before they answer."
        )
        return 1
    if kept and is_memory(kept):
        try:
            lags = adds_to(memory, kept)
        except (OSError, ValueError):
            lags = True
        print(f"{kept}\n`keptAt` in the config.json of {found} names it.\n{describe(kept)}")
        print(
            f"The copy at {found} holds something that this folder lacks. rules/places.md says how to join them."
            if lags
            else f"The copy at {found} holds nothing that this folder lacks."
        )
        return 0
    print(f"{memory}\n{source}")
    if kept:
        print(f"Its config.json names {kept} as the place of newer runs, and that folder is not here.")
    known = {memory.resolve()}
    if memory != found:
        print(f"It is a working copy, because {found} cannot be changed here. rules/places.md says how to keep it.")
        others = [place for place in others if place != found.resolve()]
        if behind:
            others.append(found.resolve())
    if folder is not None and found.resolve() != folder.resolve():
        print(f"The place {folder} was saved for the app, but the folder above comes first in this skill.")
    print("\n".join([describe(memory), *lines]))
    for place in others:
        if place not in known:
            print(f"Another memory folder is at {place}. `join` adds its contents to this one.")
    app = app_place()
    if app and app.resolve() not in {*known, *others}:
        print(f"The app uses another memory folder, {app}. rules/places.md says how to make them one.")
    return 0


def app_place() -> pathlib.Path | None:
    """Return the folder that was named for the app, if a memory folder is there."""
    try:
        saved = saved_place()
    except (OSError, ValueError):
        return None
    return saved if saved and is_memory(saved) else None


def main(argv: list[str] | None = None) -> int:
    """Run a command and return its exit status."""
    args = parse_args(argv)
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8")
    if isinstance(sys.stderr, io.TextIOWrapper):
        sys.stderr.reconfigure(encoding="utf-8")
    if args.command == "place":
        return show_place(args.folder)
    if not args.folder.is_dir():
        print(f"{args.folder} is not a folder", file=sys.stderr)
        return 2
    if is_packed(args.folder):
        print(PACKED.format(args.folder), file=sys.stderr)
        return 2
    if args.command in ("pack", "join"):
        folders = [args.folder]
        if args.command == "join" and not args.other.is_file():
            folders.append(args.other)
        for path in folders:
            if is_memory(path) or is_packed(path):
                continue
            if not path.exists():
                print(f"{path} does not exist.", file=sys.stderr)
                return 2
            reason = f"no config.json in it names format {FORMAT}"
            print(f"{path} is not a memory folder, because {reason}.", file=sys.stderr)
            if path is not args.folder and (path / "feedback.jsonl").is_file():
                print(f"To add its reactions alone, join the file {path / 'feedback.jsonl'}.", file=sys.stderr)
            return 2
        try:
            lines = pack(args.folder, args.file) if args.command == "pack" else join(args.folder, args.other)
        except (OSError, ValueError) as err:
            print(err, file=sys.stderr)
            return 1
        print("\n".join(lines))
        return 0
    problems = check(args.folder)
    if args.command == "check":
        print("\n".join(problems) or "The folder is sound.")
        return 1 if problems else 0
    if problems:
        note = f"{len(problems)} problems in the folder. Run check to see them."
        print(note, file=sys.stderr)
    if args.command == "seen":
        today = datetime.datetime.now(tz=datetime.timezone.utc).date()
        print("\n".join(seen(args.folder, args.days, today)))
        return 0
    matches = find(
        args.folder,
        args.words,
        since=args.since or "",
        until=args.until or "9999",
        reaction=args.reaction,
        reacted_since=args.reacted_since or "",
        in_notes=args.notes,
    )
    print_matches(matches, args.limit)
    return 0


def run_script(command: Callable[[], int | None]) -> None:
    """Run a script's `main`, and end quietly when the output is closed early, as `head -1` does.

    This is the form that Python's `signal` module documents under "Note on
    SIGPIPE". The requests to arXiv turn a broken connection into a message of
    their own, so this error is always about the output.
    """
    try:
        try:
            status: int | str | None = command()
        except SystemExit as stop:
            # A script that catches OSError ends with the error's text.
            if isinstance(stop.__context__, BrokenPipeError):
                raise stop.__context__ from None
            status = stop.code
        if sys.stdout:  # None when the script starts with a closed output.
            sys.stdout.flush()
    except BrokenPipeError:
        # Python writes the rest at its exit, so that has to go somewhere.
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())
        status = 1
    sys.exit(status)


if __name__ == "__main__":
    run_script(main)
