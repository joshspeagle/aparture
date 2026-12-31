"""What `build` refuses, and what it lets through."""

import re

import pytest
from test_aparture import Fake, ap, make_run, one

PNG = b"\x89PNG\r\n"


def problems(tmp_path, change):
    """Builds a small run after a change, and returns what the checks say."""
    args, briefing = make_run(tmp_path)
    change(briefing)
    ap.save_json(args.run / "briefing.json", briefing)
    try:
        ap.build(args)
    except ap.ApartureError as error:
        return str(error)
    return ""


# --- Numbers ---


@pytest.mark.parametrize(
    ("where", "change"),
    [
        ("headline", lambda b: b.update(headline="A bias of 47%")),
        ("opening", lambda b: b.update(lede="It fails for 47 clusters.")),
        ("theme 1", lambda b: b["themes"][0].update(intro="In 47 of them")),
        ("also 2612.00003", lambda b: b["also"][0].update(line="Finds 47 km/s.")),
        ("missed 2612.00004", lambda b: b["missed"][0].update(reason="Finds 47 km/s.")),
        ("figure v-lead", lambda b: b["visuals"][0].update(note="47 runs")),
        ("theme 2612.00001", lambda b: one(b).update(short="A bias of 47%")),
        ("theme 2612.00001", lambda b: one(b).update(figure={"id": "S1", "caption": "47 stars"})),
    ],
)
def test_every_text_needs_a_source_for_its_numbers(tmp_path, where, change):
    assert re.search(rf"{where}: numbers that are not in .*: 47", problems(tmp_path, change))


@pytest.mark.parametrize(
    ("told", "aside"),
    [
        ("A slope of 47", None),  # In no part of the notes.
        ("A slope of 2.84", "2.84"),  # 2.844, rounded.
        ("Slopes of 2.84 and 47", "2.84"),
    ],
)
@pytest.mark.parametrize("place", ["paper", "opening"])
def test_a_number_for_the_writer_alone_is_refused_with_the_reason(tmp_path, told, aside, place):
    args, briefing = make_run(tmp_path)
    with (args.run / "notes/2612.00001.md").open("a") as file:
        file.write("\n\n### For the writer\n\nThe slope is 2.844.\n")
    (one(briefing) if place == "paper" else briefing).update({"pitch" if place == "paper" else "lede": told})
    ap.save_json(args.run / "briefing.json", briefing)
    with pytest.raises(ap.ApartureError) as error:
        ap.build(args)
    assert "numbers that are not in" in str(error.value)
    reason = f'For {aside}, the notes have a number under "For the writer" alone, and that section does not count.'
    assert (reason in str(error.value)) == bool(aside)
    assert ("For the writer" in str(error.value)) == bool(aside)


@pytest.mark.parametrize(
    ("told", "source", "ok"),
    [
        ("about 8,000 features", "8,192 features", True),
        ("about 9,000 features", "8,192 features", False),
        ("about 70%", "68.4%", True),
        ("10 clusters", "14 clusters", False),
        ("1.2 million stars", "1,234,567 stars", True),
        ("1.2 million stars", "1.2M stars", True),
        ("1.2 million stars", "$1.2\\times10^{6}$ stars", True),
        ("1.2 million stars", "1.2 billion stars", False),
        ("11 new binaries", "eleven new binaries", True),
        ("On 14 May 2026, in December 2026, on May 14 and 2026-05-14", "", True),
        ("In 2026", "", False),
        ("cuts it by 9%", "by 0.09", True),
        ("cuts it by 9%", "by 0.08", False),
        ("5 times faster", "three times", False),
        ("Section 5 and 5 papers", "", True),
    ],
)
def test_numbers_and_their_sources(told, source, ok):
    assert (ap.unsourced(told, ap.source_numbers(source), "x") == []) is ok


# --- Quotes ---


