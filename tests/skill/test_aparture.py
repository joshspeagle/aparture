import json
import os
import types
import urllib.error
from datetime import date
from decimal import Decimal
from itertools import pairwise
from pathlib import Path

import pytest

import aparture as ap


def rec(i, stamp, sent, versions=1, title="T"):
    v = "".join(
        f'<version version="v{k + 1}"><date>{d}</date></version>'
        for k, d in enumerate([sent] + ["Wed, 23 Dec 2026 10:00:00 GMT"] * (versions - 1))
    )
    return (
        f"<record><header><identifier>oai:{i}</identifier><datestamp>{stamp}</datestamp></header>"
        f'<metadata><arXivRaw xmlns="http://arxiv.org/OAI/arXivRaw/"><id>{i}</id>{v}<title>{title}</title>'
        "<authors>A. Smith (1), B. Jones, Jr. and C. Li ((1) MIT, (2) X)</authors>"
        "<categories>astro-ph.GA stat.ME</categories>"
        "<abstract>An  abstract &lt;b&gt; $x&lt;1$</abstract></arXivRaw></metadata></record>"
    )


def oai_error(code):
    return (
        f'<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"><error code="{code}">no</error></OAI-PMH>'
    ).encode()


def oai(*r, token=""):
    return (
        '<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"><ListRecords>'
        f"{''.join(r)}<resumptionToken>{token}</resumptionToken></ListRecords></OAI-PMH>"
    ).encode()


DAY = [
    rec("2612.35000", "2026-12-23", "Mon, 21 Dec 2026 20:00:00 GMT"),
    rec("2612.37742", "2026-12-23", "Tue, 22 Dec 2026 18:59:07 GMT"),
    rec("2612.37785", "2026-12-24", "Tue, 22 Dec 2026 19:10:00 GMT"),
    rec(
        "2612.37900", "2026-12-24", "Tue, 22 Dec 2026 23:10:00 GMT", versions=2
    ),  # new, revised before the run
    rec("2612.27766", "2026-12-24", "Thu, 17 Dec 2026 02:18:00 GMT"),  # held by moderators
    rec("2612.30000", "2026-12-24", "Thu, 17 Dec 2026 02:18:00 GMT", versions=2),  # a revision
    rec("2510.00001", "2026-12-24", "Wed, 01 Oct 2025 02:18:00 GMT"),  # an old corrected record
    rec("2612.39900", "2026-12-25", "Wed, 23 Dec 2026 20:18:00 GMT"),
]


def ids(ps):
    return [p["id"] for p in ps]


def papers():
    return ap.parse_records(oai(*DAY))[0]


def test_parse():
    ps, token = ap.parse_records(oai(DAY[0], token="abc"))
    assert token == "abc" and ps[0]["authors"] == ["A. Smith", "B. Jones, Jr.", "C. Li"]
    assert ps[0]["abstract"] == "An abstract <b> $x<1$" and ps[0]["announced"] == "2026-12-23"


def test_no_records_is_empty_and_error_raises():
    assert ap.parse_records(oai_error("noRecordsMatch")) == ([], "")
    with pytest.raises(ap.ApartureError):
        ap.parse_records(oai_error("badArgument"))


def test_select():
    new, left = ap.select_new(papers(), date(2026, 12, 23))
    assert ids(left) == ["2510.00001", "2612.30000"]
    assert ids(new) == ["2612.27766", "2612.37785", "2612.37900", "2612.39900"]
    assert new[0]["late"] and "late" not in new[1]
    assert ids(ap.select_new(papers(), date(2026, 12, 23), {"2612.27766"})[0]) == [
        "2612.37785",
        "2612.37900",
        "2612.39900",
    ]
    assert ap.announcement_dates(papers(), date(2026, 12, 23)) == [date(2026, 12, 24), date(2026, 12, 25)]


def test_real_dates():
    """Real arXiv records are selected on their own announcement day, held papers included."""
    rows = [line.split() for line in (Path(__file__).parent / "announced.txt").read_text().splitlines()]
    ps = [{"id": i, "announced": a, "submitted": s, "versions": 1} for i, a, s in rows]
    for previous, day in pairwise(sorted({p["announced"] for p in ps})):
        known = [p for p in ps if p["announced"] <= day]
        got = set(ids(ap.select_new(known, date.fromisoformat(previous))[0]))
        assert got == {p["id"] for p in ps if p["announced"] == day}


