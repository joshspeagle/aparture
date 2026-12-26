// components/welcome/WelcomeView.jsx
// Persistent reference page explaining what Aparture is and how to get started.

import Card from '../ui/Card.jsx';
import { DEFAULT_CONFIG } from '../../hooks/useAnalyzerPersistence.js';
import { isUneditedProfile } from '../../lib/profile/starterTemplates.js';

// Quiet checklist row: muted check when done, hairline circle when not. The
// label opens the page where the step is done.
function ChecklistItem({ done, label, onOpen }) {
  return (
    <li
      style={{
        fontFamily: 'var(--aparture-font-sans)',
        fontSize: 'var(--aparture-text-sm)',
        lineHeight: 1.6,
        color: done ? 'var(--aparture-mute)' : 'var(--aparture-ink)',
        display: 'flex',
        alignItems: 'baseline',
        gap: '0.5em',
      }}
    >
      <span
        aria-hidden
        style={{
          color: done ? 'var(--aparture-success-text)' : 'var(--aparture-mute)',
          fontSize: 'var(--aparture-text-xs)',
          opacity: done ? 0.8 : 0.6,
        }}
      >
        {done ? '✓' : '○'}
      </span>
      <button
        type="button"
        onClick={onOpen}
        style={{
          background: 'none',
          border: 'none',
          padding: 0,
          font: 'inherit',
          color: 'inherit',
          textAlign: 'left',
          cursor: 'pointer',
          textDecoration: done ? 'line-through' : 'underline',
          textDecorationColor: done ? undefined : 'var(--aparture-hairline)',
          textUnderlineOffset: '2px',
        }}
      >
        {label}
      </button>
    </li>
  );
}

const DEFAULT_CATEGORIES = DEFAULT_CONFIG.selectedCategories;

