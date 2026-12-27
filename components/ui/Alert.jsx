import { alertStyle } from './textStyles.js';

/** Says that something went wrong. Shows nothing without a message. */
export default function Alert({ children, className, style }) {
  if (!children) return null;
  return (
    <p role="alert" className={className} style={{ ...alertStyle, ...style }}>
      {children}
    </p>
  );
}
