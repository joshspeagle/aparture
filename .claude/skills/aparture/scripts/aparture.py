#!/usr/bin/env python3
"""Fetch arXiv papers, check a briefing against them, and build its page.

Commands:
    fetch      Get every paper announced since the last briefing.
    shortlist  Check that every paper is graded and list the best ones.
    text       Save the full text of papers.
    related    Show earlier papers close to papers of this run.
    check      Check the briefing by code, and prepare the checks by a helper.
    build      Write the page of a briefing that passed every check.
    save       Save the finished run in the reader's memory folder.
    react      Save the reactions that the page's button wrote.
    apply      Make the profile edit that the reader accepted.
    change     Make a change to the profile or the rules agreed in the chat.
    closeout   Show what the memory folder holds of a run, and what waits.

The memory folder is described in FORMAT.md. `memory.py find` searches it.

Needs Python 3.10 or later and no other packages.
"""

import argparse
import base64
import http.client
import io
import json
import os
import random
import re
import secrets
import shutil
import socket
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from datetime import time as clock
from decimal import Decimal
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path

import memory
import recall
import review

USER_AGENT = "aparture-skill/0.1 (arXiv reading assistant)"
OAI_URL = "https://oaipmh.arxiv.org/oai"
API_WAIT_S = 3.5  # arXiv asks for at most one request every three seconds.
SECONDS_PER_CATEGORY = 5.5  # The wait, and what arXiv takes to answer.
PAGE_WAIT_S = 15.0  # The crawl delay in arxiv.org's robots.txt.
TIMEOUT_S = 90
RETRIES = 3
MAX_PAUSE_S = 120

GROUP_SIZE = 40
EARLIER_IN_GROUPS = 2  # Earlier papers printed under each abstract.
SHORTLIST_SIZE = 60
SHORTLIST_ABSTRACTS = 30  # So many of the best are ranked from their abstracts.
SHORTLIST_MIN_FIT = 3.0
READ_MIN_FIT, READ_MIN_STRENGTH = 6.0, 7.0  # rules/grading.md, "Choosing".
FIRST_LOOKBACK_DAYS = 7  # Holds at least one announcement, also over holidays.
MAX_CATCH_UP_DAYS = 30
# UTC time from which the records of an announcement count as complete on its
# date. arXiv sends it at 20:00 Eastern Time and says that OAI-PMH has it at
# about 22:30, which is 03:30 UTC in winter (info.arxiv.org/help/oa). On
# 2026-12-29, papers still came until 04:49 UTC, in steps with up to half an hour
# between them, so the time has a margin. The app's window.js has the same one.
COMPLETE_FROM = clock(6)
SEEN_DAYS = 90
MAX_HOLD_DAYS = 30  # arXiv's moderators can hold a paper for weeks.
MIN_QUOTE_CHARS = 40
MAX_FIGURE_BYTES = 2_000_000
SHORT_TEXT_WORDS = 1000
CHART_WIDTHS = (320, 660)  # The room for a figure on a phone 360 pixels wide, and on a wide page.
MAX_AUTHORS = 30
EDITABLE_FILES = ("profile.md", "learned.md")

PHYSICS_ARCHIVES = {"astro-ph", "cond-mat", "gr-qc", "hep-ex", "hep-lat", "hep-ph", "hep-th"}
PHYSICS_ARCHIVES |= {"math-ph", "nlin", "nucl-ex", "nucl-th", "physics", "quant-ph"}
FLAT_ARCHIVES = {"cs", "econ", "eess", "math", "q-bio", "q-fin", "stat"}
MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December"
# May 14, 2026; May 14; 14 May 2026; May 2026; 2026-05-14.
SPOKEN_DATE = rf"\b(?:\d{{1,2}} )?(?:{MONTHS})(?: \d{{1,2}}\b(?!,\d))?(?:,? \d{{4}}\b)?|\b\d{{4}}-\d\d-\d\d\b"
# An arXiv number in a text: year and month, then the paper. It has five digits from 2015 on.
# Before April 2007, numbers look like hep-th/9901001.
PAPER_NUMBER = (
    r"(?a:(?<![\w.])(?:(?:1[5-9]|[23]\d)(?:0[1-9]|1[0-2])\.\d{5}|(?:0[7-9]|1[0-4])(?:0[1-9]|1[0-2])\.\d{4}"
    r"|[a-z-]+(?:\.[A-Z]{2})?/\d{7})(?:v\d+)?(?!\w))"
)
NEW_ID = re.compile(r"(?<![\d.])\d{4}\.\d{4,5}(?!\d)")
SKILL_DIR = Path(__file__).resolve().parent.parent


class ApartureError(Exception):
    """A problem that the message explains to whoever runs the command."""


class ExpiredToken(Exception):
    """arXiv no longer accepts the token for the next page of records."""


# --- The memory folder and the run folder -----------------------------------


def read_memory(folder):
    """Reads the reader's settings from the memory folder.

    Args:
        folder: Path of the memory folder (see FORMAT.md).

    Returns:
        A dict with the folder, the categories, the last announcement date
        that was covered (None before the first briefing), the reader's own
        page template, the most minutes that the page may take, and the
        names that the reader publishes under.
    """
    folder = Path(folder)
    if memory.is_packed(folder):
        raise ApartureError(memory.PACKED.format(folder))
    config = load_json(folder / "config.json")
    if config.get("format") != memory.FORMAT:
        raise ApartureError(
            f"{folder} is not a memory folder of this version, so it was left alone. "
            "Make a new one, as `Setting up` in rules/memory.md says."
        )
    categories = config.get("categories") or []
    for category in categories:
        archive, _, subject = category.partition(".")
        if archive not in PHYSICS_ARCHIVES | FLAT_ARCHIVES or not re.fullmatch(r"[A-Za-z-]*", subject):
            raise ApartureError(f"{category!r} in config.json is not an arXiv category.")
    runs = [load_json(folder / "runs" / name / "run.json") for name in memory.finished_runs(folder)]
    dates = [run["coveredThrough"] for run in runs if run.get("coveredThrough")]
    minutes = config.get("pageMinutes") or review.LENGTHS["minutes"]
    if isinstance(minutes, bool) or not isinstance(minutes, (int, float)) or minutes <= 0:
        raise ApartureError("`pageMinutes` in config.json has to be a number.")
    names = config.get("authorNames") or []
    if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
        raise ApartureError("`authorNames` in config.json has to be a list of names.")
    if not (folder / "profile.md").exists():
        raise ApartureError(f"{folder} has no profile.md. Set the memory folder up first.")
    return {
        "folder": folder,
        "categories": categories,
        "covered": date.fromisoformat(max(dates)) if dates else None,
        "template": config.get("pageTemplate"),
        "minutes": minutes,
        "names": names,
    }


def remembered(folder, again=None):
    """The earlier papers that the reader was shown or reacted to.

    Args:
        folder: Path of the memory folder.
        again: The run whose papers are read once more. It tells nothing about
            earlier papers then, and neither do other repeats of it.

    Returns:
        Records for `recall`, whose `status` says what happened to the paper.
        A paper that was screened out without a reaction says nothing about the
        reader, so it is left out.
    """
    records = []
    for paper in memory.find(Path(folder), [], without=repeats_of(Path(folder), again)):
        if not (paper["shown"] or paper["reactions"]):
            continue
        status = "in a briefing" if paper["shown"] else "not in a briefing"
        marks = [memory.show_reaction(event) for event in paper["reactions"]]
        records.append({**paper, "date": paper["run"][:10], "status": "; ".join([status, *marks])})
    return records


def described(record, folder):
    """One line on an earlier paper, with the place of its notes."""
    note = folder / "notes" / f"{memory.file_stem(record['id'])}.md"
    return f"{recall.describe(record)}{f'  notes: {note}' if note.exists() else ''}"


def repeats_of(folder, run_id):
    """A run and the runs that read its papers once more, as a set of ids."""
    if not run_id:
        return set()
    same = {n for n in memory.finished_runs(folder) if load_json(folder / "runs" / n / "run.json").get("again") == run_id}
    return {run_id, *same}


