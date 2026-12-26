import { Component } from 'react';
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
    return (
      <div className="briefing-surface" role="alert">
        <p style={{ marginTop: 0 }}>
          This page could not be displayed because of an error ({this.state.error.message}).
        </p>
        <Button onClick={() => this.setState({ error: null })}>Try again</Button>
      </div>
    );
  }
}