def test_sets():
    assert [ap.oai_set(c) for c in ("astro-ph.GA", "stat.ME", "hep-th", "cs.LG")] == [
        "physics:astro-ph:GA",
        "stat:stat:ME",
        "physics:hep-th",
        "cs:cs:LG",
    ]


class Fake:
    def __init__(self, pages):
        self.pages, self.urls, self.calls = pages, [], []

    def get(self, url, wait, max_bytes=None, allowed_origin=None):
        self.urls.append(url)
        self.calls.append((url, wait, max_bytes, allowed_origin))
        return self.pages.pop(0)


def make_memory(tmp, categories=("astro-ph.GA",), covered=None, screened=(), template=None):
    m = tmp / "m"
    m.mkdir()
    (m / "config.json").write_text(
        json.dumps(
            {
                "format": 1,
                "categories": list(categories),
                "fullReads": 12,
                **({"pageTemplate": template} if template else {}),
            }
        )
    )
    (m / "profile.md").write_text("I like stars.\n")
    (m / "learned.md").write_text("## Selection\n\n## Writing\n\n## Podcast\n")
    (m / "feedback.jsonl").write_text("")
    if covered:
        base = {
            "authors": ["A"],
            "categories": ["astro-ph.GA"],
            "abstract": "About stars.",
            "verdict": None,
            "grades": None,
            "summary": "",
            "reason": "",
            "read": False,
        }
        ap.memory.save_run(
            m,
            {
                "run": covered,
                "form": "skill",
                "screened": len(screened),
                "coveredThrough": covered,
                "categories": list(categories),
                "models": {},
                "gaps": [],
                "source": None,
            },
            [{"id": i, "title": f"Old paper {i}", "shown": True, **base} for i in screened],
            {},
        )
    return m


def run_fetch(tmp_path, monkeypatch, pages, latest=False, **mem):
    nb = make_memory(tmp_path, **mem)
    f = Fake(pages)
    monkeypatch.setattr(ap, "Client", lambda: f)

    class D(ap.datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 25, 12, tzinfo=tz)

    monkeypatch.setattr(ap, "datetime", D)
    ap.fetch(types.SimpleNamespace(run=tmp_path / "run", memory=nb, latest=latest))
    return f


def test_fetch(tmp_path, monkeypatch, capsys):
    f = run_fetch(
        tmp_path,
        monkeypatch,
        [oai(*DAY[:4], token="t"), oai(*DAY[4:]), oai(DAY[2])],
        covered="2026-12-23",
        categories=("astro-ph.GA", "stat.ME"),
    )
    day = ap.load_json(tmp_path / "run/papers/01.json")
    assert (day["from"], day["through"], len(day["papers"])) == ("2026-12-24", "2026-12-25", 4)
    assert "resumptionToken=t" in f.urls[1] and "from=2026-12-18" in f.urls[0] and len(f.urls) == 3
    g = (tmp_path / "run/groups/01.md").read_text()
    assert all(p["id"] in g for p in day["papers"]) and "late" in g
    assert "4 papers from 2 announcement(s)" in capsys.readouterr().out


def test_fetch_first_run_takes_newest(tmp_path, monkeypatch):
    run_fetch(tmp_path, monkeypatch, [oai(*DAY)])
    day = ap.load_json(tmp_path / "run/papers/01.json")
    assert ids(day["papers"]) == ["2612.39900"] and day["from"] == "2026-12-25"


def test_fetch_latest(tmp_path, monkeypatch):
    run_fetch(tmp_path, monkeypatch, [oai(*DAY)], latest=True, covered="2026-12-22")
    assert ids(ap.load_json(tmp_path / "run/papers/01.json")["papers"]) == ["2612.39900"]


def test_fetch_latest_after_a_long_gap_asks_for_days_not_months(tmp_path, monkeypatch):
    f = run_fetch(tmp_path, monkeypatch, [oai(*DAY)], latest=True, covered="2026-06-02")
    assert "from=2026-12-13" in f.urls[0]
    assert ids(ap.load_json(tmp_path / "run/papers/01.json")["papers"]) == ["2612.39900"]


