import { it, expect, beforeEach } from 'vitest';
import { useEffect, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ArxivFetchingSection from '../../components/settings/sections/ArxivFetchingSection.jsx';

let saved;
function Harness() {
  const [config, setConfig] = useState({ lookbackExtensions: [3, 7, 14] });
  useEffect(() => {
    saved = config.lookbackExtensions;
  }, [config]);
  return (
    <ArxivFetchingSection config={config} setConfig={setConfig} processing={{ isRunning: false }} />
  );
}
let field;
const enter = (value) => {
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
};
beforeEach(() => {
  render(<Harness />);
  field = screen.getByLabelText('Fill-Up Lookback (Days)');
});

it.each(['3; 7', 'week', '3, 400', '0'])('refuses "%s" and keeps the saved days', (text) => {
  enter(text);
  expect(saved).toEqual([3, 7, 14]);
  expect(screen.getByRole('alert')).toHaveTextContent('The saved value is 3, 7, 14.');
});

it('shows the days it saved', () => {
  enter('14, 2,2');
  expect(saved).toEqual([2, 14]);
  expect(field).toHaveValue('2, 14');
  enter('');
  expect(saved).toEqual([]);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('a group of choices is one tab stop, and the arrow keys choose', async () => {
  const user = userEvent.setup();
  const auto = screen.getByRole('radio', { name: 'Auto (recommended)' });
  const atom = screen.getByRole('radio', { name: 'Atom only' });
  await user.tab();
  expect(auto).toHaveFocus();
  await user.keyboard('{ArrowLeft}');
  expect(atom).toHaveFocus();
  expect(atom).toBeChecked();
  expect(auto).not.toBeChecked();
  await user.tab();
  expect(screen.getByRole('radio', { name: 'Submitted only' })).toHaveFocus();
  await user.tab({ shift: true });
  expect(atom).toHaveFocus();
});
