import { test } from "node:test";
import * as assert from "node:assert/strict";
import { WorkbenchClient } from "../src/workbenchClient";

function mockFetchOnce(status: number, body: unknown): void {
    (global as any).fetch = async () =>
        ({
            ok: status >= 200 && status < 300,
            status,
            json: async () => body,
        } as unknown as Response);
}

function mockFetchReject(message: string): void {
    (global as any).fetch = async () => {
        throw new Error(message);
    };
}

test("launchProject: 200 returns the LaunchedProject", async () => {
    mockFetchOnce(200, {
        message: "Success!",
        data: { projectId: "p1", processKey: "RedCollar.Manuf", port: 8090, launchedAt: "now", modelId: null, displayName: null },
    });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.launchProject("p1");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.port, 8090);
    }
});

test("launchProject: 404 surfaces status and message, not ok", async () => {
    mockFetchOnce(404, { message: "Generated project not found: p1", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.launchProject("p1");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 404);
        assert.match(result.message, /not found/);
    }
});

test("stopProject: 200 with data true is ok", async () => {
    mockFetchOnce(200, { message: "Success!", data: true });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.stopProject("p1");
    assert.equal(result.ok, true);
});

test("stopProject: 404 (not running) surfaces status 404, distinguishable from a real error", async () => {
    mockFetchOnce(404, { message: "No running generated project with id p1", data: false });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.stopProject("p1");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 404);
    }
});

test("stopProject: 500 surfaces status 500", async () => {
    mockFetchOnce(500, { message: "boom", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.stopProject("p1");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 500);
    }
});

test("getRunningProjects: network failure returns ok:false with undefined status", async () => {
    mockFetchReject("ECONNREFUSED");
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getRunningProjects();
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, undefined);
        assert.match(result.message, /Could not reach the Workbench/);
    }
});

test("getRunningProjects: 200 with empty array is ok, not an error", async () => {
    mockFetchOnce(200, { message: "Success!", data: [] });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getRunningProjects();
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.deepEqual(result.data, []);
    }
});

test("generateProject: 200 returns GeneratedProjectInfo", async () => {
    mockFetchOnce(200, {
        message: "Success!",
        data: { projectId: "gp-100", directory: "C:/tmp/gp-100", processKey: "wireTransfer", displayName: "Wire Transfer" },
    });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.generateProject("m-1");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.projectId, "gp-100");
        assert.equal(result.data.processKey, "wireTransfer");
    }
});

test("generateProject: 404 surfaces not found error", async () => {
    mockFetchOnce(404, { message: "Process model not found: m-invalid", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.generateProject("m-invalid");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 404);
        assert.match(result.message, /not found/);
    }
});

test("listModelSummaries: 200 returns list of process model summaries", async () => {
    mockFetchOnce(200, {
        message: "Success!",
        data: [{ id: "m-1", name: "Wire Transfer", projectId: "gp-1", projectDisplayName: "Suits", processKey: "wireTransfer" }],
    });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.listModelSummaries();
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.length, 1);
        assert.equal(result.data[0].id, "m-1");
    }
});

test("getTwinProcesses: 200 returns multiple TwinProcessRecords for the model", async () => {
    const twinA = { id: "twin-uuid-a", modelId: "model-x", projectId: "default", status: "RUNNING", launchedAt: "2026-08-29T00:00:00Z" };
    const twinB = { id: "twin-uuid-b", modelId: "model-x", projectId: "default", status: "RUNNING", launchedAt: "2026-08-29T00:01:00Z" };
    mockFetchOnce(200, { message: "Success!", data: [twinA, twinB] });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getTwinProcesses("model-x");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.length, 2);
        assert.equal(result.data[0].id, "twin-uuid-a");
        assert.equal(result.data[1].id, "twin-uuid-b");
        assert.equal(result.data[0].modelId, "model-x");
    }
});

test("getTwinProcesses: 200 with empty array is ok for a model with no Twins", async () => {
    mockFetchOnce(200, { message: "Success!", data: [] });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getTwinProcesses("model-no-twins");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.deepEqual(result.data, []);
    }
});

