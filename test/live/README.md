# Live Integration Test

Validates that the compiled plugin `WorkbenchClient` integrates with the running Workbench backend:
- Queries the authoritative Node Manager catalog
- Executes governance-gated agent binding
- Drives the bridge invocation to advance twin activities
- Verifies `ComponentExecutor` execution and output retrieval

## Preconditions

Two services must be running locally:
- **Workbench backend (`wbapi`)** — default `http://127.0.0.1:8082`. Configurable via `METAML_WORKBENCH_URL`.
- **Node Manager** — `http://127.0.0.1:8083`.

## Running the Test

```bash
npm run test:live
```

This test is separate from `npm test` / `npm run test:unit`, which remain fast and self-contained without requiring external services.

## Test Isolation

Each test run creates a temporary process model and twin instance, cleaning up after execution to maintain test independence.
