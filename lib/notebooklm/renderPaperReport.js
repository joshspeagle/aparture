// Renders one paper as its own markdown file, for upload as a source of a
// Gemini Notebook. Returns { filename, content }. The filename is
// deterministic from arxivId and index so the caller can trust ordering in zip
// listings. The hosts name papers by their authors and may read out what is
// here, so the authors are in, and the score and its reason are out.

function slugify(title, maxLength = 60) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/, '');
  return slug || 'untitled';
}

/**
 * @param {Object} paper  as lib/daily/podcastInput.js returns it
 * @param {number} index  its place in the briefing
 */
export function renderPaperReport(paper, index) {
  const idx = String(index).padStart(2, '0');
  const { arxivId } = paper;
  // Old-style arXiv IDs contain a slash (astro-ph/0601001) which would nest
  // an unexpected folder inside the ZIP and break the flat papers/ listing.
  // Sanitize for the FILENAME only — the report body keeps the real ID.
  const safeId = String(arxivId ?? '')
    .replace(/[\\/]/g, '-')
    .replace(/\.\.+/g, '-');
  const filename = `papers/${idx}-${safeId}-${slugify(paper.title ?? '')}.md`;

  const lines = [`# ${paper.title}`, '', `**arXiv:** ${arxivId}`];
  if (paper.authors?.length > 0) lines.push(`**Authors:** ${paper.authors.join(', ')}`);
  lines.push(`**Read:** ${paper.readStatus}`);
  if (paper.abstract) lines.push('', '## Abstract', '', paper.abstract);
  lines.push('', paper.fullReport || 'Only the abstract was read.');
  return { filename, content: `${lines.join('\n')}\n` };
}