test("getTwinProcesses: network failure returns ok:false with undefined status", async () => {
    mockFetchReject("ECONNREFUSED");
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getTwinProcesses("model-x");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, undefined);
        assert.match(result.message, /Could not reach the Workbench/);
    }
});

test("getTwinProcesses: 400 for blank modelId surfaces status 400", async () => {
    mockFetchOnce(400, { message: "modelId must not be blank", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getTwinProcesses("");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 400);
        assert.match(result.message, /modelId must not be blank/);
    }
});

test("getTwinProcesses: preserves empty activityLinks array", async () => {
    const twin = {
        id: "twin-empty-links",
        modelId: "model-1",
        projectId: "default",
        status: "RUNNING",
        launchedAt: "2026-08-29T00:00:00Z",
        activityLinks: [],
    };
    mockFetchOnce(200, { message: "Success!", data: [twin] });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getTwinProcesses("model-1");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.length, 1);
        assert.deepEqual(result.data[0].activityLinks, []);
    }
});

test("getTwinProcesses: preserves multiple populated activityLinks including remapped IDs", async () => {
    const twin = {
        id: "twin-populated",
        modelId: "model-1",
        projectId: "default",
        status: "RUNNING",
        launchedAt: "2026-08-29T00:00:00Z",
        activityLinks: [
            { originalActivityId: "Task_KYC", twinActivityId: "Task_KYC" },
            { originalActivityId: "Task_Credit", twinActivityId: "Task_Credit_Custom" },
        ],
    };
    mockFetchOnce(200, { message: "Success!", data: [twin] });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getTwinProcesses("model-1");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.length, 1);
        const links = result.data[0].activityLinks;
        assert.ok(links);
        assert.equal(links.length, 2);
        assert.equal(links[0].originalActivityId, "Task_KYC");
        assert.equal(links[0].twinActivityId, "Task_KYC");
        assert.equal(links[1].originalActivityId, "Task_Credit");
        assert.equal(links[1].twinActivityId, "Task_Credit_Custom");
    }
});

test("evolveActivity: 200 approved returns AgentDecisionRecord with agentName", async () => {
    const decision = {
        agentType: "validator",
        approved: true,
        agentName: "validator-agent-01",
        reason: "Agent registered in node manager catalog",
        riskFlagged: false,
        governanceDecision: null,
    };
    mockFetchOnce(200, { message: "Success!", data: decision });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.evolveActivity("twin-1", "Task_KYC", "validator");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.agentType, "validator");
        assert.equal(result.data.approved, true);
        assert.equal(result.data.agentName, "validator-agent-01");
        assert.equal(result.data.riskFlagged, false);
    }
});

test("evolveActivity: 200 not approved surfaces approved:false and reason", async () => {
    const decision = {
        agentType: "credit-risk-assessor",
        approved: false,
        agentName: null,
        reason: "Activity not yet reached in the original process instance",
        riskFlagged: false,
        governanceDecision: null,
    };
    mockFetchOnce(200, { message: "Success!", data: decision });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.evolveActivity("twin-1", "Task_AML", "credit-risk-assessor");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.agentType, "credit-risk-assessor");
        assert.equal(result.data.approved, false);
        assert.equal(result.data.agentName, null);
        assert.match(result.data.reason ?? "", /not yet reached/);
    }
});

test("evolveActivity: 400 surfaces error status and message", async () => {
    mockFetchOnce(400, { message: "activityId must not be blank", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.evolveActivity("twin-1", "", "validator");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 400);
        assert.match(result.message, /activityId must not be blank/);
    }
});

test("evolveActivity: network failure returns ok:false with undefined status", async () => {
    mockFetchReject("ECONNREFUSED");
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.evolveActivity("twin-1", "Task_KYC", "validator");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, undefined);
        assert.match(result.message, /Could not reach the Workbench/);
    }
});

