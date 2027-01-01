"""One run from fetch to reactions, and the rules of the memory folder."""

import os
import subprocess
import sys
import time
import types
from datetime import date, timedelta
from pathlib import Path

import pytest
from test_aparture import (
    DAY,
    NOTES,
    Fake,
    ap,
    make_memory,
    make_run,
    oai,
    oai_error,
    page_data,
    rec,
    run_fetch,
)

memory = ap.memory
STAR = {
    "at": "2026-12-24T10:00:00Z",
    "run": "2026-12-24",
    "source": "chat",
    "type": "star",
    "id": "2612.00001",
}


def react(folder, lines, header="2026-12-24, run 2026-12-24"):
    """Saves a message from the page, and returns the types of the new reactions."""
    before = len(memory.read_events(folder))
    file = folder.parent / "message.txt"
    file.write_text(f"My reactions to the aparture briefing of {header}:\n{lines}\n")
    ap.react(types.SimpleNamespace(memory=folder, file=file, chat=False))
    events, _ = memory.parse_jsonl(folder / "feedback.jsonl")
    return [event["type"] for event in events[before:]]


def standing(folder, paper_id="2612.00001"):
    return [e["type"] for e in memory.standing_reactions(memory.read_events(folder)).get(paper_id, [])]


def with_edit(args, briefing, **edit):
    briefing["edit"] = {"file": "profile.md", "find": "stars", "replace": "galaxies", "why": "w", **edit}
    ap.save_json(args.run / "briefing.json", briefing)


# --- The run's id ---


def test_page_reactions_and_edit_use_the_run_that_was_saved(tmp_path):
    (tmp_path / "other").mkdir()
    first, briefing = make_run(tmp_path / "other")
    with_edit(first, briefing, replace="planets")
    args, briefing = make_run(tmp_path)
    with_edit(args, briefing)
    args.memory = first.memory
    for run in (first, args):
        ap.build(run)
        ap.save(run)
    data = page_data(args.run / "aparture-2026-12-24-2.html")
    assert (data["run"], data["date"]) == ("2026-12-24-2", "2026-12-24")
    react(args.memory, "star 1 (2612.00001)")
    assert memory.read_events(args.memory)[-1]["run"] == "2026-12-24"
    react(args.memory, "accept the profile edit: x", f"{data['date']}, run {data['run']}")
    ap.apply(args)
    assert (args.memory / "profile.md").read_text() == "I like galaxies.\n"
    assert [p.read_text() for p in args.memory.glob("profile-history/*")] == ["I like stars.\n"]


def test_an_older_page_with_only_a_date_finds_its_run(tmp_path):
    """The last run covers no further than the one before, because a category failed."""
    folder = make_memory(tmp_path, covered="2026-12-23")
    for name, through in (
        ("2026-12-24", "2026-12-23"),
        ("2026-12-26", "2026-12-24"),
        ("2026-12-27", "2026-12-24"),
    ):
        run = ap.load_json(folder / "runs/2026-12-23/run.json")
        memory.save_run(folder, {**run, "run": name, "coveredThrough": through}, [], {})
    react(folder, "star 1 (2612.00001)", "2026-12-24")
    assert memory.read_events(folder)[0]["run"] == "2026-12-26"


def test_a_run_can_be_saved_again_after_another_full_read(tmp_path):
    args, briefing = make_run(tmp_path)
    ap.build(args)
    ap.save(args)
    (args.run / "notes/2612.00003.md").write_text(NOTES)
    (args.run / "text/2612.00003.txt").write_text((args.run / "text/2612.00001.txt").read_text())
    briefing["also"] = []
    briefing["themes"][0]["papers"].append({"id": "2612.00003", "short": "s", "pitch": "p", "text": "t"})
    ap.save_json(args.run / "briefing.json", briefing)
    ap.build(args)
    ap.save(args)
    assert memory.finished_runs(args.memory) == ["2026-12-24"]
    assert [p["id"] for p in memory.read_papers(args.memory, "2026-12-24") if p["read"]] == [
        "2612.00001",
        "2612.00003",
    ]
    assert (args.memory / "notes/2612.00001.md").read_text().count("72.7 for 78") == 1


