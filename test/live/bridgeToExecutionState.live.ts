// LEVEL 1 durable regression test: the actual compiled plugin WorkbenchClient (Pass 1's
// bridgeActivity, Pass 2's getActivityExecutionState - the exact methods commands.ts calls)
// driven against a REAL running Workbench backend, proving the causal chain this repo's Scope 6
// work depends on:
//
//   authoritative Node Manager catalog -> governance-gated binding -> plugin-driven bridge
//   -> Twin activity -> exact ComponentExecutor -> real execution -> real output
//   -> plugin-side retrieval of that same output
//
// Why LEVEL 1 and not an automated VS Code Extension Host test: this repository has no
// @vscode/test-electron (or equivalent) infrastructure today - test:unit runs plain compiled
// TypeScript under node:test, entirely outside any Extension Host. commands.ts itself imports
// "vscode" and cannot run under plain Node at all. Standing up a real Extension Host here would
// mean introducing a new, heavier test framework this repo does not otherwise use, to test UI
// glue (progress notifications, output-channel rendering) that is already covered by
// commands.ts's own unit tests - not to add any new proof about the causal chain itself.
// WorkbenchClient, by contrast, has zero "vscode" dependency (see its own file header) and is the
// literal code commands.ts calls - so exercising it directly, for real, against a real backend,
// is the strongest automated proof available without inventing infrastructure disproportionate
// to what's being proven. A human walking the same steps inside actual VS Code remains the
// customer-facing Level 3 proof this test does not replace - see USER_GUIDE.md / INSTALLATION.md.
//
// Deliberately NOT part of `npm run test:unit` / `npm test`: this test requires a live Workbench
// (and Node Manager) instance and is not fast or hermetic like the other 76 tests. It lives under
// test/live/ with a *.live.ts suffix specifically so it is excluded from test:unit's
// `out-test/test/*.test.js` glob, and is run explicitly via `npm run test:live`.
//
// AI boundary: this test is deliberately NOT dependent on Ollama or any LLM. It proves the
// deterministic half of the chain (catalog -> governance -> binding -> bridge -> execution ->
// output retrieval) that Scope 6's AI-driven flow sits on top of. The separate live-AI trace
// (scratch/canonical_live_causal_trace.js) continues to be the thing that proves natural-language
// intent -> real LLM -> real recommendation -> catalog validation; this test does not replace it,
// and does not touch it.
//
// Canonical scenario: Process_WireTransfer (examples/citibank-wire-transfer.bpmn in the Workbench
// repo, copied verbatim to test/live/citibank-wire-transfer.bpmn), Task_KYC, bound to
// credit-risk-assessor. Chosen because: (1) it is the exact same process/activity/component
// combination backend/wbapi's own strongest existing proof already uses
// (TwinExecutionWalkthroughTest#evolvedCreditRiskAssessorInvokesCreditRiskAssessorExecutorAndSetsOutputs),
// so this test corroborates rather than invents a new scenario; (2) Task_KYC is the process's
// very first activity, and is empirically exempt from AutoBridgeTrigger's own automatic-bridging
// race (verified live in Pass 1/2 - the twin is not yet registered in WorkbenchServiceImpl's
// bookkeeping when the original's first activity starts inside startProcessInstanceById, so the
// listener never sees it), which is what makes deterministic evolve-then-bridge sequencing
// possible without racing the backend's own automatic bridge-with-default-agent behavior; (3) its
// activities (KYC, credit assessment, AML/OFAC screening) map onto real, distinct Node Manager
// agent types, unlike e.g. RedCollar's manufacturing steps. A second component/activity
// (validator on the same process) was already live-verified manually in Pass 2 and is not
// re-automated here - see REMAINING GAPS in the Pass 3 report; one genuinely deterministic,
// fully-asserted scenario was preferred over two, per the same reasoning that ruled out reusing
// Task_Credit here (it is NOT exempt from the AutoBridgeTrigger race, so proving it deterministically
// would require racing/timing the original process's own advancement - real fragility, not
// justified purely for a second data point).

import * as assert from "node:assert/strict";
import { test, before, after } from "node:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { WorkbenchClient } from "../../src/workbenchClient";
import { AgentDecisionRecord, ComponentCandidateRecord, TwinActivityExecutionStateRecord, WorkbenchResult } from "../../src/model";

const BASE_URL = process.env.METAML_WORKBENCH_URL || "http://127.0.0.1:8082";
const TASK_KYC = "Task_KYC";
const EXPECTED_AGENT_TYPE = "credit-risk-assessor";
const EXPECTED_EXECUTOR = "CreditRiskAssessorExecutor";

const client = new WorkbenchClient(BASE_URL);

let modelId: string | undefined;
let twinId: string | undefined;