@pytest.mark.parametrize("field", ["text", "more", "for_reader"])
def test_an_invented_quote_is_refused_in_every_layer(tmp_path, field):
    quote = "> The authors never wrote this sentence anywhere in the paper."
    assert "does not match the paper" in problems(tmp_path, lambda b: one(b).update({field: quote}))


def test_a_quote_needs_an_abstract_to_compare_with():
    notes = {"read": "abstract", "text": "> A sentence that nobody ever wrote, and long enough."}
    found, _ = ap.check_paper(
        {"id": "1", "short": "s", "pitch": "p", "text": "t"}, {"abstract": ""}, notes, ""
    )
    assert "no abstract in RUN/papers" in found[0]


# --- Figures ---


@pytest.mark.parametrize("text", ["We find 72.7.\n[[v-lead]]", "See [[v-lead]] here."])
def test_a_figure_mark_needs_its_own_paragraph(tmp_path, text):
    assert "[[v-lead]] needs a paragraph of its own" in problems(tmp_path, lambda b: one(b).update(text=text))


def test_a_figure_of_one_paper_cannot_stand_in_another(tmp_path):
    def change(briefing):
        one(briefing)["figure"] = {"id": "S3.F2", "caption": "c"}
        briefing["themes"][0]["papers"][1]["text"] = "t\n\n[[S3.F2]]"

    found = problems(tmp_path, change)
    assert "2612.00001: figure S3.F2 has no place" in found
    assert "2612.00002: [[S3.F2]] is neither in visuals nor this paper's figure" in found


def test_brackets_in_mathematics_are_no_figure():
    assert ap.figure_marks("The set $[[n]]$.\n\n[[v-a]]") == (["v-a"], [])


@pytest.mark.parametrize(
    "code", ['<img src="//x.com/a.png">', "<a href=//x.com>", "<style>a{b:url(//x.com/a)}</style>"]
)
def test_addresses_without_a_scheme_are_other_sites_too(code):
    assert "another site: //x.com" in ap.check_figures({"lede": "", "themes": []}, {}, code)[0]


def test_a_comment_in_a_script_is_no_address():
    code = "<script>\n// one dot per star\nx = 1; // done\n</script>"
    assert ap.check_figures({"lede": "", "themes": []}, {}, code) == []


@pytest.mark.parametrize(
    ("src", "address"),
    [("2612.00001v1/figures/x.png", "2612.00001v1/figures/x.png"), ("x1.png", "2612.00001/x1.png")],
)
def test_only_an_open_license_puts_the_image_on_the_page(src, address):
    paper = {"id": "2612.00001", "figure": {"id": "F1", "caption": "c"}}
    figures = [{"id": "F1", "caption": "Figure 1: x", "src": src}]
    client = Fake([PNG])
    closed = ap.with_figure(
        client, paper, {"license": "http://arxiv.org/licenses/nonexclusive-distrib/1.0/"}, figures
    )
    assert "data" not in closed and client.urls == []
    opened = ap.with_figure(
        client, paper, {"license": "http://creativecommons.org/licenses/by/4.0/"}, figures
    )
    assert opened["data"].startswith("data:image/png") and client.urls == [
        f"https://arxiv.org/html/{address}"
    ]
    assert client.calls == [
        (f"https://arxiv.org/html/{address}", ap.PAGE_WAIT_S, ap.MAX_FIGURE_BYTES, ("https", "arxiv.org"))
    ]
    assert closed["id"] == "F1" and opened["id"] == "F1"
    browser = ap.with_figure(
        client,
        {
            "id": "2612.00001",
            "figure": {
                "id": "F1",
                "caption": "c",
                "label": "Figure 1",
                "data": "https://evil.example/track.png",
                "license": "spoofed",
            },
        },
        {},
        None,
    )
    assert browser == {
        "id": "F1",
        "caption": "c",
        "label": "Figure 1",
        "href": "https://arxiv.org/html/2612.00001#F1",
    }


