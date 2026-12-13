# Your clips

Put projects exported from Dhvani here (project JSON, `*.dhvani.json`), each with **your own translation** in it. The bench keeps your translation as the reference and runs Fast, Natural and Full on the same lines.

Nothing is sent until you add `--run` (it costs money on the gateway):

```
node bench/translation-bench/run.mjs --run --label before
node bench/translation-bench/run.mjs --run --label after --compare before
```
