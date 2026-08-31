# `test:live` — durable plugin-to-Workbench regression test

Proves, via the actual compiled plugin `WorkbenchClient` (not raw HTTP), that the causal chain
Scope 6 depends on genuinely works against a real backend: authoritative Node Manager catalog →
governance-gated binding → plugin-driven bridge (Pass 1) → Twin activity → exact
`ComponentExecutor` → real execution → real output → plugin-side retrieval (Pass 2).

See `bridgeToExecutionState.live.ts`'s own header comment for the full rationale (why Level 1, why
this process/activity/component, why no AI dependency here).

## Preconditions

Two services must already be running before you invoke this test — it does **not** start them:

- **Workbench backend (`wbapi`)** — default `http://127.0.0.1:8082`. Override with the
  `METAML_WORKBENCH_URL` environment variable.
- **Node Manager** — `http://127.0.0.1:8083` (not currently overridable).

RabbitMQ and Ollama are **not** required — this test exercises the Workbench's own embedded Twin
engine (not the generated standalone Target Platform's RabbitMQ path), and is deliberately
AI-free/deterministic.

## Running it

```bash
npm run test:live
```

This is **separate from `npm run test:unit`/`npm test`**, which stay fast, hermetic, and
live-service-free (76 tests, no network calls beyond mocked `fetch`). `test:live` is not run by
CI or any other script automatically — run it manually whenever you need to confirm the real
integration still holds, e.g. after touching `evolve`/`bridge`/execution-state code on either side
of the plugin↔backend boundary.

## What it does and does not prove

Proves the deterministic backend causal chain through the real plugin client. Does **not**
exercise the VS Code Extension Host (no `@vscode/test-electron` in this repo — see the test file's
header for why) and does **not** exercise the natural-language AI path (see
`scratch/canonical_live_causal_trace.js` for that, run manually against a live Ollama instance).
A human walking the same steps inside actual VS Code remains the separate, required
customer-facing proof this test does not replace.

## Test isolation

Each run saves a fresh process model and launches a fresh Twin — no dependency on prior runs or
manually-created demo state. The saved model is best-effort deleted afterward; the Twin's
underlying Camunda process instances are not (the Workbench exposes no endpoint to do so) — this
is a documented limitation, not a correctness issue for subsequent runs, since each run creates
its own independent model+twin pair.
