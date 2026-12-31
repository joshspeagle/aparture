#!/usr/bin/env python3
"""Turn a saved briefing into the files of a podcast.

Commands:
    start  Collect a briefing and its papers in a new folder.
    rules  Print the instructions for one step, for the chosen length.
    pack   Put the files for Gemini Notebook in a ZIP file.
    check  Check a script that was written here.

A podcast folder holds briefing.md, papers/, focus-prompt.txt and
INSTRUCTIONS.md from the start, and then the discussion-guide.md and the
script.txt that are written into it.

Needs Python 3.10 or later and no other packages.
"""

import argparse
import io
import json
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

import memory
from aparture import ApartureError, load_json, read_memory

SHARED = Path(__file__).resolve().parent.parent / "podcast"
STEPS = ("plan", "plan-check", "script", "edit")
SETTINGS = "podcast.json"  # The folder's own settings, which stay out of the ZIP.
READ = {"full": "in full", "part": "in part", "abstract": "abstract only"}
# A figure of the page, with the paragraph above it when that explains the figure.
FIGURE = re.compile(
    r"(?:^The (?:figure|chart|plot|drawing|slider)\b[^\n]*\n\s*)?^[ \t]*\[\[[\w.-]+\]\][ \t]*$", re.MULTILINE
)
ARXIV_NEW_ID = r"(?:(?:1[5-9]|[23]\d)(?:0[1-9]|1[0-2])\.\d{5}|(?:0[7-9]|1[0-4])(?:0[1-9]|1[0-2])\.\d{4})"
ARXIV_OLD_ID = r"[a-z-]+(?:\.[A-Z]{2})?/\d{7}"
ARXIV_ID = rf"(?:{ARXIV_NEW_ID}|{ARXIV_OLD_ID})"
UNIT_AFTER = r"(?!\s*(?:[kMGT]?Hz|pc|kpc|Mpc|yr|Myr|Gyr|K|m|cm|km|nm|eV|[kMGT]eV|Jy|mag|deg|arcsec)(?![A-Za-z]))"
PAPER_LINK = re.compile(rf"\[([^\]]+)\]\({ARXIV_ID}\)")
MARK = re.compile(r"\[\[([^\]]+)\]\]")
UNIT = r"(?:[kcm]m|[kMG]pc|[MG]yr|arcsec|[kMGT]eV|erg|[mµ]?Jy)"
ANY_UNIT = rf"(?:{UNIT}|m|nm|pc|AU|s|min|h|day|yr|sr|deg|beam|[kM]?Hz|k?g|K|J|ph|dex|eV)"
COUNTED = r"%|percent|times|minute|hour|day|week|month|year|paper|star|galax|object|layer"
# What a voice reads wrongly or not at all. The app's list is UNSPEAKABLE in
# lib/podcast/script.js, and both are tested on tests/fixtures/podcast/spoken.json.
UNREADABLE = [
    re.compile(pattern)
    for pattern in (
        r"(?i:https?:|www\.|\b[a-z][\w-]*\.(?:org|com|net|edu|gov|io)\b)",
        rf"\b(?:{ARXIV_NEW_ID}(?:v\d+\b|\b{UNIT_AFTER})|{ARXIV_OLD_ID}(?:v\d+)?\b)",
        r"\d[eE][-+]?\d{1,2}\b",
        rf"(?<!\()\b10[-–]\d{{1,2}}\b(?!\s*(?:{COUNTED}))",
        rf"\b{UNIT}-[1-4]\b|\d ?{ANY_UNIT}-[1-4]\b|\b{ANY_UNIT}\s{ANY_UNIT}-[1-4]\b|\b[kc]m[23]\b",
        r"(?i:\((?:(?:laugh|chuckl|sigh)[^)]*|pause|beat|music)\)|^\s*(?:(?:speaker|host)\s+)?[AB]:)",
        r"(?<!\d)\+|\+(?!\d)|(?<=\d)Å(?![^\W\d_])|(?<=\d\s)Å(?![^\W\d_])",
    )
]
PUNCTUATION = ".,;:!?'\"()%&/+-–—’‘“”…ʻʼ"
LENGTH_TOLERANCE = 0.25


def unreadable(text):
    """The first thing in a turn that a voice reads wrongly or not at all, or None."""
    for pattern in UNREADABLE:
        if hit := pattern.search(text):
            return hit[0]
    return next((sign for sign in text if not can_be_said(sign)), None)


