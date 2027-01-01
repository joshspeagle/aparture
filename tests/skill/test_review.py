"""The checks of a briefing that need a reader, and the lengths that the scripts measure."""

import json
import subprocess
from pathlib import Path

import pytest
import review
from test_aparture import NOTES, ap, make_run, one, page_data

ROOT = Path(__file__).resolve().parents[2]
IDS = ["2612.00001", "2612.00002"]


@pytest.fixture
def day(tmp_path):
    """A finished briefing without any check by a reader."""
    args, briefing = make_run(tmp_path)
    return args, briefing


def say(args, briefing):
    """Saves the briefing, and returns the review of it."""
    ap.save_json(args.run / "briefing.json", briefing)
    return review.Review(args.run, briefing)


def answer(args, number=1, facts=(), lost=None, **entry):
    """Writes the answers of the readers to one round."""
    place = args.run / f"checks/{number:02d}"
    if (place / "page.md").exists():
        parts = dict.fromkeys(review.PARTS, "said")
        papers = [{"id": i, **parts, "lost": (lost or {}).get(i, []), **entry} for i in IDS]
        ap.save_json(place / "cold.json", {"papers": papers})
    ap.save_json(place / "facts-1.json", list(facts))


def fact(quote, where="2612.00001", **more):
    return {"where": where, "quote": quote, "what": "The source says otherwise.", **more}


@pytest.mark.reviewed
def test_no_page_and_no_saved_run_without_the_checks(day, capsys):
    args, briefing = day
    for step in (ap.build, ap.save):
        with pytest.raises(ap.ApartureError, match="was not checked"):
            step(args)
    ap.check(args)
    out = capsys.readouterr().out
    assert "checks/01/page.md" in out and "checks/01/facts-1.md" in out and "facts-2" not in out
    with pytest.raises(ap.ApartureError, match="was not checked"):
        ap.build(args)
    answer(args)
    ap.check(args)
    assert "Nothing is left to check" in capsys.readouterr().out
    ap.build(args)
    ap.save(args)

    # A text that changes later has to be checked once more.
    one(briefing)["pitch"] = "Another claim"
    say(args, briefing)
    for step in (ap.build, ap.save):
        with pytest.raises(ap.ApartureError, match="was not checked"):
            step(args)


def test_a_remark_stays_open_until_its_sentence_changes(day, capsys):
    args, briefing = day
    one(briefing)["text"] = "First. We find 72.7 in all galaxies. Last.\n\n[[v-lead]]"
    say(args, briefing)
    ap.check(args)
    answer(args, facts=[fact("72.7 in all galaxies")])
    capsys.readouterr()
    ap.check(args)
    assert '2612.00001: "72.7 in all galaxies" The source says otherwise.' in capsys.readouterr().out
    assert not (args.run / "checks/02").exists()

    # A change elsewhere does not settle it, and a change of the sentence is checked by itself.
    one(briefing)["text"] = "Another start. We find 72.7 in all galaxies. Last.\n\n[[v-lead]]"
    assert say(args, briefing).open
    one(briefing)["text"] = "First. We find 72.7 in 78 galaxies. Last.\n\n[[v-lead]]"
    assert not say(args, briefing).open
    ap.check(args)
    sheet = (args.run / "checks/02/facts-1.md").read_text(encoding="utf-8")
    assert "- We find 72.7 in 78 galaxies.\n" in sheet and "- First." not in sheet
    assert "The source says otherwise." in sheet and "## 2612.00002" not in sheet
    assert not (args.run / "checks/02/page.md").exists()
    answer(args, 2)
    assert say(args, briefing).is_done


def test_an_answer_settles_a_wrong_remark(day):
    args, briefing = day
    ap.check(args)
    answer(args, facts=[fact("We find 72.7")], lost={"2612.00002": [{"quote": "t", "what": "why"}]})
    assert len(say(args, briefing).open) == 2
    answer(args, facts=[fact("We find 72.7", answer="Table 1 has it.")], lost={"2612.00002": ["t"]}, answer="ok")
    state = say(args, briefing)
    assert state.is_done and (state.remarks, state.answered) == (2, 2)


