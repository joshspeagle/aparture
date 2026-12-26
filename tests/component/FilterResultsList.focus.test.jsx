import { describe, it, expect } from 'vitest';
import { useCallback, useState } from 'react';
import { render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FilterResultsList from '../../components/filter/FilterResultsList.jsx';

const BUCKETS = { YES: 'yes', MAYBE: 'maybe', NO: 'no' };

// Moves a paper as App.setFilterVerdict does.
function Harness({ papers }) {
  const [filterResults, setFilterResults] = useState({ yes: [], maybe: papers, no: [] });
  const setVerdict = useCallback((id, from, to) => {
    setFilterResults((prev) => ({
      ...prev,
      [BUCKETS[from]]: prev[BUCKETS[from]].filter((p) => p.id !== id),
      [BUCKETS[to]]: [...prev[BUCKETS[to]], prev[BUCKETS[from]].find((p) => p.id === id)],
    }));
  }, []);
  return (
    <FilterResultsList
      filterResults={filterResults}
      onSetVerdict={setVerdict}
      processing={{ stage: 'filter-review', isRunning: true }}
    />
  );
}
const mkPaper = (id) => ({ id, title: `Paper ${id}`, originalVerdict: 'MAYBE' });
const pill = (id, name) =>
  within(screen.getByText(`Paper ${id}`).closest('.stack-on-mobile')).getByRole('radio', { name });

describe('the focus after a change of verdict', () => {
  it('follows the paper from the keyboard, so that the next arrow key works', async () => {
    const user = userEvent.setup();
    render(<Harness papers={['a', 'b', 'c'].map(mkPaper)} />);
    pill('b', 'MAYBE').focus();
    await user.keyboard('{ArrowLeft}[Space]');
    expect(pill('b', /YES/)).toBeChecked();
    expect(pill('b', /YES/)).toHaveFocus();
    await user.keyboard('{ArrowLeft}[Enter]');
    expect(pill('b', /NO/)).toBeChecked();
    expect(pill('b', /NO/)).toHaveFocus();
  });

  it('scrolls to the paper after a key and not after a mouse click', () => {
    const calls = [];
    const focus = window.HTMLElement.prototype.focus;
    window.HTMLElement.prototype.focus = function (options) {
      calls.push(options);
      focus.call(this, options);
    };
    try {
      render(<Harness papers={['a', 'b'].map(mkPaper)} />);
      fireEvent.click(pill('a', 'YES'), { detail: 0 });
      fireEvent.click(pill('b', 'NO'), { detail: 1 });
    } finally {
      window.HTMLElement.prototype.focus = focus;
    }
    expect(calls).toEqual([{ preventScroll: false }, { preventScroll: true }]);
  });

  it('renders the moved row alone', () => {
    let rendered = [];
    const papers = Array.from({ length: 50 }, (_, i) => ({
      ...mkPaper(String(i)),
      get filterSummary() {
        rendered.push(this.id);
        return '';
      },
    }));
    render(<Harness papers={papers} />);
    const target = pill('25', 'YES');
    rendered = [];
    fireEvent.click(target);
    expect(pill('25', /YES/)).toHaveFocus();
    expect(new Set(rendered)).toEqual(new Set(['25']));
  });
});
