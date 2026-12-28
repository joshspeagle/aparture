/**
 * Styled text input control using Aparture typography and field border tokens.
 *
 * @param {object} props
 * @param {string} [props.className]
 * @param {import('react').CSSProperties} [props.style]
 */
export default function Input({ className, style: overrideStyle, ...rest }) {
  const baseStyle = {
    background: 'var(--aparture-bg)',
    border: '1px solid var(--aparture-field-border)',
    fontFamily: 'var(--aparture-font-sans)',
    fontSize: 'var(--aparture-text-field)',
    color: 'var(--aparture-ink)',
    padding: '8px 12px',
    minHeight: 'var(--aparture-target)',
    borderRadius: '4px',
    boxSizing: 'border-box',
    width: '100%',
    // No `outline: 'none'` here: the global :focus-visible rule in
    // styles/shell.css provides the keyboard-focus ring.
  };

  return <input style={{ ...baseStyle, ...overrideStyle }} className={className} {...rest} />;
}
