# Golden recurrence suite

`generate.py` computes expected occurrences with an independent implementation
(python-dateutil `rrule` on wall-clock times + `zoneinfo`) and writes
`packages/core/test/golden/recurrence.json`. `packages/core/src/recurrence/golden.test.ts`
asserts that the engine reproduces every case. Never shipped.

```sh
python -m pip install -r tools/golden/requirements.txt   # Python 3.12+
python tools/golden/generate.py
```

The JSON records the tzdata version used. Regenerate after upgrading tzdata, and commit
the JSON together with the reason. Where the generator deliberately aligns dateutil with
core's documented semantics, see the docstring and decision log N10–N15.
