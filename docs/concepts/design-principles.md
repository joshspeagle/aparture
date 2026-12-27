# Design principles

Aparture should let a researcher stop skimming the daily arXiv lists without worrying about missed papers. These principles follow from that goal. Each one names the code that enforces it.

## 1. The profile is the tool's memory

Your profile is a text that you write and can read. Your rules are a second text of the same kind. Every step that judges or writes gets them word for word. Aparture stores no hidden weights and no embeddings of your interests. A briefing can propose one edit, and nothing changes until you accept it.

_In the code:_ `lib/daily/run.js` (`readerText`), `lib/daily/suggest.js`, and `lib/memory/edits.js`.

## 2. You decide what gets read in full

A run chooses the papers for a full read by your profile. You can have it wait, see the ranking with the reason for each grade, and change the choice.

_In the code:_ `lib/daily/runs.js` (`changeChoice`) and `components/daily/DailyView.jsx`.

## 3. Spending follows relevance

A model reads every abstract, and only the best papers in full. Each step has its own model setting. A run has a spending limit, and a call that could pass it is not sent. Papers from earlier runs are left out before any model call.

_In the code:_ `lib/daily/askModel.js`, `lib/daily/choose.js`, and `lib/daily/fetchNew.js`.

## 4. Claims can be checked

The briefing connects papers and explains them. Each statement about a paper has to follow from its text or abstract. Code looks for every number, quote, and arXiv ID in the sources. Two model calls then compare the briefing with its sources and read it without them. An invented quote is removed, and any other problem that corrections leave is named on the page.

_In the code:_ `lib/daily/briefing.js`, `lib/daily/sourceChecks.js`, and `lib/daily/write.js`.

## 5. Every paper gets a reason

The page lists every paper that the run screened, with its grades and a reason. You can check what was left out and why.

_In the code:_ `lib/daily/grade.js` and `lib/daily/page.js`.

## 6. Be a good arXiv citizen

Requests to arXiv run one after another. Those for lists are 3 to 5 seconds apart, and those for pages and PDFs are 15 seconds apart, as arXiv's `robots.txt` asks. New papers come from the interface that arXiv provides for bulk use. Requests can carry your contact address.

_In the code:_ `lib/arxiv/spacing.js`, `lib/arxiv/ingest.js`, and `lib/daily/arxivPages.js`.

## 7. Local-first

Your keys, profile, reactions, notes, and briefings are files on your computer. The server listens on `127.0.0.1` by default. Aparture serves one researcher. The texts that a model needs, such as your profile and the papers, go to the provider that you choose.

_In the code:_ `.env.local` for keys and `lib/memory/` for the memory folder.

## 8. The app and the agent skill follow one set of rules

Both work from the same memory folder. The app gives its models the skill's own text on grading, reading, and writing.

_In the code:_ `lib/daily/skillRules.js` and `.claude/skills/aparture/rules/`.
