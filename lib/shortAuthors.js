/** "A. Name", "A. Name, B. Name", or "A. Name et al." for three or more. */
export function shortAuthors(authors, separator = ', ') {
  if (!authors?.length) return '';
  return authors.length > 2 ? `${authors[0]} et al.` : authors.join(separator);
}