def test_fetch_nothing(tmp_path, monkeypatch, capsys):
    run_fetch(tmp_path, monkeypatch, [oai(*DAY)], covered="2026-12-25")
    assert "nothing to screen" in capsys.readouterr().out and not (tmp_path / "run").exists()


HTML = (
    "<html><head><style>x</style></head><body><nav>menu</nav><article><h1>Title</h1><p>"
    'We find <math alttext="H_{0}=72.7\\pm 3.3"><mi>H</mi><mo>=</mo></math>'
    ' km/s, which <em>exceeds</em> the earlier value.</p><figure id="S1.F1">'
    '<img src="x1.png"><br><figcaption>Figure 1: The <math alttext="z"><mi>z</mi></math>'
    " plot.</figcaption></figure><p>After the figure.</p>"
    '<section class="ltx_bibliography"><p>Ref</p></section><p>Tail</p></article></body>'
    "</html>"
)


def test_text():
    p = ap.PaperText()
    p.feed(HTML)
    p.close()
    t = p.text()
    assert "We find $H_{0}=72.7\\pm 3.3$ km/s, which exceeds the earlier value." in t
    assert "menu" not in t and "Ref" not in t and "After the figure." in t and t.endswith("Tail")
    assert p.figures == [{"id": "S1.F1", "caption": "Figure 1: The $z$ plot.", "src": "x1.png"}]


NOTES = (
    "---\nread: full\nsource: script\nminutes: 25\n---\n### Results\n\nA value of 72.7 for 78 "
    "galaxies, and 0.873 in one case.\n\n> We measure a value of $72.7 \\pm 3.3$ for the 78 "
    "galaxies in our sample.\n"
)


def make_run(tmp, **over):
    run = tmp / "r"
    papers = [
        {
            "id": f"2612.0000{k}",
            "title": f"Paper $x$ {k}",
            "authors": ["A", "B", "C", "D"],
            "abstract": "The abstract sentence number that is certainly long enough to quote here.",
        }
        for k in range(1, 5)
    ]
    ap.save_json(
        run / "papers/01.json",
        {
            "source": "script",
            "from": "2026-12-24",
            "through": "2026-12-24",
            "categories": ["astro-ph.GA"],
            "papers": papers,
        },
    )
    ap.save_json(run / "grades/01.json", [[p["id"], 8, 5, "why </script>"] for p in papers])
    (run / "text").mkdir()
    (run / "text/2612.00001.txt").write_text(
        "Intro. We measure a value of $72.7 \\pm 3.3$ for the 78 galaxies in our sample. End."
    )
    (run / "notes").mkdir()
    (run / "notes/2612.00001.md").write_text(NOTES)
    (run / "notes/2612.00002.md").write_text("---\nread: abstract\n---\nOnly the abstract could be opened.")
    e = {"short": "s", "pitch": "p", "for_reader": ""}
    b = {
        "headline": "H </script><b>",
        "lede": "L",
        "themes": [
            {
                "title": "T",
                "intro": "I",
                "papers": [
                    {
                        "id": "2612.00001",
                        **e,
                        "text": "We find 72.7, or about 73, in 87% of cases.\n\n[[v-lead]]",
                        "more": "See [the other](2612.00002).",
                    },
                    {"id": "2612.00002", **e, "text": "t"},
                ],
            }
        ],
        "also": [{"id": "2612.00003", "line": "x"}],
        "missed": [{"id": "2612.00004", "reason": "x"}],
        "visuals": [{"id": "v-lead", "title": "t", "note": "n"}],
    }
    b.update(over)
    ap.save_json(run / "briefing.json", b)
    (run / "visuals.html").write_text('<div id="v-lead">v</div>')
    return types.SimpleNamespace(run=run, memory=make_memory(tmp), model="test"), b


def page_data(page):
    """What `build` put into a page."""
    text = page.read_text(encoding="utf-8")
    return json.loads(text.split("/* APARTURE-DATA-START */")[1].split("/* APARTURE-DATA-END */")[0])


def one(b):
    return b["themes"][0]["papers"][0]


