/**
 * Live integration tests validating WorkbenchClient against a running Workbench backend.
 */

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

// Test fixture setup helper: uses fetch directly for administrative model and twin creation,
// allowing the test cases below to focus on exercising WorkbenchClient methods.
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
    // Best-effort cleanup of saved model and generated projects.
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

test("plugin-driven bridge via the real WorkbenchClient advances Task_KYC toward automation", async () => {
    assert.ok(twinId, "Expected a Twin to have been launched in before()");

    const result: WorkbenchResult<AgentDecisionRecord> = await client.bridgeActivity(twinId!, TASK_KYC);
    assert.equal(result.ok, true, `Expected bridgeActivity(${TASK_KYC}) to succeed, got: ${!result.ok ? result.message : ""}`);
    if (!result.ok) return;

    // Because Task_KYC was already evolved by the previous test step, bridgeOnce()
    // correctly declines to re-evolve it and reports approved=false with this exact reason.
    const ALREADY_FORWARDED_REASON = "Activity event already forwarded to twin";
    const requestAccepted = result.data.approved || result.data.reason === ALREADY_FORWARDED_REASON;
    assert.ok(
        requestAccepted,
        `Expected the bridge request for ${TASK_KYC} to be accepted (approved, or the expected ` +
            `'${ALREADY_FORWARDED_REASON}' outcome of an already-evolved visit), got approved=false, ` +
            `reason='${result.data.reason}'`
    );
});

test("plugin-side retrieval confirms executor execution and output", async () => {
    assert.ok(twinId, "Expected a Twin to have been launched in before()");

    // Poll for execution state completion.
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
    // With default test context, CreditRiskAssessorExecutor takes its documented
    // fallback branch, computing riskScore=85.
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
