// Finds earlier papers that resemble a new one: a JavaScript version of the
// skill's scripts/recall.py, which explains the method. tests/skill compares
// the two, so change both together.

const TITLE_WEIGHT = 3;
const MIN_SIMILARITY = 0.03; // Low, because a model or a reader judges every match.
const STOP_WORDS = new Set(
  `a about across all also an and any approach are as at based be been between both but by can
  data demonstrate different do does each existing find first for from further has have here how however in
  into is it its large may method methods model models more most new not novel of on one only or our
  over paper present problem propose proposed provide results show shows such than that the their
  them then these they this those through to two under use used using via was we well when where
  whether which while whose will with within without work`.split(/\s+/)
);

const isPlural = (word) => word.length > 4 && word.endsWith('s') && !/(ss|us|is)$/.test(word);

/** The words of a text without stop words and plural endings, then the pairs of neighbors. */
function words(text) {
  const plain = text.toLowerCase().replace(/\\[a-z]+/g, ' ');
  const singles = (plain.match(/[a-z][a-z0-9]+/g) ?? [])
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word))
    .map((word) => (isPlural(word) ? word.slice(0, -1) : word));
  return [...singles, ...singles.slice(1).map((word, i) => `${singles[i]} ${word}`)];
}

function counts({ title, abstract }) {
  const found = new Map();
  const add = (word, weight) => found.set(word, (found.get(word) ?? 0) + weight);
  for (const word of words(abstract ?? '')) add(word, 1);
  for (const word of words(title)) add(word, TITLE_WEIGHT);
  return found;
}

/**
 * An index of earlier papers.
 *
 * @template {{id: string, title: string, abstract?: string | null}} Paper
 * @param {Paper[]} papers
 * @returns {(paper: {id?: string, title: string, abstract?: string | null}, limit: number)
 *   => {score: number, paper: Paper}[]}  the earlier papers closest to a new one, the closest first
 */
export function createRecall(papers) {
  const bags = papers.map(counts);
  const seen = new Map();
  for (const bag of bags) for (const word of bag.keys()) seen.set(word, (seen.get(word) ?? 0) + 1);
  // Words that no earlier paper has get the weight of the rarest.
  const rarity = (word) => Math.log((1 + bags.length) / (1 + (seen.get(word) ?? 0))) + 1;

  const weights = (bag) => {
    const raw = [...bag].map(([word, n]) => [word, (1 + Math.log(n)) * rarity(word)]);
    const size = Math.sqrt(raw.reduce((sum, [, value]) => sum + value * value, 0));
    return raw.map(([word, value]) => [word, value / size]);
  };

  const postings = new Map();
  bags.forEach((bag, index) => {
    for (const [word, weight] of weights(bag)) {
      if (!postings.has(word)) postings.set(word, []);
      postings.get(word).push([index, weight]);
    }
  });

  return (paper, limit) => {
    const scores = new Map();
    for (const [word, weight] of weights(counts(paper))) {
      for (const [index, other] of postings.get(word) ?? []) {
        scores.set(index, (scores.get(index) ?? 0) + weight * other);
      }
    }
    return [...scores]
      .filter(([index, score]) => score >= MIN_SIMILARITY && papers[index].id !== paper.id)
      .sort(([i, a], [j, b]) => b - a || i - j)
      .slice(0, limit)
      .map(([index, score]) => ({ score, paper: papers[index] }));
  };
}
