"""The message that the page writes, run with Node and read back by `react`."""

import json
import shutil
import subprocess

import pytest
from test_aparture import ap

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
            const sent = message(); markSent(); return sent;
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


def test_a_star_that_was_never_sent_leaves_no_trace():
    assert messages({"2612.00001": {}})[0][2] == []