def test_a_new_reader_has_to_tell_the_story_of_each_paper(day):
    args, briefing = day
    ap.check(args)
    answer(args, limit=" ")
    assert [line for line in say(args, briefing).open if "could not say its limit" in line]
    place = args.run / "checks/01/cold.json"
    ap.save_json(place, {"papers": [{"id": "2612.00001"}]})
    with pytest.raises(review.ReviewError, match="says nothing about 2612.00002"):
        say(args, briefing)
    answer(args, lost={"2612.00001": "none"})
    with pytest.raises(review.ReviewError, match="`lost` has to be a list"):
        say(args, briefing)


@pytest.mark.parametrize(
    "text", ["{", '{"facts": []}', '[{"quote": "x"}]', '[{"where": "2612.09999", "quote": "x", "what": "y"}]']
)
def test_an_answer_in_another_form_is_refused(day, text):
    args, briefing = day
    ap.check(args)
    (args.run / "checks/01/facts-1.json").write_text(text)
    with pytest.raises(review.ReviewError, match="facts-1.json"):
        say(args, briefing)


def test_the_sheets_hold_what_each_reader_needs(day):
    args, _ = day
    (args.run / "notes/2612.00001.md").write_text(NOTES + "\n### For the writer\n\nPlot 72.7 first.\n")
    ap.check(args)
    facts = (args.run / "checks/01/facts-1.md").read_text(encoding="utf-8")
    page = (args.run / "checks/01/page.md").read_text(encoding="utf-8")
    assert "a dropped qualifier" in facts and "A value of 72.7 for 78" in facts and "Plot 72.7" not in facts
    assert str(args.run.resolve() / "text/2612.00001.txt") in facts
    assert "[Figure: t. n]" in page and "A value of 72.7" not in page and "dropped qualifier" not in page


def test_a_long_briefing_has_two_fact_sheets(day):
    args, briefing = day
    count = review.PAPERS_IN_A_SHEET + 1
    papers = [{**one(briefing), "id": f"2612.{n:05d}", "text": "t"} for n in range(count)]
    briefing["themes"] = [{"title": "T", "intro": "I", "papers": papers[:5]}, {"title": "U", "intro": "J", "papers": papers[5:]}]
    state = say(args, briefing)
    sheets = state._shared_out()
    places = [set(sheet) for sheet in sheets]
    assert len(places) == 2 and all("opening" in place for place in places)
    listed = [paper["id"] for paper in papers]
    assert sorted(i for place in places for i in place if i in listed) == listed
    assert {"theme 1"} <= places[0] and {"theme 2"} <= places[1]


def test_a_late_answer_counts_for_the_texts_of_its_own_sheet(day, capsys):
    args, briefing = day
    ap.check(args)
    ap.check(args)
    rounds = args.run / "checks"
    assert [path.name for path in rounds.iterdir()] == ["01"]
    one(briefing)["pitch"] = "A wrong new claim"
    say(args, briefing)
    ap.check(args)
    assert "A text changed since the last sheets" in capsys.readouterr().out
    assert "A wrong new claim" in (rounds / "02/facts-1.md").read_text(encoding="utf-8")
    answer(args, 1)  # From a helper who has the older sheet.
    state = say(args, briefing)
    assert not state.is_done and state.unchecked == [("2612.00001", "pitch")]
    # Once the text is as it was, that answer is enough.
    one(briefing)["pitch"] = "p"
    assert say(args, briefing).is_done


def themes_of(briefing):
    paper = one(briefing)
    second = {**briefing["themes"][0]["papers"][1]}
    briefing["themes"] = [
        {"title": "T", "intro": "A false claim stands here. More.", "papers": [paper]},
        {"title": "U", "intro": "J", "papers": [second]},
    ]
    return briefing