export default function WelcomeView({ profile, config, testState, onNavigate }) {
  const categories = config?.selectedCategories ?? [];
  const hasDefaultCategories =
    categories.length === DEFAULT_CATEGORIES.length &&
    DEFAULT_CATEGORIES.every((c) => categories.includes(c));
  const checklist = [
    {
      view: 'profile',
      label: 'Write your profile (or pick a starter template)',
      done: Boolean(profile?.content?.trim()) && !isUneditedProfile(profile),
    },
    {
      view: 'settings',
      label: `Choose your arXiv categories in Settings (${DEFAULT_CATEGORIES.join(' and ')} are preselected)`,
      done: categories.length > 0 && !hasDefaultCategories,
    },
    {
      view: 'pipeline',
      label: 'Run the Dry Run Test (free, mock data)',
      done: Boolean(testState?.dryRunCompleted),
    },
    {
      view: 'pipeline',
      label: 'Run the Minimal API Test (5 papers, ~$1)',
      done: Boolean(testState?.lastMinimalTestTime),
    },
  ];

  return (
    <div>
      {/* Heading */}
      <h1
        style={{
          fontFamily: 'var(--aparture-font-serif)',
          fontSize: 'var(--aparture-text-2xl)',
          fontWeight: 600,
          color: 'var(--aparture-ink)',
          margin: 0,
        }}
      >
        Welcome to{' '}
        <span>
          Ap
          <span
            style={{
              color: 'var(--aparture-accent)',
              fontWeight: 700,
              borderBottom: '3px solid var(--aparture-accent)',
              paddingBottom: '2px',
            }}
          >
            ar
          </span>
          ture
        </span>
      </h1>

      {/* Tagline */}
      <p
        style={{
          fontFamily: 'var(--aparture-font-serif)',
          fontSize: 'var(--aparture-text-lg)',
          fontStyle: 'italic',
          color: 'var(--aparture-mute)',
          marginTop: 'var(--aparture-space-2)',
          marginBottom: 0,
        }}
      >
        Bringing the arXiv into focus.
      </p>

      {/* Intro paragraph */}
      <p
        style={{
          fontFamily: 'var(--aparture-font-serif)',
          fontSize: 'var(--aparture-text-base)',
          lineHeight: 1.65,
          color: 'var(--aparture-ink)',
          marginTop: 'var(--aparture-space-4)',
          marginBottom: 0,
        }}
      >
        Aparture screens the day&#8217;s arXiv papers against your research profile, scores them for
        relevance, reads the best matches in full, and writes one briefing about them. When you star
        or dismiss papers, Aparture proposes edits to your profile that you can accept or reject.
      </p>

      {/* Getting started card */}
      <Card style={{ marginTop: 'var(--aparture-space-6)' }}>
        <h2
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-sm)',
            fontWeight: 600,
            color: 'var(--aparture-ink)',
            margin: 0,
            marginBottom: 'var(--aparture-space-4)',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
          }}
        >
          To get started
        </h2>
        <ol
          style={{
            listStyle: 'none',
            padding: 0,
            margin: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--aparture-space-3)',
          }}
        >
          <li
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: 'var(--aparture-text-sm)',
              lineHeight: 1.6,
              color: 'var(--aparture-ink)',
            }}
          >
            <span
              style={{
                color: 'var(--aparture-accent-text)',
                fontWeight: 600,
                marginRight: '0.5em',
              }}
            >
              1.
            </span>
            Click <strong>Profile</strong> and write 1–2 paragraphs about what you study.
          </li>
          <li
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: 'var(--aparture-text-sm)',
              lineHeight: 1.6,
              color: 'var(--aparture-ink)',
            }}
          >
            <span
              style={{
                color: 'var(--aparture-accent-text)',
                fontWeight: 600,
                marginRight: '0.5em',
              }}
            >
              2.
            </span>
            Click <strong>Settings</strong> to choose your arXiv categories, models, and other
            options. <strong>Advanced Options</strong> holds batch sizes, retries, and date ranges.
          </li>
          <li
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: 'var(--aparture-text-sm)',
              lineHeight: 1.6,
              color: 'var(--aparture-ink)',
            }}
          >
            <span
              style={{
                color: 'var(--aparture-accent-text)',
                fontWeight: 600,
                marginRight: '0.5em',
              }}
            >
              3.
            </span>
            Open the <strong>Pipeline</strong> page. Run the <strong>Dry Run Test</strong> first
            (free, mock data), then the <strong>Minimal API Test</strong> (5 papers, around $1),
            then <strong>Start Analysis</strong> for a full run.
          </li>
        </ol>

        {/* First-run checklist — live state, quiet styling */}
        <div
          style={{
            marginTop: 'var(--aparture-space-4)',
            paddingTop: 'var(--aparture-space-4)',
            borderTop: '1px solid var(--aparture-hairline)',
          }}
        >
          <ul
            style={{
              listStyle: 'none',
              padding: 0,
              margin: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--aparture-space-1)',
            }}
          >
            {checklist.map((item) => (
              <ChecklistItem
                key={item.label}
                done={item.done}
                label={item.label}
                onOpen={() => onNavigate?.(item.view)}
              />
            ))}
          </ul>
        </div>

        <p
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-xs)',
            color: 'var(--aparture-mute)',
            margin: 0,
            marginTop: 'var(--aparture-space-3)',
          }}
        >
          Step-by-step walkthrough:{' '}
          <a
            href="https://joshspeagle.github.io/aparture/using/first-briefing"
            target="_blank"
            rel="noreferrer"
            style={{ color: 'var(--aparture-mute)', textDecoration: 'underline' }}
          >
            Your first briefing ↗
          </a>
        </p>
      </Card>

      {/* Tips section */}
      <p
        style={{
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: 'var(--aparture-text-sm)',
          lineHeight: 1.6,
          color: 'var(--aparture-mute)',
          fontStyle: 'italic',
          marginTop: 'var(--aparture-space-4)',
          marginBottom: 0,
        }}
      >
        Every past briefing is saved in the sidebar with the exact profile and settings that
        produced it.
      </p>
    </div>
  );
}