def test_save_names_the_model_that_read_a_paper(tmp_path):
    """A second model can read a paper that the first one declined."""
    args, _ = make_run(tmp_path)
    notes = args.run / "notes/2612.00002.md"
    notes.write_text(notes.read_text().replace("read: abstract", "read: abstract\nmodel: second-model"))
    ap.build(args)
    args.model = "first-model"
    ap.save(args)
    first, second = ((Path(args.memory) / f"notes/2612.0000{k}.md").read_text() for k in (1, 2))
    assert "model first-model. Read: full." in first
    assert "model second-model. Read: abstract." in second and "\nmodel:" not in second


def test_a_run_saved_again_replaces_its_own_reading(tmp_path):
    def add(day, words):
        memory.add_reading(
            tmp_path, "2612.00001", f"# The 2019-07-02 eclipse\n\nRun {day}, model x\n\n{words}", day
        )

    for day, words in (("2026-12-24", "draft"), ("2026-12-24-2", "other"), ("2026-12-24", "final")):
        add(day, words)
    text = (tmp_path / "notes/2612.00001.md").read_text()
    assert "draft" not in text and text.count("# The") == 2 and "other" in text and "final" in text


def test_new_papers_in_the_same_folder_make_a_new_run(tmp_path, monkeypatch):
    run_fetch(tmp_path, monkeypatch, [oai(*DAY)], covered="2026-12-23")
    run, folder = tmp_path / "run", tmp_path / "m"
    first = ap.name_run(run, folder, "2026-12-25")
    assert ap.name_run(run, folder, "2026-12-25") == first
    monkeypatch.setattr(ap, "Client", lambda: Fake([oai(*DAY)]))
    ap.fetch(types.SimpleNamespace(run=run, memory=folder, latest=False, again=None))
    assert ap.name_run(run, folder, "2026-12-25")["key"] != first["key"]


# --- Coverage ---


TWO = ("astro-ph.GA", "stat.ME")


def save_quickly(run, folder):
    """Saves a run whose papers all have low grades, and returns its run.json."""
    ap.save_json(run / "grades/1.json", [[i, 1, 1, "x"] for i in ap.load_day(run)["papers"]])
    ap.save_json(run / "briefing.json", {"headline": "h", "lede": "l", "themes": []})
    ap.save(types.SimpleNamespace(run=run, memory=folder, model="test"))
    return ap.load_json(folder / "runs" / memory.finished_runs(folder)[-1] / "run.json")


def test_a_quiet_category_is_covered(tmp_path, monkeypatch):
    run_fetch(
        tmp_path, monkeypatch, [oai(*DAY), oai_error("noRecordsMatch")], categories=TWO, covered="2026-12-23"
    )
    saved = save_quickly(tmp_path / "run", tmp_path / "m")
    assert (saved["coveredThrough"], saved["categories"]) == ("2026-12-25", list(TWO))


@pytest.mark.parametrize(
    "answer",
    [
        b"<html><body>Down for maintenance</body></html>",
        oai_error("badArgument"),
    ],
)
def test_a_category_that_fails_ends_the_fetch(tmp_path, monkeypatch, answer):
    with pytest.raises(ap.ApartureError, match="^stat.ME: arXiv"):
        run_fetch(tmp_path, monkeypatch, [oai(*DAY), answer], categories=TWO, covered="2026-12-23")
    assert not (tmp_path / "run").exists()


@pytest.mark.parametrize("screened", [(), ("2612.35000", "2612.37742")])
def test_a_page_that_a_browser_could_not_read_is_covered_by_the_next_run(tmp_path, monkeypatch, screened):
    folder, run = make_memory(tmp_path, TWO, screened and "2026-12-23", screened), tmp_path / "run"
    pages = [("2026-12-24", TWO[0], DAY[2:7]), ("2026-12-24", TWO[1], []), ("2026-12-25", TWO[0], DAY[7:])]
    for number, (day, category, records) in enumerate(pages):
        papers = ap.parse_records(oai(*records))[0]
        part = {"from": day, "through": day, "categories": [category], "papers": papers}
        ap.save_json(run / f"papers/{number}.json", part)
    assert save_quickly(run, folder)["coveredThrough"] == "2026-12-23"

    lost = rec("2612.38500", "2026-12-25", "Wed, 23 Dec 2026 10:00:00 GMT", versions=2)
    monkeypatch.setattr(ap, "Client", lambda: Fake([oai(*DAY), oai(*DAY, lost)]))
    ap.fetch(types.SimpleNamespace(run=tmp_path / "next", memory=folder, latest=False, again=None))
    found = ap.load_day(tmp_path / "next")["papers"]
    assert list(found) == ["2612.38500"] and "late" not in found["2612.38500"]