test("listAgents: 200 returns candidate agent list", async () => {
    const mockAgents = [
        {
            agentType: "credit-risk-assessor",
            agentName: "credit-risk-agent-01",
            description: "Credit risk assessor agent",
            capabilities: ["risk assessment", "credit check"],
            outputs: { riskFlagged: true },
        },
        {
            agentType: "validator",
            agentName: "validator-agent-01",
            description: "Validator agent",
            capabilities: ["validation"],
            outputs: {},
        },
    ];
    mockFetchOnce(200, { message: "Success!", data: mockAgents });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.listAgents();
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.length, 2);
        assert.equal(result.data[0].agentType, "credit-risk-assessor");
        assert.equal(result.data[0].agentName, "credit-risk-agent-01");
        assert.deepEqual(result.data[0].capabilities, ["risk assessment", "credit check"]);
    }
});

test("listAgents: 503 node manager unavailable surfaces error", async () => {
    mockFetchOnce(503, { message: "Could not reach node manager", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.listAgents();
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 503);
        assert.match(result.message, /Could not reach node manager/);
    }
});

// Captures the request fetch() was actually called with, in addition to returning a mocked
// response - used below to assert bridgeActivity() constructs the right URL/method/path
// variables rather than just trusting postJson's already-tested envelope handling.
function mockFetchCapture(status: number, body: unknown): { url?: string; init?: RequestInit } {
    const captured: { url?: string; init?: RequestInit } = {};
    (global as any).fetch = async (url: string, init?: RequestInit) => {
        captured.url = url;
        captured.init = init;
        return {
            ok: status >= 200 && status < 300,
            status,
            json: async () => body,
        } as unknown as Response;
    };
    return captured;
}

test("bridgeActivity: 200 approved returns AgentDecisionRecord with agentName", async () => {
    const decision = {
        agentType: "validator",
        approved: true,
        agentName: "validator-agent-01",
        reason: "Agent registered in node manager catalog",
        riskFlagged: false,
        governanceDecision: null,
    };
    mockFetchOnce(200, { message: "Success!", data: decision });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.bridgeActivity("twin-1", "Task_KYC");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.approved, true);
        assert.equal(result.data.agentName, "validator-agent-01");
    }
});

test("bridgeActivity: 200 'already forwarded' surfaces approved:false with that exact reason", async () => {
    // The expected outcome of the intended "Evolve, then Bridge" flow: bridgeOnce() finds this
    // visit already evolved and declines to re-evolve it, but WorkbenchServiceImpl still attempts
    // to advance the twin. The client must pass this reason through unchanged so commands.ts can
    // distinguish it from a genuine skip.
    const decision = {
        agentType: "credit-risk-assessor",
        approved: false,
        agentName: null,
        reason: "Activity event already forwarded to twin",
        riskFlagged: false,
        governanceDecision: null,
    };
    mockFetchOnce(200, { message: "Success!", data: decision });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.bridgeActivity("twin-1", "Task_Credit");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.approved, false);
        assert.equal(result.data.reason, "Activity event already forwarded to twin");
    }
});

test("bridgeActivity: 400 surfaces error status and message (malformed/missing activity)", async () => {
    mockFetchOnce(400, { message: "activityId must not be blank", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.bridgeActivity("twin-1", "");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 400);
        assert.match(result.message, /activityId must not be blank/);
    }
});

test("bridgeActivity: 404 (unknown twin) surfaces status and message", async () => {
    mockFetchOnce(404, { message: "No twin process found for id twin-missing", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.bridgeActivity("twin-missing", "Task_KYC");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 404);
        assert.match(result.message, /No twin process found/);
    }
});

test("bridgeActivity: network failure returns ok:false with undefined status", async () => {
    mockFetchReject("ECONNREFUSED");
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.bridgeActivity("twin-1", "Task_KYC");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, undefined);
        assert.match(result.message, /Could not reach the Workbench/);
    }
});

test("bridgeActivity: POSTs to /bridge/{twinId}/{activityId} with both ids path-encoded, no meaningful body", async () => {
    const captured = mockFetchCapture(200, {
        message: "Success!",
        data: { agentType: "validator", approved: true, agentName: "validator-agent-01", reason: "ok" },
    });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    await client.bridgeActivity("twin 1/with space", "Task_KYC");
    assert.equal(
        captured.url,
        "http://127.0.0.1:8082/api/v1/wb/transmute/bridge/twin%201%2Fwith%20space/Task_KYC"
    );
    assert.equal(captured.init?.method, "POST");
});