def test_build(tmp_path, capsys):
    a, _ = make_run(tmp_path)
    ap.build(a)
    out = capsys.readouterr().out
    assert "saved text of 1 papers and to the abstract of 1" in out
    page = (tmp_path / "r/aparture-2026-12-24.html").read_text()
    d = json.loads(page.split("/* APARTURE-DATA-START */")[1].split("/* APARTURE-DATA-END */")[0])
    p = d["themes"][0]["papers"]
    assert (
        d["headline"] == "H </script><b>"
        and d["counts"] == {"screened": 4, "read": 1}
        and [x["read"] for x in p] == ["full", "abstract"]
    )
    assert p[0]["minutes"] == 25 and p[0]["notes"].startswith("### Results") and p[0]["html"] is False
    assert "H </script>" not in page and '<div id="v-lead">v</div>' in page


@pytest.mark.parametrize(
    "change,word",
    [
        (lambda b: one(b).update(id="2612.99999"), "not one of today's"),
        (lambda b: one(b).update(text="We find 74.9.\n\n[[v-lead]]"), "not in its notes or the paper: 74.9"),
        (lambda b: one(b).update(more="In 91% of cases"), "not in its notes or the paper: 91"),
        (lambda b: b["also"].append({"id": "2612.00001", "line": "x"}), "listed twice"),
        (lambda b: one(b).update(pitch=""), "pitch is empty"),
        (lambda b: one(b).update(title="Another"), "title differs"),
        (lambda b: one(b).update(id="2612.00003"), "there is no RUN/notes"),
        (lambda b: one(b).update(text="no place"), "has no place"),
        (lambda b: one(b).update(more="[[v-lead]]"), "placed twice"),
        (lambda b: one(b).update(more="[[v-other]]"), "neither in visuals"),
        (lambda b: b["visuals"][0].update(note=""), "needs a title"),
        (
            lambda b: b.update(
                edit={"file": "profile.md", "find": "I like planets.", "replace": "x", "why": "y"}
            ),
            "stands in profile.md 0 times",
        ),
    ],
)
def test_build_refuses(tmp_path, change, word):
    a, b = make_run(tmp_path)
    change(b)
    ap.save_json(a.run / "briefing.json", b)
    with pytest.raises(ap.ApartureError, match=word):
        ap.build(a)


@pytest.mark.parametrize(
    "old,new,word",
    [
        ("72.7 \\pm 3.3", "73.7 \\pm 3.3", "does not match the paper"),
        (
            "We measure a value of $72.7 \\pm 3.3$ for the 78 galaxies in our sample.",
            "Too short",
            "shorter than 40",
        ),
        ("> We", "We", "hold no quote"),
        ("read: full", "read: skimmed", "needs `read"),
        ("---\nread", "read", "has to open with"),
    ],
)
def test_notes_refused(tmp_path, old, new, word):
    a, _ = make_run(tmp_path)
    (a.run / "notes/2612.00001.md").write_text(NOTES.replace(old, new, 1))
    with pytest.raises(ap.ApartureError, match=word):
        ap.build(a)


def test_browser_source(tmp_path, capsys):
    a, _ = make_run(tmp_path)
    (a.run / "text/2612.00001.txt").unlink()
    with pytest.raises(ap.ApartureError, match="text is not saved"):
        ap.build(a)
    (a.run / "notes/2612.00001.md").write_text(NOTES.replace("source: script", "source: browser"))
    ap.build(a)
    assert "quotes of 1 read in a browser" in capsys.readouterr().out

    def page():
        return one(page_data(a.run / "aparture-2026-12-24.html"))["html"]

    assert page() is True
    (a.run / "notes/2612.00001.md").write_text(NOTES.replace("source: script", "source: browser\nhtml: no"))
    ap.build(a)
    assert page() is False


@pytest.mark.parametrize(
    "number,ok",
    [("73", True), ("72.7", True), ("72", False), ("87.3", False), ("0.87", True), ("0.88", False)],
)
def test_stated_in(number, ok):
    assert ap.stated_in(number, {"72.7", "0.873"}) is ok


def test_quotes_and_numbers():
    assert ap.quotes_in("a\n\n> one\n> two\n\nb\n> three") == ["one\ntwo", "three"]
    assert ap.numbers_in("In 8,192 features, −0.61 at 5 and $10^{4}$") == {
        Decimal(8192),
        Decimal("0.61"),
        Decimal(10),
    }


