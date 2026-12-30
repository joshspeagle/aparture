"""Labels of a figure that cover each other."""

import pytest
from test_aparture import ap

OVERLAP = [
    ('<text x="10" y="20">First label</text><text x="30" y="24">Second label</text>', True),
    ('<text x="10" y="20">First label</text><text x="10" y="40">Second label</text>', False),
    ('<text x="10" y="20">First label</text><text x="150" y="20">Second label</text>', False),
    ('<text x="10" y="20">Same</text><text x="10" y="20">Same</text>', False),
    ('<g transform="translate(0, 40)"><text x="10" y="20">First label</text></g><text x="10" y="20">Second</text>', False),
    ('<text x="10" y="20" dominant-baseline="hanging">First label</text><text x="10" y="20">Second</text>', False),
]


@pytest.mark.skipif(not ap.shutil.which("node"), reason="needs Node")
@pytest.mark.parametrize(("drawing", "is_named"), OVERLAP)
def test_labels_that_cover_each_other_are_named(tmp_path, drawing, is_named):
    file = tmp_path / "visuals.html"
    file.write_text(f'<div id="v-lead"><svg width="100%" height="100">{drawing}</svg></div>')
    problems, remarks = ap.cut_labels(file)
    assert problems == [] and any("seem to overlap" in remark for remark in remarks) is is_named
