"""Papers that a model declined, and papers that the reader wrote."""

import json
import subprocess
from types import SimpleNamespace

import pytest
import test_aparture as ap_tests
from conftest import ROOT
from test_aparture import ap, make_run

IDS = [f"2612.0000{k}" for k in range(1, 5)]
WHY = "The model declined it"


def with_group(args, name):
    (args.run / "groups").mkdir()
    text = "\n".join(f"## {i}\nPaper\nA | cs.LG\n\nText.\n## 5\nMore.\n" for i in IDS)
    (args.run / "groups" / f"{name}.md").write_text(text)
    return text


def decline(args, *ids):
    """Takes the grades of these papers away and says why."""
    grades = [[i, 8, 5, "why"] for i in IDS if i not in ids]
    ap.save_json(args.run / "grades/01.json", grades)
    ap.save_json(args.run / "ungraded.json", dict.fromkeys(ids, WHY))


def rewrite(args, change):
    briefing = ap.load_json(args.run / "briefing.json")
    change(briefing)
    ap.save_json(args.run / "briefing.json", briefing)


def mark_own(args, paper_id):
    day = ap.load_json(args.run / "papers/01.json")
    for paper in day["papers"]:
        if paper["id"] == paper_id:
            paper["own"] = True
    ap.save_json(args.run / "papers/01.json", day)


def test_a_declined_group_is_halved_until_one_paper_is_left(tmp_path):
    args, _ = make_run(tmp_path)
    whole = with_group(args, "32")
    folder = args.run / "groups"
    ap.split(SimpleNamespace(run=args.run, group="32"))
    assert sorted(p.name for p in folder.iterdir()) == ["32a.md", "32b.md"]
    assert (folder / "32a.md").read_text() + (folder / "32b.md").read_text() == whole
    ap.split(SimpleNamespace(run=args.run, group="32b"))
    assert (folder / "32bb.md").read_text().startswith("## 2612.00004\n")
    with pytest.raises(ap.ApartureError, match="holds one paper"):
        ap.split(SimpleNamespace(run=args.run, group="32bb"))
    with pytest.raises(ap.ApartureError, match="no group"):
        ap.split(SimpleNamespace(run=args.run, group="32"))


def test_a_run_goes_on_without_a_declined_paper(tmp_path, capsys):
    args, folder = make_run(tmp_path)
    decline(args, "2612.00004")
    ap.shortlist(args)
    out = capsys.readouterr().out
    assert "3 of 4 papers are graded" in out and "name them in gaps: 2612.00004" in out

    rewrite(args, lambda b: b.update(also=[], missed=[], gaps=[]))
    with pytest.raises(ap.ApartureError, match="`gaps` does not name it"):
        ap.build(args)
    rewrite(args, lambda b: b.update(gaps=["2612.00004 has no grade."]))
    ap.build(args)
    page = next(args.run.glob("aparture-*.html")).read_text()
    assert "No grade." in page
    ap.save(args)
    saved = ap.memory.read_papers(args.memory, ap.load_json(args.run / "run.json")["run"])
    line = next(p for p in saved if p["id"] == "2612.00004")
    # The next run skips it, because a model that declined it once declines it again.
    assert line["grades"] is None and "2612.00004" in ap.memory.seen(args.memory, 90, ap.date(2026, 12, 25))


@pytest.mark.parametrize(
    ("entries", "found"),
    [
        ({"2612.00001": WHY}, "has a grade, so take it out"),
        ({"2612.99999": WHY}, "not one of today's papers"),
        ({"2612.00001": ""}, "has to give each paper number"),
        (["2612.00001"], "has to give each paper number"),
    ],
)
def test_the_list_of_declined_papers_is_checked(tmp_path, entries, found):
    args, _ = make_run(tmp_path)
    ap.save_json(args.run / "ungraded.json", entries)
    with pytest.raises(ap.ApartureError, match=found):
        ap.shortlist(args)


def test_a_fetch_marks_the_readers_own_papers(tmp_path):
    run = tmp_path / "run"
    ap.save_json(run / "ungraded.json", {"2612.00001": WHY})  # From an earlier fetch into the same folder.
    folder = tmp_path / "m"
    folder.mkdir()
    papers = [
        {"id": i, "title": "T", "authors": ["A", "B", "C", who], "categories": ["cs.LG"], "abstract": "Text."}
        for i, who in zip(IDS, ("Zoe B. Author", "Z. Author", "D", "E"), strict=True)
    ]
    settings = {"folder": folder, "categories": ["cs.LG"], "names": NAMES}
    ap.write_run(run, papers, [], [ap.date(2026, 12, 24)], settings)
    assert [i for i, p in ap.load_day(run)["papers"].items() if p.get("own")] == ["2612.00001"]
    assert (run / "groups/01.md").read_text().count("| by the reader") == 1
    assert ap.load_ungraded(run) == {}