def test_a_remark_on_a_theme_follows_its_text(day):
    args, briefing = day
    say(args, themes_of(briefing))
    ap.check(args)
    answer(args, facts=[fact("A false claim", where="theme 1")])
    briefing["themes"].reverse()
    state = say(args, briefing)
    assert state.open and list(state.said) == ["theme 2"]
    briefing["themes"][1]["intro"] = "A true claim stands here. More."
    assert not say(args, briefing).open


def test_a_remark_can_quote_another_place(day):
    """A new reader sees the whole page, and names a contradiction under a paper."""
    args, briefing = day
    briefing["lede"] = "It never fails. Read on."
    say(args, briefing)
    ap.check(args)
    answer(args, lost={"2612.00001": [{"quote": "It never fails.", "what": "The entry says that it does."}]})
    assert say(args, briefing).open
    briefing["lede"] = "It fails rarely. Read on."
    assert not say(args, briefing).open


def test_a_remark_of_a_later_round_can_be_about_an_older_text(day):
    args, briefing = day
    ap.check(args)
    answer(args)
    one(briefing)["text"] = "We find 72.7.\n\n[[v-lead]]"
    say(args, briefing)
    ap.check(args)
    assert "The rest of this entry was checked before" in (args.run / "checks/02/facts-1.md").read_text()
    answer(args, 2, facts=[fact("p")])
    one(briefing)["text"] = "We find 73.\n\n[[v-lead]]"
    assert say(args, briefing).open
    one(briefing)["pitch"] = "Better"
    assert not say(args, briefing).open


def test_a_sentence_in_two_layers_has_to_go_from_both(day):
    args, briefing = day
    one(briefing)["pitch"] = "It always works."
    one(briefing)["text"] = "It always works. More.\n\n[[v-lead]]"
    say(args, briefing)
    ap.check(args)
    answer(args, facts=[fact("It always works.")])
    one(briefing)["pitch"] = "It often works."
    assert say(args, briefing).open
    one(briefing)["text"] = "It often works. More.\n\n[[v-lead]]"
    assert not say(args, briefing).open


@pytest.mark.parametrize("where", ["2612.00001: Paper $x$ 1", "`2612.00001`", "2612.00001, text", "## 2612.00001"])
def test_a_place_can_be_named_as_on_the_sheet(day, where):
    args, briefing = day
    ap.check(args)
    answer(args, facts=[fact("We find 72.7", where=where)])
    assert say(args, briefing).open
    one(briefing)["text"] = "It is 72.7.\n\n[[v-lead]]"
    assert not say(args, briefing).open


def test_a_quote_with_other_marks_finds_its_sentence(day):
    args, briefing = day
    one(briefing)["text"] = "The gain is $3\\times$ larger, and it’s 72.7. More.\n\n[[v-lead]]"
    say(args, briefing)
    ap.check(args)
    # One backslash in JSON makes a tab, and the helper has typed another apostrophe.
    answer(args, facts=[fact("$3\times$ larger, and it's 72.7"), fact("The gain is 3 times larger in all")])
    one(briefing)["pitch"] = "Another claim"
    assert len(say(args, briefing).open) == 2
    one(briefing)["text"] = "The gain is $2\\times$ larger, and it’s 72.7. More.\n\n[[v-lead]]"
    assert not say(args, briefing).open


def test_an_added_qualifier_is_a_correction(day):
    args, briefing = day
    briefing["headline"], one(briefing)["pitch"] = "A sampler beats all", "It rules out the model."
    say(args, briefing)
    ap.check(args)
    answer(args, facts=[fact("A sampler beats all", where="opening"), fact("It rules out the model.")])
    briefing["headline"] = "A sampler beats all in two of three cases"
    one(briefing)["pitch"] = "In one of two samples, It rules out the model."
    assert not say(args, briefing).open