def test_grades(tmp_path):
    ap.save_json(
        tmp_path / "grades/1.json", [["a", 5, 5, "r"], ["a", 5, 5, "r"], ["z", 5, 11, "r"], ["b", 5]]
    )
    with pytest.raises(ap.ApartureError) as e:
        ap.load_grades(tmp_path, {"a": 1, "b": 1})
    for w in ("z is not one", "outside 0", "'b', 5] is not", "b has no grade"):
        assert w in str(e.value)


def test_example_in_template_builds():
    t = (ap.SKILL_DIR / "page/template.html").read_text()
    json.loads(
        t.split("/* APARTURE-DATA-START */\n")[1]
        .split("/* APARTURE-DATA-END */\n</")[0]
        .split("/* APARTURE-DATA-END")[0]
    )


def test_join(tmp_path):
    def part(category, *found):
        day = {"from": "2026-12-24", "through": "2026-12-24"}
        return {**day, "categories": [category], "papers": list(found)}

    ap.save_json(
        tmp_path / "papers/01.json",
        part("a", {"id": "1", "title": "t", "abstract": ""}, {"id": "2", "title": "t", "abstract": "x"}),
    )
    ap.save_json(
        tmp_path / "papers/02.json",
        part("b", {"id": "1", "title": "t", "abstract": "y"}, {"id": "2", "title": "t", "abstract": ""}),
    )
    d = ap.load_day(tmp_path)
    assert d["categories"] == ["a", "b"] and [p["abstract"] for p in d["papers"].values()] == ["y", "x"]
    ap.save_json(tmp_path / "grades/1.json", [["1", 5, 5, "r"], ["2", 1, 1, "r"]])
    ap.save_json(tmp_path / "grades/2.json", [["1", 7, 4, "s"]])
    assert ap.load_grades(tmp_path, d["papers"])["1"] == (7.0, 4.0, "s")


@pytest.mark.parametrize(
    "source,part,ok",
    [
        ("a slope of -0.13 mag", "0.13 mag", False),
        ("a slope of −0.13 mag", "slope of -0.13 mag", True),
        ("10^{-5}", "10^{5}", False),
        ("10⁻⁵ of", "10^{-5}", True),
        ("10⁵ stars and 40-50 clusters", "105 stars", False),
        ("40–50 clusters", "4050 clusters", False),
        ("40–50 clusters", "40-50 clusters", True),
        ("is inconsistent with it", "consistent with it", False),
        ("in 12 345 galaxies", "345 galaxies", False),
        ("in 12 345 galaxies", "12\u202f345 galaxies", True),
        ("72.7 ± 3.3", "2.7 ± 3", False),
        ("72.7 ± 3.3", "72.7 ± 3", False),
        ("$72.7 \\pm 3.3$ km", "72.7 ± 3.3", True),
        ("semi-\nanalytic “model”", 'semianalytic "model"', True),
        ("model’s ﬁt.", "model's fit", True),
        ("values 72.7, 68.2 and 70.1", "72.7", True),
        ("seen from 2020. 12 clusters", "from 2020", True),
        ("72.7 3.3", "72.7", True),
        ("Gaia DR3 375 million stars", "375 million stars", True),
        ("the prior—which we drop—matters", "which we drop", True),
        ("low- and high-mass", "and high-mass", True),
        ("about 10^{12} Msun", "12 Msun", False),
        ("slope − 0.13 mag", "0.13 mag", False),
        ("4.3$\\sigma$ and $\\Delta G$", "4.3σ and ΔG", True),
        ("not able to", "notable to", False),
        ("(Lee 2020) finds", "(Lee 2020) finds", True),
        ("of 1,060 stars", "1060 stars", False),
        ("p<0.05 in 12 345 cases", "in 12345 cases", True),
    ],
)
def test_contains(source, part, ok):
    assert ap.contains(source, part) is ok


