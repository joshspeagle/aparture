"""The web app checks quotes and numbers, and reads arXiv's pages, as the skill does."""

import json
import random
import subprocess
from pathlib import Path

import pytest
from test_aparture import RANGES, ap, range_formula

ROOT = Path(__file__).resolve().parents[2]
CHECK = """
import { quoteFinder, quotesIn, sourceNumbers, tokens, unsourced } from './lib/daily/sourceChecks.js';
import fs from 'node:fs';
const { texts, pairs } = JSON.parse(fs.readFileSync(0, 'utf8'));
console.log(JSON.stringify({
  tokens: texts.map(tokens),
  quotes: texts.map(quotesIn),
  found: pairs.map(([source, part]) => quoteFinder(source)(part)),
  unsourced: pairs.map(([source, told]) => unsourced(told, sourceNumbers(source))),
}));
"""
PIECES = [
    "8,192", "8,000", "1.2 million", "1.2M", "$1.2\\times10^{6}$", "3 × 10⁻³", "0.873", "87.3%", "-0.5",
    "eleven", "11", "twenty", "20", "hundred", "and", "thousand", "forty", "5 times", "5 papers", "On 14 May 2026", "2026-05-14", "in 2026", "10 000", "12 345 678", "$65\\,536$",
    "$\\alpha = 0.05$", "\\Lambda", "\\lambda_1", "\\varepsilon", "σ", "3 σ", "Schr\u00f6dinger", "e\u0301tude",
    "state-of-the-art", "state-of-\nthe-art", "(2-3)", "x-1", "x_2", "a — b", "a\u2013b", "“quoted”", "it’s",
    "ﬁt", "½", "x²", "m s⁻¹", "[[v-1]]", "[a](2612.00001)", "~5 kpc", "\u223c 5", "≤ 7", "\\leq 7", "K", "70 K",
    "1,234.50", "0.10", "100", "1e5", "Fig. 3", "\n> A quoted line\n> goes on.\n", "\u00ad", "Ⅳ", "№ 5",
    "arXiv:2612.00001v2", "2612.00001.", "(0704.0001)", "hep-th/9901001", "1216.5670", "2612.1234", "é2612.00001",
    "\n  > An indented quote\n  > goes on.\n", "0.47 Gyr", "470 Myr", "0.47 billion years", "GW231028", "CIFAR-10",
    "J2001\u22122903", "$0.47\\,{\\rm Gyr}$", "0.47 ± 0.05 Gyr", "\\sim30", "5 kpc", "5,000 pc", "β2", "½3", "x½4",
]  # fmt: skip


