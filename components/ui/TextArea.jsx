/**
 * Styled multiline textarea control using Aparture field tokens.
 *
 * @param {object} props
 * @param {string} [props.className]
 * @param {import('react').CSSProperties} [props.style]
 */
export default function TextArea({ className, style: overrideStyle, ...rest }) {
  const baseStyle = {
    background: 'var(--aparture-bg)',
    border: '1px solid var(--aparture-field-border)',
    fontFamily: 'var(--aparture-font-sans)',
    fontSize: 'var(--aparture-text-field)',
    color: 'var(--aparture-ink)',
    padding: '8px 12px',
    lineHeight: 1.5,
    borderRadius: '4px',
    boxSizing: 'border-box',
    width: '100%',
    // No `outline: 'none'` here: the global :focus-visible rule in
    // styles/shell.css provides the keyboard-focus ring.
    resize: 'vertical',
    minHeight: '120px',
  };

  return <textarea style={{ ...baseStyle, ...overrideStyle }} className={className} {...rest} />;
}