def can_be_said(sign):
    """Whether a character is a Latin letter, an accent, a digit, a space or punctuation."""
    if sign.isascii() and sign.isalnum() or sign.isspace() or sign in PUNCTUATION:
        return True
    kind = unicodedata.category(sign)
    return kind[0] == "M" or kind in ("Lu", "Ll", "Lo") and unicodedata.name(sign, "").startswith("LATIN ")


def fill(name, length, notes=""):
    """Fills in one of the texts in podcast/ for a length preset."""
    settings = load_json(SHARED / "lengths.json")
    preset = settings["lengths"][length]
    low, high = preset["minMinutes"], preset["maxMinutes"]
    values = {
        **preset,
        "range": f"{low}–{high} minutes",
        "minWords": f"{low * settings['wordsPerMinute']:,}",
        "maxWords": f"{high * settings['wordsPerMinute']:,}",
        "maxChapterWords": settings["maxChapterWords"],
        "notes": notes,
    }
    text = (SHARED / name).read_text(encoding="utf-8")
    return re.sub(r"\{\{(\w+)\}\}", lambda slot: str(values[slot[1]]), text).strip() + "\n"


def podcast_rules(folder):
    """The reader's own rules for podcasts, from learned.md, as a section of a prompt."""
    path = folder / "learned.md"
    text = path.read_text(encoding="utf-8-sig") if path.exists() else ""
    section = re.search(r"^## Podcast[ \t]*$(.*?)(?=^## |\Z)", text, re.MULTILINE | re.DOTALL)
    rules = section[1].strip() if section else ""
    return f"## The listener's notes\n\n{rules}" if rules else ""


def plain(text):
    """A text of the page without its figures and its links between papers."""
    text = PAPER_LINK.sub(r"\1", FIGURE.sub("", text or ""))
    text = re.sub(r"\[!note\]\s*", "", re.sub(r"\[!opinion\]\s*", "The briefing's opinion: ", text))
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def briefing_text(briefing, papers, run_id):
    """The briefing as Markdown."""
    parts = [f"# Briefing of {run_id[:10]}", f"## {briefing['headline']}", plain(briefing["lede"])]
    for theme in briefing["themes"]:
        parts += [f"## Theme: {theme['title']}", plain(theme["intro"])]
        for entry in theme["papers"]:
            parts += [f"### {entry['short']}", f"{cited(papers[entry['id']])}\n\n{plain(entry['pitch'])}"]
            parts += [plain(entry["text"]), plain(entry.get("more"))]
            if entry.get("for_reader"):
                parts.append(f"For the listener: {plain(entry['for_reader'])}")
            if entry.get("because"):
                parts.append(f"Why it is here: {plain(entry['because'])}")
    if briefing.get("also"):
        lines = [f"- {cited(papers[e['id']])}: {plain(e['line'])}" for e in briefing["also"]]
        parts += ["## Also worth knowing, from the abstracts alone", "\n".join(lines)]
    return "\n\n".join(part for part in parts if part) + "\n"


def cited(paper):
    """First author, title and arXiv number of a paper."""
    authors = paper.get("authors") or []
    first = f"{authors[0]}{' and others' if len(authors) > 1 else ''}, " if authors else ""
    return f"{first}“{paper['title']}” (arXiv:{paper['id']})"


def notes_of(folder, paper, run_id):
    """The notes that one run wrote on a paper, and how much of it was read."""
    path = folder / "notes" / f"{memory.file_stem(paper['id'])}.md"
    text = path.read_text(encoding="utf-8-sig") if path.exists() else ""
    for reading in map(str.strip, memory.readings_in(text)):
        if memory.is_from(reading, run_id):
            lines = reading.split("\n")
            # The notes start below the line that names the run.
            top = next(i for i in range(1, 5) if memory.is_from(f"\n{lines[i]}", run_id)) + 1
            read = re.search(r"\bRead: (\w+)\.", "\n".join(lines[1:5]))
            return "\n".join(lines[top:]).strip(), read[1] if read else "full" if paper["read"] else "part"
    return "", "abstract"


def paper_file(folder, paper, run_id):
    """What the hosts can draw on for one paper, as Markdown."""
    notes, read = notes_of(folder, paper, run_id)
    lines = [f"# {paper['title']}", f"**arXiv:** {paper['id']}"]
    if paper.get("authors"):
        lines[-1] += f"\n**Authors:** {', '.join(paper['authors'])}"
    lines[-1] += f"\n**Read:** {READ.get(read, read)}"
    if paper.get("abstract"):
        lines += ["## Abstract", paper["abstract"]]
    if notes:
        lines += ["## Notes on the full text", plain(notes)]
    return "\n\n".join(lines) + "\n"


