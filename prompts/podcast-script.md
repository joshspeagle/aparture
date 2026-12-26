{{task}}

## The plan

{{plan}}

{{sounds}}

## Output

- `notes`: an empty string
- `title`: a plain title for the episode, under 80 characters
- `chapters`: in listening order, each with `title`, `paperIds`, and `turns`
- `paperIds`: every paper marked with `[[arXiv ID]]` in the chapter, and no other
- each turn: `speaker` ("A" or "B") and `text` (what the host says, without a speaker label)

A script with a symbol that the voices can't read is sent back.
