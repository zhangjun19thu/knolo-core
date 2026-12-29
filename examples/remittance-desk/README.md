# Remittance desk

Both the bank statement and the invoice register show **$145.00**. Can the
desk close every invoice? One more $12.00 application would make every
balance zero. It would also apply Maple's money to Coral's invoice.

| Customer | Billed | Received | Applied | What stays open |
| --- | ---: | ---: | ---: | --- |
| Coral | $50.00 | $38.00 | $38.00 | $12.00 due on I10 |
| Maple | $95.00 | $107.00 | $95.00 | $12.00 unapplied on R11 |

This [Apache-2.0](LICENSE) Knolo pack contains three short desk procedures
and a synthetic counterexample. A support agent can cite the rule, then
use the calculator to test a proposed application before escalating it.
The receipt checks retrieval integrity. The ledger checks the arithmetic.
Neither establishes who actually sent a bank payment.

## Try the two ledgers

From this directory, with Node.js 22 or newer, run the calculator without
installing dependencies.

```sh
node ledger.mjs
node --test ledger.test.mjs
```

The first test changes the *underlying payments* to R11 = 2100 and R12 =
5000 cents and applies 5000 to I10. Both totals stay at 14500, yet both
exception lists are now empty. In the original data, adding the tempting
R11 → I10 allocation fails even though both individual caps permit it.
Other tests cover 96 reorder/retry combinations, conflicting events,
one-cent overruns and invalid amounts.

For another synthetic case, pass a JSON file shaped like [example.json](example.json)
to `node ledger.mjs path/to/snapshot.json`. Use one USD snapshot, positive
safe integer cents and stable case-sensitive IDs. Each owner ID must refer
to the same customer across tables. The example excludes credits, refunds,
foreign exchange, write-offs and authorization to move money. The calculator
runs locally and never changes its inputs.

## Replay the pack

```sh
npm ci --workspaces=false --ignore-scripts --no-audit --no-fund
npm test --workspaces=false
node replay.mjs --build
```

After installation, the checks run offline. Tested on Windows with Node
24.24.0, Box 0.1.2, MCP 0.2.4, CLI 6.2.11, Core 6.2.4 and Tools 0.2.2.

The default replay checks the [saved receipt](proof/owner.receipt.json)
against [skills.v5](proof/skills.v5). It mounts the pinned image with
`@knolo/mcp` over stdio, reads the first hit at the returned state root
and checks the entire procedure body against its Markdown. For each query
it exports a fresh redacted receipt and runs both verification and citation.
Fresh receipt IDs and times vary. For the first query, the recorded and
live lists of returned objects and ranges must agree.

| Search | First procedure | Detail checked in its body |
| --- | --- | --- |
| `equal totals` | [Owner balances](skills/balance-by-owner/SKILL.md) | Coral I10 still due 1200 |
| `exceed the cash` | [Split payments](skills/split-receipts/SKILL.md) | 1761 from R10 exceeds available cash |
| `different endpoint` | [Import retry](skills/import-retry/SKILL.md) | An A3 retry for 2099 conflicts |

`--build` creates an isolated publisher and a new image in a temporary
directory. Only the three listed Markdown files are copied in. Box exports
the skills scope with its normal publication checks. The same live test
then runs on that image. To record a new example in a separate copy,
omit the existing `proof/` folder and run `node replay.mjs --record`.

## Pinned example

```text
sha256     3e3904081eeca2d27ab12055d21ddd1a7fd51a8cd540c617cb1b829e18ff6075
stateRoot  sha256-ee4b2fc7170ed13424f2aa6a1f568bf88f20899e42f66693b2f0187774255b19
```

Inspect [verify output](proof/owner.verify.json) and [cite output](proof/owner.cite.json)
or reproduce them directly.

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify proof/owner.receipt.json --pack proof/skills.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite proof/owner.receipt.json --pack proof/skills.v5
```

Expected fields include `ok: true`, `integrity: record-and-replay`,
`redactedCaller: true`, `decision: allow` and citation version
`knolo-verified-answer-v1`. Caller redaction leaves the query and the
evidence identifiers visible. Use synthetic data for anything you publish.