def slug(title):
    """A title as part of a file name."""
    words = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return words[:60].rstrip("-") or "untitled"


def choose_briefing(folder, day):
    """Return the id and briefing for an exact run id, newest matching date, or newest saved run."""
    runs = [run_id for run_id in memory.finished_runs(folder) if day in (None, run_id, run_id[:10])]
    runs.sort(key=lambda run_id: run_id == day)  # The one that was named comes last.
    for run_id in reversed(runs):
        path = folder / "runs" / run_id / "briefing.json"
        if not path.exists():
            continue
        briefing = load_json(path)
        if isinstance(briefing, dict) and briefing.get("format") == "briefing-2":
            if same_day := [other for other in runs if other[:10] == run_id[:10] and other != run_id]:
                print(f"That date has more runs, for --briefing: {', '.join(same_day)}.")
            return run_id, briefing
        print(f"The briefing of {run_id} was made by another program, so it was passed over.")
    raise ApartureError(f"{folder} holds no briefing of this skill{f' for {day}' if day else ''}.")


def start(args):
    """Collects a saved briefing and its papers in a new folder."""
    folder, out = args.memory, args.folder
    read_memory(folder)
    if out.exists() and any(out.iterdir()):
        raise ApartureError(f"{out} already holds files. Name a new folder.")
    run_id, briefing = choose_briefing(folder, args.briefing)
    papers = {paper["id"]: paper for paper in memory.read_papers(folder, run_id)}
    shown = [entry["id"] for theme in briefing["themes"] for entry in theme["papers"]]
    also = [entry["id"] for entry in briefing.get("also") or []]
    if not shown:
        raise ApartureError(f"The briefing of {run_id} explains no paper, so there is nothing to talk about.")
    if lost := [paper_id for paper_id in shown + also if paper_id not in papers]:
        raise ApartureError(f"runs/{run_id}/papers.jsonl has no sound line for {', '.join(lost)}.")

    files = {
        "briefing.md": briefing_text(briefing, papers, run_id),
        "focus-prompt.txt": fill("focus-prompt.txt", args.length, podcast_rules(folder)),
        "INSTRUCTIONS.md": fill("instructions.md", args.length),
        SETTINGS: json.dumps({"run": run_id, "length": args.length, "papers": shown, "also": also}, indent=2) + "\n",
    }
    for place, paper_id in enumerate(shown, 1):
        paper = papers[paper_id]
        name = f"papers/{place:02}-{memory.file_stem(paper_id)}-{slug(paper['title'])}.md"
        files[name] = paper_file(folder, paper, run_id)
    (out / "papers").mkdir(parents=True, exist_ok=True)
    for name, text in files.items():
        (out / name).write_text(text, encoding="utf-8", newline="\n")
    print(f"{out} holds the briefing of {run_id} and {len(shown)} papers.")
    print(f"Next: write {out / 'discussion-guide.md'} by the text that `rules plan {out}` prints.")


def settings_of(folder):
    """The settings that `start` saved in a podcast folder."""
    if not (folder / SETTINGS).exists():
        raise ApartureError(f"{folder} is not a podcast folder. Make one with `start`.")
    return load_json(folder / SETTINGS)


def rules(args):
    """Prints the format and the instructions for one step."""
    length = settings_of(args.folder)["length"]
    print(fill("format.md", length))
    print(fill(f"{args.step}.md", length), end="")


def pack(args):
    """Checks the discussion guide and puts the files for Gemini Notebook in a ZIP file."""
    folder = args.folder
    settings = settings_of(folder)
    papers = settings["papers"]
    guide = folder / "discussion-guide.md"
    if not guide.exists() or not guide.read_text(encoding="utf-8-sig").strip():
        raise ApartureError(f"{guide} is still to be written. `rules plan {folder}` says how.")
    text = guide.read_text(encoding="utf-8-sig")
    named = set(re.findall(rf"(?<![\w.-]){ARXIV_ID}(?!\d){UNIT_AFTER}", text))
    if unknown := named.difference(papers, settings["also"]):
        raise ApartureError(f"The guide names papers that the briefing leaves out: {', '.join(sorted(unknown))}.")
    covered = named.intersection(papers)
    if not covered:
        raise ApartureError("The guide gives no paper by its arXiv number.")
    target = folder / f"aparture-podcast-{settings['run']}.zip"
    names = ["INSTRUCTIONS.md", "briefing.md", "discussion-guide.md", "focus-prompt.txt"]
    names += sorted(f"papers/{path.name}" for path in (folder / "papers").glob("*.md"))
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in names:
            archive.write(folder / name, name)
    print(f"{target}: the guide names {len(covered)} of the {len(papers)} papers.")
    print("The others stay in the notebook as sources, and the hosts leave them out.")