@pytest.mark.parametrize(
    ("covered", "read", "through"),
    [
        ("2026-12-21", ("2026-12-23",), "2026-12-21"),  # No page for the 22nd.
        ("2026-12-21", ("2026-12-22", "2026-12-24"), "2026-12-21"),
        ("2026-12-21", ("2026-12-22", "2026-12-23"), "2026-12-23"),
        ("2026-12-18", ("2026-12-21",), "2026-12-21"),  # A weekend has no announcement.
        ("2026-06-01", ("2026-12-23",), "2026-11-25"),
        (None, ("2026-12-23",), "2026-12-23"),
    ],
)
def test_a_date_without_any_page_is_covered_by_the_next_run(tmp_path, capsys, covered, read, through):
    folder, run = make_memory(tmp_path, covered=covered), tmp_path / "run"
    for number, day in enumerate(read):
        papers = [{"id": f"2612.0000{number}", "title": "t", "abstract": ""}]
        part = {"source": "browser", "from": day, "through": day, "categories": [TWO[0]], "papers": papers}
        ap.save_json(run / f"papers/{number}.json", part)
    assert save_quickly(run, folder)["coveredThrough"] == through
    assert ("No page was read" in capsys.readouterr().out) == (through != read[-1])


@pytest.mark.parametrize("today", ["2026-12-21", "2026-12-23", "2026-12-26", "2026-12-27"])
def test_a_month_read_in_a_browser_is_covered(tmp_path, today):
    today = date.fromisoformat(today)
    days = [today - timedelta(days=n) for n in range(1, ap.MAX_CATCH_UP_DAYS)]  # Before today's page.
    folder, run = make_memory(tmp_path, covered="2026-06-01"), tmp_path / "run"
    for day in (each.isoformat() for each in days if each.weekday() < 5):
        part = {"source": "browser", "from": day, "through": day, "categories": [TWO[0]]}
        ap.save_json(run / f"papers/{day}.json", {**part, "papers": [{"id": "2612.00001", "title": "t"}]})
    last = max(each for each in days if each.weekday() < 5)
    assert save_quickly(run, folder)["coveredThrough"] == last.isoformat()


def test_a_browser_page_adds_to_what_the_script_read(tmp_path):
    folder, run = make_memory(tmp_path, covered="2026-12-21"), tmp_path / "run"
    for source, first in (("script", "2026-12-23"), ("browser", "2026-12-24")):
        part = {"source": source, "from": first, "through": "2026-12-24", "categories": [TWO[0]]}
        ap.save_json(run / f"papers/{source}.json", {**part, "papers": [{"id": "2612.00001", "title": "t"}]})
    # The script's first paper is from the 23rd, but it asked for the 22nd too.
    assert ap.unread_dates(ap.load_day(run), date(2026, 12, 21)) == []


def test_papers_added_to_a_covered_day_are_caught(tmp_path, monkeypatch):
    run_fetch(
        tmp_path, monkeypatch, [oai(*DAY[:7])], covered="2026-12-24", screened=["2612.27766", "2612.37900"]
    )
    papers = ap.load_day(tmp_path / "run")["papers"]
    assert list(papers) == ["2612.37785"]
    assert papers["2612.37785"]["late"]


def test_papers_of_a_covered_day_are_counted_apart(tmp_path, monkeypatch, capsys):
    run_fetch(tmp_path, monkeypatch, [oai(*DAY)], covered="2026-12-24", screened=["2612.27766", "2612.37900"])
    out = capsys.readouterr().out
    new, before = "1 from 1 announcement(s), 2026-12-25 to 2026-12-25", "1 announced by 2026-12-24"
    assert f"2 papers: {new}, and {before} that the last run did not screen." in out
    day = ap.load_day(tmp_path / "run")
    assert day["addedLater"] == {"date": "2026-12-24", "papers": 1}
    assert (day["from"], day["through"]) == ("2026-12-25", "2026-12-25")


HELD = rec("2612.20000", "2026-12-25", "Mon, 14 Dec 2026 10:00:00 GMT")


