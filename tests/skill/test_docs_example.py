"""The example briefing of the documentation, which has to be what `build` makes today."""

import shutil
from argparse import Namespace

import pytest
from conftest import ROOT
from test_aparture import ap


@pytest.mark.reviewed
def test_the_example_page_is_current(tmp_path):
    example = shutil.copytree(ROOT / "docs/example", tmp_path / "example")
    ap.build(Namespace(run=example / "run", memory=example / "memory"))
    [page] = (example / "run").glob("aparture-*.html")
    published = ROOT / "docs/public/example-briefing.html"
    assert page.read_text(encoding="utf-8") == published.read_text(encoding="utf-8"), (
        "Build the example again, as CONTRIBUTING.md says."
    )