def read_script(text):
    """Splits a script into chapters, each a title and its turns."""
    chapters, problems = [], []
    for number, line in enumerate(text.splitlines(), 1):
        if not line.strip():
            continue
        if line.startswith("## "):
            chapters.append((line[3:].strip(), []))
        elif re.match(r"[AB]: \S", line) and chapters:
            chapters[-1][1].append((number, line[3:]))
        else:
            problems.append(f"Line {number} is neither a `## ` title nor a turn of A or B: {line[:60]}")
    return chapters, problems


def check(args):
    """Reports what is wrong with a script's form, citations and length."""
    settings = settings_of(args.folder)
    lengths = load_json(SHARED / "lengths.json")
    known = settings["papers"] + settings["also"]
    script_path = args.folder / "script.txt"
    if not script_path.is_file():
        raise ApartureError(f"{script_path} does not exist yet.")
    chapters, problems = read_script(script_path.read_text(encoding="utf-8-sig"))
    if not chapters:
        problems.append("The script has no chapters.")
    total = 0
    for title, turns in chapters:
        if not title:
            problems.append("A chapter has an empty title.")
        if not turns:
            problems.append(f"“{title}” has no turns.")
        words = 0
        for number, turn in turns:
            for paper_id in MARK.findall(turn):
                if paper_id not in known:
                    problems.append(f"Line {number} cites {paper_id}, which the briefing leaves out.")
            spoken = MARK.sub(" ", turn)
            if not any(ch.isalnum() for ch in spoken):
                problems.append(f"Line {number} has no spoken words.")
            if hit := unreadable(spoken):
                problems.append(f"Line {number} has {hit!r}, which a voice can't read: {spoken[:60]}")
            words += len(spoken.split())
        if words > lengths["maxChapterWords"]:
            problems.append(f"“{title}” has {words} words. The limit is {lengths['maxChapterWords']}.")
        total += words
    preset = lengths["lengths"][settings["length"]]
    low, high = (preset[key] * lengths["wordsPerMinute"] for key in ("minMinutes", "maxMinutes"))
    if not low * (1 - LENGTH_TOLERANCE) <= total <= high * (1 + LENGTH_TOLERANCE):
        problems.append(f"The script has {total:,} words, and {low:,} to {high:,} were asked for.")
    if problems:
        raise ApartureError("\n".join(problems))
    print(f"The script passes: {len(chapters)} chapters, {total:,} words.")


def main():
    """Parse CLI arguments and dispatch the requested podcast subcommand."""
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    commands = parser.add_subparsers(dest="command", required=True)
    descriptions = {
        "start": "Prepare a podcast working folder from a saved briefing.",
        "rules": "Print the prompt rules for one podcast step.",
        "pack": "Validate a podcast bundle and package its files for Gemini Notebook.",
        "check": "Check a written podcast script against its source papers and rules.",
    }
    for action in (start, rules, pack, check):
        summary = descriptions[action.__name__]
        command = commands.add_parser(action.__name__, help=summary, description=summary)
        command.set_defaults(action=action)
        if action is start:
            command.add_argument("--memory", type=Path, required=True, help="the reader's memory folder")
            command.add_argument("--briefing", help="the date or id of a saved run; the newest otherwise")
            lengths = load_json(SHARED / "lengths.json")["lengths"]
            command.add_argument(
                "--length",
                choices=lengths,
                default="default",
                help="episode length preset (default: default)",
            )
        if action is rules:
            command.add_argument(
                "step",
                choices=STEPS,
                help="podcast workflow step whose rules to print",
            )
        command.add_argument("folder", type=Path, help="the podcast's folder")
    args = parser.parse_args()
    for stream in (sys.stdout, sys.stderr):
        if isinstance(stream, io.TextIOWrapper):
            stream.reconfigure(encoding="utf-8")
    try:
        args.action(args)
    except (ApartureError, OSError, ValueError) as error:
        sys.exit(f"{error}")


if __name__ == "__main__":
    memory.run_script(main)
