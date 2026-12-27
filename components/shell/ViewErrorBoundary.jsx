import { Component } from 'react';
import Alert from '../ui/Alert.jsx';
import Button from '../ui/Button.jsx';

// Keeps the app usable when one page fails to render, for example over a
// malformed briefing file. The sidebar stays outside, and choosing another
// page clears the error.
export default class ViewErrorBoundary extends Component {
  state = { error: null, view: this.props.view };

  static getDerivedStateFromError(error) {
    return { error };
  }

  static getDerivedStateFromProps(props, state) {
    return props.view === state.view ? null : { error: null, view: props.view };
  }

  render() {
    if (!this.state.error) return this.props.children;
    const detail = this.state.error?.message || String(this.state.error);
    return (
      <div className="briefing-surface">
        <Alert>This page could not be displayed because of an error ({detail}).</Alert>
        <Button
          onClick={() => this.setState({ error: null })}
          style={{ marginTop: 'var(--aparture-space-3)' }}
        >
          Try again
        </Button>
      </div>
    );
  }
}
