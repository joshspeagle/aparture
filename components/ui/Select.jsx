const CHEVRON_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M3 5l3 3 3-3' fill='none' stroke='%236b6862' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

/**
 * Styled native select dropdown using Aparture field tokens.
 *
 * @param {object} props
 * @param {string} [props.className]
 * @param {import('react').ReactNode} props.children
 * @param {import('react').CSSProperties} [props.style]
 */
export default function Select({ className, children, style: overrideStyle, ...rest }) {
  const style = {
    background: 'var(--aparture-bg)',
    border: '1px solid var(--aparture-field-border)',
    fontFamily: 'var(--aparture-font-sans)',
    fontSize: 'var(--aparture-text-field)',
    color: 'var(--aparture-ink)',
    padding: '8px 12px',
    minHeight: 'var(--aparture-target)',
    paddingRight: '36px',
    borderRadius: '4px',
    boxSizing: 'border-box',
    width: '100%',
    // No `outline: 'none'` here: the global :focus-visible rule in
    // styles/shell.css provides the keyboard-focus ring.
    appearance: 'none',
    WebkitAppearance: 'none',
    backgroundImage: `url("${CHEVRON_SVG}")`,
    backgroundPosition: 'right 12px center',
    backgroundRepeat: 'no-repeat',
  };

  return (
    <select style={{ ...style, ...overrideStyle }} className={className} {...rest}>
      {children}
    </select>
  );
}
