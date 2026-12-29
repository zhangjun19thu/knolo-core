// SPDX-License-Identifier: Apache-2.0
// One USD snapshot. All comparisons and additions are in whole cents.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

function requireRow(condition, message) {
  if (!condition) throw new Error(message);
}

function validKey(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

function checkAmount(row) {
  requireRow(validKey(row.id), 'invalid id');
  requireRow(
    Number.isSafeInteger(row.cents) && row.cents > 0,
    'invalid cents for ' + row.id
  );
  requireRow(
    !Object.hasOwn(row, 'currency') || row.currency === 'USD',
    'mixed currency'
  );
}

function sum(rows, key) {
  let result = 0;
  for (const row of rows) {
    result += row[key];
    requireRow(Number.isSafeInteger(result), 'unsafe aggregate');
  }
  return result;
}

function index(rows) {
  const table = new Map();
  for (const row of rows) {
    checkAmount(row);
    requireRow(validKey(row.owner), 'invalid owner for ' + row.id);
    requireRow(!table.has(row.id), 'duplicate source ' + row.id);
    table.set(row.id, { id: row.id, owner: row.owner, left: row.cents });
  }
  return table;
}

function records(table) {
  return [...table.values()]
    .filter((row) => row.left > 0)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function reconcile({ currency, invoices, payments, applications }) {
  requireRow(currency === 'USD', 'expected a USD snapshot');
  requireRow(
    [invoices, payments, applications].every(Array.isArray),
    'expected three arrays'
  );
  const bills = index(invoices);
  const cash = index(payments);
  const applied = new Map();
  for (const row of applications) {
    checkAmount(row);
    const { id, invoice, payment, cents } = row;
    const prior = applied.get(id);
    if (prior) {
      requireRow(
        prior.invoice === invoice &&
          prior.payment === payment &&
          prior.cents === cents,
        'conflicting retry ' + id
      );
      continue;
    }
    const bill = bills.get(invoice);
    const paid = cash.get(payment);
    requireRow(bill && paid, 'missing source for ' + id);
    requireRow(bill.owner === paid.owner, 'cross-owner application ' + id);
    requireRow(cents <= bill.left, 'invoice overrun ' + invoice);
    requireRow(cents <= paid.left, 'payment overrun ' + payment);
    bill.left -= cents;
    paid.left -= cents;
    applied.set(id, row);
  }

  return {
    billed: sum(invoices, 'cents'),
    received: sum(payments, 'cents'),
    applied: sum(applied.values(), 'cents'),
    due: records(bills),
    unapplied: records(cash),
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const input = process.argv[2] ?? new URL('example.json', import.meta.url);
  const snapshot = JSON.parse(readFileSync(input, 'utf8'));
  console.log(JSON.stringify(reconcile(snapshot), null, 2));
}