def test_an_unknown_place_is_refused():
    assert review.place_named("Theme 1", {"theme 1", "theme 10"}) == "theme 1"
    assert review.place_named("theme 10: Title", {"theme 1", "theme 10"}) == "theme 10"
    assert review.place_named("The lede", {"opening"}) == "opening"
    assert review.place_named("2612.0000", {"2612.00001"}) is None


# --- Lengths ---


def words(count):
    return " ".join(["word"] * count)


def test_a_page_over_its_minutes_is_refused(day, capsys):
    args, briefing = day
    briefing["lede"] = words(3_700)
    say(args, briefing)
    with pytest.raises(ap.ApartureError, match=r"the open part of the page has 3,\d+ words, and 15 minutes hold 3,450"):
        ap.check(args)
    config = ap.load_json(args.memory / "config.json")
    ap.save_json(args.memory / "config.json", {**config, "pageMinutes": 20})
    ap.check(args)
    out = capsys.readouterr().out
    assert "20 minutes hold 4,600" in out and "opening, `lede`: 3700 words, and the limit is 200" in out


def test_each_text_has_a_length(day):
    _, briefing = day
    first, second = briefing["themes"][0]["papers"]
    first["text"], second["text"], second["more"] = words(400), words(100), words(250)
    assert review.too_long(briefing) == []
    second["text"] = words(261)
    assert review.too_long(briefing) == [
        "2612.00002, `text`: 261 words, and the limit is 260",
        "2612.00002, `more`: 250 words, and the limit is 180",
    ]
    many = [{**second, "id": str(n), "text": words(110), "more": ""} for n in range(9)]
    assert "9 papers have a `text` of more than 100 words" in review.too_long({**briefing, "themes": [{"title": "", "intro": "", "papers": many}]})[0]


def test_the_page_and_the_rules_count_as_the_scripts_do():
    limits = review.LENGTHS
    template = (ap.SKILL_DIR / "page/template.html").read_text(encoding="utf-8")
    assert f"/ {limits['wordsPerMinute']})" in template
    rules = (ap.SKILL_DIR / "rules/writing.md").read_text(encoding="utf-8")
    most = limits["minutes"] * limits["wordsPerMinute"]
    said = [f"at most {limits['minutes']} minutes", f"{most:,} words", "At most eight papers", f"50 to {limits['briefText']} words"]
    lengths = limits["words"]
    said += [f"120 to {lengths['lede']} words", f"40 to {lengths['intro']} words", f"up to {lengths['line']} words"]
    said += [f"up to {lengths['pitch']} words", f"up to {lengths['firstText']} words", f"130 to {lengths['text']} words"]
    said += [f"up to {lengths['for_reader']} words", f"90 to {lengths['more']} words, or up to {lengths['briefMore']}"]
    assert [text for text in said if text not in rules] == [] and limits["fullEntries"] == 8


MEASURE = """
import { pageWords, tooLong, wordCount, wordsOver } from './lib/daily/lengths.js';
import { PAPERS_IN_A_CHECK } from './lib/daily/write.js';
const { texts, briefing } = JSON.parse(process.argv[1]);
const long = tooLong(briefing).map(({ where, field, what }) => `${where} ${field} ${what.match(/^it has (\\d+)/)?.[1] ?? 'full'}`);
console.log(JSON.stringify({ counts: texts.map(wordCount), page: pageWords(briefing), over: wordsOver(briefing), long, inACheck: PAPERS_IN_A_CHECK }));
"""