@pytest.mark.parametrize(
    ("records", "told"),
    [
        ([HELD], "1 papers from 1 announcement(s), 2026-12-25 to 2026-12-25."),
        ([DAY[2]], "1 papers: 1 announced by 2026-12-24 that the last run did not screen."),
        (
            [HELD, DAY[2]],
            "2 papers: 1 from 1 announcement(s), 2026-12-25 to 2026-12-25, and 1 announced by 2026-12-24 that",
        ),
    ],
)
def test_every_paper_is_counted_on_a_day_without_an_announcement(tmp_path, monkeypatch, capsys, records, told):
    """A date with held papers alone is no announcement date."""
    known = {"covered": "2026-12-24", "screened": ["2612.27766", "2612.37900"]}
    run_fetch(tmp_path, monkeypatch, [oai(DAY[1], DAY[3], *records)], **known)
    assert told in capsys.readouterr().out


def test_a_run_without_papers_of_a_covered_day_reads_as_before(tmp_path, monkeypatch, capsys):
    run_fetch(tmp_path, monkeypatch, [oai(*DAY)], covered="2026-12-23")
    assert "4 papers from 2 announcement(s), 2026-12-24 to 2026-12-25." in capsys.readouterr().out
    assert "addedLater" not in ap.load_json(tmp_path / "run/papers/01.json")


def test_the_count_of_a_covered_day_reaches_the_page_and_the_memory(tmp_path):
    args, _ = make_run(tmp_path)
    day = ap.load_json(args.run / "papers/01.json")
    late = {"date": "2026-12-23", "papers": 2}
    ap.save_json(args.run / "papers/01.json", {**day, "addedLater": late})
    ap.build(args)
    [page] = args.run.glob("aparture-*.html")
    assert page_data(page)["addedLater"] == late
    ap.save(args)
    saved = ap.load_json(args.memory / "runs/2026-12-24/run.json")
    assert (saved["addedLater"], saved["coveredThrough"]) == (late, "2026-12-24")
    assert memory.check(args.memory) == []


def test_a_long_gap_is_cut_at_thirty_days(tmp_path, monkeypatch, capsys):
    client = run_fetch(tmp_path, monkeypatch, [oai(*DAY)], covered="2026-06-02")
    assert "from=2026-11-20" in client.urls[0]
    assert "longer than 30 days" in capsys.readouterr().out


def test_coverage_and_authors_are_saved(tmp_path):
    args, _ = make_run(tmp_path)
    day = ap.load_json(args.run / "papers/01.json")
    day["papers"][0]["authors"] = [f"A{i}" for i in range(31)]
    ap.save_json(args.run / "papers/01.json", day)
    ap.save(args)
    first, second, *_ = memory.read_papers(args.memory, "2026-12-24")
    assert ap.read_memory(args.memory)["covered"].isoformat() == "2026-12-24"
    assert first["authors"][29:] == ["A29", "et al."] and second["authors"] == ["A", "B", "C", "D"]


# --- Reactions ---


def test_reactions_leave_another_folder_alone(tmp_path):
    folder = make_memory(tmp_path)
    ap.save_json(folder / "config.json", {"categories": list(TWO)})
    with pytest.raises(ap.ApartureError, match="was left alone"):
        react(folder, "star 1 (2612.00001)")
    with pytest.raises(ap.ApartureError, match="was left alone"):
        ap.apply(types.SimpleNamespace(memory=folder))
    assert memory.read_events(folder) == []


def test_a_reaction_follows_the_latest_one(tmp_path):
    folder = make_memory(tmp_path, covered="2026-12-24")
    assert react(folder, "star 1 (2612.00001)") == ["star"]
    assert react(folder, "star 1 (2612.00001)") == []
    assert react(folder, "skip 1 (2612.00001): Not my topic") == ["unstar", "dismiss"]
    assert react(folder, "unskip 1 (2612.00001)") == ["undismiss"]
    assert react(folder, "star 1 (2612.00001)") == ["star"]
    assert standing(folder) == ["star"]


def test_the_reason_of_a_skip_goes_with_the_skip(tmp_path):
    folder = make_memory(tmp_path, covered="2026-12-24")

    def shown():
        [found] = memory.standing_reactions(memory.read_events(folder)).values()
        return [memory.show_reaction(event).split(" on ")[0] for event in found]

    note = '"Compare with SBI."'
    react(folder, "note 1 (2612.00001): Compare with SBI.\nskip 1 (2612.00001): Not my topic")
    assert shown() == [note, 'dismiss: "Not my topic"']
    assert react(folder, "skip 1 (2612.00001): Not my topic") == []
    # Another reason replaces the first. The page can send a skip whose reason was given in the chat.
    assert react(folder, "skip 1 (2612.00001): Too incremental") == ["dismiss"]
    assert react(folder, "skip 1 (2612.00001)") == []
    assert shown() == [note, 'dismiss: "Too incremental"']
    assert react(folder, "star 1 (2612.00001)") == ["undismiss", "star"]
    assert shown() == [note, "star"]
    # The same reason counts again after a second skip.
    assert react(folder, "skip 1 (2612.00001): Not my topic") == ["unstar", "dismiss"]
    assert shown() == [note, 'dismiss: "Not my topic"']
    assert "text" not in memory.read_events(folder)[-2]