test("getActivityExecutionState: 200 EXECUTED returns real component output, not a fixed schema", async () => {
    const state = {
        activityId: "Task_KYC",
        twinActivityId: "Task_KYC",
        agentName: "credit-risk-agent-01",
        status: "EXECUTED",
        summary: "CreditRiskAssessorExecutor executed for Task_KYC: riskScore=85, riskFlagged=true",
        output: {
            riskScore: 85,
            riskFlagged: true,
            riskThreshold: 50,
            assessmentReason: "Baseline financial risk assessment for unparameterized transaction context",
            executor: "CreditRiskAssessorExecutor",
            assessedAt: "2026-08-30T23:00:09Z",
        },
    };
    mockFetchOnce(200, { message: "Success!", data: state });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getActivityExecutionState("twin-1", "Task_KYC");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.status, "EXECUTED");
        assert.equal(result.data.output.riskScore, 85);
        assert.equal(result.data.output.riskFlagged, true);
        assert.equal(result.data.output.executor, "CreditRiskAssessorExecutor");
        // A different component's output shape must pass through unchanged too - no fixed schema.
        assert.equal(result.data.output.riskThreshold, 50);
    }
});

test("getActivityExecutionState: 200 BOUND (no output yet) returns an empty output map, not null/undefined", async () => {
    const state = {
        activityId: "Task_Credit",
        twinActivityId: "Task_Credit",
        agentName: "credit-risk-agent-01",
        status: "BOUND",
        summary: null,
        output: {},
    };
    mockFetchOnce(200, { message: "Success!", data: state });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getActivityExecutionState("twin-1", "Task_Credit");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.status, "BOUND");
        assert.equal(result.data.summary, null);
        assert.deepEqual(result.data.output, {});
    }
});

test("getActivityExecutionState: 404 unknown twin or activity surfaces status and message", async () => {
    mockFetchOnce(404, { message: "Twin process not found: twin-missing", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getActivityExecutionState("twin-missing", "Task_KYC");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 404);
        assert.match(result.message, /Twin process not found/);
    }
});

test("getActivityExecutionState: 500 backend error surfaces status and message", async () => {
    mockFetchOnce(500, { message: "Unexpected error reading execution state", data: null });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getActivityExecutionState("twin-1", "Task_KYC");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 500);
        assert.match(result.message, /Unexpected error/);
    }
});

test("getActivityExecutionState: malformed/partial data shape still passes through without throwing", async () => {
    // No client-side schema validation exists for any DTO in this codebase (see evolveActivity,
    // listAgents, etc.) - this documents that getActivityExecutionState is consistent with that,
    // not a regression: an unexpected shape is surfaced as-is to the caller, never crashes here.
    mockFetchOnce(200, { message: "Success!", data: { activityId: "Task_KYC" } });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getActivityExecutionState("twin-1", "Task_KYC");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.activityId, "Task_KYC");
        assert.equal((result.data as any).status, undefined);
        assert.equal((result.data as any).output, undefined);
    }
});

test("getActivityExecutionState: network failure returns ok:false with undefined status", async () => {
    mockFetchReject("ECONNREFUSED");
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getActivityExecutionState("twin-1", "Task_KYC");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, undefined);
        assert.match(result.message, /Could not reach the Workbench/);
    }
});

test("getActivityExecutionState: GETs /twin/{twinId}/activity/{activityId}/execution with both ids path-encoded", async () => {
    const captured = mockFetchCapture(200, {
        message: "Success!",
        data: { activityId: "Task_KYC", twinActivityId: "Task_KYC", agentName: null, status: "NOT_STARTED", summary: null, output: {} },
    });
    const client = new WorkbenchClient("http://127.0.0.1:8082");
    await client.getActivityExecutionState("twin 1/with space", "Task_KYC");
    assert.equal(
        captured.url,
        "http://127.0.0.1:8082/api/v1/wb/transmute/twin/twin%201%2Fwith%20space/activity/Task_KYC/execution"
    );
    assert.equal(captured.init?.method, "GET");
});
