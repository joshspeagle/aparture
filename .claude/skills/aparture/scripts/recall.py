"""Find earlier papers that resemble a new one.

Everything here works on records: dicts with at least `id` and `title`, and
optionally `abstract`, `date` and `status`. Reading and saving the
reader's memory folder is left to `aparture.py`.

Similarity is the cosine between word counts, weighted so that rare words count
more. It finds papers that share vocabulary, and works best on the few that the
reader was shown or reacted to. Whether two papers are related in a way worth
telling the reader is for whoever reads them to judge.
"""

import collections
import itertools
import math
import re
from collections.abc import Iterable, Mapping, Sequence

TITLE_WEIGHT = 3
# Below this, most pairs share only common words. Of 75 pairs judged by hand, 19 were on
# the same question. This value keeps 20 pairs, and 16 of those are on the same question.
MIN_SIMILARITY = 0.08
STOP_WORDS = frozenset(
    """a about across all also an and any approach are as at based be been between both but by can
    data demonstrate different do does each existing find first for from further has have here how however in
    into is it its large may method methods model models more most new not novel of on one only or our
    over paper present problem propose proposed provide results show shows such than that the their
    them then these they this those through to two under use used using via was we well when where
    whether which while whose will with within without work""".split()
)
_WORD = re.compile(r"[a-z][a-z0-9]+")


def words(text: str) -> list[str]:
    """Split a text into lower-case words and pairs of neighboring words.

    Args:
        text: Any text. TeX commands are dropped.

    Returns:
        The words without stop words and plural endings, then the pairs.
    """
    text = re.sub(r"\\[a-z]+", " ", text.lower())
    singles = []
    for word in _WORD.findall(text):
        if word in STOP_WORDS or len(word) < 3:
            continue
        if (
            len(word) > 4
            and word.endswith("s")
            and not word.endswith(("ss", "us", "is"))
        ):
            word = word[:-1]
        singles.append(word)
    return singles + [f"{one} {two}" for one, two in itertools.pairwise(singles)]


def counts(record: Mapping) -> collections.Counter:
    """Count the words of a record, with the title's words counted three times."""
    found = collections.Counter(words(str(record.get("abstract") or "")))
    for word in words(str(record["title"])):
        found[word] += TITLE_WEIGHT
    return found


class Memory:
    """An index of earlier papers.

    Attributes:
        records: The earlier papers, in the order given.
    """

    def __init__(self, records: Iterable[Mapping]) -> None:
        """Build an IDF-weighted bag-of-words index over earlier paper records."""
        self.records = list(records)
        bags = [counts(record) for record in self.records]
        seen: collections.Counter = collections.Counter()
        for bag in bags:
            seen.update(bag.keys())
        total = len(bags)
        self._rarity = {
            word: math.log((1 + total) / (1 + n)) + 1
            for word, n in seen.items()
        }
        self._unseen = math.log(1 + total) + 1
        self._postings: dict[str, list[tuple[int, float]]] = (
            collections.defaultdict(list)
        )
        for index, bag in enumerate(bags):
            for word, weight in self._weights(bag).items():
                self._postings[word].append((index, weight))

    def _weights(self, bag: Mapping[str, int]) -> dict[str, float]:
        raw = {
            w: (1 + math.log(n)) * self._rarity.get(w, self._unseen)
            for w, n in bag.items()
        }
        size = math.sqrt(sum(value * value for value in raw.values()))
        return (
            {word: value / size for word, value in raw.items()}
            if size > 0
            else {}
        )

    def similar(
        self, record: Mapping, limit: int = 3
    ) -> list[tuple[float, Mapping]]:
        """Find the earlier papers closest to a record.

        Args:
            record: The new paper.
            limit: The most papers to return.

        Returns:
            Pairs of similarity and earlier record, the closest first. The
            paper itself is never among them.
        """
        scores: dict[int, float] = collections.defaultdict(float)
        for word, weight in self._weights(counts(record)).items():
            for index, other in self._postings.get(word, ()):
                scores[index] += weight * other
        ranked = sorted(scores.items(), key=lambda pair: (-pair[1], pair[0]))
        close = [
            (score, self.records[index])
            for index, score in ranked
            if score >= MIN_SIMILARITY
            and self.records[index]["id"] != record.get("id")
        ]
        return close[:limit]


def describe(record: Mapping) -> str:
    """Write one line on an earlier paper: number, date, status and title."""
    marks: Sequence[str] = [
        str(record[key]) for key in ("date", "status") if record.get(key)
    ]
    return f"{record['id']} ({', '.join(marks) or 'no date'}) {record['title']}"
