/** The headers of every request to arXiv. It asks clients to say who they are. */
export function arxivHeaders() {
  const contact = process.env.ARXIV_CONTACT_EMAIL;
  return {
    'User-Agent': 'Aparture/1.0 (arXiv paper discovery tool)',
    ...(contact && { From: contact }),
  };
}