def app_checks(texts, pairs):
    command = ["node", "--input-type=module", "-e", CHECK]
    asked = json.dumps({"texts": texts, "pairs": pairs})
    done = subprocess.run(command, cwd=ROOT, input=asked, capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
def test_the_app_and_the_skill_judge_quotes_and_numbers_alike():
    choose = random.Random(1)
    texts = [" ".join(choose.choices(PIECES, k=choose.randint(1, 12))) for _ in range(3000)]
    pairs = []
    for text in texts:
        words = text.split(" ")
        start = choose.randrange(len(words))
        part = " ".join(words[start : start + choose.randint(1, 4)])
        pairs += [[text, part], [text, choose.choice(PIECES)]]
    app = app_checks(texts, pairs)

    assert app["tokens"] == [ap.tokens(text) for text in texts]
    assert app["quotes"] == [ap.quotes_in(text) for text in texts]
    assert app["found"] == [ap.contains(*pair) for pair in pairs]

    for (source, told), mine in zip(pairs, app["unsourced"], strict=True):
        theirs = ap.unsourced(told, ap.source_numbers(source), "x")
        assert bool(mine) == bool(theirs), (source, told, mine, theirs)


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
@pytest.mark.parametrize(
    ("source", "told", "ok"),
    [
        ("It stores $65\\,536$ values.", "65,536 values", True),
        ("It has $2\\,345\\,678$ weights.", "about 2.3 million weights", True),
        ("It takes $12\\,{\\rm ms}$.", "12 ms", True),
        ("The pair $(3\\,4000)$", "34,000", False),
        ("Up to $10^3\\,100$ times", "3,100", False),
        ("We fit twenty Kepler transits.", "20 transits", True),
        ("We fit twenty-five transits.", "20 transits", False),
        ("We fit twenty five transits.", "20 transits", False),
        ("We fit forty five transits.", "It has 5 kpc", False),
        ("We fit twenty thousand stars.", "20 stars", False),
        ("We fit twenty thousand stars.", "20,000 stars", True),
        ("We fit fifteen hundred stars.", "15 stars", False),
        ("We fit one hundred and twenty stars.", "20 stars", False),
        ("We fit twelve and twenty stars.", "20 stars", True),
        ("It formed ten billion years ago.", "10 Gyr", True),
        ("It formed ten billion years ago.", "10 Myr", False),
        ("It is ten thousand years old.", "10 kyr", True),
        ("They lie five million parsecs away.", "5 Mpc", True),
    ],
)
def test_thin_spaces_and_number_words_are_read(source, told, ok):
    assert (ap.unsourced(told, ap.source_numbers(source), "x") == []) is ok
    assert (not app_checks([], [[source, told]])["unsourced"][0]) is ok


def test_the_number_of_a_paper_needs_no_source():
    told = "See arXiv:2612.00001v2, [it](2612.00002), hep-th/9901001 and 0704.0001. It has 47 and 1216.5670."
    assert ap.unsourced(told, set(), "x") == ap.unsourced("It has 47 and 1216.5670.", set(), "x")
    assert ap.unsourced("See arXiv:2612.00001.", set(), "x") == []


@pytest.mark.parametrize(
    ("source", "told", "ok"),
    [
        ("1.2 million stars", "1.2M stars", True),
        ("50,000 galaxies", "50k galaxies", True),
        ("3 billion years", "3B yr", True),
        ("70 K gas", "70,000", False),
        ("$50 M_\\odot$", "50 million", False),
        ("$50M_\\odot$", "50 million", False),
        ("50Mpc", "50 million", False),
        ("α50k", "50,000", False),
        ("é50k", "50,000", False),
        ("50M\\text{pc}", "50 million", False),
        ("50kΩ", "50,000", False),
    ],
)
def test_short_scale_suffixes_match_between_app_and_skill(source, told, ok):
    app = app_checks([], [[source, told]])
    skill = ap.unsourced(told, ap.source_numbers(source), "x")
    assert (not bool(app["unsourced"][0])) is ok
    assert (not bool(skill)) is ok


PAGE = """<html><head><title>Head Title</title></head><body><nav>Menu</nav><article>
<h1>A title</h1><p>Some <math alttext="x^2"><mi>x</mi></math> text<sup>1</sup> <svg><title>Chart Title</title></svg>.</p>
<div class="ltx_note">A footnote</div><script>var a = "<p>no</p>";</script>
<table><tr><th>Name</th><td>4.5</td></tr></table>
<figure id="S1.F1"><figure id="S1.F1.sf1"><img src="x1.png"/></figure>
<figcaption>Figure 1: The <math alttext="y"></math> axis.</figcaption></figure>
<figure id="S1.F2"><figcaption>Figure 2: No image.</figcaption></figure>
<figure id="S1.F3"><object type="image/svg+xml" data="x3.svg"></object><figcaption>Figure 3: A drawing.</figcaption></figure>
<ul><li>One<br/>two</li></ul>
<section class="ltx_bibliography"><p>References</p></section></article><footer>arXiv</footer></body></html>"""
READ = """
import { ensureDomParser } from './lib/headless/runtime.js';
import { readPaperHtml } from './lib/daily/paperText.js';
import fs from 'node:fs';
await ensureDomParser();
console.log(JSON.stringify(readPaperHtml(fs.readFileSync(0, 'utf8'))));
"""


@pytest.mark.skipif(not (ROOT / "node_modules/jsdom").exists(), reason="needs npm ci")
def test_the_app_and_the_skill_read_the_same_text_from_a_page():
    ranges = "".join(f"<p>{range_formula(tex, *parts)}</p>" for tex, parts, _ in RANGES)
    page = PAGE.replace("</article>", f"{ranges}</article>")
    command = ["node", "--input-type=module", "-e", READ]
    done = subprocess.run(command, cwd=ROOT, input=page, capture_output=True, text=True, check=True)
    app = json.loads(done.stdout)
    parser = ap.PaperText()
    parser.feed(page)
    parser.close()
    figures = [{key: figure[key] for key in ("id", "caption", "src")} for figure in parser.figures]
    assert app["figures"] == figures and figures[-1]["src"] == "x3.svg"
    assert app["text"].split() == parser.text().split()
    assert app["text"].split("\n\n")[-len(RANGES) :] == [told for *_, told in RANGES]


def test_parse_records_skips_empty_datestamp_and_edited_rejects_non_string_replace():
    xml = (
        '<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/">'
        "<ListRecords><record><header><datestamp></datestamp></header>"
        '<metadata><arXiv xmlns="http://arxiv.org/OAI/arXivRaw/">'
        "<id>2612.00001</id><title>T</title><authors>A</authors>"
        "<categories>stat.ME</categories><abstract>A</abstract>"
        '<version version="v1"><date>Mon, 21 Dec 2026 12:00:00 GMT</date></version>'
        "</arXiv></metadata></record></ListRecords></OAI-PMH>"
    )
    papers, _ = ap.parse_records(xml.encode())
    assert papers == []
    with pytest.raises(ap.ApartureError, match="non-empty replacement"):
        ap.edited("hello", {"file": "profile.md", "replace": 123})
