// The text of the pages. Colors and sizes come from styles/tokens.css.

export const textStyle = {
  fontFamily: 'var(--aparture-font-sans)',
  fontSize: 'var(--aparture-text-sm)',
  lineHeight: 1.6,
  color: 'var(--aparture-ink)',
  margin: '0 0 var(--aparture-space-3) 0',
};
export const quietStyle = { ...textStyle, color: 'var(--aparture-mute)' };
export const alertStyle = { ...textStyle, color: 'var(--aparture-danger-text)' };
export const headingStyle = {
  ...textStyle,
  fontFamily: 'var(--aparture-font-serif)',
  fontSize: 'var(--aparture-text-xl)',
  fontWeight: 700,
  lineHeight: 1.2,
};
export const cardStyle = { borderRadius: '8px', marginBottom: 'var(--aparture-space-6)' };
/** For a button that reads as a link. */
export const linkStyle = {
  ...textStyle,
  margin: 0,
  padding: 0,
  border: 0,
  background: 'none',
  textAlign: 'left',
  textDecoration: 'underline',
  cursor: 'pointer',
};