def test_a_reason_that_an_older_folder_holds_is_not_saved_again(tmp_path):
    folder = make_memory(tmp_path, covered="2026-12-24")
    old = {"at": STAR["at"], "run": "2026-12-24", "source": "page", "id": "2612.00001"}
    memory.add_event(folder, {**old, "type": "dismiss"})
    memory.add_event(folder, {**old, "type": "comment", "text": "Not my topic"})
    assert react(folder, "skip 1 (2612.00001): Not my topic") == []


def test_reactions_are_sorted_by_time_with_and_without_fractions(tmp_path):
    folder = make_memory(tmp_path)
    memory.add_event(folder, {**STAR, "at": "2026-12-24T10:00:00.5Z", "type": "unstar"})
    memory.add_event(folder, STAR)
    assert standing(folder) == []


def test_a_note_can_be_about_the_whole_briefing(tmp_path):
    folder = make_memory(tmp_path, covered="2026-12-24")
    assert react(folder, "note 1 (2612.00001): Too long\nnote: Too long") == ["comment", "comment"]
    assert react(folder, "note: Too long") == []
    assert ["id" in e for e in memory.read_events(folder)] == [True, False]


def test_the_latest_decision_counts(tmp_path):
    folder = make_memory(tmp_path, covered="2026-12-24")
    for word in ("accept", "decline", "accept"):
        assert react(folder, f"{word} the profile edit: x") == ["proposal-decision"]
    assert react(folder, "accept the profile edit: x") == react(folder, "accept the profile edit") == []
    assert memory.read_events(folder)[1]["text"] == "x"


def test_apply_makes_the_edit_that_was_accepted_last(tmp_path):
    folder = make_memory(tmp_path)
    for day, new in (("2026-12-23", "planets"), ("2026-12-24", "galaxies")):
        edit = {"file": "profile.md", "find": "stars", "replace": new, "why": "w"}
        ap.save_json(folder / "runs" / day / "briefing.json", {"edit": edit})
    for day, word in (("23", "accept"), ("24", "accept"), ("23", "decline"), ("23", "accept")):
        react(folder, f"{word} the profile edit: x", f"2026-12-{day}, run 2026-12-{day}")
    ap.apply(types.SimpleNamespace(memory=folder))
    assert (folder / "profile.md").read_text() == "I like planets.\n"


@pytest.mark.parametrize("file", ["config.json", "../profile.md", None])
def test_apply_changes_only_the_profile_and_the_rules(tmp_path, file):
    args, briefing = make_run(tmp_path)
    with_edit(args, briefing, file=file, find="")
    ap.save(args)
    react(args.memory, "accept the profile edit: x")
    with pytest.raises(ap.ApartureError, match="name its file"):
        ap.apply(args)


# --- The memory folder ---


def test_an_unfinished_run_is_left_alone_for_six_hours(tmp_path):
    folder = make_memory(tmp_path, covered="2026-12-23")
    run = {**ap.load_json(folder / "runs/2026-12-23/run.json"), "run": "2026-12-24"}
    other = folder / "runs/2026-12-24/papers.jsonl"
    memory.write_text(other, "being written")
    assert memory.free_run_id(folder, "2026-12-24", "key") == "2026-12-24-2"
    with pytest.raises(FileExistsError, match="another program"):
        memory.save_run(folder, run, [], {})
    assert other.read_text() == "being written"
    for path in (other, other.parent):
        os.utime(path, (time.time() - 7 * 3600,) * 2)
    memory.save_run(folder, run, [], {})
    assert "2026-12-24" in memory.finished_runs(folder)


def test_run_json_is_written_last(tmp_path, monkeypatch):
    args, _ = make_run(tmp_path)
    written, write = [], memory.write_text
    monkeypatch.setattr(
        memory, "write_text", lambda path, text: (written.append(path.name), write(path, text))
    )
    ap.save(args)
    assert written[-1] == "run.json" and written.count("run.json") == 1 and "papers.jsonl" in written