def load_json(path):
    """Read and parse a UTF-8 JSON file (allowing a BOM), raising ApartureError if missing or invalid."""
    try:
        return json.loads(Path(path).read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        raise ApartureError(f"{path} does not exist yet.") from None
    except ValueError as error:
        raise ApartureError(f"{path} is not valid JSON: {error}") from None


def load_day(run):
    """Joins the files in RUN/papers into one description of the day.

    Returns:
        A dict with from, through, categories, papers by number, `complete`
        (the categories that were read on every date), `again` (the run whose
        papers these are, or None), `addedLater` (the count from `added_later`,
        or None), and `pages`: the first and last date that each file covers. The
        script reads all dates up to its last one, so its files start at "".
    """
    parts = [load_json(path) for path in sorted(Path(run, "papers").glob("*.json"))]
    if not parts:
        raise ApartureError(f"{Path(run, 'papers')} holds no papers yet.")
    papers = {}
    for paper in (paper for part in parts for paper in part["papers"]):
        if not paper.get("id") or not paper.get("title"):
            raise ApartureError(f"A paper in {Path(run, 'papers')} has no id or no title: {paper}")
        before = papers.get(paper["id"], {})
        if not before.get("abstract"):
            papers[paper["id"]] = paper
        if before.get("own") or paper.get("own"):
            papers[paper["id"]]["own"] = True
    read, dates = {}, {part["through"] for part in parts}
    for part in parts:
        for category in part["categories"]:
            read.setdefault(category, set()).update(d for d in dates if part["from"] <= d <= part["through"])
    return {
        "from": min(part["from"] for part in parts),
        "through": max(dates),
        "categories": list(read),
        "complete": [category for category in read if read[category] == dates],
        "pages": [
            (part["from"] if part.get("source") == "browser" else "", part["through"]) for part in parts
        ],
        "papers": papers,
        "again": next((part["again"] for part in parts if part.get("again")), None),
        "addedLater": next((part["addedLater"] for part in parts if part.get("addedLater")), None),
    }


def unread_dates(day, covered):
    """Finds the weekdays for which a browser read no category.

    A page without entries, as on a holiday, has a file too.

    Args:
        day: What `load_day` returned.
        covered: The last date that an earlier run covered, or None.
    """
    first, last = date.fromisoformat(day["from"]), date.fromisoformat(day["through"])
    if covered:
        # `fetch` counts its limit from the day of the run, up to three days after the last page.
        oldest = last - timedelta(days=MAX_CATCH_UP_DAYS - 3)
        first = min(first, max(covered + timedelta(days=1), oldest))
    span = [first + timedelta(days=n) for n in range((last - first).days + 1)]
    weekdays = [each.isoformat() for each in span if each.weekday() < 5]
    return [each for each in weekdays if not any(start <= each <= end for start, end in day["pages"])]


def save_json(path, value):
    """Write a JSON value to disk as indented UTF-8 text."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")


# --- Requests to arXiv ------------------------------------------------------


def _require_origin(url, allowed_origin, what="URL"):
    """Raise ApartureError unless `url` matches the (scheme, netloc) `allowed_origin`."""
    expected = (allowed_origin[0].lower(), allowed_origin[1].lower())
    parsed = urllib.parse.urlsplit(url)
    if (parsed.scheme.lower(), parsed.netloc.lower()) != expected:
        raise ApartureError(f"Refused {what} outside {expected[0]}://{expected[1]}.")


class _OriginRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Blocks redirects that leave the allowed (scheme, netloc) origin."""

    def __init__(self, allowed_origin):
        self.allowed_origin = allowed_origin

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urljoin(req.full_url, newurl)
        _require_origin(target, self.allowed_origin, what="redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class Client:
    """Sends one request at a time, with a pause before each repeat visit."""

    def __init__(self):
        """Initialize the client with no prior request timestamp."""
        self._last = None

    def get(self, url, wait_s, max_bytes=None, allowed_origin=None):
        """Fetch a URL, optionally capping bytes read and verifying redirect origin."""
        opener = urllib.request.urlopen
        if allowed_origin is not None:
            _require_origin(url, allowed_origin, what="URL")
            opener = urllib.request.build_opener(_OriginRedirectHandler(allowed_origin)).open
        for attempt in range(RETRIES + 1):
            if self._last is not None:
                time.sleep(max(0.0, self._last + wait_s - time.monotonic()))
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            pause = 10 * 3**attempt
            try:
                with opener(request, timeout=TIMEOUT_S) as response:
                    if allowed_origin is not None:
                        _require_origin(response.geturl(), allowed_origin, what="redirect")
                    return response.read(max_bytes + 1) if max_bytes is not None else response.read()
            except urllib.error.HTTPError as error:
                if error.code == 404:
                    raise
                if error.code not in (429, 500, 502, 503, 504) or attempt == RETRIES:
                    raise ApartureError(
                        f"arXiv answered {error.code}. Try later, or use a browser (rules/coverage.md)."
                    ) from None
                asked = error.headers.get("Retry-After", "")
                pause = int(asked) if asked.isdigit() else pause
                if pause > MAX_PAUSE_S:
                    raise ApartureError(
                        f"arXiv asks to wait {pause} s. Run the command again after that."
                    ) from None
                problem = f"arXiv answered {error.code}"
            except (OSError, http.client.HTTPException) as error:
                reason = getattr(error, "reason", error)
                passing = (TimeoutError, socket.timeout, ConnectionError, http.client.HTTPException)
                if not isinstance(reason, passing) or attempt == RETRIES:
                    raise ApartureError(
                        f"Scripts cannot reach {urllib.parse.urlsplit(url).netloc} here "
                        f"({reason}). Use a browser, as rules/coverage.md describes."
                    ) from None
                problem = f"The connection failed ({reason})"
            finally:
                self._last = time.monotonic()
            print(f"{problem}. Waiting {pause} s.")
            time.sleep(pause)
        raise AssertionError("unreachable")


# --- Coverage ---------------------------------------------------------------


def oai_set(category):
    """Returns arXiv's bulk-record set for a category, such as astro-ph.GA."""
    archive, _, subject = category.partition(".")
    group = archive if archive in FLAT_ARCHIVES else "physics"
    return ":".join(part for part in (group, archive, subject) if part)


def parse_records(xml_bytes):
    """Reads one page of arXivRaw records.

    Returns:
        The papers on the page, and the token of the next page or "". There
        are none when arXiv answers that no record matched.

    Raises:
        ApartureError: If this is no answer to the request, such as an error
            page.
    """
    try:
        root = ET.fromstring(re.sub(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]", b"", xml_bytes))
    except ET.ParseError as error:
        raise ApartureError(f"arXiv's answer could not be read ({error}). Try again later.") from None

    def local(element):
        return element.tag.rpartition("}")[2]

    kinds = set(map(local, root.iter()))
    if not kinds & {"ListRecords", "error"}:
        raise ApartureError("arXiv answered with something other than records. Try again later.")
    for element in root.iter():
        if local(element) == "error" and element.get("code") == "badResumptionToken":
            raise ExpiredToken
        if local(element) == "error" and element.get("code") != "noRecordsMatch":
            raise ApartureError(f"arXiv refused the request: {(element.text or '').strip()}")

    papers, token = [], ""
    for element in root.iter():
        if local(element) == "resumptionToken":
            token = (element.text or "").strip()
        if local(element) != "record":
            continue
        fields, versions, stamp = {}, [], None
        for child in element.iter():
            name = local(child)
            if name == "datestamp":
                raw_stamp = (child.text or "").strip()
                try:
                    date.fromisoformat(raw_stamp)
                    stamp = raw_stamp
                except ValueError:
                    stamp = None
            elif name == "version":
                sent = next((c.text for c in child if local(c) == "date" and c.text), None)
                if sent:
                    try:
                        versions.append(parsedate_to_datetime(sent).date())
                    except (TypeError, ValueError):
                        pass
            elif name in ("id", "title", "authors", "abstract", "categories", "comments", "license"):
                fields[name] = " ".join(plain_accents(child.text or "").split())
        if not stamp or not fields.get("id") or not versions:
            continue  # A deleted record has no metadata.
        papers.append(
            {
                "id": fields["id"],
                "title": fields.get("title", ""),
                "authors": split_authors(fields.get("authors", "")),
                "abstract": fields.get("abstract", ""),
                "categories": fields.get("categories", "").split(),
                "comments": fields.get("comments", ""),
                "license": fields.get("license", ""),
                "announced": stamp,
                "submitted": min(versions).isoformat(),
                "versions": len(versions),
            }
        )
    return papers, token


ACCENTS = {'"': "\u0308", "'": "\u0301", "`": "\u0300", "^": "\u0302", "~": "\u0303", "=": "\u0304"}
ACCENTS |= {
    ".": "\u0307",
    "c": "\u0327",
    "v": "\u030c",
    "u": "\u0306",
    "H": "\u030b",
    "r": "\u030a",
    "k": "\u0328",
}
LETTERS = {"ss": "ß", "o": "ø", "O": "Ø", "l": "ł", "L": "Ł", "ae": "æ", "AE": "Æ", "aa": "å", "AA": "Å", "oe": "œ", "OE": "Œ"}


def plain_accents(value):
    r"""Turn TeX accents, such as Schr\"odinger, into Unicode letters."""

    def accent(match):
        letter = (match.group(2) or match.group(3)).lstrip("\\")
        return unicodedata.normalize("NFC", letter + ACCENTS[match.group(1)])

    value = re.sub(r"""\\(["'`^~=.])\s*(?:\{(\\?[A-Za-z])\}|(\\?[A-Za-z]))""", accent, value)
    value = re.sub(r"\\([cvuHrk])(?:\s*\{(\\?[A-Za-z])\}|\s+([A-Za-z]))", accent, value)
    value = re.sub(r"\{?\\i(?![A-Za-z])\s?\}?", "\u0131", value)
    return re.sub(r"\{?\\(ss|ae|AE|oe|OE|aa|AA|[oOlL])(?![A-Za-z])\s?\}?", lambda m: LETTERS[m.group(1)], value)


def split_authors(text):
    """Splits an author string and drops affiliations in parentheses."""
    depth, kept = 0, []
    for char in re.sub(r"\{([^\W\d_])\}", r"\1", text):  # What an accent leaves, as in {\'e}.
        depth += (char == "(") - (char == ")")
        if depth == 0 and char != ")":
            kept.append(char)
    names = []
    for name in re.split(r"\s*,\s*(?:and\s+)?|\s+and\s+", "".join(kept)):
        name = " ".join(name.split())
        if names and re.fullmatch(r"(Jr|Sr)\.?|II|III|IV", name):
            names[-1] += f", {name}"
        elif name:
            names.append(name)
    return names


def plain_name(name):
    """A name without case, accents, points and anything in parentheses, for comparing two."""
    name = unicodedata.normalize("NFKD", re.sub(r"\([^)]*\)", " ", name)).casefold()
    name = "".join(c for c in name if not unicodedata.combining(c))
    return re.sub(r"[\W_]+", " ", name).strip()


def is_own(paper, names):
    """Whether one of the reader's names is among the authors, written as in `authorNames`."""
    mine = {plain_name(name) for name in names} - {""}
    return any(plain_name(author) in mine for author in paper.get("authors", []))


def id_key(paper_id):
    """Orders identifiers by submission. Old-style identifiers come first."""
    match = re.fullmatch(r"(\d{4})\.(\d{4,5})", paper_id)
    return (int(match.group(1)), int(match.group(2))) if match else (0, 0)


def select_new(papers, covered, known_ids=frozenset(), *, screened=False):
    """Keeps the papers announced since the last briefing and drops revisions.

    arXiv numbers papers in the order of submission, so a paper numbered above
    every paper of the earlier announcements is new. A lower number with a
    single version is a paper that moderators held, a late cross-list, or a
    corrected record. It is kept and marked as late.

    Args:
        papers: Records from a harvest that starts before `covered`.
        covered: Date of the last announcement that is left out.
        known_ids: Identifiers that earlier runs screened.
        screened: Whether an earlier run stopped at `covered`. Then papers
            that arXiv added to that date afterwards count as new too.

    Returns:
        The new papers, and the changed records that were left out.
    """
    before = [p["id"] for p in papers if date.fromisoformat(p["announced"]) <= covered]
    ours = [i for i in before if i in known_ids] if screened else []
    boundary = max(map(id_key, ours or before), default=None)
    new, left_out = [], []
    for paper in sorted(papers, key=lambda p: id_key(p["id"])):
        announced = date.fromisoformat(paper["announced"])
        submitted = date.fromisoformat(paper["submitted"])
        if boundary is None:
            fresh = announced > covered and submitted >= covered - timedelta(days=4)
        else:
            fresh = id_key(paper["id"]) > boundary and (announced > covered or bool(ours))
        added = bool(ours) and announced == covered and paper["versions"] == 1
        held = paper["versions"] == 1 and submitted >= announced - timedelta(days=MAX_HOLD_DAYS)
        if paper["id"] in known_ids or not (fresh or added or announced > covered):
            continue
        if fresh:
            new.append(paper)
        elif held:
            new.append({**paper, "late": True})
        else:
            left_out.append({key: paper[key] for key in ("id", "title", "submitted", "versions")})
    return new, left_out


def announcement_dates(papers, after):
    """Finds the dates after `after` on which arXiv announced a batch.

    A batch brings papers numbered above everything announced earlier. Other
    dates, such as holidays, hold corrections to older records.
    """
    dates, highest = [], (0, 0)
    for day in sorted({p["announced"] for p in papers}):
        same_day = [p for p in papers if p["announced"] == day and p["versions"] == 1]
        top = max((id_key(p["id"]) for p in same_day), default=(0, 0))
        day = date.fromisoformat(day)
        if top > highest and day.weekday() < 5 and day > after:
            dates.append(day)
        highest = max(highest, top)
    return dates


def without_arriving(records, last):
    """Leaves out the papers of an announcement after `last`, which still arrives.

    A paper of an earlier announcement that was revised since carries the later
    date too. It is kept with the date `last`, because the next run would take
    it for an old one.

    Returns:
        The other records, and the date of the announcement or None.
    """
    kept = [r for r in records if date.fromisoformat(r["announced"]) <= last]
    top = max((id_key(r["id"]) for r in kept), default=(0, 0))
    waiting = None
    for record in records:
        if date.fromisoformat(record["announced"]) <= last:
            continue
        if record["versions"] > 1 and id_key(record["id"]) <= top:
            kept.append({**record, "announced": last.isoformat()})
        else:
            waiting = max(waiting or "", record["announced"])
    return kept, waiting


def harvest_category(client, category, start):
    """Fetches the records of one category that changed since `start`."""
    papers = {}
    query = {
        "verb": "ListRecords",
        "metadataPrefix": "arXivRaw",
        "set": oai_set(category),
        "from": start.isoformat(),
    }
    while query:
        page = client.get(f"{OAI_URL}?{urllib.parse.urlencode(query)}", API_WAIT_S)
        found, token = parse_records(page)
        papers.update((p["id"], p) for p in found)
        query = {"verb": "ListRecords", "resumptionToken": token} if token else None
    return papers


def harvest(client, categories, start):
    """Fetches every record of the categories that changed since `start`.

    A quiet category has no records. A category that fails ends the command,
    so that no run counts its papers as covered.
    """
    minutes = max(1, round(len(categories) * SECONDS_PER_CATEGORY / 60))
    print(
        f"Reading arXiv's records of {len(categories)} categories. This takes about "
        f"{minutes} min, because arXiv asks for pauses between requests.",
        flush=True,
    )
    papers = {}
    for category in categories:
        try:
            try:
                found = harvest_category(client, category, start)
            except ExpiredToken:  # Start the category again, once.
                found = harvest_category(client, category, start)
        except ExpiredToken:
            raise ApartureError(f"arXiv stopped sending {category}. Try again later.") from None
        except ApartureError as error:
            raise ApartureError(f"{category}: {error}") from None
        papers.update(found)
    return list(papers.values())


def fetch(args):
    """Fetch new arXiv papers into a run folder and attach similar earlier papers."""
    settings = read_memory(args.memory)
    if not settings["categories"]:
        raise ApartureError("config.json has no categories.")
    if args.again:
        fetch_again(args.run, args.again, settings)
        return
    now = datetime.now(timezone.utc)
    today = now.date()
    oldest = today - timedelta(days=MAX_CATCH_UP_DAYS)
    covered = settings["covered"]
    # While the announcement of today still arrives, the run ends a day earlier.
    # One that has covered today already asks for the papers that came since.
    arriving = today.weekday() < 5 and now.time() < COMPLETE_FROM and (covered is None or covered < today)
    known = frozenset(memory.seen(settings["folder"], SEEN_DAYS, today))
    recent = today - timedelta(days=FIRST_LOOKBACK_DAYS)
    newest_only = covered is None or (args.latest and covered < recent)
    capped = not newest_only and covered < oldest
    screened = not (newest_only or capped)
    if not screened:
        covered = oldest if capped else recent

    # Records from before `covered` show where the earlier announcements ended.
    records = harvest(Client(), settings["categories"], covered - timedelta(days=5))
    records, waiting = without_arriving(records, today - timedelta(days=1) if arriving else today)
    if waiting:
        print(
            f"arXiv's records of an announcement are usually complete by {COMPLETE_FROM:%H:%M} UTC. "
            f"The papers of {waiting} are left for the next run."
        )
    dates = announcement_dates(records, covered)
    if dates and (newest_only or args.latest):
        covered = dates[-2] if len(dates) > 1 else dates[-1] - timedelta(days=1)
        screened = False
        dates = dates[-1:]
    papers, left_out = select_new(records, covered, known, screened=screened)
    if not papers:
        print(f"No new papers since {covered}. There is nothing to screen.")
        return
    added = added_later(papers, covered)
    late = added["papers"] if added else 0
    stamps = sorted({date.fromisoformat(p["announced"]) for p in papers})
    write_run(args.run, papers, left_out, dates or stamps, settings, added=added)
    # A holiday can bring held papers alone, whose dates are no announcement's.
    shown = dates or [day for day in stamps if day > covered]
    new = f"from {len(shown)} announcement(s), {shown[0]} to {shown[-1]}" if len(papers) > late else ""
    if not added:
        print(f"{len(papers)} papers {new}.")
    else:
        before = f"{late} announced by {added['date']} that the last run did not screen"
        print(f"{len(papers)} papers: {f'{len(papers) - late} {new}, and ' if new else ''}{before}.")
    if left_out:
        print(f"{len(left_out)} changed records of older papers were left out. RUN/left-out.json lists them.")
    if capped:
        print(f"The gap is longer than {MAX_CATCH_UP_DAYS} days. Say in gaps what the briefing leaves out.")


def added_later(papers, covered):
    """How many papers carry a date that an earlier run covered, with the newest such date, or None."""
    dates = [p["announced"] for p in papers if date.fromisoformat(p["announced"]) <= covered]
    return {"date": max(dates), "papers": len(dates)} if dates else None


def fetch_again(run, run_id, settings):
    """Fetches the papers of a finished run once more, whatever the memory says of them.

    The papers are those that the run screened. Their records can carry a later
    date by now, because arXiv dates a record by its last change.
    """
    folder = settings["folder"]
    runs = {name: load_json(folder / "runs" / name / "run.json") for name in memory.finished_runs(folder)}
    if run_id not in runs:
        raise ApartureError(f"The memory folder holds no run {run_id}. Its runs are the folders in {folder / 'runs'}.")
    original = runs[run_id].get("again")
    run_id = original if original in runs else run_id
    wanted = {paper["id"] for paper in memory.read_papers(folder, run_id)}
    through = date.fromisoformat(run_id[:10])
    before = [r["coveredThrough"] for r in runs.values() if (r.get("coveredThrough") or run_id) < run_id[:10]]
    covered = date.fromisoformat(max(before)) if before else through - timedelta(days=FIRST_LOOKBACK_DAYS)
    covered = max(covered, through - timedelta(days=MAX_CATCH_UP_DAYS))
    categories = runs[run_id]["categories"] or settings["categories"]
    records = harvest(Client(), categories, covered)
    papers = [paper for paper in records if paper["id"] in wanted]
    if not papers:
        raise ApartureError(f"arXiv returned none of the {len(wanted)} papers of run {run_id}.")
    dates = [day for day in announcement_dates(records, covered) if day <= through]
    write_run(run, papers, [], sorted({*dates[:1], through}), {**settings, "categories": categories}, again=run_id)
    print(f"{len(papers)} of the {len(wanted)} papers of run {run_id}. This run gets a name of its own.")
    if len(papers) < len(wanted):
        missing = sorted(wanted - {paper["id"] for paper in papers})
        print(f"arXiv did not return {', '.join(missing[:10])}{' and others' if len(missing) > 10 else ''}. Say so in gaps.")


def write_run(run, papers, left_out, dates, settings, again=None, added=None):
    """Writes the papers and the shuffled groups of abstracts.

    Under each abstract stand the closest earlier papers with the reader's
    reactions to them, so that whoever grades can use both. `again` names the
    run whose papers these are, when they are read once more. `added` is what
    `added_later` returned.
    """
    run = Path(run)
    (run / "run.json").unlink(missing_ok=True)  # New papers make a new run.
    for left_over in ("ungraded.json", "shortlist.md"):
        (run / left_over).unlink(missing_ok=True)
    papers = [{**paper, "own": True} if is_own(paper, settings["names"]) else paper for paper in papers]
    earlier = recall.Memory(remembered(settings["folder"], again))

    def context(paper):
        found = earlier.similar(paper, limit=EARLIER_IN_GROUPS)
        return "".join(f"\nEarlier: {recall.describe(record)}" for _, record in found)

    save_json(
        run / "papers" / "01.json",
        {
            "source": "script",
            "from": dates[0].isoformat(),
            "through": dates[-1].isoformat(),
            "categories": settings["categories"],
            "papers": papers,
            **({"again": again} if again else {}),
            **({"addedLater": added} if added else {}),
        },
    )
    save_json(run / "left-out.json", left_out)
    shutil.rmtree(run / "groups", ignore_errors=True)
    shuffled = papers[:]
    random.Random(dates[-1].isoformat()).shuffle(shuffled)
    count = max(1, round(len(shuffled) / GROUP_SIZE))
    (run / "groups").mkdir(exist_ok=True)
    for index in range(count):
        blocks = [
            f"## {p['id']}\n{p['title']}\n{short_authors(p)} | {' '.join(p['categories'])}"
            f"{' | late: held, or listed again' if p.get('late') else ''}"
            f"{' | by the reader' if p.get('own') else ''}\n\n{p['abstract']}\n{context(p)}\n"
            for p in shuffled[index::count]
        ]
        (run / "groups" / f"{index + 1:02d}.md").write_text("\n".join(blocks), encoding="utf-8")


def author_total(paper):
    """How many authors a paper has. A browser copies only the first ones."""
    return max(int(paper.get("author_count") or 0), len(paper.get("authors", [])))


def short_authors(paper):
    """Format a paper's author list concisely for display on the briefing page."""
    authors, total = paper.get("authors", []), author_total(paper)
    if total <= 3 and total == len(authors):
        return ", ".join(authors)
    named = authors[:2]
    return f"{', '.join(named)} and {total - len(named)} others"


# --- Grades -----------------------------------------------------------------


def load_ungraded(run):
    """The papers that the model would not grade, from RUN/ungraded.json.

    Returns:
        A dict from paper number to what happened. It is empty without the file.
    """
    path = Path(run, "ungraded.json")
    entries = load_json(path) if path.exists() else {}
    if not isinstance(entries, dict) or not all(isinstance(w, str) and w.strip() for w in entries.values()):
        raise ApartureError(f'{path} has to give each paper number and what happened, such as {{"2612.00001": "..."}}.')
    return entries


def load_grades(run, paper_ids):
    """Reads the grades and checks that every paper has one, or stands in RUN/ungraded.json.

    Returns:
        A dict from paper number to (fit, strength, reason, strength_reason), without the
        ungraded papers. The second reason can be missing in a file, and is then empty.
    """
    grades, problems, ungraded = {}, [], load_ungraded(run)
    for path in sorted(Path(run, "grades").glob("*.json")):
        entries = load_json(path)
        if not isinstance(entries, list):
            problems.append(f"{path.name}: not a list")
            continue
        for entry in entries:
            try:
                paper_id, fit, strength, reason, *more = entry
                [strength_reason] = more or [""]
                paper_id, fit, strength = str(paper_id), float(fit), float(strength)
            except (TypeError, ValueError):
                problems.append(f"{path.name}: {entry!r} is not [number, fit, strength, reason, strength reason]")
                continue
            if paper_id not in paper_ids:
                problems.append(f"{path.name}: {paper_id} is not one of today's papers")
            if not (0 <= fit <= 10 and 0 <= strength <= 10):
                problems.append(f"{path.name}: {paper_id} has a grade outside 0 to 10")
            # Two categories can list one paper. The higher grade keeps it in play.
            grades[paper_id] = max(grades.get(paper_id, (-1.0,)), (fit, strength, str(reason), str(strength_reason or "")))
    problems += [f"{paper_id} has no grade" for paper_id in sorted(set(paper_ids) - set(grades) - set(ungraded))]
    problems += [f"ungraded.json: {i} is not one of today's papers" for i in sorted(set(ungraded) - set(paper_ids))]
    problems += [f"ungraded.json: {i} has a grade, so take it out" for i in sorted(set(ungraded) & set(grades))]
    if problems:
        raise ApartureError("The grades need corrections:\n- " + "\n- ".join(problems))
    return grades


def split(args):
    """Halve a group that a model declined, so that the other papers in it get their grades."""
    path = Path(args.run, "groups", f"{args.group}.md")
    if not path.exists():
        raise ApartureError(f"There is no group {path}.")
    # An abstract can hold a line with "## " too, so only today's paper numbers count.
    ids = "|".join(map(re.escape, load_day(args.run)["papers"]))
    blocks = re.split(rf"^(?=## (?:{ids})$)", path.read_text(encoding="utf-8"), flags=re.MULTILINE)[1:]
    if len(blocks) < 2:
        raise ApartureError(
            f"{path} holds one paper. Name it in {Path(args.run, 'ungraded.json')} and in gaps, and don't ask again."
        )
    half = (len(blocks) + 1) // 2
    for name, part in (("a", blocks[:half]), ("b", blocks[half:])):
        new = path.with_name(f"{args.group}{name}.md")
        new.write_text("".join(part), encoding="utf-8")
        print(f"{new}, {len(part)} papers")
    path.unlink()


def shortlist(args):
    """Print the highest-scoring graded candidates for ranking and full reads, and save the same text."""
    file = Path(args.run, "shortlist.md")
    file.unlink(missing_ok=True)  # So that grades with errors leave no older list.
    papers = load_day(args.run)["papers"]
    grades = load_grades(args.run, papers)
    ungraded = load_ungraded(args.run)
    own = [i for i in papers if papers[i].get("own") and i not in ungraded]
    best = [i for i in papers if i in grades and i not in own and grades[i][0] >= SHORTLIST_MIN_FIT]
    good = [i for i in best if grades[i][0] >= READ_MIN_FIT and grades[i][1] >= READ_MIN_STRENGTH]

    def rank(i):
        """As in "Ranking": Strength orders the papers that fit, and Fit the others behind them."""
        fit, strength = grades[i][:2]
        return (True, strength, fit) if fit >= READ_MIN_FIT else (False, fit, strength)

    best = sorted(best, key=rank, reverse=True)[:SHORTLIST_SIZE]
    top = best[:SHORTLIST_ABSTRACTS]
    random.Random(len(papers)).shuffle(best)
    lines = [
        f"{len(grades)} of {len(papers)} papers are graded. The {len(best)} best fits follow in random order, "
        f"with the abstracts of the first {len(top)} by grade.\n"
    ]
    least = f"a Fit of {READ_MIN_FIT:.0f} and a Strength of {READ_MIN_STRENGTH:.0f}"
    if good:
        lines.append(f"{len(good)} have at least {least}, so choose the full reads from these alone: {', '.join(sorted(good))}.\n")
    else:
        lines.append(f"None has {least}, so read one paper in full at most, by \"Choosing\".\n")
    if ungraded:
        lines.append(f"Without a grade, so name them in gaps: {', '.join(ungraded)}.\n")
    if own:
        lines.append("By the reader, so each gets one line under `also` and no full read:")
        lines.append("".join(f"{i}  {papers[i]['title']}\n    {papers[i].get('abstract') or ''}\n" for i in own))
    for paper_id in best:
        fit, strength, reason, strength_reason = grades[paper_id]
        lines.append(f"{paper_id}  fit {fit:.1f}  strength {strength:.1f}  {papers[paper_id]['title']}")
        lines.append(f"    {reason}")
        if strength_reason:
            lines.append(f"    Strength: {strength_reason}")
        if paper_id in top and papers[paper_id].get("abstract"):
            lines.append(f"    {papers[paper_id]['abstract']}\n")
    listed = "\n".join(lines)
    file.write_text(f"{listed.rstrip()}\n", encoding="utf-8", newline="\n")
    # First, because some tools show only the start of a long output.
    print(f"{file} holds this list of {len(best) + len(own)} papers. Read it to its end if the output is cut.\n")
    print(listed)


# --- Full text --------------------------------------------------------------


def with_range_dashes(tex, shown):
    """Puts back the dash of a range such as 25–37, which arXiv shows but leaves out of its TeX."""
    place = 0  # Behind the last number of the formula that was found in the TeX.
    for before, part, after in zip(["", *shown], shown, [*shown[1:], ""]):
        if re.search(r"[0-9]", part):
            found = tex.find(part, place)
            place = place if found < 0 else found + len(part)
        elif part == "–" and re.search(r"[0-9]$", before) and re.match(r"[0-9]", after):
            if tex[:place].endswith(before) and tex.startswith(after, place):
                tex = f"{tex[:place]}–{tex[place:]}"
                place += 1
    return tex


class PaperText(HTMLParser):
    """Turns arXiv's HTML version of a paper into plain text and figures."""

    SKIP = frozenset({"script", "style", "nav", "header", "footer", "button", "title"})
    BREAK = frozenset({"p", "div", "section", "h1", "h2", "h3", "h4", "h5", "h6", "li", "tr", "figure", "br"})

    LEFT_OUT = re.compile(r"\bltx_(bibliography|note|page_footer)\b")

    def __init__(self):
        """Initialize HTML parsing buffers and figure tracking state."""
        super().__init__(convert_charrefs=True)
        self.parts, self.figures = [], []
        self._skipped, self._depth = None, 0  # The element that is left out, and its nesting.
        self._tex, self._shown, self._notes = "", [], 0  # A formula, its parts on the page, open annotations.
        self._open = []  # Figures that are open, innermost last.

    def handle_starttag(self, tag, attrs):
        """Process an opening HTML tag, skipping boilerplate and tracking figures."""
        attrs = {name: value or "" for name, value in attrs}
        if self._skipped:
            self._depth += tag == self._skipped
            self._notes += tag.startswith("annotation")
            return
        if tag == "math":
            self._tex, self._shown, self._notes = attrs.get("alttext", ""), [], 0
        if tag == "math" or tag in self.SKIP or self.LEFT_OUT.search(attrs.get("class", "")):
            self._skipped, self._depth = tag, 1
            return
        if tag in ("td", "th", "sup"):
            self.parts.append("^" if tag == "sup" else " ")
        if tag in self.BREAK:
            self.parts.append("\n")
        if tag == "figure":
            self._open.append({"id": attrs.get("id", ""), "caption": "", "src": "", "in_caption": False})
        elif tag == "figcaption" and self._open:
            self._open[-1]["in_caption"] = True
        elif tag in ("img", "object") and self._open and not self._open[-1]["src"]:
            # arXiv shows a photograph with <img src>, and a drawing in SVG with <object data>.
            self._open[-1]["src"] = attrs.get("src" if tag == "img" else "data", "")

    def handle_endtag(self, tag):
        """Process a closing HTML tag and finalize completed figure metadata."""
        if self._skipped:
            self._depth -= tag == self._skipped
            self._notes -= tag.startswith("annotation")
            if self._depth == 0:
                if self._skipped == "math":
                    self._emit(f"${with_range_dashes(self._tex, self._shown)}$")
                self._skipped = None
            return
        if tag in self.BREAK:
            self.parts.append("\n")
        if tag == "figcaption" and self._open:
            self._open[-1]["in_caption"] = False
        elif tag == "figure" and self._open:
            figure = self._open.pop()
            del figure["in_caption"]
            figure["caption"] = " ".join(figure["caption"].split())
            if self._open and not self._open[-1]["src"]:
                self._open[-1]["src"] = figure["src"]  # The first panel stands for the whole figure.
            if figure["src"] and figure["caption"]:
                self.figures.append(figure)

    def handle_data(self, data):
        """Accumulate visible text data outside skipped elements."""
        if not self._skipped:
            self._emit(data)
        elif self._skipped == "math" and not self._notes and data.strip():
            self._shown.append(data.strip())

    def _emit(self, text):
        self.parts.append(text)
        if self._open and self._open[-1]["in_caption"]:
            self._open[-1]["caption"] += text

    def text(self):
        """Return normalized plain text extracted from the parsed paper HTML."""
        lines = (" ".join(line.split()) for line in "".join(self.parts).split("\n"))
        return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def text(args):
    """Download HTML (or fallback PDF) text and figure metadata for selected papers."""
    folder = Path(args.run, "text")
    folder.mkdir(parents=True, exist_ok=True)
    client = Client()
    for paper_id in args.ids:
        if not NEW_ID.fullmatch(paper_id):
            raise ApartureError(f"{paper_id!r} is not a paper number such as 2612.00001.")
        try:
            page = client.get(f"https://arxiv.org/html/{paper_id}", PAGE_WAIT_S)
        except urllib.error.HTTPError:  # 404: arXiv has no HTML version.
            try:
                save_pdf(client, paper_id, folder)
            except urllib.error.HTTPError:
                print(f"{paper_id}: arXiv has neither an HTML version nor a PDF. Check the number.")
            continue
        parser = PaperText()
        parser.feed(page.decode("utf-8", "replace"))
        parser.close()
        words = len(parser.text().split())
        (folder / f"{paper_id}.txt").write_text(parser.text(), encoding="utf-8")
        save_json(folder / f"{paper_id}.json", parser.figures)
        print(f"{paper_id}: {words} words, {len(parser.figures)} figures")
        if words < SHORT_TEXT_WORDS:
            print("    That is short for a paper. Compare it with the page before you rely on it.")


def save_pdf(client, paper_id, folder):
    """Download a paper PDF and extract plain text with pdftotext when available."""
    pdf = folder / f"{paper_id}.pdf"
    txt = pdf.with_suffix(".txt")
    pdf.write_bytes(client.get(f"https://arxiv.org/pdf/{paper_id}", PAGE_WAIT_S))
    command = ["pdftotext", "-enc", "UTF-8", str(pdf), str(txt)]
    if shutil.which("pdftotext"):
        try:
            done = subprocess.run(command, check=False, timeout=60, capture_output=True)
        except subprocess.TimeoutExpired:
            txt.unlink(missing_ok=True)
            print(f"{paper_id}: pdftotext timed out. Read {pdf} with your own tool, and save its text beside it.")
            return
        if done.returncode == 0 and txt.is_file():
            words = len(txt.read_text(encoding="utf-8", errors="replace").split())
            print(f"{paper_id}: no HTML version. Saved the PDF and its text ({words} words).")
            if words < SHORT_TEXT_WORDS:
                print("    That is short for a paper. Compare it with the PDF before you rely on it.")
            return
        txt.unlink(missing_ok=True)
    print(f"{paper_id}: no HTML version. Read {pdf} with your own tool, and save its text beside it.")


# --- Checks -----------------------------------------------------------------


SUPERSCRIPTS = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺", "0123456789-+")
QUOTE_MARKS = str.maketrans(
    dict.fromkeys("\u2018\u2019\u201a\u2032", "'") | dict.fromkeys("\u201c\u201d\u201e\u2033", '"')
)
TEX_SYMBOLS = {
    "pm": "±",
    "times": "×",
    "sim": "~",
    "approx": "≈",
    "leq": "≤",
    "le": "≤",
    "geq": "≥",
    "ge": "≥",
}
TOKEN = re.compile(
    r"(?<![\w)\]])-\s*\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*|[\u0370-\u03ff]|[^\W\d_\u0370-\u03ff]+|[^\w\s]|_"
)


def tokens(value):
    """Splits text into numbers, words and symbols for comparison.

    A PDF, a web page and a copy differ in quotation marks, dashes, spacing,
    simple TeX and hyphens inside words, so those are unified. Numbers keep
    their signs, and exponents keep a "^".
    """

    def symbol(match):
        name = match.group(1)
        size = "SMALL" if name.islower() else "CAPITAL"
        try:
            return unicodedata.lookup(f"GREEK {size} LETTER {name.upper()}")
        except KeyError:
            return TEX_SYMBOLS.get(name, match.group())

    value = re.sub(r"(?<=\d)\\,(?=\d{3}(?!\d))", " ", value)  # 65\,536 in TeX is 65 536.
    value = re.sub("[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+", lambda m: "^" + m.group().translate(SUPERSCRIPTS), value)
    value = re.sub(r"\\([A-Za-z]+)", symbol, value)
    value = unicodedata.normalize("NFKC", value).translate(QUOTE_MARKS).replace("\u223c", "~")
    value = re.sub("[\u00ad${}]", "", value).replace("\u2014", " \u2014 ")
    value = re.sub("[\u2010-\u2013\u2212]", "-", value)
    value = re.sub(r"(?<=[^\W\d_])-\n?(?=[^\W\d_])", "", value)
    value = re.sub(r"(?<![\w.,^])\d{1,3}(?: \d{3})+(?!\d)", lambda m: m.group().replace(" ", ""), value)
    return [re.sub(r"\s", "", token) for token in TOKEN.findall(value)]


def contains(source, part):
    """Whether the words and numbers of `part` stand in a row in `source`."""
    text, wanted = tokens(source), tokens(part)
    size = len(wanted)
    return size > 0 and any(
        text[i : i + size] == wanted and text[i - 1 : i] != ["^"] for i in range(len(text) - size + 1)
    )


def loose_title(value):
    """Normalize a title for case- and punctuation-insensitive comparison."""
    value = unicodedata.normalize("NFKD", value).lower()
    return re.sub(r"[^a-z0-9]+", "", re.sub(r"\\[a-z]+", "", value))


def read_notes(path):
    """Reads the notes on one paper.

    The file opens with a few `key: value` lines between two `---` lines. The
    rest is the text that the page shows, without the part for the writer, which
    stands under `writer`.
    """
    parts = re.split(r"^---\s*$", path.read_text(encoding="utf-8-sig"), maxsplit=2, flags=re.MULTILINE)
    if len(parts) != 3 or parts[0].strip():
        raise ApartureError(
            f"{path.name} has to open with its `read` and `source` lines between two --- lines."
        )
    header = dict(re.findall(r"^(\w+):[ \t]*(.+?)[ \t]*$", parts[1], re.MULTILINE))
    if header.get("read") not in ("full", "part", "abstract"):
        raise ApartureError(f"{path.name} needs `read: full`, `read: part` or `read: abstract`.")
    if "minutes" in header:
        if not re.fullmatch(r"\d+", header["minutes"]):
            raise ApartureError(f"{path.name}: `minutes` must be a whole number.")
    text, writer = without_writer_part(parts[2])
    return {**header, "text": text, "writer": writer}


def without_writer_part(text):
    """The notes without the section "For the writer", up to the next section, and that section."""
    kept, left_out, level, in_code = [], [], 0, False
    for line in text.splitlines():
        in_code ^= line.lstrip().startswith("```")
        heading = None if in_code else re.match(r"(#{1,4}) +(\S.*)", line)
        if heading and (not level or len(heading.group(1)) <= level):
            is_for_writer = heading.group(2).strip(" #:*").casefold() == "for the writer"
            level = max(3, len(heading.group(1))) if is_for_writer else 0  # The other sections have ###.
        (left_out if level else kept).append(line)
    return "\n".join(kept).strip(), "\n".join(left_out).strip()


def quotes_in(text):
    """The quoted passages of a text: runs of lines that start with ">"."""
    blocks = re.findall(r"(?:^[ \t]*>.*(?:\n|$))+", text, re.MULTILINE)
    return [re.sub(r"^[ \t]*> ?", "", block, flags=re.MULTILINE).strip() for block in blocks]


SCALES = {"thousand": 3, "million": 6, "billion": 9, "trillion": 12}
SHORT_SCALES = {"k": 3, "M": 6, "B": 9}
# Directly attached k/M/B suffixes (e.g. "1.2M", "50k"), excluding spaced units ("70 K")
# and TeX subscripts or multi-letter units ("50M_\odot", "50Mpc").
SHORT_SCALE_VALUE = re.compile(r"(?<![\w.,])(\d+(?:,\d{3})*(?:\.\d+)?)([kMB])(?![^\W\d_]|_|\\)")
SMALL_NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]
SMALL_NUMBERS += ["eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen"]
SMALL_NUMBERS += ["seventeen", "eighteen", "nineteen", "twenty"]
TENS = {"twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"}
# A single digit counts as a result when one of these follows it.
UNITS = {"%", "percent", "times", "×", "σ", "sigma", "point", "points", "solar", "dex", "mag", "mas", "km"}
UNITS |= {"pc", "kpc", "Mpc", "yr", "Myr", "Gyr", "year", "years", "day", "days", "hours", "K", "GB"}
# Ways to write a unit, each with its power of ten, so that 0.47 Gyr is 470 Myr or 0.47 billion years.
MEASURES = {
    name: (unit, power)
    for unit, names in {
        "yr": {"yr": 0, "year": 0, "years": 0, "kyr": 3, "Myr": 6, "Gyr": 9},
        "pc": {"pc": 0, "parsec": 0, "parsecs": 0, "kpc": 3, "Mpc": 6, "Gpc": 9},
        "eV": {"eV": 0, "keV": 3, "MeV": 6, "GeV": 9, "TeV": 12},
        "Hz": {"Hz": 0, "kHz": 3, "MHz": 6, "GHz": 9},
    }.items()
    for name, power in names.items()
}
# What stands between a number and its unit in TeX, such as "0.47\\,{\\rm Gyr}".
SPACERS = {"\\", ",", ";", "rm", "mathrm", "text", "~"}
# Names such as GW231028, HD209458 or J2001-2903. In "SNR50" and "x12", the digits are a value.
NAME = r"(?<![\w\\])(?:J\d{4,}[\w.+\-\u2013\u2212]*|[^\W\d_]{2,}\d{4,}(?!\d*\.\d)[\w+\-\u2013\u2212]*)"


def measured(number, words, i):
    """The number at `i` as (unit, value in it), or None without a unit. "0.47 ± 0.05 Gyr" has one unit."""
    rest = [word for word in words[i + 1 : i + 9] if word not in SPACERS]
    if rest[:1] == ["±"] and re.fullmatch(r"\d+(\.\d+)?", "".join(rest[1:2])):
        rest = rest[2:]
    if rest and rest[0] in SCALES:
        number, rest = number.scaleb(SCALES[rest[0]]), rest[1:]
    unit, power = MEASURES.get(rest[0] if rest else "", (None, 0))
    return (unit, number.scaleb(power)) if unit else None


def numbers_in(text):
    """The numbers of a sentence that need a source.

    These are numbers of two digits or more, and single digits with a unit.
    Dates, arXiv numbers, figure marks, link addresses and names do not count.
    "1.2 million" is one number, and keeps its two digits.

    Returns:
        Pairs of a number and what `measured` says of it, such as 470 and
        ("yr", 470,000,000) for "470 Myr".
    """
    found = set()
    cleaned = re.sub(rf"\[\[.*?\]\]|\]\(.*?\)|{PAPER_NUMBER}|{SPOKEN_DATE}|{NAME}", " ", text)

    def take_short(match):
        number = Decimal(match.group(1).replace(",", "")).scaleb(SHORT_SCALES[match.group(2)])
        found.add((number, None))
        return " "

    words = tokens(SHORT_SCALE_VALUE.sub(take_short, cleaned))
    for i, word in enumerate(words):
        digits = word.lstrip("-").replace(",", "")
        after = words[i + 1] if i + 1 < len(words) else ""
        if re.fullmatch(r"\d+(\.\d+)?", digits) and (len(digits) > 1 or after in UNITS or after in SCALES):
            found.add((Decimal(digits).scaleb(SCALES.get(after, 0)), measured(Decimal(digits), words, i)))
    return found


def number_word(words, i):
    """The number word at `i`, or None. In "one hundred and twenty" and "twenty five", no word counts alone."""
    word, after = words[i].lower(), after_word(words, i)
    if word not in SMALL_NUMBERS:
        return None
    number = SMALL_NUMBERS.index(word) + 1
    before = [w.lower() for w in words[max(0, i - 2) : i]]
    if before[-1:] == ["and"]:
        before = [w for w in before[:-1] if w not in TENS]
    is_digit = after in SMALL_NUMBERS[:9]
    if after == "hundred" or (word in TENS and is_digit) or {*before[-1:]} & {"hundred", *SCALES}:
        return None
    if before and before[-1] in TENS and number < 10:
        return None
    return Decimal(number)


def after_word(words, i):
    """The word behind the one at `i`, in small letters."""
    return words[i + 1].lower() if i + 1 < len(words) else ""


def source_numbers(*texts):
    """Every number that a source states, in each way a briefing could tell it.

    "390M" and "1.2 × 10^6" also count as written out, "eleven" as 11, and a
    fraction such as 0.873 also as 87.3 percent. A number with a unit is there
    once more, as (unit, value).
    """
    found = set()
    for text in texts:
        for match in SHORT_SCALE_VALUE.finditer(text):
            found.add(Decimal(match.group(1).replace(",", "")).scaleb(SHORT_SCALES[match.group(2)]))
        words = tokens(text)
        for i, word in enumerate(words):
            digits = word.lstrip("-").replace(",", "")
            if small := number_word(words, i):
                found |= {small.scaleb(SCALES.get(after_word(words, i), 0)), measured(small, words, i)} - {None}
            if not re.fullmatch(r"\d+(\.\d+)?", digits):
                continue
            number, after = Decimal(digits), words[i + 1 : i + 5]
            found |= {number, measured(number, words, i)} - {None}
            if after and after[0] in SCALES:
                found.add(number.scaleb(SCALES[after[0]]))
            if after[:3] == ["×", "10", "^"] and re.fullmatch(r"-?\d{1,2}", "".join(after[3:])):
                found.add(number.scaleb(int(after[3])))
            if number < 1:
                found.add(100 * number)
    return found


def stated_in(number, known, unit=None):
    """Whether a number is among the known ones, or is one of them rounded.

    With a unit, the known numbers in that unit count, and otherwise the plain ones.

    Rounding goes to the last digit shown. Zeros at the end can be rounding
    too, as in 8,000 for 8,192, when that changes the number by 5% or less.
    """
    number = Decimal(number)
    last = Decimal(1).scaleb(number.as_tuple().exponent)
    last_nonzero = Decimal(1).scaleb(number.normalize().as_tuple().exponent)
    allowed = max(last / 2, min(last_nonzero / 2, number / 20))
    if unit:
        same = [k[1] for k in known if isinstance(k, tuple) and k[0] == unit]
    else:
        same = [k for k in known if not isinstance(k, tuple)]
    return any(abs(Decimal(k) - number) <= allowed for k in same)


def unsourced(told, known, sources, writer=""):
    """The problem of a text whose numbers have no source, as a list.

    Args:
        told: The text.
        known: What `source_numbers` found in its sources.
        sources: The words that name the sources in the message.
        writer: What the notes hold under "For the writer", which is no source.
    """

    def is_in(number, measure, known):
        return stated_in(number, known) or bool(measure and stated_in(measure[1], known, measure[0]))

    unknown = [(number, measure) for number, measure in numbers_in(told) if not is_in(number, measure, known)]
    if not unknown:
        return []

    def listed(found):
        return ", ".join(f"{number:,f}" for number in sorted({number for number, _ in found}))

    problem = f"numbers that are not in {sources}: {listed(unknown)}"
    aside = source_numbers(writer)
    misplaced = [pair for pair in unknown if is_in(*pair, aside)]
    if misplaced:
        problem += (
            f'. For {listed(misplaced)}, the notes have a number under "For the writer" alone, and that section does not count. '
            "If the number is right, write it above that section, with its place in the paper or as your own calculation"
        )
    return [problem]


PAPER_TEXTS = ("short", "pitch", "text", "more", "for_reader")


def check_paper(paper, record, notes, source, earlier_notes=""):
    """Lists what is wrong with one explained paper.

    Args:
        paper: The entry in briefing.json.
        record: The paper as arXiv lists it.
        notes: What `read_notes` returned, or None.
        source: The paper's saved text, or "".
        earlier_notes: Saved notes on the earlier papers that the entry names.

    Returns:
        A list of problems, and how the quotes were checked.
    """
    problems = [f"{field} is empty" for field in ("short", "pitch", "text") if not paper.get(field)]
    if notes is None:
        return [*problems, f"there is no RUN/notes/{paper['id']}.md"], "none"
    how, evidence = "matched", source
    if notes["read"] == "abstract":
        how, evidence = "abstract", record.get("abstract") or ""
    elif not source:
        how = "copied"
        if notes.get("source") != "browser":
            problems.append(f"its text is not saved as RUN/text/{paper['id']}.txt")
    quotes = quotes_in(notes["text"])
    if not quotes and notes["read"] != "abstract":
        problems.append("its notes hold no quote from the paper")
    layers = [str(paper.get(field) or "") for field in PAPER_TEXTS]
    for quote in [*quotes, *(quote for layer in layers for quote in quotes_in(layer))]:
        if sum(map(len, tokens(quote))) < MIN_QUOTE_CHARS:
            problems.append(f"a quote is shorter than {MIN_QUOTE_CHARS} characters: {quote!r}")
        elif how == "abstract" and not evidence:
            problems.append(f"a quote has no abstract in RUN/papers to compare it with: {quote[:60]!r}")
        elif evidence and not contains(evidence, quote):
            problems.append(f"a quote does not match the paper: {quote[:60]!r}")
    caption = str((paper.get("figure") or {}).get("caption") or "")
    known = source_numbers(notes["text"], source, record.get("abstract") or "", earlier_notes)
    told = "\n\n".join([*layers, caption])
    return problems + unsourced(told, known, "its notes or the paper", notes.get("writer", "")), how


def check_shape(briefing):
    """Lists the fields that do not have the form that the page needs."""
    problems = []

    def need(condition, message):
        if not condition:
            problems.append(message)

    def is_text(value):
        return isinstance(value, str) and bool(value.strip())

    def entries(holder, field, name):
        items = holder.get(field, [])
        good = isinstance(items, list) and all(isinstance(i, dict) and is_text(i.get("id")) for i in items)
        need(good, f"{name} is not a list of entries with an id")
        return items if good else []

    def texts(holder, fields, name):
        for field in fields:
            need(isinstance(holder.get(field) or "", str), f"{field} of {name} is not a text")

    if not isinstance(briefing, dict):
        return ["briefing.json is not an object"]
    for field in ("headline", "lede"):
        need(is_text(briefing.get(field)), f"{field} is empty")
    gaps = briefing.get("gaps", [])
    need(isinstance(gaps, list) and all(isinstance(gap, str) for gap in gaps), "gaps is not a list of texts")
    themes = briefing.get("themes")
    if not isinstance(themes, list) or not all(isinstance(theme, dict) for theme in themes):
        problems.append("themes is not a list of themes")
        themes = []
    for number, theme in enumerate(themes, 1):
        need(
            is_text(theme.get("title")) and is_text(theme.get("intro")),
            f"theme {number} needs title and intro",
        )
        need("papers" in theme, f"theme {number} has no papers")
        for paper in entries(theme, "papers", f"papers of theme {number}"):
            earlier = paper.get("earlier") or []
            good = isinstance(earlier, list) and all(is_text(i) for i in earlier)
            need(good, f"earlier of {paper['id']} is not a list of paper numbers")
            texts(paper, (*PAPER_TEXTS, "because"), paper["id"])
            figure = paper.get("figure")
            good = figure is None or (isinstance(figure, dict) and is_text(figure.get("id")))
            need(good, f"figure of {paper['id']} needs an id")
            texts(figure if good and figure else {}, ("caption",), paper["id"])
    for field in ("also", "missed", "visuals"):
        for entry in entries(briefing, field, field):
            texts(entry, ("line", "reason", "title", "note"), entry["id"])
    question = briefing.get("question")
    if question is not None:
        options = question.get("options") if isinstance(question, dict) else None
        need(
            isinstance(options, list) and options and is_text(question.get("text")),
            "question needs text and options",
        )
    edit = briefing.get("edit")
    if edit is not None:
        need(
            isinstance(edit, dict) and is_text(edit.get("replace")) and is_text(edit.get("why")),
            "edit needs replace and why",
        )
        need(
            isinstance(edit, dict) and edit.get("file") in EDITABLE_FILES,
            f"edit needs a file: {' or '.join(EDITABLE_FILES)}",
        )
    return problems


def edited(before, edit):
    """Returns a profile or a list of learned rules with a proposed edit made.

    An empty `replace` removes the text in `find`. The app has the same function in
    lib/memory/edits.js.
    """
    file, find, section = edit["file"], edit.get("find"), edit.get("section")
    replace = edit.get("replace")
    if not isinstance(replace, str) or not (replace.strip() or find):
        raise ApartureError("An edit needs non-empty replacement text.")
    if find:
        # A new text that holds the old one would be added a second time.
        if replace.strip() and find in replace and replace in before:
            raise ApartureError(f"{file} has the new text already.")
        if before.count(find) != 1:
            raise ApartureError(f"The text to replace stands in {file} {before.count(find)} times, not once.")
        if replace.strip():
            return before.replace(find, replace)
        start = before.index(find) + len(find) - len(find.lstrip())
        end = start + len(find.strip())
        line_start = before.rfind("\n", 0, start) + 1
        line_end = before.find("\n", end) + 1 or len(before)
        is_whole = re.fullmatch(r"[ \t]*([-*][ \t]+)?", before[line_start:start])
        if find.strip() and is_whole and not before[end:line_end].strip():
            return before[:line_start] + before[line_end:]
        return before.replace(find, "")
    if f"\n{edit['replace'].strip()}\n" in f"\n{before}\n":
        raise ApartureError(f"{file} has the new text already.")
    if section:
        heading = re.search(rf"^## {re.escape(section)}[ \t]*$", before, re.MULTILINE)
        if not heading:
            raise ApartureError(f"{file} has no heading `## {section}`.")
        return f"{before[: heading.end()]}\n{edit['replace']}{before[heading.end() :]}"
    if file == "learned.md":
        raise ApartureError("A new rule in learned.md needs a section.")
    return f"{before.rstrip()}\n\n{edit['replace']}\n"


MARK = re.compile(r"\[!(?:note|opinion)\]\s*")  # Opens a side note or an opinion.


def misplaced_marks(briefing):
    """The marks of side notes and opinions that the page would show as they stand."""
    problems = []
    for (where, field), text in review.texts_of(briefing).items():
        paragraphs = re.split(r"\n\s*\n", text)
        if field not in ("text", "more") and MARK.search(text):
            problems.append(f"{where}, `{field}`: only `text` and `more` can hold [!note] or [!opinion]")
        elif any(MARK.fullmatch(part.strip()) for part in paragraphs):
            problems.append(f"{where}, `{field}`: [!note] or [!opinion] needs its words in the same paragraph")
        elif any(found.start() for part in paragraphs for found in MARK.finditer(part.lstrip())):
            problems.append(f"{where}, `{field}`: [!note] or [!opinion] has to open a paragraph")
    return problems


def figure_marks(text):
    """The names in [[...]], first those the page draws, then the misplaced ones.

    The page draws a figure where a paragraph holds only its mark.
    """
    drawn, inside = [], []
    for paragraph in re.split(r"\n\s*\n", text):
        alone = re.fullmatch(r"\s*\[\[([\w.-]+)\]\]\s*", paragraph)
        if alone:
            drawn.append(alone.group(1))
        else:
            inside += re.findall(r"\[\[([\w.-]+)\]\]", re.sub(r"\$[^$]*\$", " ", paragraph))
    return drawn, inside


def check_figures(briefing, notes, visuals_html):
    """Checks that every figure exists, has its texts, and has one place."""
    problems, marks = [], []
    made = {visual["id"]: visual for visual in briefing.get("visuals", [])}

    def look(where, text, own=None):
        drawn, inside = figure_marks(text)
        marks.extend(drawn)
        problems.extend(f"{where}: [[{name}]] needs a paragraph of its own" for name in inside)
        for name in {*drawn} - {*made, own}:
            problems.append(f"{where}: [[{name}]] is neither in visuals nor this paper's figure")
        if own and own not in drawn:
            problems.append(f"{where}: figure {own} has no place. Put [[{own}]] in a paragraph of its own")
        elif own and drawn.count(own) > 1:
            problems.append(f"{where}: figure {own} is placed twice")

    look("opening", briefing["lede"])
    for number, theme in enumerate(briefing["themes"], 1):
        look(f"theme {number}", theme["intro"])
        for paper in theme["papers"]:
            note = notes.get(paper["id"], {}).get("text", "")
            texts = [str(paper.get("text") or ""), str(paper.get("more") or ""), note]
            look(paper["id"], "\n\n".join(texts), (paper.get("figure") or {}).get("id"))
    for name in made:
        if name not in marks:
            problems.append(f"figure {name} has no place. Put [[{name}]] in a paragraph of its own")
        elif marks.count(name) > 1:
            problems.append(f"figure {name} is placed twice")
    for name, visual in made.items():
        if not re.search(rf"\bid=[\"']{re.escape(name)}[\"']", visuals_html):
            problems.append(f"figure {name} is not in visuals.html")
        if not visual.get("title") or not visual.get("note"):
            problems.append(f"figure {name} needs a title, and a note on where its values come from")
    # An address without https: starts with // right after a quotation mark, "=" or "(".
    for url in re.findall(r"(?:https?:|(?<=[\"'`=(]))//[^\s\"'`<>)]+", visuals_html, re.IGNORECASE):
        if not re.match(r"(https?:)?//(www\.w3\.org|arxiv\.org)/", url):
            problems.append(f"visuals.html uses another site: {url}")
    for tag in ("script", "style"):
        opens = len(re.findall(rf"<{tag}\b", visuals_html, re.IGNORECASE))
        closes = len(re.findall(rf"</{tag}>", visuals_html, re.IGNORECASE))
        if opens != closes:
            problems.append(f"visuals.html has a {tag} element that does not close")
    return sorted(set(problems))


def check_briefing(briefing, papers, notes, sources, visuals_html, settings):
    """Checks the whole briefing.

    Returns:
        A list of problems, and a dict from paper number to how its quotes were
        checked.
    """
    problems, checks = check_shape(briefing), {}
    if problems:
        return problems, checks
    seen = set()
    # The texts that speak about several papers can use all notes and the abstracts of the listed papers.
    counts = [len(papers), sum(note["read"] != "abstract" for note in notes.values())]
    shared = [note["text"] for note in notes.values()] + [str(count) for count in counts]
    writer = "\n\n".join(note.get("writer", "") for note in notes.values())
    entries = [("theme", p) for theme in briefing["themes"] for p in theme["papers"]]
    entries += [(part, p) for part in ("also", "missed") for p in briefing.get(part, [])]
    for part, entry in entries:
        paper_id = entry["id"]
        where = f"{part} {paper_id}"
        if paper_id not in papers:
            problems.append(f"{where}: not one of today's papers")
            continue
        if paper_id in seen:
            problems.append(f"{where}: listed twice")
        seen.add(paper_id)
        abstract = papers[paper_id].get("abstract") or ""
        shared.append(abstract)
        if entry.get("title") and loose_title(entry["title"]) != loose_title(papers[paper_id]["title"]):
            problems.append(f"{where}: the title differs from arXiv's")
        if part == "theme":
            past = {
                i: settings["folder"] / "notes" / f"{memory.file_stem(i)}.md"
                for i in entry.get("earlier") or []
            }
            problems += [
                f"{where}: the memory has no notes on {i}" for i, f in past.items() if not f.exists()
            ]
            recalled = "\n".join(f.read_text(encoding="utf-8-sig") for f in past.values() if f.exists())
            found, checks[paper_id] = check_paper(
                entry, papers[paper_id], notes.get(paper_id), sources.get(paper_id, ""), recalled
            )
            shared.append(recalled)
            problems += [f"{where}: {problem}" for problem in found]
        else:
            line = str(entry.get("line" if part == "also" else "reason") or "")
            note = notes.get(paper_id, {})
            known = source_numbers(abstract, papers[paper_id]["title"], note.get("text", ""))
            found = unsourced(line, known, "its abstract or notes", note.get("writer", ""))
            problems += [f"{where}: {problem}" for problem in found]
            if not line:
                problems.append(f"{where}: no text")

    known = source_numbers(*shared)
    told = [("headline", briefing["headline"]), ("opening", briefing["lede"])]
    told += [(f"theme {n}", f"{t['title']}\n\n{t['intro']}") for n, t in enumerate(briefing["themes"], 1)]
    for where, text in told:
        problems += [
            f"{where}: {problem}" for problem in unsourced(text, known, "the notes or the abstracts", writer)
        ]
    known |= source_numbers(visuals_html)
    for visual in briefing.get("visuals", []):
        caption = f"{visual.get('title')}\n\n{visual.get('note')}"
        problems += [
            f"figure {visual['id']}: {problem}"
            for problem in unsourced(caption, known, "the notes, the abstracts or visuals.html", writer)
        ]

    edit = briefing.get("edit")
    if edit:
        try:
            edited((settings["folder"] / edit["file"]).read_text(encoding="utf-8-sig"), edit)
        except ApartureError as error:
            problems.append(f"edit: {error} Remove the edit once it is answered.")
    problems += check_figures(briefing, notes, visuals_html) + misplaced_marks(briefing)
    return problems, checks


# --- The page ---------------------------------------------------------------


def reuse_allowed(license_url):
    """Return True when a paper's license URL permits embedding a figure copy."""
    return bool(re.search(r"\bCC\b|creativecommons|public\s*domain", license_url or "", re.IGNORECASE))


# Each comment ends at its first "-->", so that a file with many comments takes no time.
SVG = re.compile(rb"\s*(?:<\?xml[^>]*>\s*)?(?:<!--(?:(?!-->).)*-->\s*|<!DOCTYPE[^>]*>\s*)*<svg\b", re.DOTALL)


def image_kind(image):
    """The kind of an image that a page can hold, or None. A drawing shown as an image runs no script."""
    if image.startswith(b"\x89PNG"):
        return "png"
    if image.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    drawing = image.removeprefix(b"\xef\xbb\xbf")
    return "svg+xml" if SVG.match(drawing) else None


def with_figure(client, paper, record, figures):
    """Replaces a figure's id with its image or its link."""
    wanted = paper.get("figure")
    if not wanted:
        return None
    if figures is None:  # The paper was read in a browser, so no file lists its figures.
        return {
            "id": wanted["id"],
            "caption": wanted.get("caption", ""),
            "label": wanted.get("label", "Figure"),
            "href": f"https://arxiv.org/html/{paper['id']}#{wanted['id']}",
        }
    found = next((f for f in figures if f["id"] == wanted["id"]), None)
    if found is None:
        raise ApartureError(f"{paper['id']} has no figure {wanted['id']} in its text file.")
    label = re.match(r"(Figure|Fig\.?|Table)\s*\w+", found["caption"])
    # A page gives an image's address as 2612.00001v1/x1.png or as x1.png.
    base = "https://arxiv.org/html/" + ("" if found["src"].startswith(paper["id"]) else f"{paper['id']}/")
    result = {
        "id": wanted["id"],
        "caption": wanted.get("caption", ""),
        "label": label.group() if label else "Figure",
        "href": f"https://arxiv.org/html/{paper['id']}#{wanted['id']}",
    }
    if reuse_allowed(record.get("license")):
        image_url = urllib.parse.urljoin(base, found["src"])
        try:
            _require_origin(image_url, ("https", "arxiv.org"), what="figure URL")
            image = client.get(
                image_url,
                PAGE_WAIT_S,
                max_bytes=MAX_FIGURE_BYTES,
                allowed_origin=("https", "arxiv.org"),
            )
        except (ApartureError, urllib.error.HTTPError) as error:
            print(f"{paper['id']}: the figure could not be fetched, so the page links to it ({error}).")
            return result
        kind = image_kind(image)
        if kind and len(image) <= MAX_FIGURE_BYTES:
            result["data"] = f"data:image/{kind};base64,{base64.b64encode(image).decode()}"
            result["license"] = record["license"]
    return result


def fill_template(template, data, visuals_html):
    """Puts the briefing and its visuals into the page."""
    encoded = json.dumps(data, ensure_ascii=False, allow_nan=False).replace("<", "\\u003c")
    if "[!(note|opinion)" not in template:  # The reader's own page, from before these marks.
        encoded = MARK.sub("", encoded)
    encoded = encoded.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    for name, content in (("DATA", encoded), ("VISUALS", visuals_html)):
        opening, closing = ("/* ", " */") if name == "DATA" else ("<!-- ", " -->")
        start = f"{opening}APARTURE-{name}-START{closing}"
        end = f"{opening}APARTURE-{name}-END{closing}"
        before, found, rest = template.partition(start)
        _, closed, after = rest.partition(end)
        if not (found and closed):
            raise ApartureError(f"The page template has lost its {name} markers.")
        template = f"{before}{start}\n{content}\n{end}{after}"
    return template


def name_run(run, folder, day):
    """Gives a run its id, which the page and the memory folder both use.

    The id is the newest announcement date, with -2 or -3 when another run has
    it. RUN/run.json keeps it, with a key that shows later that a saved run
    came from this run folder.
    """
    path = Path(run, "run.json")
    own = load_json(path) if path.exists() else {"run": day, "key": secrets.token_hex(4)}
    if memory.run_conflict(folder / "runs" / own["run"], own["key"]):
        own["run"] = memory.free_run_id(folder, day, own["key"])
    save_json(path, own)
    return own


def misplaced(briefing, papers, ungraded):
    """The problems with the reader's own papers, and with those that have no grade."""
    explained = {p["id"] for theme in briefing["themes"] for p in theme["papers"]}
    also, missed = ({p["id"] for p in briefing.get(part, [])} for part in ("also", "missed"))
    problems = []
    for paper_id in (i for i in papers if papers[i].get("own")):
        if paper_id in explained | missed or (paper_id not in also and paper_id not in ungraded):
            problems.append(f"{paper_id} is by the reader, so it belongs under `also` alone")
    gaps = " ".join(briefing.get("gaps") or [])
    for paper_id in ungraded:
        if paper_id in explained | also | missed:
            problems.append(f"{paper_id} has no grade, so it belongs in `gaps` alone")
        if paper_id not in gaps:
            problems.append(f"{paper_id} has no grade, and `gaps` does not name it")
    return problems


def cut_labels(visuals_file):
    """Draws the figures at the width of a phone and of a wide page, and lists the texts that are cut off or overlap.

    Returns:
        The problems, and remarks on overlaps and on what could not be drawn here.
    """
    if not visuals_file.exists():
        return [], []
    look = "so look at the figures in a browser, 360 pixels wide too."
    if not shutil.which("node"):
        return [], [f"Without Node, no code looks for cut labels, {look}"]
    script = SKILL_DIR / "scripts" / "figures.mjs"
    # The figures' scripts were written by a model that has read papers, so they get no way out of the page.
    guard = ["--disallow-code-generation-from-strings"]
    rights = ["--permission", f"--allow-fs-read={script.resolve()}", f"--allow-fs-read={visuals_file.resolve()}"]
    environment = {name: os.environ[name] for name in ("SYSTEMROOT",) if name in os.environ}

    def draw(flags):
        command = [shutil.which("node"), *flags, script.resolve(), visuals_file.resolve(), *map(str, CHART_WIDTHS)]
        return subprocess.run(command, capture_output=True, timeout=60, encoding="utf-8", env=environment)

    try:
        done = draw([*guard, *rights])
        if done.returncode == 9:  # A Node from before 22.13 does not know `--permission`.
            done = draw(guard)
        found = json.loads(done.stdout)
    except (subprocess.SubprocessError, OSError, ValueError):
        return [], [f"The figures could not be drawn here, {look}"]
    problems = [
        f"figure {cut['id']}: the text {cut['words']!r} leaves the frame when the figure is {cut['width']} pixels wide"
        for cut in found["problems"]
    ]
    remarks = [f"figure {f['id']} could not be drawn here ({f['why']}), {look}" for f in found["unseen"]]
    # The widths are estimates, so this is a remark and stops nothing.
    remarks += [
        f"figure {o['id']}: the texts {o['words'][0]!r} and {o['words'][1]!r} seem to overlap when the figure is "
        f"{o['width']} pixels wide, so look at it."
        for o in found["overlaps"]
    ]
    return problems, remarks


def checked_run(args):
    """Reads the run and makes every check by code.

    Returns:
        The parts of the run by name.

    Raises:
        ApartureError: If a check failed. The message lists every problem.
    """
    run = Path(args.run)
    day = load_day(run)
    papers = day["papers"]
    briefing = load_json(run / "briefing.json")
    settings = read_memory(args.memory)
    grades = load_grades(run, papers)
    notes = {p.stem: read_notes(p) for p in (run / "notes").glob("*.md")}
    sources = {p.stem: p.read_text(encoding="utf-8-sig") for p in (run / "text").glob("*.txt")}
    visuals_file = run / "visuals.html"
    visuals_html = visuals_file.read_text(encoding="utf-8-sig") if visuals_file.exists() else ""

    problems, checks = check_briefing(briefing, papers, notes, sources, visuals_html, settings)
    cut, remarks = cut_labels(visuals_file)
    problems += cut
    if not check_shape(briefing):
        problems += misplaced(briefing, papers, load_ungraded(run))
        parts = review.page_words(briefing)
        words, speed = sum(parts.values()), review.LENGTHS["wordsPerMinute"]
        most = round(settings["minutes"] * speed)
        shares = ", ".join(f"{count:,} in {name}" for name, count in parts.items())
        length = f"the open part of the page has {words:,} words, and {settings['minutes']} minutes hold {most:,}"
        if words >= most + speed / 2:  # The page rounds its minutes.
            problems.append(f"{length}. It has {shares}")
        else:
            remarks.append(f"{length[0].upper()}{length[1:]}.")
        remarks += [f"Over its length: {each}." for each in review.too_long(briefing)]
    if problems:
        also = "\nAlso:\n- " + "\n- ".join(remarks) if remarks else ""
        raise ApartureError("The briefing needs corrections:\n- " + "\n- ".join(problems) + also)
    for remark in remarks:
        print(remark)
    return {
        "run": run,
        "day": day,
        "briefing": briefing,
        "settings": settings,
        "grades": grades,
        "notes": notes,
        "sources": sources,
        "visuals_html": visuals_html,
        "checks": checks,
    }


def check(args):
    """Makes the checks by code, and prepares the ones by a helper (rules/checking.md)."""
    parts = checked_run(args)
    run, briefing = parts["run"], parts["briefing"]
    state = review.Review(run, briefing)
    if state.open:
        print(
            "The sentences behind these remarks stand as they were. Correct them, or answer a wrong remark in its "
            "file, and run `check` again:\n- " + "\n- ".join(state.open)
        )
    elif state.is_done:
        kept = f", {state.answered} of them answered without a change" if state.answered else ""
        print(f"Nothing is left to check. The checks made {state.remarks} remarks{kept}. Run `build`.")
    elif state.waiting and state.is_answered_in_part:
        print(f"Still waiting for {' and '.join(map(str, state.waiting))}.")
    else:
        folder = parts["settings"]["folder"].resolve()
        replaced = state.waiting and not state.is_current
        sheets = state.write_round(
            parts["day"]["papers"],
            parts["notes"],
            {paper_id: (run / "text" / f"{paper_id}.txt").resolve() for paper_id in parts["sources"]},
            folder / "profile.md",
            {record["id"]: described(record, folder) for record in remembered(folder, parts["day"]["again"])},
        )
        if replaced:
            print("A text changed since the last sheets, so these replace them:")
        else:
            print("Give each of these sheets to a helper, as rules/checking.md says:")
        for sheet in sheets:
            print(f"  {sheet}, about {len(sheet.read_text(encoding='utf-8')) // 4000 + 1},000 tokens")


def require_review(run, briefing):
    """Raises ApartureError unless every text was checked by a helper as it stands."""
    if not review.Review(run, briefing).is_done:
        raise ApartureError(
            "The briefing was not checked as it stands now. Run `check`, and follow rules/checking.md until "
            "it says that nothing is left."
        )


def reader_texts(folder):
    """The profile and the learned rules, for the part of the page that shows them."""
    texts = {}
    for key, name in (("text", "profile.md"), ("rules", "learned.md")):
        file = folder / name
        texts[key] = file.read_text(encoding="utf-8-sig").strip() if file.exists() else ""
    return texts


def build(args):
    """Render the page of a briefing that passed every check, with the figures that a license allows."""
    parts = checked_run(args)
    run, day, briefing, settings = (parts[name] for name in ("run", "day", "briefing", "settings"))
    grades, notes, sources, checks = (parts[name] for name in ("grades", "notes", "sources", "checks"))
    visuals_html, papers = parts["visuals_html"], day["papers"]
    require_review(run, briefing)

    run_id = name_run(run, settings["folder"], day["through"])["run"]
    client = Client()

    def complete(entry):
        paper_id = entry["id"]
        fit, strength, *_ = grades[paper_id]
        full = {
            **entry,
            "title": papers[paper_id]["title"],
            "authors": short_authors(papers[paper_id]),
            "fit": fit,
            "strength": strength,
            "read": "abstract",
        }
        if paper_id in checks:
            own = notes[paper_id]
            figures_file = run / "text" / f"{paper_id}.json"
            figures = load_json(figures_file) if figures_file.exists() else None
            full.update(read=own["read"], minutes=int(own.get("minutes", 0)), notes=own["text"])
            full["html"] = figures is not None or own.get("html", "yes") == "yes" and paper_id not in sources
            full["figure"] = with_figure(client, entry, papers[paper_id], figures)
        return full

    data = {
        **briefing,
        "run": run_id,
        "again": day["again"],
        "date": day["through"],
        "covers": {key: day[key] for key in ("from", "through", "categories")},
        "addedLater": day["addedLater"],
        "counts": {
            "screened": len(papers),
            "read": sum(note["read"] != "abstract" for note in notes.values()),
        },
        "themes": [
            {**theme, "papers": [complete(p) for p in theme["papers"]]} for theme in briefing["themes"]
        ],
        **{part: [complete(p) for p in briefing.get(part, [])] for part in ("also", "missed")},
        "all": [[i, papers[i]["title"], *grades.get(i, (None, None, "No grade.", ""))] for i in papers],
        "profile": reader_texts(settings["folder"]),
    }
    template_file = SKILL_DIR / "page" / "template.html"
    if settings["template"]:
        template_file = settings["folder"] / settings["template"]
    page = run / f"aparture-{run_id}.html"
    page.write_text(
        fill_template(template_file.read_text(encoding="utf-8-sig"), data, visuals_html),
        encoding="utf-8",
        newline="\n",
    )
    counts = {how: list(checks.values()).count(how) for how in ("matched", "copied", "abstract")}
    print(f"Every check passed. The page is {page}")
    print(
        f"Quotes were matched to the saved text of {counts['matched']} papers and to the abstract of "
        f"{counts['abstract']}. Code could not check the quotes of {counts['copied']} read in a browser."
    )


# --- Earlier papers, saving and reactions -----------------------------------


def related(args):
    """Prints the earlier papers closest to papers of this run."""
    day = load_day(args.run)
    papers = day["papers"]
    earlier = recall.Memory(remembered(args.memory, day["again"]))
    for paper_id in args.ids:
        if paper_id not in papers:
            raise ApartureError(f"{paper_id} is not one of today's papers.")
        print(f"\n{paper_id} {papers[paper_id]['title']}")
        found = earlier.similar(papers[paper_id], limit=5)
        if not found:
            print("  No earlier paper is close to it.")
        for score, record in found:
            print(f"  {score:.2f} {described(record, Path(args.memory))}")


def save(args):
    """Saves the run in the memory folder, by the rules in FORMAT.md."""
    run = Path(args.run)
    settings = read_memory(args.memory)
    folder = settings["folder"]
    day = load_day(run)
    grades = load_grades(run, day["papers"])
    briefing = load_json(run / "briefing.json")
    require_review(run, briefing)
    notes = {p.stem: read_notes(p) for p in (run / "notes").glob("*.md")}
    shown = {p["id"] for theme in briefing["themes"] for p in theme["papers"]}
    rated = {record["id"] for record in remembered(folder) if record["reactions"]}
    lines = []
    for paper_id, paper in day["papers"].items():
        fit, strength, reason, strength_reason = grades.get(paper_id, (None, None, "", ""))
        has_abstract = fit is None or fit >= SHORTLIST_MIN_FIT
        line = {
            "id": paper_id,
            "title": paper["title"],
            "authors": saved_authors(paper),
            "categories": paper.get("categories", []),
            "abstract": (paper.get("abstract") or None) if has_abstract else None,
            "verdict": None,
            "grades": None if fit is None else {"scale": "fit-strength", "fit": fit, "strength": strength},
            "summary": "",
            "reason": reason,
            **({"strengthReason": strength_reason} if strength_reason else {}),
            "read": notes.get(paper_id, {}).get("read") == "full",
            "shown": paper_id in shown,
        }
        because = [i for i in dict.fromkeys(NEW_ID.findall(reason)) if i in rated and i != paper_id]
        lines.append({**line, "because": because} if because else line)
    # The page already shows the id that `build` chose. When another run has taken it, save_run refuses.
    chosen = run / "run.json"
    own = load_json(chosen) if chosen.exists() else name_run(run, folder, day["through"])
    run_id = own["run"]
    missed = [] if day["again"] else [c for c in settings["categories"] if c not in day["complete"]]
    unread = [] if day["again"] else unread_dates(day, settings["covered"])
    # Stopping short of what was missed makes the next run ask for it again.
    before = date.fromisoformat(min([day["from"], *unread])) - timedelta(days=1)
    record = {
        **own,
        "form": "skill",
        "screened": len(day["papers"]),
        "coveredThrough": before.isoformat() if missed or unread else day["through"],
        "categories": day["categories"],
        "models": {"all": args.model},
        "gaps": briefing.get("gaps", []),
        "source": None,
        **({"addedLater": day["addedLater"]} if day["addedLater"] else {}),
    }
    if day["again"]:
        # The first run knows how far it got. This one asked for the papers of that run alone.
        first = load_json(folder / "runs" / day["again"] / "run.json")
        record |= {"again": day["again"], **{field: first[field] for field in ("coveredThrough", "categories")}}

    def note_check(note):
        if note["read"] == "abstract" or note.get("source") == "browser":
            return "Its claims were not checked against the paper."
        return "The numbers used in the briefing were checked against these notes."

    texts = {
        i: f"# {day['papers'][i]['title']}\n\narXiv:{i}. Run {run_id}, model {note.get('model', args.model)}. "
        f"Read: {note['read']}. {note_check(note)}"
        f"\n\n{note['text']}"
        for i, note in notes.items()
        if i in day["papers"]
    }
    try:
        memory.save_run(folder, record, lines, texts, {"format": "briefing-2", **briefing})
    except FileExistsError as error:
        raise ApartureError(
            f"{error}. Run `build` again. It gives this run and its page another id."
        ) from None
    print(f"Saved run {run_id}: {len(lines)} papers, {len(texts)} notes and the briefing in {folder}.")
    if missed:
        print(f"{', '.join(missed)} could not be read in full, so the next run covers these dates again.")
    if unread:
        print(f"No page was read for {', '.join(unread)}, so the next run starts there again.")


def saved_authors(paper):
    """The first authors, and `et al.` when there are more."""
    named = paper.get("authors", [])[:MAX_AUTHORS]
    return [*named, "et al."] if author_total(paper) > len(named) else named


PAGE_ACTIONS = {"star": "star", "skip": "dismiss", "knew": "already-knew"}
PAGE_ACTIONS |= {"unstar": "unstar", "unskip": "undismiss"}
# A star takes back an earlier skip of the same paper, and a skip an earlier star.
TAKES_BACK = {"star": "undismiss", "dismiss": "unstar"}


def read_reactions(text):
    """Turns the text from the page's button into reactions.

    Returns:
        The briefing's date, its run (None in the text of older pages), the
        reactions without time and source, and the lines that could not be read.
    """
    found = re.search(r"aparture briefing of (\d{4}-\d\d-\d\d)(?:, run (\d{4}-\d\d-\d\d(?:-\d+)?))?", text)
    if not found:
        raise ApartureError("The text does not start with the line that names the briefing's date.")
    events, unread = [], []
    for line in filter(None, map(str.strip, text[found.end() :].removeprefix(":").splitlines())):
        note = re.fullmatch(r"note: (.+)", line)
        paper = re.fullmatch(r"(star|skip|knew|unstar|unskip|note|read) \d+ \(([^()\s]+)\)(?:: (.+))?", line)
        edit = re.fullmatch(r"(accept|decline)\b.*?\bthe profile edit\b[:.]? ?(.*)", line, re.IGNORECASE)
        answer = re.fullmatch(r'answer to "(.+)": (.+)', line)
        if paper:
            action, paper_id, words = paper.groups()
            if action == "note" and not words:
                unread.append(line)
                continue
            if action == "skip" and words:
                # The reason belongs to the skip, so that both are taken back together.
                events.append({"type": PAGE_ACTIONS[action], "id": paper_id, "text": words})
                continue
            if action in PAGE_ACTIONS:
                events.append({"type": PAGE_ACTIONS[action], "id": paper_id})
            if action == "read":
                words = "Asked to have this paper read in full."
            if words:
                events.append({"type": "comment", "id": paper_id, "text": words})
        elif note:
            events.append({"type": "comment", "text": note.group(1)})
        elif edit:
            decision = {"type": "proposal-decision", "proposal": "p1", "decision": edit.group(1).lower()}
            events.append({**decision, "text": edit.group(2)} if edit.group(2) else decision)
        elif answer:
            events.append({"type": "answer", "question": answer.group(1), "answer": answer.group(2)})
        else:
            unread.append(line)
    return *found.groups(), events, unread


def run_of(folder, day):
    """The run behind a page that names only its announcement date."""
    names = memory.finished_runs(folder)
    dated = [n for n in names if load_json(folder / "runs" / n / "run.json").get("coveredThrough") == day]
    dated = dated or [n for n in names if n.startswith(day)]
    # A later run repeats an earlier date when it could not read a category.
    return dated[0] if dated else None


def changes(event, saved):
    """What to add to the folder for one reaction: nothing when it already holds.

    A page sends its whole state each time, so most reactions come again.

    Args:
        event: A reaction with its run.
        saved: Every reaction so far, oldest first.

    Returns:
        The events to add. A star or skip that replaces the other one takes
        that one back first.
    """
    kind = event["type"]
    if kind in PAGE_ACTIONS.values():
        marks = memory.standing_reactions(saved).get(event["id"], [])
        standing = {mark["type"] for mark in marks}
        if kind in memory.UNDOES:
            return [event] if memory.UNDOES[kind] in standing else []
        # A skip with a new reason replaces the one before. In older folders the reason
        # is a comment, so the texts of all marks are compared.
        words = event.get("text")
        if kind in standing and (not words or any(mark.get("text") == words for mark in marks)):
            return []
        undo = TAKES_BACK.get(kind)
        if memory.UNDOES.get(undo) not in standing:
            return [event]
        taken_back = {**event, "type": undo}
        taken_back.pop("text", None)
        return [taken_back, event]
    about = ("type", "run", "id", "question", "proposal")
    same = [e for e in saved if all(e.get(k) == event.get(k) for k in about)]
    if kind != "comment":  # The latest answer or decision counts.
        same = same[-1:]
    said = {"comment": "text", "answer": "answer", "proposal-decision": "decision"}[kind]
    return [] if any(e.get(said) == event[said] for e in same) else [event]


def now_utc():
    """The time in the form that `feedback.jsonl` uses."""
    # Fractions keep apart two equal reactions to one paper within a second.
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def react(args):
    """Saves reactions, and skips those that the folder already holds."""
    text_in = Path(args.file).read_text(encoding="utf-8-sig") if args.file else sys.stdin.read()
    day, run_id, events, unread = read_reactions(text_in)
    folder = read_memory(args.memory)["folder"]
    run_id = run_id or run_of(folder, day)
    stamp = now_utc()
    new = []
    for event in events:
        added = changes({"run": run_id, **event}, memory.read_events(folder))
        for change in added:
            memory.add_event(folder, {"at": stamp, "source": "chat" if args.chat else "page", **change})
        new += added[-1:]
    already = len(events) - len(new)
    print(f"Saved {len(new)} reactions to the briefing of {run_id or day}. {already} were already saved.")
    if any(event.get("decision") == "accept" for event in new):
        print("The reader accepted the profile edit. Run `apply` to make it.")
    if run_id not in memory.finished_runs(folder):
        print("The memory folder does not hold that run yet. Save it with `save`.")
    for line in unread:
        print(f"Not understood, so save it as a comment by hand: {line}")


def apply(args):
    """Makes the profile edit of a run's briefing, after the reader accepted it."""
    folder = read_memory(args.memory)["folder"]
    events = [e for e in memory.read_events(folder) if e["run"] and e.get("proposal") == "p1"]
    latest = {e["run"]: e for e in events}
    accepted = [e["run"] for e in events if e is latest[e["run"]] and e.get("decision") == "accept"]
    if not accepted:
        raise ApartureError("The reader has not accepted an edit, or it is already applied.")
    run_id = accepted[-1]
    edit = load_json(folder / "runs" / run_id / "briefing.json").get("edit")
    if not edit:
        raise ApartureError(f"The briefing of {run_id} proposed no edit.")
    check_editable(edit)
    try:
        make_edit(folder, edit)
    except ApartureError as error:
        kind, message = "proposal-stale", f"{error} {edit['file']} has changed since, so the edit was not made."
    else:
        kind, message = "proposal-applied", f"Changed {edit['file']}, as the briefing of {run_id} proposed."
    memory.add_event(folder, {"at": now_utc(), "run": run_id, "source": "chat", "type": kind, "proposal": "p1"})
    print(message)


def check_editable(edit):
    """Raises ApartureError unless an edit names the profile or the learned rules."""
    if edit.get("file") not in EDITABLE_FILES:
        raise ApartureError(f"The edit has to name its file: {' or '.join(EDITABLE_FILES)}.")


def make_edit(folder, edit):
    """Changes the profile or the learned rules, and keeps a replaced profile."""
    path = folder / edit["file"]
    before = path.read_text(encoding="utf-8-sig")
    after = edited(before, edit)
    if path.name == "profile.md":
        keep = memory.free_name(folder / "profile-history", date.today().isoformat())
        memory.write_text(keep, before)
    memory.write_text(path, after)


def change(args):
    """Makes one change that the reader agreed to in the chat, or records a no."""
    folder = read_memory(args.memory)["folder"]
    edit = load_json(args.file)
    check_editable(edit)
    find, replace = edit.get("find"), edit.get("replace")
    if not isinstance(replace, str) or not (replace.strip() or find):
        raise ApartureError("The change needs its new text in `replace`, or the text to remove in `find`.")
    text = replace if replace.strip() else f"Remove: {find}"
    if args.declined:
        decision, message = "decline", f"Noted that the reader declined it: {text}"
    else:
        make_edit(folder, edit)
        decision, message = "accept", f"Changed {edit['file']}."
    event = {"at": now_utc(), "run": None, "source": "chat", "type": "proposal-decision", "proposal": "chat"}
    memory.add_event(folder, {**event, "decision": decision, "text": text})
    print(message)


def closeout(args):
    """Shows what the memory folder holds of a run, and what still waits.

    Raises:
        ApartureError: If the folder does not hold the run as it is now.
    """
    folder, run = read_memory(args.memory)["folder"], Path(args.run)
    own = load_json(run / "run.json")
    run_id, place = own["run"], folder / "runs" / own["run"]
    saved = load_json(place / "run.json") if (place / "run.json").exists() else {}
    if not own.get("key") or saved.get("key") != own["key"]:
        raise ApartureError(f"The memory folder does not hold run {run_id}. Save it with `save`.")
    briefing = load_json(place / "briefing.json")
    if briefing != {"format": "briefing-2", **load_json(run / "briefing.json")}:
        raise ApartureError(f"The briefing of {run_id} changed after it was saved. Run `build` and `save` again.")
    print(f"{folder} holds run {run_id}: {saved['screened']} papers and the briefing.")

    events = [e for e in memory.read_events(folder) if e["run"] == run_id]
    counts = Counter(e["type"] for e in events)
    listed = ", ".join(f"{n} {kind}" for kind, n in counts.items())
    print(f"Reactions to it: {listed or 'none'}.")
    latest = next((e for e in reversed(events) if e.get("proposal") == "p1"), None)
    if briefing.get("edit") and latest is None:
        print(f"The reader has not answered the proposed edit: {briefing['edit']['replace']}")
    elif latest and latest.get("decision") == "accept":
        print("The reader accepted the proposed edit, and it is not made yet. Run `apply`.")
    if briefing.get("question") and not counts["answer"]:
        print(f"The reader has not answered the question: {briefing['question']['text']}")
    problems = memory.check(folder)
    print(f"Problems in the folder: {'; '.join(problems[:5]) or 'none'}.")

    # File times cannot tell what the run changed, because reactions are saved before it starts.
    print("The files of this run, for a folder that is kept elsewhere too:")
    notes = sorted((run / "notes").glob("*.md"))
    paths = [*sorted(place.iterdir()), *(folder / "notes" / path.name for path in notes)]
    for path in paths:
        if path.is_file():
            print(f"  {path.relative_to(folder).as_posix()}")


def main():
    """Parse CLI arguments and execute the requested aparture subcommand."""
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    commands = parser.add_subparsers(dest="command", required=True)
    descriptions = {
        "fetch": "Fetch new arXiv papers and attach closest earlier papers.",
        "split": "Halve a group of abstracts that a model declined to grade.",
        "shortlist": "List top graded papers from the current run for ranking.",
        "text": "Download full text (HTML or PDF) for the named paper IDs.",
        "related": "List earlier papers similar to the named paper IDs.",
        "check": "Check a briefing by code, and prepare the checks by a helper.",
        "build": "Validate briefing.json and build the standalone HTML page.",
        "save": "Save a completed run and its notes into the memory folder.",
        "react": "Append reactions pasted from a briefing page or file.",
        "apply": "Apply the latest accepted profile or rules edit.",
        "change": "Make a change to the profile or the rules agreed in the chat.",
        "closeout": "Show what the memory folder holds of a run, and what waits.",
    }
    actions = (fetch, split, shortlist, text, related, check, build, save, react, apply, change, closeout)
    for action in actions:
        name = action.__name__
        summary = descriptions[name]
        command = commands.add_parser(name, help=summary, description=summary)
        command.set_defaults(action=action)
        if name not in ("react", "apply", "change"):
            command.add_argument("--run", required=True, help="folder for this run")
        if name not in ("split", "shortlist", "text"):
            command.add_argument("--memory", required=True, help="the reader's memory folder")
        if name == "fetch":
            which = command.add_mutually_exclusive_group()
            which.add_argument("--latest", action="store_true", help="cover the newest announcement alone")
            which.add_argument("--again", metavar="RUN-ID", help="read the papers of a finished run once more")
        if name == "split":
            command.add_argument("group", help="the name of a file in RUN/groups, without .md")
        if name in ("text", "related"):
            command.add_argument("ids", nargs="+", help="paper numbers")
        if name == "save":
            command.add_argument("--model", required=True, help="the model that wrote the briefing")
        if name == "change":
            command.add_argument("file", help="a JSON file with file, find, section and replace")
            command.add_argument("--declined", action="store_true", help="record that the reader said no")
        if name == "react":
            command.add_argument("file", nargs="?", help="a file with the text, or standard input")
            command.add_argument("--chat", action="store_true", help="the reader said it in the chat")
    args = parser.parse_args()
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        if isinstance(stream, io.TextIOWrapper):
            stream.reconfigure(encoding="utf-8")
    try:
        args.action(args)
    except (ApartureError, OSError, ValueError) as error:
        sys.exit(f"{error}")


if __name__ == "__main__":
    memory.run_script(main)
