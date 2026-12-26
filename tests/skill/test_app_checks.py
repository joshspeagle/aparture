"""The web app checks quotes and numbers, and reads arXiv's pages, as the skill does."""

import json
import random
import subprocess
from pathlib import Path

import pytest
from test_aparture import ap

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
    "eleven", "11", "5 times", "5 papers", "On 14 May 2026", "2026-05-14", "in 2026", "10 000", "12 345 678",
    "$\\alpha = 0.05$", "\\Lambda", "\\lambda_1", "\\varepsilon", "σ", "3 σ", "Schr\u00f6dinger", "e\u0301tude",
    "state-of-the-art", "state-of-\nthe-art", "(2-3)", "x-1", "x_2", "a — b", "a\u2013b", "“quoted”", "it’s",
    "ﬁt", "½", "x²", "m s⁻¹", "[[v-1]]", "[a](2612.00001)", "~5 kpc", "\u223c 5", "≤ 7", "\\leq 7", "K", "70 K",
    "1,234.50", "0.10", "100", "1e5", "Fig. 3", "\n> A quoted line\n> goes on.\n", "\u00ad", "Ⅳ", "№ 5",
    "arXiv:2612.00001v2", "2612.00001.", "(0704.0001)", "hep-th/9901001", "1216.5670", "2612.1234", "é2612.00001",
    "\n  > An indented quote\n  > goes on.\n",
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


def test_the_number_of_a_paper_needs_no_source():
    told = "See arXiv:2612.00001v2, [it](2612.00002), hep-th/9901001 and 0704.0001. It has 47 and 1216.5670."
    assert ap.unsourced(told, set(), "x") == ap.unsourced("It has 47 and 1216.5670.", set(), "x")
    assert ap.unsourced("See arXiv:2612.00001.", set(), "x") == []


PAGE = """<html><body><nav>Menu</nav><article>
<h1>A title</h1><p>Some <math alttext="x^2"><mi>x</mi></math> text<sup>1</sup>.</p>
<div class="ltx_note">A footnote</div><script>var a = "<p>no</p>";</script>
<table><tr><th>Name</th><td>4.5</td></tr></table>
<figure id="S1.F1"><figure id="S1.F1.sf1"><img src="x1.png"/></figure>
<figcaption>Figure 1: The <math alttext="y"></math> axis.</figcaption></figure>
<figure id="S1.F2"><figcaption>Figure 2: No image.</figcaption></figure>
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
    command = ["node", "--input-type=module", "-e", READ]
    done = subprocess.run(command, cwd=ROOT, input=PAGE, capture_output=True, text=True, check=True)
    app = json.loads(done.stdout)
    parser = ap.PaperText()
    parser.feed(PAGE)
    parser.close()
    figures = [{key: figure[key] for key in ("id", "caption", "src")} for figure in parser.figures]
    assert app["figures"] == figures
    assert app["text"].split() == parser.text().split()
