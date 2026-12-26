import { useState } from 'react';
import Button from '../ui/Button.jsx';

// What is left to do in Gemini Notebook after its files were added: Google's
// API can't start an Audio Overview, so the reader does.
export default function NotebookSent({ sent }) {
  const [copied, setCopied] = useState(false);
  const failed = sent.sources.filter((s) => s.state === 'FAILED');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sent.focusPrompt);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="podcast-held">
      <p role="status">
        <strong>
          {sent.sources.length - failed.length} of {sent.sources.length} files are in the notebook “
          {sent.title}”.
        </strong>
      </p>
      {failed.length > 0 && (
        <ul aria-label="Files that were not added">
          {failed.map((s) => (
            <li key={s.file}>
              {s.file}: {s.error ?? 'no reason given'}
            </li>
          ))}
        </ul>
      )}
      {sent.checkError && (
        <p className="podcast-warning">
          The plan of the episode, <code>discussion-guide.md</code>, was not checked against the
          papers ({sent.checkError}). Read it in the notebook before you generate.
        </p>
      )}
      <ol>
        <li>
          Open the notebook at{' '}
          <a href="https://notebook.google.com" target="_blank" rel="noopener noreferrer">
            notebook.google.com
          </a>
          .
        </li>
        <li>
          In the <strong>Studio</strong> panel, choose <strong>Audio Overview</strong> and paste the
          focus prompt into its customization box.
        </li>
        <li>
          If it offers a length, pick <strong>{sent.notebookOption}</strong>. Then generate.
        </li>
      </ol>
      <Button onClick={copy}>{copied ? 'Copied' : 'Copy focus prompt'}</Button>
      <details>
        <summary>Focus prompt</summary>
        <pre>{sent.focusPrompt}</pre>
      </details>
    </div>
  );
}
