"""Lets the tests import the skill's scripts."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / ".claude/skills/aparture/scripts"))

import aparture  # noqa: E402
import pytest  # noqa: E402


def pytest_configure(config):
    """Registers the mark of the tests that need the checks by a helper."""
    config.addinivalue_line("markers", "reviewed: `build` and `save` ask for the checks of rules/checking.md")


@pytest.fixture(autouse=True)
def without_helpers(request, monkeypatch):
    """Lets a test build and save a briefing that no helper checked, unless it is about these checks."""
    if not request.node.get_closest_marker("reviewed"):
        monkeypatch.setattr(aparture, "require_review", lambda run, briefing: None)
