import Alert from './Alert.jsx';

/** An error of any card on a page, which stays in view wherever the reader has scrolled. */
export default function PageAlert({ children }) {
  return <Alert className="page-alert">{children}</Alert>;
}