def test_the_app_measures_as_the_scripts_do(day):
    _, briefing = day
    texts = ["Two words", "In $a + b = c$ and $$x\n= y$$ now", "See [the other one](2612.00002).\n\n[[v-lead]]", ""]
    paper = {**one(briefing), "pitch": words(41), "more": words(181), "for_reader": words(61), "figure": None}
    papers = [{**paper, "id": f"2612.{n:05d}", "text": words(300)} for n in range(9)]
    papers.append({**paper, "id": "2612.00100", "text": words(70), "more": words(251)})
    whole = {**briefing, "lede": words(201), "themes": [{"title": "T", "intro": words(81), "papers": papers}]}
    done = subprocess.run(
        ["node", "--input-type=module", "-e", MEASURE, json.dumps({"texts": texts, "briefing": whole})],
        cwd=ROOT, capture_output=True, check=True, encoding="utf-8",
    )  # fmt: skip
    app = json.loads(done.stdout)
    assert app["counts"] == [review.word_count(text) for text in texts]
    assert app["page"] == sum(review.page_words(whole).values())
    assert app["over"] == app["page"] - 3_450
    assert app["inACheck"] == review.PAPERS_IN_A_SHEET
    listed = [line for line in review.too_long(whole) if line[0] != "9"]
    assert [line for line in app["long"] if not line.endswith("full")] == [
        line.replace(",", "").replace("`", "").replace(":", "").split(" words")[0] for line in listed
    ]
    assert [line for line in app["long"] if line.endswith("full")] == ["2612.00008 text full"]


# --- What the reader's page leaves out ---


@pytest.mark.parametrize("heading", ["### For the writer", "### For the Writer:", "## For the writer"])
def test_the_part_for_the_writer_stays_out_of_the_page_and_the_memory(day, heading):
    args, _ = day
    own = f"{heading}\n\nDraw it. Is 0.873 right?\n\n#### Values\n\n```\n# mass age\n1 2\n```\n\n### Results"
    notes = NOTES.replace("### Results", own)
    (args.run / "notes/2612.00001.md").write_text(notes)
    ap.build(args)
    ap.save(args)
    [page] = args.run.glob("aparture-*.html")
    shown = one(page_data(page))["notes"]
    saved = (args.memory / "notes/2612.00001.md").read_text(encoding="utf-8")
    for text in (shown, saved):
        assert "Draw it" not in text and "mass age" not in text
        assert "A value of 72.7" in text


def test_a_field_of_another_kind_and_a_wrong_setting_are_named(day):
    args, briefing = day
    one(briefing)["more"] = ["x"]
    say_nothing = ap.load_json(args.memory / "config.json")
    ap.save_json(args.run / "briefing.json", briefing)
    with pytest.raises(ap.ApartureError, match="more of 2612.00001 is not a text"):
        ap.check(args)
    ap.save_json(args.memory / "config.json", {**say_nothing, "pageMinutes": "20"})
    with pytest.raises(ap.ApartureError, match="pageMinutes"):
        ap.check(args)



def test_marks_open_a_paragraph_of_text_or_more(day):
    _, briefing = day
    paper = one(briefing)
    assert ap.misplaced_marks({**briefing, "themes": [{"title": "", "intro": "", "papers": [{**paper, "text": "A.\n\n[!note] B."}]}]}) == []
    bad = {**paper, "pitch": "[!opinion] A.", "text": "B. [!note] C."}
    problems = ap.misplaced_marks({**briefing, "themes": [{"title": "", "intro": "", "papers": [bad]}]})
    assert ["`pitch`" in problems[0], "open a paragraph" in problems[1], len(problems)] == [True, True, 2]
    assert "[!" not in ap.fill_template(EMPTY_PAGE, {"text": "[!note] B."}, "")


def test_marking_an_opinion_settles_a_remark_on_any_of_its_sentences(day):
    old = "Res. First judged. Second judged."
    for words in ("First judged.", "Second judged.", "First judged. Second judged."):
        case = review.Review.__new__(review.Review)
        for new, stands in ((old, True), ("Res.\n\n[!opinion] First judged. Second judged.", False)):
            case.now = {("1", "text"): new}
            assert case._stands(("1", "text"), words, old) is stands


EMPTY_PAGE = "/* APARTURE-DATA-START *//* APARTURE-DATA-END */<!-- APARTURE-VISUALS-START --><!-- APARTURE-VISUALS-END -->"
