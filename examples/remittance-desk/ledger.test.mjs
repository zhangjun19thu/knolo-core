// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { reconcile } from './ledger.mjs';

const sample = () =>
  JSON.parse(readFileSync(new URL('example.json', import.meta.url)));
const expected = {
  billed: 14500,
  received: 14500,
  applied: 13300,
  due: [{ id: 'I10', owner: 'Coral', left: 1200 }],
  unapplied: [{ id: 'R11', owner: 'Maple', left: 1200 }],
};

test('equal totals can describe two different settlement states', () => {
  const data = sample();
  assert.deepEqual(reconcile(data), expected);
  // Counterfactual: Coral really paid in full and Maple paid only its own invoices.
  data.payments[1].cents -= 1200;
  data.payments[2].cents += 1200;
  data.applications[3].cents += 1200;
  assert.deepEqual(reconcile(data), {
    ...expected,
    applied: 14500,
    due: [],
    unapplied: [],
  });
});

test('every order of the split and partial applications survives a retry', () => {
  function* permutations(items) {
    if (!items.length) yield [];
    for (const item of items) {
      for (const rest of permutations(items.filter((x) => x !== item)))
        yield [item, ...rest];
    }
  }
  const data = sample();
  let count = 0;
  for (const order of permutations(data.applications)) {
    for (const row of order) {
      const applications = [...order, { ...row }];
      assert.deepEqual(reconcile({ ...data, applications }), expected);
      count++;
    }
  }
  assert.equal(count, 96);
});

test('money cannot be reassigned between owners even if both caps allow it', () => {
  const data = sample();
  data.applications.push({
    id: 'A5',
    payment: 'R11',
    invoice: 'I10',
    cents: 1200,
  });
  const original = structuredClone(data);
  assert.throws(() => reconcile(data), /cross-owner application A5/);
  assert.deepEqual(data, original);
});

test('each cap fails independently by one cent', () => {
  const data = sample();
  data.applications[2].cents++;
  assert.throws(() => reconcile(data), /invoice overrun I9/);
  data.applications.length = 2;
  data.applications[1].cents++;
  assert.throws(() => reconcile(data), /payment overrun R10/);
});

test('a retry changing any part of its payload stops the batch', () => {
  for (const edit of [{ cents: 2099 }, { invoice: 'I8' }, { payment: 'R10' }]) {
    const data = sample();
    data.applications.push({ ...data.applications[2], ...edit });
    assert.throws(() => reconcile(data), /conflicting retry A3/);
  }
});

test('duplicate or missing sources and blank owners fail closed', () => {
  const data = sample();
  data.invoices.push({ ...data.invoices[0] });
  assert.throws(() => reconcile(data), /duplicate source I8/);
  data.invoices.pop();
  data.invoices[2].owner = '';
  assert.throws(() => reconcile(data), /invalid owner/);
  data.invoices.pop();
  assert.throws(() => reconcile(data), /missing source for A4/);
});

test('a snapshot cannot silently mix currencies or round amounts', () => {
  for (const cents of [0, -1, 1.5, '50', 2 ** 53, NaN]) {
    const data = sample();
    data.applications[0].cents = cents;
    assert.throws(() => reconcile(data), /invalid cents/);
  }
  const data = sample();
  data.payments[1].currency = 'CAD';
  assert.throws(() => reconcile(data), /mixed currency/);
  delete data.payments[1].currency;
  data.payments[1].cents = Number.MAX_SAFE_INTEGER;
  assert.throws(() => reconcile(data), /unsafe aggregate/);
});

test('identical amounts with distinct IDs remain distinct business events', () => {
  const data = sample();
  data.applications[3].cents = 1900;
  data.applications.push({ ...data.applications[3], id: 'A5' });
  assert.deepEqual(reconcile(data), expected);
});
