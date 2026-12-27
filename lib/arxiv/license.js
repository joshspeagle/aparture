/**
 * Whether a license lets a page hold a copy of the paper's figures, as Creative
 * Commons and the public domain do. arXiv's own license gives the right to
 * distribute to arXiv alone, so those figures are linked.
 */
export function figureReuseAllowed(license) {
  return /\bCC\b|creativecommons|public\s*domain/i.test(license ?? '');
}
