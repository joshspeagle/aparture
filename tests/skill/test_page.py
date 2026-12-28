"""The message that the page writes, run with Node and read back by `react`."""

import json
import shutil
import subprocess

import pytest
from conftest import ROOT
from test_aparture import Fake, ap, make_run, one

pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs Node")


def messages(state, *later):
    """Runs the page's code for its message.

    Args:
        state: The reactions on the page, as it keeps them.
        later: States that follow, each after the message before was sent.

    Returns:
        One result of `read_reactions` for each state.
    """
    page = (ap.SKILL_DIR / "page/template.html").read_text(encoding="utf-8")
    code = page[page.index("const words = ") : page.index("const paint = ")]
    code = f"""
        const question = {{ text: 'More theory?\\nOr data?' }};
        const D = {{ date: '2026-12-24', run: '2026-12-24-2', question }};
        const order = [{{ id: '2612.00001' }}, {{ id: '2612.00002' }}];
        const numberOf = new Map(order.map((p, i) => [p.id, i + 1]));
        let S = {{}};
        const send = (next) => {{
            S = {{ ...next, sent: S.sent }};
            const sent = message(); markSent(S, words()); return sent;
        }};
        {code}
        console.log(JSON.stringify({json.dumps([state, *later])}.map(send)));
    """
    done = subprocess.run(["node", "-e", code], capture_output=True, check=True, text=True, encoding="utf-8")
    return [ap.read_reactions(text) for text in json.loads(done.stdout)]


def test_every_reaction_arrives_with_its_run():
    state = {
        "2612.00001": {"star": "", "note": "Compare with SBI.\nThen with MCMC."},
        "2612.00002": {"skip": "Too incremental"},
        "edit": {"say": "accept", "to": 'add "- No surveys.\n- No catalogs."'},
        "question": {"say": "Yes"},
    }
    [(day, run, events, unread)] = messages(state)
    assert (day, run, unread) == ("2026-12-24", "2026-12-24-2", [])
    assert [e["type"] for e in events] == [
        "star",
        "comment",
        "dismiss",
        "proposal-decision",
        "answer",
    ]
    assert events[1]["text"] == "Compare with SBI. Then with MCMC."
    assert events[2]["text"] == "Too incremental"


def test_taking_back_a_sent_star_is_sent_too():
    first, second, third = messages(
        {"2612.00001": {"star": ""}}, {"2612.00001": {}}, {"2612.00001": {"skip": ""}}
    )
    assert [e["type"] for e in first[2]] == ["star"]
    assert [e["type"] for e in second[2]] == ["unstar"]
    assert [e["type"] for e in third[2]] == ["dismiss"]
    assert messages({"2612.00001": {"star": ""}}, {"2612.00001": {}}, {"2612.00001": {}})[2][2] == []


def test_a_star_that_was_never_sent_leaves_no_trace():
    assert messages({"2612.00001": {}})[0][2] == []


def test_inline_preserves_asterisks_in_urls_and_tex_frac():
    page = (ap.SKILL_DIR / "page/template.html").read_text(encoding="utf-8")
    helpers = page[page.index("const esc = ") : page.index("\n\n// Simple TeX to text.")]
    tex_code = page[page.index("const SYM = ") : page.index("const tex = ")]
    inline_code = page[page.index("const inline = ") : page.index("const row = ")]
    code = f"""
        {helpers}
        const numberOf = new Map();
        {tex_code}
        const tex = (s) => texBody(s);
        {inline_code}
        console.log(JSON.stringify({{
            url: inline('See [x](https://example.com/a*b*c)'),
            emph: inline('See [*foo*](https://example.com/x)'),
            sentinel: inline('Before \\u0000L0\\u0000 after'),
            frac: texBody('\\\\frac{{alpha}}{{beta}}'),
        }}));
    """
    done = subprocess.run(["node", "-e", code], capture_output=True, check=True, text=True, encoding="utf-8")
    got = json.loads(done.stdout)
    assert got["url"] == 'See <a href="https://example.com/a*b*c" target="_blank" rel="noopener">x</a>'
    assert got["emph"] == 'See <a href="https://example.com/x" target="_blank" rel="noopener"><em>foo</em></a>'
    assert got["sentinel"] == "Before \u0000L0\u0000 after"
    assert got["frac"] == "alpha/beta"


@pytest.mark.skipif(not (ROOT / "node_modules/jsdom").exists(), reason="needs npm ci")
def test_aparture_py_built_figures_render_in_jsdom(tmp_path, monkeypatch):
    """Run aparture.py build end-to-end and verify emitted HTML renders CC and non-CC figures in JSDOM."""
    png = b"\x89PNG\r\n"
    for name, license_url, expect_img in [
        ("cc", "http://creativecommons.org/licenses/by/4.0/", True),
        ("noncc", "http://arxiv.org/licenses/nonexclusive-distrib/1.0/", False),
    ]:
        case_dir = tmp_path / name
        args, briefing = make_run(case_dir)
        paper = one(briefing)
        paper["figure"] = {"id": "S1", "caption": "Cap"}
        paper["text"] += "\n\n[[S1]]"
        ap.save_json(args.run / "briefing.json", briefing)
        papers = ap.load_json(args.run / "papers/01.json")
        papers["papers"][0]["license"] = license_url
        ap.save_json(args.run / "papers/01.json", papers)
        ap.save_json(
            args.run / "text/2612.00001.json",
            [{"id": "S1", "caption": "Figure 1: x", "src": "2612.00001v1/x1.png"}],
        )
        fake = Fake([png])
        monkeypatch.setattr(ap, "Client", lambda fake=fake: fake)
        ap.build(args)
        [page_file] = (args.run).glob("aparture-*.html")
        js = (
            "const fs = require('node:fs');"
            "const { JSDOM } = require('jsdom');"
            f"const html = fs.readFileSync({json.dumps(str(page_file))}, 'utf8');"
            "const { window } = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.test/' });"
            "setTimeout(() => {"
            "  const img = window.document.querySelector('figure.viz img');"
            "  const link = window.document.querySelector('figure.viz figcaption a');"
            "  console.log(JSON.stringify({ img: img ? img.getAttribute('src') : null, href: link ? link.getAttribute('href') : null }));"
            "}, 20);"
        )
        done = subprocess.run(
            ["node", "-e", js], cwd=ROOT, capture_output=True, check=True, text=True, encoding="utf-8"
        )
        out = json.loads(done.stdout)
        if expect_img:
            assert out["img"].startswith("data:image/png;base64,")
            assert fake.calls[0][2:] == (ap.MAX_FIGURE_BYTES, ("https", "arxiv.org"))
        else:
            assert out["img"] is None
            assert out["href"] == "https://arxiv.org/html/2612.00001#S1"
            assert fake.urls == []
