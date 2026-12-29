---
name: split-receipts
description: Check split payments and partial invoices using two independent caps.
---

# Split payments and partial invoices

Store an application as its own row with one payment ID, one invoice ID,
a stable application ID and a positive integer amount in cents. Check the
currency and look up both owners before touching either balance. Never
match a customer by their display name or a payment by its amount.

Start R10 with 7400 cents available and I8 with 5640 due. Apply 5640
to I8. The payment has 1760 left. I9 is for 3860, so an application
of 1761 from R10 to I9 would fit the invoice and still exceed the cash
available. Reject the row. Accepting 1760 instead leaves 2100 on I9.

Next, R11 carries 3300. An application of 2101 to I9 would fit the
payment but exceed the invoice. Apply only the documented 2100, leaving
1200 on R11. Never silently clip an invalid amount to a cap.

Each accepted row reduces both balances by the same amount. Sum accepted
rows once. A join that repeats the full payment for each destination
invoice will exaggerate cash received.
