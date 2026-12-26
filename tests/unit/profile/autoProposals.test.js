import { describe, it, expect, vi } from 'vitest';
import { proposalGate, rememberEvaluated } from '../../../lib/profile/autoProposals.js';
import { runProposalRound } from '../../../lib/profile/runProposalRound.js';

let n = 0;
const ev = (type, briefingDate, extra = {}) => ({
  id: `e${n++}`,
  type,
  briefingDate,
  timestamp: 1,
  ...extra,
});

describe('proposalGate', () => {
  it('needs four points from at least two briefings', () => {
    const oneDay = [ev('star', 'd1'), ev('star', 'd1'), ev('dismiss', 'd1'), ev('star', 'd1')];
    expect(proposalGate(oneDay)).toMatchObject({ run: false, points: 4, briefings: 1 });
    const twoDays = [...oneDay.slice(0, 3), ev('star', 'd2')];
    expect(proposalGate(twoDays)).toMatchObject({ run: true, points: 4, briefings: 2 });
    expect(proposalGate([ev('star', 'd1'), ev('star', 'd2')])).toMatchObject({
      run: false,
      points: 2,
    });
  });

  it('weighs comments at two points and lets one answer through alone', () => {
    expect(proposalGate([ev('general-comment', 'd1'), ev('paper-comment', 'd2')]).run).toBe(true);
    expect(proposalGate([ev('answer', 'd1')])).toMatchObject({ run: true, points: 4 });
  });

  it('waits while earlier proposals are undecided, and skips events already weighed', () => {
    const events = [ev('answer', 'd1')];
    expect(proposalGate(events, { hasPendingProposal: true }).run).toBe(false);
    expect(proposalGate(events, { evaluatedIds: [events[0].id] })).toMatchObject({
      run: false,
      points: 0,
    });
  });

  it('ignores event types that carry no signal for proposals', () => {
    expect(proposalGate([ev('rejected-suggestion', 'd1'), ev('mystery', 'd2')]).points).toBe(0);
  });
});

describe('rememberEvaluated', () => {
  it('adds ids once and forgets those that are no longer pending', () => {
    expect(rememberEvaluated(['a', 'b', 'used'], ['b', 'c'], ['used'])).toEqual(['a', 'b', 'c']);
  });
});

