# Which print desk orders are still waiting for review?

The default JSON export from Label Studio 1.23.2 contained **five** rows.
The same project exported with `download_all_tasks=true` contained **six**.
One skipped review appeared in both files. An untouched order disappeared
from the default file. Both exports must give all six orders back to the desk,
in their original order.

This is an optional integration check for the
[Label Studio example](README.md). It lives on the verification branch so
that the application and its dependencies stay out of the example's build.
The data, test users and votes are synthetic. OpenAI Codex wrote and ran the
check.

## Reproduce locally

From this checkout, use Node.js 24.16 or a newer 24.x and a separate Python
3.12 virtual environment. Label Studio pins its own SDK. Keep it separate
from the optional SDK check in the example.

```sh
npm ci
npm run build --workspace @knolo/core
npm run build --workspace @knolo/tools
python -m venv .venv-oss
. .venv-oss/bin/activate
python -m pip install label-studio==1.23.2
python -I -B examples/label-studio/oss_roundtrip.py
```

On Windows, use `.venv-oss\Scripts\python.exe` in place of `python` for
the last two commands and skip the activation line. Keep Node.js on PATH.
The dependency install needs network access. The check itself runs locally.

[The script](oss_roundtrip.py) creates a temporary SQLite database, uses
Django's in-process test client with three fixture users and submits the
example's XML and unmodified import to Label Studio. It checks the import
counts, creates a draft and sends the exported JSON bytes to the existing
`demo.mjs audit` command. It starts no web server. Startup can log a failed
version check because the test blocks network access. The script uses the
application's private Python startup routine, so it checks the version
before running.

| Checkpoint | Rows in JSON | Cases in audit | Expected behavior |
| --- | ---: | ---: | --- |
| Initial import | 6 | 6 | All pending despite three predictions |
| Saved draft | 6 | 6 | All pending |
| Default JSON | 5 | 6 | P06 absent from file |
| JSON with all tasks | 6 | 6 | Same six outcomes |

## What to check in each result

| Case | Test input | Expected outcome |
| --- | --- | --- |
| P01 | Confirm the suggestion at the 15:00 cutoff | Agreed, Supported |
| P02 | At 15:01 deliberately replace Contradicted with Insufficient evidence | Overridden, Insufficient evidence |
| P03 | Skip despite a suggestion | Pending |
| P04 | Two Insufficient evidence votes without a suggestion | Reviewed after abstention |
| P05 | Two Supported and one Contradicted | Disputed, no final verdict |
| P06 | Leave untouched | Pending |

P01 and P02 have different case IDs but share a receipt. In these exports,
`predictions` contained numeric IDs. The audit reconstructs suggestions
from the original batch and reads decisions only from submitted,
non-cancelled annotations. Keep the batch directory with the export.

## Separate browser check

I also exercised the packaged 1.23.2 editor in desktop Chrome using a
Django test client for the local requests. I chose and submitted P01,
P02, P04 and P05 through the editor. One skip and the other three votes
came through the local API. I observed a saved draft before submitting
P01. Both export variants gave the outcomes above.

On a fresh project, P01 first appeared blank. After opening P02 and
returning to P01, I saw Supported selected. P02 and P03 showed their
corresponding suggestions. P04 stayed blank. Viewing preselected choices
alone left all six cases pending. If a suggestion looks missing, check
the project's prediction display setting, selected model version and
the stored prediction before concluding the import lost it.

This tests local import, editor behavior and reconciliation. It does
not test a hosted deployment or measure human labeling quality.

[Prediction settings](https://labelstud.io/guide/predictions.html) ·
[Export options](https://labelstud.io/guide/export.html) ·
[Separate check of 1,957 ordered subsets](export-order.zh-CN.md)