def test_a_second_reading_keeps_the_first(tmp_path):
    memory.add_reading(tmp_path, "2612.00001", "# T\n\nRun 2026-12-24\n\nold", "2026-12-24")
    memory.add_reading(tmp_path, "2612.00001", "# T\n\nRun 2026-12-25\n\nnew", "2026-12-25")
    text = (tmp_path / "notes/2612.00001.md").read_text()
    assert text.index("new") < text.index("old")


def test_unstar_takes_the_star_back(tmp_path):
    folder = make_memory(tmp_path)
    memory.add_event(folder, STAR)
    memory.add_event(folder, {**STAR, "at": "2026-12-24T11:00:00Z", "type": "unstar"})
    assert standing(folder) == []


def test_a_reaction_after_a_cut_off_line_gets_its_own_line(tmp_path):
    folder = make_memory(tmp_path)
    (folder / "feedback.jsonl").write_text('{"at": "2026-')
    memory.add_event(folder, STAR)
    assert memory.read_events(folder) == [STAR]


def test_check_reports_a_broken_folder(tmp_path):
    folder = make_memory(tmp_path)
    assert memory.check(folder) == []
    (folder / "profile.md").unlink()
    (folder / "runs/2026-12-24").mkdir(parents=True)
    assert memory.check(folder) == ["profile.md is missing", "runs/2026-12-24: did not finish"]


def test_seen_goes_back_a_number_of_days(tmp_path):
    folder = make_memory(tmp_path, covered="2026-12-01", screened=["2612.00001"])
    assert memory.seen(folder, 30, ap.date(2026, 12, 24)) == ["2612.00001"]
    assert memory.seen(folder, 10, ap.date(2026, 12, 24)) == []


# --- Commands ---


def test_files_with_a_byte_order_mark_are_read(tmp_path):
    args, _ = make_run(tmp_path)
    for path in (args.memory / "config.json", args.run / "notes/2612.00001.md"):
        path.write_text(path.read_text(), encoding="utf-8-sig")
    ap.build(args)


def test_text_goes_on_after_a_paper_that_arxiv_does_not_have(tmp_path, monkeypatch, capsys):
    class Client:
        def get(self, url, wait_s):
            if "00001" in url:
                raise ap.urllib.error.HTTPError(url, 404, "Not Found", None, None)
            return b"<p>hello</p>"

    monkeypatch.setattr(ap, "Client", Client)
    ap.text(types.SimpleNamespace(run=tmp_path, ids=["2612.00001", "2612.00002"]))
    assert (tmp_path / "text/2612.00002.txt").read_text() == "hello"
    assert "2612.00001: arXiv has neither" in capsys.readouterr().out


def test_a_pdf_that_pdftotext_cannot_read_is_kept(tmp_path, monkeypatch, capsys):
    seen = {}
    partial = tmp_path / "2612.00001.txt"
    partial.write_text("partial")

    def fake_run(command, **kwargs):
        seen.update(command=command, kwargs=kwargs)
        return types.SimpleNamespace(returncode=1)

    monkeypatch.setattr(ap.shutil, "which", lambda name: name)
    monkeypatch.setattr(ap.subprocess, "run", fake_run)
    ap.save_pdf(Fake([b"%PDF-"]), "2612.00001", tmp_path)
    assert "Read" in capsys.readouterr().out and (tmp_path / "2612.00001.pdf").exists()
    assert not partial.exists()
    assert seen["command"][1:3] == ["-enc", "UTF-8"] and seen["kwargs"]["timeout"] == 60


@pytest.mark.parametrize("unbuffered", ["", "1"])
@pytest.mark.parametrize("command", ["shortlist", "check", "podcast"])
def test_an_output_that_closes_early_leaves_no_traceback(tmp_path, command, unbuffered):
    args, _ = make_run(tmp_path)
    # Long enough to fail while it is printed. The others can also fail when Python writes the rest at its exit.
    grades = [[f"2612.0000{k}", 8, 5, "r" * 50_000] for k in range(1, 5)]
    ap.save_json(args.run / "grades/01.json", grades)
    call = {
        "shortlist": ["aparture.py", "shortlist", "--run", args.run],
        "check": ["memory.py", "check", args.memory],
        "podcast": ["podcast.py", "--help"],
    }[command]
    read, write = os.pipe()
    os.close(read)
    try:
        script = [sys.executable, ap.SKILL_DIR / "scripts" / call[0], *call[1:]]
        env = {**os.environ, "PYTHONUNBUFFERED": unbuffered}
        done = subprocess.run(script, stdout=write, stderr=subprocess.PIPE, text=True, env=env)
    finally:
        os.close(write)
    assert done.stderr == ""