def test_holiday_correction_does_not_hide_the_newest_batch():
    ps = ap.parse_records(
        oai(
            rec("2612.37000", "2026-12-23", "Mon, 21 Dec 2026 20:00:00 GMT"),
            rec("2612.38000", "2026-12-25", "Tue, 22 Dec 2026 20:00:00 GMT", 2),
            rec("2612.38001", "2026-12-24", "Tue, 22 Dec 2026 20:00:00 GMT"),
        )
    )[0]
    assert ap.announcement_dates(ps, date(2026, 12, 20))[-1] == date(2026, 12, 24)
    assert ids(ap.select_new(ps, date(2026, 12, 23))[0]) == ["2612.38000", "2612.38001"]


def test_papers_added_to_a_screened_date_count():
    ps = ap.parse_records(
        oai(
            rec("2612.38000", "2026-12-24", "Tue, 22 Dec 2026 20:00:00 GMT"),
            rec("2612.38005", "2026-12-24", "Tue, 22 Dec 2026 20:00:00 GMT"),
        )
    )[0]
    known = {"2612.38000"}
    assert (
        ids(ap.select_new(ps, date(2026, 12, 24), known, screened=True)[0]) == ["2612.38005"]
        and ap.select_new(ps, date(2026, 12, 24), known)[0] == []
    )


def test_memory_settings(tmp_path):
    m = make_memory(tmp_path, covered="2026-12-21", screened=["2612.38000"])
    s = ap.read_memory(m)
    assert s["covered"] == date(2026, 12, 21) and s["categories"] == ["astro-ph.GA"] and s["template"] is None
    (m / "profile.md").unlink()
    with pytest.raises(ap.ApartureError, match="no profile"):
        ap.read_memory(m)


@pytest.mark.parametrize("command", [ap.build, ap.save])
def test_a_folder_of_the_earlier_skill_is_left_alone(tmp_path, command):
    """It has the same file names, and its runs have no `run.json`, so saving would replace them."""
    args, _ = make_run(tmp_path)
    old = args.memory / "runs/2026-12-24/briefing.json"
    ap.memory.write_text(old, "{}")
    for path in (old, old.parent):
        os.utime(path, (0, 0))
    ap.save_json(args.memory / "config.json", {"categories": ["astro-ph.GA"], "readCount": 12})
    with pytest.raises(ap.ApartureError, match="was left alone"):
        command(args)
    assert old.read_text() == "{}"


def test_memory_refuses_a_wrong_category(tmp_path):
    with pytest.raises(ap.ApartureError, match="not an arXiv category"):
        ap.read_memory(make_memory(tmp_path, categories=("stat.ME (methods)",)))


def test_accents():
    assert (
        ap.plain_accents(
            'Schr\\"odinger, Fran\\c{c}ois, S\\\'anchez, \\v{C}apek, J\\o rgensen, \\"{U}, Erd\\H{o}s'
        )
        == "Schrödinger, François, Sánchez, Čapek, Jørgensen, Ü, Erdős"
    )


def test_parser_survives_bad_html():
    p = ap.PaperText()
    p.feed(
        "<nav><p>menu</nav><p class>All of it.</p><table><tr><td>72.7</td><td>3.3</td></tr>"
        '</table><figure id="F2"><figure id="F2.a"><img src="a.png"></figure><figcaption>'
        "Figure 2: Both.</figcaption></figure>"
    )
    p.close()
    assert (
        "All of it." in p.text()
        and "menu" not in p.text()
        and "72.7 3.3" in p.text()
        and p.figures == [{"id": "F2", "caption": "Figure 2: Both.", "src": "a.png"}]
    )


@pytest.mark.parametrize(
    "change,word",
    [
        (lambda b: b.update(gaps="stat.ME"), "gaps is not a list"),
        (lambda b: b.update(question="x"), "question needs"),
        (lambda b: b.update(question={"text": "x"}), "question needs"),
        (lambda b: b.update(themes=None), "themes is not"),
        (lambda b: b.update(themes=["x"]), "themes is not"),
        (lambda b: b["themes"][0].update(title=""), "theme 1 needs"),
        (lambda b: b["themes"][0].pop("papers"), "theme 1 has no papers"),
        (lambda b: one(b).update(earlier="2611.00001"), "earlier of 2612.00001"),
        (lambda b: one(b).pop("id"), "papers of theme 1"),
        (lambda b: one(b).update(figure="S3.F2"), "needs an id"),
        (lambda b: b.update(also=None), "also is not a list"),
        (lambda b: b.update(headline=""), "headline is empty"),
    ],
)
def test_build_refuses_bad_shapes(tmp_path, change, word):
    a, b = make_run(tmp_path)
    change(b)
    ap.save_json(a.run / "briefing.json", b)
    with pytest.raises(ap.ApartureError, match=word):
        ap.build(a)


