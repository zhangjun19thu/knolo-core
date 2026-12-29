---
name: balance-by-owner
description: Investigate equal totals when cash belongs to the wrong customer.
---

# Equal totals can hide opposite balances

When the bank total equals the invoice total, keep two exception lists.
For each invoice, subtract only accepted applications to that invoice.
For each payment, subtract only accepted applications from that payment.
Preserve the source ID and owner in each list. Clear a snapshot only if
both lists are empty after all the rows pass validation.

In the example the bank and invoices each show 14500 cents. Maple paid
10700 against 9500 billed. Coral paid 3800 against 5000 billed. Only
13300 was applied. Report Coral invoice I10 due 1200 and Maple payment
R11 unapplied 1200. Neither exception is interchangeable with the other.

A proposed fifth application from R11 to I10 fits both remaining amounts.
Reject it because the owners differ. Keep the unapplied cash visible and
request remittance evidence before any correction. Do not infer a transfer
or a refund from the amount alone.

Control case: if the actual R11 were 2100 and R12 were 5000 instead, and
A4 were 5000, those same headline totals would describe two settled accounts.
Changing the books just to match that control case is never a repair.
