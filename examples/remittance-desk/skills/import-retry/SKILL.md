---
name: import-retry
description: Distinguish a duplicate delivery from a conflicting retry or a second payment.
---

# Handling an import retry

The source system assigns an immutable event ID to each application.
Validate identifiers, currency and cents before comparing events. Within
this single-source USD snapshot, use the application ID as the key.
Compare the payment ID, invoice ID and amount together as the payload.

- First appearance of A3 with R11, I9 and 2100 cents: check both source
  records and post once.
- Same A3 and same payload: skip the replay before checking remaining
  balances. I9 may already be fully covered.
- Same A3 with 2099 cents or a different endpoint: stop the batch. Keep
  the original and request the upstream correction record.
- Two separate 1900-cent applications A4 and A5 from R12 to I10 can
  both be valid. Equal amounts alone are a poor deduplication key.

For a new snapshot, rebuild from immutable source rows. Reject duplicate
source IDs within each source table. Do not carry an in-memory event set
from one independent snapshot to the next. An incremental importer needs
durable keys and an atomic commit before it can acknowledge delivery.