def test_visuals_checks():
    b = {"visuals": [], "lede": "", "themes": []}
    assert (
        ap.check_figures(
            b, {}, "<svg xmlns='http://www.w3.org/2000/svg'></svg><a href='https://arxiv.org/abs/1'>x</a>"
        )
        == []
    )
    for bad in (
        "<style>@import 'https://x.com/a.css'</style>",
        "<script>fetch('HTTPS://x.com')</script>",
        "<script>1",
    ):
        assert ap.check_figures(b, {}, bad)


def test_expired_token_restarts_once():
    e = oai_error("badResumptionToken")
    f = Fake([oai(DAY[0], token="t"), e, oai(DAY[0], DAY[1])])
    assert len(ap.harvest(f, ["astro-ph.GA"], date(2026, 12, 20))) == 2
    with pytest.raises(ap.ApartureError):
        ap.harvest(Fake([oai(DAY[0], token="t"), e, e]), ["astro-ph.GA"], date(2026, 12, 20))


def test_client_retries_then_explains(monkeypatch):
    monkeypatch.setattr(ap.time, "sleep", lambda s: None)
    calls = []

    def boom(exc):
        def f(*a, **k):
            calls.append(1)
            raise exc

        return f

    monkeypatch.setattr(ap.urllib.request, "urlopen", boom(TimeoutError("slow")))
    with pytest.raises(ap.ApartureError):
        ap.Client().get("https://arxiv.org/x", 0)
    assert len(calls) == 4
    calls.clear()
    monkeypatch.setattr(
        ap.urllib.request, "urlopen", boom(urllib.error.URLError("Tunnel connection failed: 403"))
    )
    with pytest.raises(ap.ApartureError, match="Use a browser"):
        ap.Client().get("https://arxiv.org/x", 0)
    assert len(calls) == 1


def test_fetch_skips_screened_papers_and_shows_earlier_ones(tmp_path, monkeypatch):
    run_fetch(tmp_path, monkeypatch, [oai(*DAY)], covered="2026-12-23", screened=["2612.37785"])
    g = (tmp_path / "run/groups/01.md").read_text()
    assert "## 2612.37785" not in g and "## 2612.39900" in g


def test_groups_carry_reactions(tmp_path):
    m = make_memory(tmp_path, covered="2026-12-20", screened=["2612.00009"])
    ap.memory.add_event(
        m,
        {
            "at": "2026-12-20T10:00:00Z",
            "run": "2026-12-20",
            "source": "chat",
            "type": "star",
            "id": "2612.00009",
        },
    )
    ap.write_run(
        tmp_path / "r",
        [
            {
                "id": "2612.1",
                "title": "New paper about stars",
                "authors": [],
                "categories": [],
                "abstract": "stars",
            }
        ],
        [],
        [date(2026, 12, 24)],
        ap.read_memory(m),
    )
    assert (
        "Earlier: 2612.00009 (2026-12-20, in a briefing; star on 2026-12-20) Old paper"
        in (tmp_path / "r/groups/01.md").read_text()
    )


REACTIONS = """My reactions to the aparture briefing of 2026-12-24:
star 1 (2612.00001)
skip 2 (2612.00002): Too incremental
knew 3 (2612.00003)
note 3 (2612.00003): Compare with SBI: worth it
read 4 (2612.00004)
accept the profile edit: replace "I like stars." with "I like galaxies."
answer to "More theory? (yes): or no": Yes
something else
"""