@pytest.mark.skipif(os.name == "nt", reason="needs a shell of Unix")
def test_a_script_runs_without_any_output(tmp_path):
    args, _ = make_run(tmp_path)
    script = ap.SKILL_DIR / "scripts/podcast.py"
    call = f'"{sys.executable}" "{script}" rules plan "{tmp_path}" >&-'
    assert "Traceback" not in subprocess.run(call, shell=True, capture_output=True, text=True).stderr


@pytest.mark.parametrize("result", [0, 2, None])
def test_a_script_keeps_its_status_and_its_message(result):
    with pytest.raises(SystemExit) as stop:
        memory.run_script(lambda: result)
    assert stop.value.code == result
    with pytest.raises(SystemExit) as stop:
        memory.run_script(lambda: sys.exit("A message"))
    assert stop.value.code == "A message"


def test_a_long_wait_that_arxiv_asks_for_ends_the_command(monkeypatch):
    slept = []

    def refuse(*args, **kwargs):
        raise ap.urllib.error.HTTPError("u", 503, "x", {"Retry-After": "1800"}, None)

    monkeypatch.setattr(ap.time, "sleep", slept.append)
    monkeypatch.setattr(ap.urllib.request, "urlopen", refuse)
    with pytest.raises(ap.ApartureError, match="wait 1800 s"):
        ap.Client().get("https://arxiv.org/x", 0)
    assert slept == []


def test_memory_and_skill_edge_cases(tmp_path):
    # unfinished key allows resuming own unfinished folder; corrupt run.json does not crash.
    place = tmp_path / "runs" / "2026-12-26"
    place.mkdir(parents=True)
    (place / "unfinished").write_text("abc123", encoding="utf-8")
    assert memory.run_conflict(place, "abc123") is None
    assert memory.run_conflict(place, "other") is not None
    (place / "run.json").write_text("{corrupt", encoding="utf-8")
    assert memory.run_conflict(place, "abc123") == "run 2026-12-26 is already saved"

    # file_stem and save_run reject backslashes and validate run before run_conflict.
    with pytest.raises(ValueError, match="invalid paper id"):
        memory.file_stem(r"astro-ph\0601001")
    with pytest.raises(ValueError, match="wrong type|run id"):
        memory.save_run(tmp_path, {"run": "../bad"}, [], {})
    assert memory.show_reaction({"type": "verdict-change", "from": None, "to": "YES", "at": "2026-12-26T00:00:00Z"}) == (
        "changed no verdict to YES on 2026-12-26"
    )

    # Chronological add_reading keeps older runs below newer ones.
    memory.add_reading(tmp_path, "2612.00001", "# Title\n\nRun 2026-12-25, m.\n\nNew", "2026-12-25")
    memory.add_reading(tmp_path, "2612.00001", "# Title\n\nRun 2026-12-20, m.\n\nOld", "2026-12-20")
    notes = (tmp_path / "notes/2612.00001.md").read_text(encoding="utf-8")
    assert notes.index("2026-12-25") < notes.index("2026-12-20")

    # Negative --limit / --days rejected.
    with pytest.raises(SystemExit):
        memory.parse_args(["find", str(tmp_path), "--limit", "-1"])
    with pytest.raises(SystemExit):
        memory.parse_args(["seen", str(tmp_path), "--days", "-5"])

    # aparture.py guards: empty replace, uppercase SCRIPT tag, duplicate paper figure,
    # public domain license, invalid minutes, single colon & bare note reaction.
    with pytest.raises(ap.ApartureError, match="non-empty"):
        ap.edited("hello", {"file": "profile.md", "replace": "   "})
    fig_problems = ap.check_figures(
        {
            "lede": "",
            "themes": [
                {
                    "title": "T",
                    "intro": "",
                    "papers": [
                        {
                            "id": "2612.00001",
                            "text": "[[S1]]\n\n[[S1]]",
                            "figure": {"id": "S1", "caption": "c"},
                        }
                    ],
                }
            ],
        },
        {},
        "<SCRIPT>alert(1)",
    )
    assert any("placed twice" in p for p in fig_problems)
    assert any("script element" in p for p in fig_problems)
    assert ap.reuse_allowed("https://creativecommons.org/publicdomain/zero/1.0/")
    assert ap.reuse_allowed("Public Domain")
    assert ap.reuse_allowed("CC-BY 4.0")

    bad_note = tmp_path / "bad.md"
    bad_note.write_text("---\nread: full\nminutes: lots\n---\nText", encoding="utf-8")
    with pytest.raises(ap.ApartureError, match="minutes"):
        ap.read_notes(bad_note)

    _, _, events, unread = ap.read_reactions(
        "My reactions to the aparture briefing of 2026-12-24, run 2026-12-24:\n::weird\nnote 1 (2612.00001)"
    )
    assert events == [] and unread == ["::weird", "note 1 (2612.00001)"]

    # parse_records tolerates empty datestamp and missing version date.
    xml = (
        b'<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"><ListRecords>'
        b'<record><header><datestamp></datestamp></header><metadata><arXivRaw>'
        b'<id>2612.00001</id><version version="v1"></version>'
        b"</arXivRaw></metadata></record></ListRecords></OAI-PMH>"
    )
    assert ap.parse_records(xml) == ([], "")