describe('runProposalRound', () => {
  const base = () => ({
    autoProposals: {
      evaluatedIds: [],
      pending: null,
      beginRound: vi.fn(() => 'round-1'),
      cancelRound: vi.fn(),
      recordRound: vi.fn(() => true),
    },
    profile: { content: 'I study flows.', notes: [], rejectedSuggestions: [] },
    config: { briefingModel: 'claude-opus-5.5' },
    briefingHistory: [],
    password: 'pw',
    briefingDate: '2026-10-17',
    now: () => 99,
  });

  it('asks for proposals when the gate opens, and keeps what comes back', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        changes: [
          { id: 'c1', rationale: 'r', edit: { type: 'insert', anchor: 'flows', content: '!' } },
        ],
        noteChanges: [],
      }),
    }));
    const args = base();
    const events = [ev('answer', 'd1')];
    const out = await runProposalRound({ ...args, pendingFeedback: events, fetchImpl });
    expect(out).toMatchObject({ ran: true, found: true });
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body).toMatchObject({ currentProfile: 'I study flows.', provider: 'anthropic' });
    expect(body.feedback.map((e) => e.id)).toEqual([events[0].id]);
    const round = args.autoProposals.recordRound.mock.calls[0][0];
    expect(round.pending).toMatchObject({ createdAt: 99, briefingDate: '2026-10-17' });
    expect(round.pending.response.changes).toHaveLength(1);
    expect(round.evaluatedIds).toEqual([events[0].id]);
  });

  it('a "no change" result keeps nothing pending but marks the events as weighed', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ changes: [], noteChanges: [], noChangeReason: 'Covered.' }),
    }));
    const args = base();
    const events = [ev('answer', 'd1')];
    expect(await runProposalRound({ ...args, pendingFeedback: events, fetchImpl })).toMatchObject({
      ran: true,
      found: false,
    });
    expect(args.autoProposals.recordRound).toHaveBeenCalledWith({
      roundId: 'round-1',
      pending: null,
      evaluatedIds: [events[0].id],
      settledIds: [],
    });
  });

  it('sends all pending feedback, also what an earlier round weighed', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ changes: [], noteChanges: [] }),
    }));
    const earlier = [1, 2, 3, 4].map((d) => ev('dismiss', `d${d}`));
    const later = [5, 6, 7, 8].map((d) => ev('dismiss', `d${d}`));
    const args = base();
    args.autoProposals.evaluatedIds = earlier.map((e) => e.id);
    const pendingFeedback = [...earlier, ...later.slice(0, 3)];
    expect((await runProposalRound({ ...args, pendingFeedback, fetchImpl })).ran).toBe(false);
    await runProposalRound({ ...args, pendingFeedback: [...earlier, ...later], fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).feedback).toHaveLength(8);
  });

  it('keeps what a second round weighed while this one waited for its reply', async () => {
    const [first, second, settled] = [ev('answer', 'd1'), ev('answer', 'd2'), ev('answer', 'd0')];
    const args = base();
    let weighed = [settled.id];
    args.autoProposals.evaluatedIds = weighed;
    args.autoProposals.recordRound = ({ evaluatedIds, settledIds }) => {
      weighed = rememberEvaluated(weighed, evaluatedIds, settledIds);
    };
    const fetchImpl = vi.fn(async () => {
      weighed = [...weighed, second.id];
      return { ok: true, json: async () => ({ changes: [], noteChanges: [] }) };
    });
    await runProposalRound({ ...args, pendingFeedback: [first], fetchImpl });
    expect(weighed).toEqual([second.id, first.id]);
  });

  it('stops asking about uncited stars, however many there are', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ changes: [], noteChanges: [] }),
    }));
    const pendingFeedback = Array.from({ length: 1100 }, (_, i) => ({
      ...ev('star', `d${i % 5}`),
      id: `s${i}`,
      timestamp: i,
    }));
    const args = base();
    args.autoProposals.recordRound = ({ evaluatedIds, settledIds }) => {
      args.autoProposals.evaluatedIds = rememberEvaluated(
        args.autoProposals.evaluatedIds,
        evaluatedIds,
        settledIds
      );
    };
    for (let briefing = 0; briefing < 15; briefing += 1) {
      await runProposalRound({ ...args, pendingFeedback, fetchImpl });
    }
    expect(fetchImpl).toHaveBeenCalledTimes(11);
  });

  it('sends every comment beyond the cap once, and then asks no more', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ changes: [], noteChanges: [] }),
    }));
    const pendingFeedback = Array.from({ length: 40 }, (_, i) => ({
      ...ev('paper-comment', `d${i % 5}`),
      id: `c${i}`,
      timestamp: i,
    }));
    const args = base();
    args.autoProposals.recordRound = ({ evaluatedIds, settledIds }) => {
      args.autoProposals.evaluatedIds = rememberEvaluated(
        args.autoProposals.evaluatedIds,
        evaluatedIds,
        settledIds
      );
    };
    for (let briefing = 0; briefing < 6; briefing += 1) {
      await runProposalRound({ ...args, pendingFeedback, fetchImpl });
    }
    const ids = (from, to) => pendingFeedback.slice(from, to).map((e) => e.id);
    const sent = fetchImpl.mock.calls.map(([, init]) =>
      JSON.parse(init.body).feedback.map((e) => e.id)
    );
    expect(sent).toHaveLength(2);
    expect(sent[0].sort()).toEqual(ids(10, 40).sort());
    // The ten that were left out, and the newest of the others.
    expect(sent[1].sort()).toEqual([...ids(0, 10), ...ids(20, 40)].sort());
  });

  it('sends the briefings of the ten newest general comments alone', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ changes: [], noteChanges: [] }),
    }));
    const pendingFeedback = Array.from({ length: 12 }, (_, i) => ({
      ...ev('general-comment', `d${i}`),
      timestamp: i,
      briefingId: `b${i}`,
    }));
    const loadBriefing = vi.fn(async (id) => ({ id, date: 'd', briefing: {} }));
    await runProposalRound({ ...base(), pendingFeedback, loadBriefing, fetchImpl });
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.feedback).toHaveLength(12);
    expect(Object.keys(body.briefings)).toEqual(
      [11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((i) => `b${i}`)
    );
  });

  it('makes no call when the gate stays shut', async () => {
    const fetchImpl = vi.fn();
    const out = await runProposalRound({
      ...base(),
      pendingFeedback: [ev('star', 'd1')],
      fetchImpl,
    });
    expect(out.ran).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