def test_the_whole_loop(tmp_path, capsys, monkeypatch):
    a, b = make_run(tmp_path)
    b["edit"] = {"file": "profile.md", "find": "I like stars.", "replace": "I like galaxies.", "why": "w"}
    ap.save_json(a.run / "briefing.json", b)
    ap.build(a)
    ap.save(a)
    assert ap.memory.check(a.memory) == []
    line = json.loads((a.memory / "runs/2026-12-24/papers.jsonl").read_text().splitlines()[0])
    assert (
        line["grades"] == {"scale": "fit-strength", "fit": 8, "strength": 5}
        and line["read"]
        and line["shown"]
    )
    note = (a.memory / "notes/2612.00001.md").read_text()
    assert note.startswith("# Paper") and "72.7" in note and "read:" not in note.split("### ")[1]
    f = tmp_path / "t.txt"
    f.write_text(REACTIONS)
    r = types.SimpleNamespace(memory=a.memory, file=str(f))
    capsys.readouterr()
    ap.react(r)
    out = capsys.readouterr().out
    assert (
        "Saved 8 reactions" in out
        and "Not understood, so save it as a comment by hand: something else" in out
        and "Run `apply`" in out
        and ap.memory.check(a.memory) == []
    )
    kinds = [e["type"] for e in ap.memory.read_events(a.memory)]
    assert sorted(kinds) == sorted(
        ["star", "dismiss", "comment", "already-knew", "comment", "comment", "proposal-decision", "answer"]
    )
    ap.react(r)
    assert "Saved 0 reactions" in capsys.readouterr().out
    ap.apply(a)
    assert (a.memory / "profile.md").read_text() == "I like galaxies.\n" and len(
        list((a.memory / "profile-history").iterdir())
    ) == 1
    with pytest.raises(ap.ApartureError, match="already applied"):
        ap.apply(a)
    shown = {x["id"]: x for x in ap.remembered(a.memory)}
    assert "dismiss" in shown["2612.00002"]["status"]


def test_apply_needs_a_yes_and_unchanged_text(tmp_path, capsys):
    a, b = make_run(tmp_path)
    b["edit"] = {
        "file": "learned.md",
        "find": "",
        "section": "Selection",
        "replace": "- No surveys.",
        "why": "w",
    }
    ap.save_json(a.run / "briefing.json", b)
    ap.save(a)
    with pytest.raises(ap.ApartureError, match="not accepted"):
        ap.apply(a)
    ap.memory.add_event(
        a.memory,
        {
            "at": "2026-12-24T10:00:00Z",
            "run": "2026-12-24",
            "source": "page",
            "type": "proposal-decision",
            "proposal": "p1",
            "decision": "accept",
        },
    )
    ap.apply(a)
    assert "## Selection\n- No surveys.\n\n## Writing" in (a.memory / "learned.md").read_text()


def test_react_refuses_other_text(tmp_path):
    with pytest.raises(ap.ApartureError):
        ap.read_reactions("star 1 (2612.00001)")


def test_dates_and_earlier_papers_in_a_text(tmp_path):
    a, b = make_run(tmp_path)
    one(b).update(
        text="On May 14, 2026 you read about 55 stars. We find 72.7.\n\n[[v-lead]]", earlier=["2611.00001"]
    )
    ap.save_json(a.run / "briefing.json", b)
    with pytest.raises(ap.ApartureError, match="no notes on 2611.00001"):
        ap.build(a)
    (a.memory / "notes").mkdir()
    (a.memory / "notes/2611.00001.md").write_text("# Old\n\n55 stars")
    ap.build(a)


def test_earlier_can_be_null(tmp_path):
    a, b = make_run(tmp_path)
    one(b)["earlier"] = None
    ap.save_json(a.run / "briefing.json", b)
    ap.build(a)


def test_revised_top_paper_on_a_holiday():
    ps = ap.parse_records(
        oai(
            rec("2612.38000", "2026-12-24", "Tue, 22 Dec 2026 20:00:00 GMT"),
            rec("2612.38005", "2026-12-25", "Tue, 22 Dec 2026 20:00:00 GMT", 2),
        )
    )[0]
    assert ap.announcement_dates(ps, date(2026, 12, 20)) == [date(2026, 12, 24)]


def test_notes_and_powers():
    p = ap.PaperText()
    p.feed(
        '<p>We use 78 galaxies<span class="ltx_note ltx_role_footnote"><sup>1</sup><span>'
        "1See the page.</span></span> from 10<sup>5</sup> candidates.</p>"
    )
    p.close()
    assert ap.contains(p.text(), "78 galaxies from 10⁵ candidates") and not ap.contains(
        p.text(), "105 candidates"
    )
