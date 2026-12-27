#!/usr/bin/env python3
"""Check, search and write an Aparture memory folder (see FORMAT.md).

Commands:
    check  Test a folder against the format.
    find   Search every paper ever screened.
    seen   List the papers that need no second screening.

Needs Python 3.10 or later and no other packages.
"""

import argparse
import collections
import datetime
import io
import json
import os
import pathlib
import re
import shutil
import sys
import tempfile
import time
from typing import Any

FORMAT = 1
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
    """Write a file so that a reader never sees half of it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    tmp_path = pathlib.Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
        os.replace(tmp_path, path)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise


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
        try:
            saved = json.loads((place / "run.json").read_text("utf-8-sig"))
        except (OSError, ValueError):
            saved = None
        if isinstance(saved, dict) and key and saved.get("key") == key:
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
    readings = older.strip().removeprefix("# ").split(BETWEEN_READINGS)
    kept = [r for r in readings if r and not is_from(r, run_id)]
    target = _run_sort_key(run_id)
    index = next(
        (i for i, r in enumerate(kept) if _run_sort_key(_reading_run_id(r)) < target),
        len(kept),
    )
    kept.insert(index, text.strip().removeprefix("# "))
    write_text(path, "# " + BETWEEN_READINGS.join(kept) + "\n")


def is_from(reading: str, run_id: str) -> bool:
    """Return whether a run wrote a reading, by the lines below its title."""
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
    path = folder / "feedback.jsonl"
    if event in parse_jsonl(path)[0]:
        return
    before = path.read_bytes() if path.exists() else b""
    cut_off = bool(before) and not before.endswith(b"\n")
    with path.open("a", encoding="utf-8", newline="\n") as f:
        f.write("\n" if cut_off else "")
        f.write(json.dumps(event, ensure_ascii=False) + "\n")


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
        "file at once. Join the copies"
        for path in sorted(folder.rglob("*conflicted copy*"))
    )
    noted = {path.stem for path in folder.glob("notes/*.md")}
    for place in sorted(folder.glob("runs/*/")):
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
) -> list[Record]:
    """Search the papers of all finished runs.

    Args:
        folder: The memory folder.
        words: Terms that must all occur, in any case, in the id, title,
            authors, abstract, summary or reason.
        since: First run date to include, as YYYY-MM-DD.
        until: Last run date to include.
        reaction: Keep only papers with a standing reaction of this type, or
            with any reaction if "any".
        reacted_since: First day of a reaction to count, as YYYY-MM-DD.
        in_notes: Whether to search the notes on papers read in full too.

    Returns:
        One entry for each matching paper, newest first: its newest line, with
        `reactions` and the ids of its `runs`.
    """
    if reacted_since and reaction is None:
        reaction = "any"
    reactions = standing_reactions(read_events(folder))
    wanted = [word.casefold() for word in words]
    papers: dict[str, Record] = {}
    matched = set()
    for run_id in finished_runs(folder):
        if not since <= run_id[:10] <= until:
            continue
        for paper in read_papers(folder, run_id):
            text = searchable_text(folder, paper, in_notes=in_notes)
            if all(word in text for word in wanted):
                matched.add(paper["id"])
            runs = papers.pop(paper["id"], {}).get("runs", [])
            papers[paper["id"]] = {
                **paper,
                "reactions": reactions.get(paper["id"], []),
                "runs": [*runs, run_id],
            }
    return [
        paper
        for paper in reversed(papers.values())
        if paper["id"] in matched
        and (
            reaction is None
            or any(
                reaction in ("any", event["type"])
                and event["at"][:10] >= reacted_since
                for event in paper["reactions"]
            )
        )
    ]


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
        print(f"    {paper['reason']}")
    print(f"{len(matches)} found, {min(len(matches), limit)} listed.")


def main(argv: list[str] | None = None) -> int:
    """Run a command and return its exit status."""
    args = parse_args(argv)
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8")
    if isinstance(sys.stderr, io.TextIOWrapper):
        sys.stderr.reconfigure(encoding="utf-8")
    if not args.folder.is_dir():
        print(f"{args.folder} is not a folder", file=sys.stderr)
        return 2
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


if __name__ == "__main__":
    sys.exit(main())
