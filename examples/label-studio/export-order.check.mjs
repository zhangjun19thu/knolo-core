// SPDX-License-Identifier: Apache-2.0
// Extra offline acceptance check for the six synthetic Label Studio tasks.
// From a built knolo-core checkout (Node 24.16+):
//   node --test examples/label-studio/export-order.check.mjs
import assert from 'node:assert/strict';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepare, audit } from './review.mjs';

test('every subset and ordering preserves case IDs, pending tasks and conflicts', async (t) => {
  const work = await mkdtempDisposable(join(tmpdir(), 'label-export-check-'));
  t.after(() => work.remove());
  const batch = join(work.path, 'desk');
  const rows = await prepare(batch);
  const byId = new Map(rows.map((row) => [row.data.case_id, row]));
  const S = 'Supported',
    N = 'Contradicted',
    U = 'Insufficient evidence';
  // Each entry fixes its expected result independently of the audit implementation.
  const cases = [
    ['P01', [S, null], 'agreed', S],
    ['P02', [U], 'overridden', U],
    ['P03', [null], 'pending', null],
    ['P04', [U, U], 'reviewed after abstention', U],
    ['P05', [S, S, N], 'disputed', null],
    ['P06', [], 'pending', null],
  ];
  assert.deepEqual(
    [...byId.keys()],
    cases.map(([name]) => name)
  );
  assert.equal(rows.length, 6);

  function review(value, index) {
    const uid = index + 1;
    if (value === null)
      return { was_cancelled: true, completed_by: uid, result: [] };
    return {
      completed_by: uid,
      was_cancelled: false,
      result: [
        {
          type: 'choices',
          to_name: 'reply',
          from_name: 'verdict',
          value: { choices: [value] },
        },
      ],
    };
  }
  const data = cases.map(([id, votes]) => ({
    data: byId.get(id).data,
    annotations: votes.map(review),
    // The export may contain new, misleading predictions. They are not votes.
    predictions: [{ model_version: 'later', result: review(N, 0).result }],
  }));
  // No repetition: the number of exports of length k is 6! / (6 - k)!.
  function* subsets(remaining, prefix = []) {
    yield prefix;
    for (const [i, row] of remaining.entries()) {
      yield* subsets(
        remaining.filter((_, k) => k !== i),
        [...prefix, row]
      );
    }
  }
  const counts = Array(7).fill(0);
  const seen = new Set();
  let checked = 0;
  for (const batchView of subsets(data)) {
    const ids = batchView.map((row) => row.data.case_id);
    const key = ids.join(',');
    assert(!seen.has(key));
    seen.add(key);
    const expected = cases.map(([case_id, , status, verdict]) =>
      ids.includes(case_id)
        ? { case_id, status, verdict }
        : { case_id, status: 'pending', verdict: null }
    );
    const actual = await audit(batch, batchView);
    assert.deepEqual(actual, expected, 'Wrong reconciliation for ' + key);
    counts[ids.length]++;
    checked += actual.length;
  }
  assert.deepEqual(counts, [1, 6, 30, 120, 360, 720, 720]);
  assert.equal(seen.size, 1957);
  assert.equal(checked, 11742);
  for (const row of data) {
    await assert.rejects(audit(batch, [...data, row]), /duplicate/i);
  }
  t.diagnostic(
    JSON.stringify({
      counts,
      uniqueExports: seen.size,
      rowsChecked: checked,
      duplicatesRejected: data.length,
    })
  );
});