@pytest.mark.parametrize(
    "src",
    [
        "https://evil.example/x.png",
        "//evil.example/x.png",
        "http://arxiv.org/html/2612.00001/x.png",
        "file:///example/x.png",
    ],
)
def test_with_figure_refuses_urls_outside_https_arxiv(src):
    paper = {"id": "2612.00001", "figure": {"id": "F1", "caption": "c"}}
    figures = [{"id": "F1", "caption": "Figure 1: x", "src": src}]
    client = Fake([PNG])
    result = ap.with_figure(
        client, paper, {"license": "http://creativecommons.org/licenses/by/4.0/"}, figures
    )
    assert client.urls == [] and "data" not in result and result["id"] == "F1"


@pytest.mark.parametrize(
    "newurl",
    [
        "https://evil.example/x.png",
        "http://arxiv.org/html/2612.00001/x.png",
        "file:///example/secret",
    ],
)
def test_origin_redirect_handler_blocks_off_origin_before_connecting(newurl):
    handler = ap._OriginRedirectHandler(("HTTPS", "ARXIV.ORG"))
    req = ap.urllib.request.Request("https://arxiv.org/html/2612.00001/x.png")
    with pytest.raises(ap.ApartureError, match="Refused redirect"):
        handler.redirect_request(req, None, 302, "Found", {}, newurl)


def test_client_get_enforces_origin_and_max_bytes(monkeypatch):
    seen = {}

    class FakeResponse:
        def __init__(self, url, body):
            self._url, self._body = url, body

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def geturl(self):
            return self._url

        def read(self, size=None):
            seen["size"] = size
            return self._body[:size] if size is not None else self._body

    class FakeOpener:
        def __init__(self, response):
            self._response = response

        def open(self, req, timeout=None):
            seen["url"] = req.full_url
            return self._response

    calls = 0

    def fake_build_opener(*_handlers):
        nonlocal calls
        calls += 1
        return FakeOpener(FakeResponse("https://arxiv.org/html/2612.00001/x.png", b"abcdef"))

    monkeypatch.setattr(ap.urllib.request, "build_opener", fake_build_opener)
    with pytest.raises(ap.ApartureError, match="Refused URL"):
        ap.Client().get("https://evil.example/x.png", 0, allowed_origin=("https", "arxiv.org"))
    assert calls == 0

    got = ap.Client().get(
        "https://arxiv.org/html/2612.00001/x.png",
        0,
        max_bytes=4,
        allowed_origin=("https", "arxiv.org"),
    )
    assert got == b"abcde" and seen["size"] == 5

    monkeypatch.setattr(
        ap.urllib.request,
        "build_opener",
        lambda *_h: FakeOpener(FakeResponse("https://evil.example/x.png", b"x")),
    )
    with pytest.raises(ap.ApartureError, match="Refused redirect"):
        ap.Client().get(
            "https://arxiv.org/html/2612.00001/x.png", 0, allowed_origin=("https", "arxiv.org")
        )


# --- The proposed edit ---


@pytest.mark.parametrize(
    ("edit", "word"),
    [
        ({"file": "config.json"}, "edit needs a file"),
        ({"find": "I like stars."}, "edit needs a file"),
        ({"file": "learned.md", "find": "## "}, "stands in learned.md 3 times"),
        ({"file": "learned.md", "section": "selection"}, "no heading `## selection`"),
        ({"file": "learned.md"}, "needs a section"),
        ({"file": "profile.md", "replace": "I like stars."}, "has the new text already"),
    ],
)
def test_an_edit_that_could_not_be_made_is_refused(tmp_path, edit, word):
    assert word in problems(tmp_path, lambda b: b.update(edit={"replace": "x", "why": "y", **edit}))


def test_a_rule_under_an_existing_heading_passes(tmp_path):
    edit = {"file": "learned.md", "section": "Selection", "replace": "- x", "why": "y"}
    assert problems(tmp_path, lambda b: b.update(edit=edit)) == ""