def test_shortlist_prints_every_paper_with_enough_fit(tmp_path, capsys):
    args, _ = make_run(tmp_path)
    ap.save_json(
        args.run / "grades/01.json", [[f"2612.0000{k}", fit, 5, "r"] for k, fit in enumerate((8, 2, 3, 9), 1)]
    )
    ap.shortlist(args)
    out = capsys.readouterr().out
    assert [i in out for i in ("2612.00001", "2612.00002", "2612.00003", "2612.00004")] == [
        True,
        False,
        True,
        True,
    ]


def test_the_shortlist_names_the_papers_that_are_good_enough(tmp_path, monkeypatch, capsys):
    args, _ = make_run(tmp_path)
    monkeypatch.setattr(ap, "SHORTLIST_SIZE", 3)

    def listed(*grades):
        rows = [[f"2612.0000{k}", fit, strength, "r", "s"] for k, (fit, strength) in enumerate(grades, 1)]
        ap.save_json(args.run / "grades/01.json", rows)
        ap.shortlist(args)
        return capsys.readouterr().out

    out = listed((10, 6.9), (9.9, 6.9), (6, 7), (9.8, 6.9))
    assert "1 have at least a Fit of 6 and a Strength of 7" in out and "alone: 2612.00003." in out
    assert "2612.00003  fit 6.0" in out and "2612.00004  fit" not in out, "A better fit does not push it off the list."
    assert "None has a Fit of 6 and a Strength of 7" in listed((9, 6.9), (5.9, 9), (8, 5), (7, 5))
    out = listed((10, 4), (9, 5), (8, 6), (6, 6.9))
    assert "2612.00004  fit" in out and "2612.00001  fit" not in out, "Strength orders the papers that fit."


def test_the_shortlist_is_also_a_file_that_the_output_names_first(tmp_path, capsys):
    args, _ = make_run(tmp_path)
    grades = [[f"2612.0000{k}", 8, 5, "Reason σ", "Tested"] for k in range(1, 5)]
    ap.save_json(args.run / "grades/01.json", grades)
    ap.shortlist(args)
    first, _, printed = capsys.readouterr().out.partition("\n\n")
    assert first.startswith(f"{args.run / 'shortlist.md'} holds this list of 4 papers.")
    saved = (args.run / "shortlist.md").read_text(encoding="utf-8")
    assert saved.strip() == printed.strip()
    assert all(row[0] in saved for row in grades) and "Reason σ" in saved
    ap.save_json(args.run / "grades/01.json", grades[:1])
    with pytest.raises(ap.ApartureError, match="need corrections"):
        ap.shortlist(args)
    assert not (args.run / "shortlist.md").exists()


def test_commands_read_and_write_utf8_on_every_system(tmp_path):
    folder = make_memory(tmp_path, covered="2026-12-24")
    script = ap.SKILL_DIR / "scripts/aparture.py"
    message = "My reactions to the aparture briefing of 2026-12-24:\nnote 1 (2612.00001): Fréchet σ\nα\n"
    done = subprocess.run(
        [sys.executable, script, "react", "--memory", folder],
        input=message.encode(),
        env={**os.environ, "PYTHONIOENCODING": "cp1252", "PYTHONUTF8": "0"},
        capture_output=True,
        check=True,
    )
    assert memory.read_events(folder)[0]["text"] == "Fréchet σ"
    assert "by hand: α" in done.stdout.decode()