def test_a_declined_paper_by_the_reader_belongs_in_gaps_alone(tmp_path, capsys):
    args, _ = make_run(tmp_path)
    decline(args, "2612.00004")
    mark_own(args, "2612.00004")
    ap.shortlist(args)
    out = capsys.readouterr().out
    assert "name them in gaps: 2612.00004" in out and "By the reader" not in out


def test_the_fact_check_knows_that_a_paper_is_the_readers(tmp_path):
    args, _ = make_run(tmp_path)
    mark_own(args, "2612.00003")
    ap.check(args)
    sheet = (args.run / "checks/01/facts-1.md").read_text()
    assert "By the reader." in sheet.split("## 2612.00003")[1].split("\n## ")[0]


@pytest.mark.parametrize("names", ["Ada Author", [1]])
def test_author_names_have_to_be_a_list_of_names(tmp_path, names):
    args, _ = make_run(tmp_path)
    config = ap.load_json(args.memory / "config.json")
    ap.save_json(args.memory / "config.json", {**config, "authorNames": names})
    with pytest.raises(ap.ApartureError, match="has to be a list of names"):
        ap.read_memory(args.memory)


@pytest.mark.parametrize("written", ["Andr{\\'e} M", "Andr\\'{e} M", "Andr\\'e M"])
def test_a_name_with_tex_accents_is_found(written):
    author = ap.split_authors(ap.plain_accents(written))[0]
    assert ap.is_own({"authors": [author]}, ["André M"])


def test_the_mathematics_of_a_title_and_an_abstract_stays():
    text = r"Learning $\mathbf{x}$ at $\mathcal{O}(1/\sqrt{n})$ with $T_{e}$ and $\frac{a}{b}$"
    page = ap_tests.oai(*ap_tests.DAY[2:3])
    for tag in (b"title", b"abstract"):
        start, end = page.index(b"<" + tag + b">") + len(tag) + 2, page.index(b"</" + tag + b">")
        page = page[:start] + text.encode() + page[end:]
    paper = ap.parse_records(page)[0][0]
    assert paper["title"] == text and paper["abstract"] == text


def test_the_readers_own_paper_is_not_ranked(tmp_path, capsys):
    args, _ = make_run(tmp_path)
    mark_own(args, "2612.00003")
    ap.shortlist(args)
    out = capsys.readouterr().out
    assert out.count("fit ") == 3 and "By the reader" in out and "2612.00003" in out


def test_the_readers_own_paper_stands_under_also_alone(tmp_path):
    args, _ = make_run(tmp_path)
    mark_own(args, "2612.00001")
    with pytest.raises(ap.ApartureError, match="2612.00001 is by the reader"):
        ap.build(args)
    briefing = {"themes": [], "headline": "H", "lede": "L"}
    papers = {"2612.00003": {"own": True}}
    line = {"id": "2612.00003", "line": "You wrote it."}
    assert ap.misplaced({**briefing, "also": [line]}, papers, {}) == []
    assert ap.misplaced({**briefing, "missed": [{"id": "2612.00003", "reason": "r"}]}, papers, {})
    assert ap.misplaced(briefing, papers, {})


NAMES = ["Zoë B. Author", "J. Müller", "Ana Strauß"]
CASES = [
    ("Zoë B. Author", True),
    ("ZOE B AUTHOR (Ζωή)", True),
    ("Zoe\u0308 B. Author", True),
    ("Zoë Author", False),
    ("Z. B. Author", False),
    ("Jan Müller", False),
    ("J. Muller", True),
    ("", False),
    ("Ana Strauss", True),
]


@pytest.mark.parametrize(("author", "same"), CASES)
def test_a_name_has_to_be_one_that_the_reader_listed(author, same):
    assert ap.is_own({"authors": ["B. Other", author]}, NAMES) is same
    assert not ap.is_own({"authors": [author]}, [])


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
def test_the_app_compares_names_in_the_same_way():
    code = (
        "import { isOwn } from './lib/daily/papers.js';"
        f"console.log(JSON.stringify({json.dumps([a for a, _ in CASES])}"
        f".map((a) => isOwn({{ authors: [a] }}, {json.dumps(NAMES)}))));"
    )
    done = subprocess.run(
        ["node", "--input-type=module", "-e", code], cwd=ROOT, capture_output=True, text=True, check=True
    )
    assert json.loads(done.stdout) == [same for _, same in CASES]