// Setup plumbing (save model / launch twin / connect activity) is NOT part of Pass 1 or Pass 2's
// deliverables - WorkbenchClient has no methods for these, exactly as it had none before this
// pass. Using plain fetch here, matching the same pattern scratch/canonical_live_causal_trace.js
// already used for the same setup steps, is correct: it is only the causal chain this pass is
// actually proving - evolve/bridge/getActivityExecutionState - that must go through the real
// compiled client, never raw HTTP.
async function postJson(pathSuffix: string, body: unknown): Promise<any> {
    const response = await fetch(`${BASE_URL}${pathSuffix}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const envelope = (await response
        .json()
        .catch(() => ({ message: `non-JSON response (HTTP ${response.status})` }))) as {
        message?: string;
        data?: unknown;
    };
    if (!response.ok) {
        throw new Error(
            `Setup call POST ${pathSuffix} failed with HTTP ${response.status}: ${envelope.message ?? "unknown error"}`
        );
    }
    return envelope.data;
}

async function requireReachable(): Promise<void> {
    let workbenchUp = false;
    let nodeManagerUp = false;
    try {
        const r = await fetch(`${BASE_URL}/api/v1/wb/transmute/model/summaries`, { method: "GET" });
        workbenchUp = r.ok || r.status === 400 || r.status === 404;
    } catch {
        workbenchUp = false;
    }
    try {
        const r = await fetch("http://127.0.0.1:8083/api/v1/node-manager/agents", { method: "GET" });
        nodeManagerUp = r.ok;
    } catch {
        nodeManagerUp = false;
    }
    if (!workbenchUp || !nodeManagerUp) {
        throw new Error(
            "test:live requires a running Workbench backend (wbapi, default http://127.0.0.1:8082, " +
                "override with METAML_WORKBENCH_URL) and Node Manager (default http://127.0.0.1:8083). " +
                `Reachable: workbench=${workbenchUp} nodeManager=${nodeManagerUp}. ` +
                "Start both before running `npm run test:live` - this is a live integration test, not a unit test."
        );
    }
}

before(async () => {
    await requireReachable();

    // Fresh process model + fresh Twin every run - never depends on stale state from a previous
    // run or from manually-created demo state on whatever Workbench instance is running.
    const bpmnXml = fs.readFileSync(path.join(process.cwd(), "test", "live", "citibank-wire-transfer.bpmn"), "utf-8");
    const model = await postJson("/api/v1/wb/transmute/model", {
        name: `test:live citibank-wire-transfer ${new Date().toISOString()}`,
        bpmnXml,
        projectId: 1,
    });
    modelId = model.id;
    assert.ok(modelId, "Setup failed: saving the process model did not return an id");

    const twin = await postJson("/api/v1/wb/transmute/launch", { modelId });
    twinId = twin.id;
    assert.ok(twinId, "Setup failed: launching the Twin did not return an id");

    await postJson("/api/v1/wb/transmute/connect", {
        twinProcessId: twinId,
        originalActivityId: TASK_KYC,
        twinActivityId: TASK_KYC,
    });
});

after(async () => {
    // Best-effort cleanup only, and a documented limitation, not a hidden one: deleteProcessModel
    // removes the saved model, its BPMN artifact, and any generated projects for it - but the
    // Workbench exposes no endpoint to terminate/delete a launched Twin's underlying Camunda
    // process instances. The original and twin process instances this test launches therefore
    // remain in the backend's runtime/history state after this test finishes; they are ordinary,
    // harmless, already-completed process instances (the same residue any manual live-verification
    // session leaves), not a correctness or isolation problem for a *subsequent* run of this test,
    // since each run creates its own fresh model+twin pair.
    if (modelId) {
        try {
            await fetch(`${BASE_URL}/api/v1/wb/transmute/model/${modelId}`, { method: "DELETE" });
        } catch {
            // best-effort - do not fail the test suite over cleanup
        }
    }
});

test("authoritative Node Manager catalog contains credit-risk-assessor with a real, resolvable agent identity", async () => {
    const result: WorkbenchResult<ComponentCandidateRecord[]> = await client.listAgents();
    assert.equal(result.ok, true, `Expected listAgents() to succeed, got: ${!result.ok ? result.message : ""}`);
    if (!result.ok) return;

    const candidate = result.data.find((c) => c.agentType === EXPECTED_AGENT_TYPE);
    assert.ok(
        candidate,
        `Expected the authoritative Node Manager catalog to contain agentType '${EXPECTED_AGENT_TYPE}', ` +
            `got types: [${result.data.map((c) => c.agentType).join(", ")}]`
    );
    assert.ok(
        candidate!.agentName && candidate!.agentName.length > 0,
        `Expected candidate '${EXPECTED_AGENT_TYPE}' to have a resolvable agentName, got: ${JSON.stringify(candidate)}`
    );

    // Stash for the next test in sequence - node:test runs tests in a file sequentially by default.
    (globalThis as any).__resolvedCandidate = candidate;
});

test("governance approves binding the catalog-resolved candidate to Task_KYC via the real WorkbenchClient", async () => {
    const candidate = (globalThis as any).__resolvedCandidate as ComponentCandidateRecord | undefined;
    assert.ok(candidate, "Expected the previous catalog test to have resolved a candidate first");
    assert.ok(twinId, "Expected a Twin to have been launched in before()");

    const result: WorkbenchResult<AgentDecisionRecord> = await client.evolveActivity(
        twinId!,
        TASK_KYC,
        candidate!.agentType
    );
    assert.equal(
        result.ok,
        true,
        `Expected evolveActivity(${TASK_KYC}, ${candidate!.agentType}) to succeed, got: ${!result.ok ? result.message : ""}`
    );
    if (!result.ok) return;

    assert.equal(
        result.data.approved,
        true,
        `Expected governance decision APPROVED for binding '${candidate!.agentType}' to ${TASK_KYC}, ` +
            `got approved=false, reason='${result.data.reason}'`
    );
    assert.equal(
        result.data.agentName,
        candidate!.agentName,
        `Expected agent binding to resolve to the catalog identity '${candidate!.agentName}', got '${result.data.agentName}'`
    );
});

test("plugin-driven bridge (Pass 1) via the real WorkbenchClient advances Task_KYC toward automation", async () => {
    assert.ok(twinId, "Expected a Twin to have been launched in before()");

    const result: WorkbenchResult<AgentDecisionRecord> = await client.bridgeActivity(twinId!, TASK_KYC);
    assert.equal(result.ok, true, `Expected bridgeActivity(${TASK_KYC}) to succeed, got: ${!result.ok ? result.message : ""}`);
    if (!result.ok) return;

    // Per Pass 1's own established semantics: because Task_KYC was already evolved by the
    // previous test (the intended bind-then-bridge sequence), bridgeOnce() correctly declines to
    // re-evolve it and reports approved=false with this exact reason - WorkbenchServiceImpl still
    // attempts to advance the twin regardless (see workbenchClient.ts#bridgeActivity's own
    // documented reasoning). Any other outcome is a genuine, unexpected failure.
    const ALREADY_FORWARDED_REASON = "Activity event already forwarded to twin";
    const requestAccepted = result.data.approved || result.data.reason === ALREADY_FORWARDED_REASON;
    assert.ok(
        requestAccepted,
        `Expected the bridge request for ${TASK_KYC} to be accepted (approved, or the expected ` +
            `'${ALREADY_FORWARDED_REASON}' outcome of an already-evolved visit), got approved=false, ` +
            `reason='${result.data.reason}'`
    );
});

test("plugin-side retrieval (Pass 2) via the real WorkbenchClient proves the exact executor ran and produced real output", async () => {
    assert.ok(twinId, "Expected a Twin to have been launched in before()");

    // Bridging drives the twin synchronously through its automation task on the backend (see
    // WorkbenchServiceImpl#bridgeAndAdvance), so this is normally already final - bounded retry
    // only as a small safety margin for request/response timing, mirroring commands.ts's own
    // pollExecutionState, not a substitute for that synchronicity. Never polls indefinitely.
    let state: TwinActivityExecutionStateRecord | undefined;
    for (let attempt = 0; attempt < 5; attempt++) {
        const result: WorkbenchResult<TwinActivityExecutionStateRecord> = await client.getActivityExecutionState(
            twinId!,
            TASK_KYC
        );
        assert.equal(
            result.ok,
            true,
            `Expected getActivityExecutionState(${TASK_KYC}) to succeed, got: ${!result.ok ? result.message : ""}`
        );
        if (!result.ok) return;
        state = result.data;
        if (state.status === "EXECUTED" || state.status === "FAILED") break;
        await new Promise((resolve) => setTimeout(resolve, 400));
    }

    assert.ok(state, "Expected at least one execution-state read to succeed");

    assert.equal(
        state!.status,
        "EXECUTED",
        `Expected Twin activity ${TASK_KYC} to reach EXECUTED, got status='${state!.status}' ` +
            `(agentName='${state!.agentName}', summary='${state!.summary}')`
    );
    assert.equal(
        state!.agentName,
        "credit-risk-agent-01",
        `Expected agent binding 'credit-risk-agent-01' to still be on record for ${TASK_KYC}, got '${state!.agentName}'`
    );
    assert.equal(
        state!.output.executor,
        EXPECTED_EXECUTOR,
        `Expected executor ${EXPECTED_EXECUTOR} to have run for ${TASK_KYC}, got output.executor='${state!.output.executor}'`
    );
    assert.equal(
        state!.output.riskFlagged,
        true,
        `Expected riskFlagged=true in ${EXPECTED_EXECUTOR}'s real output, got output.riskFlagged=${state!.output.riskFlagged}`
    );
    // Deterministic, not incidental: with no transferAmount/creditScore variables set on this
    // Twin instance, CreditRiskAssessorExecutor takes its documented "unparameterized transaction
    // context" fallback branch, which always computes riskScore=85 - the same value
    // TwinExecutionWalkthroughTest's own equivalent scenario asserts, and the same value this
    // exact scenario produced under live verification in Pass 2.
    assert.equal(
        state!.output.riskScore,
        85,
        `Expected the deterministic unparameterized-fallback riskScore=85 from ${EXPECTED_EXECUTOR}, ` +
            `got output.riskScore=${state!.output.riskScore}`
    );
    assert.equal(
        typeof state!.summary,
        "string",
        `Expected a non-null execution summary proving the twin's automation task actually ran, got summary=${state!.summary}`
    );
});
