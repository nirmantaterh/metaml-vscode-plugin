import { test } from "node:test";
import * as assert from "node:assert/strict";
import Module = require("node:module");
import { CapabilityGapRecord, DiscoveredProject } from "../src/model";

type CommandHandler = (...args: any[]) => Promise<void> | void;

const handlers = new Map<string, CommandHandler>();
const openedUrls: string[] = [];
let quickPickResult: any;
let confirmation = "Cancel";
let aiProvider = "semantic";
let inputBoxResults: Array<string | undefined> = [];

const vscodeMock = {
    TreeItem: class {
        constructor(..._args: unknown[]) {}
    },
    ThemeIcon: class {
        static Folder = {};
        static File = {};
        constructor(..._args: unknown[]) {}
    },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    commands: {
        registerCommand: (id: string, handler: CommandHandler) => {
            handlers.set(id, handler);
            return { dispose() {} };
        },
    },
    window: {
        showQuickPick: async (items: any[]) => quickPickResult ?? items[0],
        showInformationMessage: async () => confirmation,
        showWarningMessage: async () => undefined,
        showErrorMessage: async () => undefined,
        showInputBox: async () => inputBoxResults.shift(),
        createOutputChannel: () => ({ appendLine: () => undefined, show: () => undefined }),
        withProgress: async (_options: unknown, task: () => unknown) => task(),
    },
    workspace: {
        getConfiguration: () => ({ get: (key: string, fallback: unknown) => key === "aiProvider" ? aiProvider : fallback }),
    },
    env: {
        openExternal: async (uri: { value: string }) => {
            openedUrls.push(uri.value);
            return true;
        },
    },
    Uri: { parse: (value: string) => ({ value }) },
    ProgressLocation: { Notification: 15 },
};

const originalLoad = (Module as any)._load;
(Module as any)._load = function(request: string, parent: unknown, isMain: boolean) {
    if (request === "vscode") return vscodeMock;
    return originalLoad.call(this, request, parent, isMain);
};

const { registerCommands } = require("../src/commands") as typeof import("../src/commands");
const { TwinProcessItem } = require("../src/explorerTreeProvider") as typeof import("../src/explorerTreeProvider");

const project: DiscoveredProject = {
    identity: {
        rootPath: "C:\\projects\\target",
        sourceFile: "C:\\projects\\target\\.metaml-project.properties",
        processKey: "Target",
        projectId: "project-1",
        displayName: undefined,
        modelId: null,
        parseError: undefined,
    },
    processes: { proxyBpmn: undefined, twinBpmn: undefined, ambiguousBpmns: [] },
    components: { twinFiles: [], mainFiles: [], messagingFiles: [], statusFiles: [] },
};

function gap(status: CapabilityGapRecord["status"] = "RECOMMENDED"): CapabilityGapRecord {
    return {
        gapId: "gap-1",
        processDefinitionId: "model-1",
        activityId: "Activity_Assess",
        activityInstanceId: null,
        loopCounter: null,
        processInstanceId: "twin-1",
        requiredContract: { capabilityId: null, requiredInputs: [], producedOutputs: [{ name: "riskFlagged", type: "BOOLEAN", required: true }], executionMode: "SYNC", constraints: {}, governanceLabels: [] },
        availableInputs: {},
        candidateProviderIds: ["credit-risk-agent-01"],
        tenantId: null,
        origin: "TEST",
        status,
        detectedAt: "now",
        lastTransitionAt: "now",
        approvalId: null,
        boundProviderId: null,
    };
}

function register(client: Record<string, any>, targetPlatformUrl?: string, hostOverrides: Record<string, any> = {}) {
    const context = { subscriptions: [] as { dispose(): void }[] } as any;
    registerCommands(context, {
        getProjects: () => [project],
        getStatus: () => "running",
        setStatus: () => undefined,
        getPort: () => undefined,
        setPort: () => undefined,
        getTargetPlatformUrl: () => targetPlatformUrl,
        setTargetPlatformUrl: () => undefined,
        refresh: async () => undefined,
        refreshTwins: async () => undefined,
        clearTwinCache: () => undefined,
        client: client as any,
        isBusy: () => false,
        setBusy: () => undefined,
        ...hostOverrides,
    });
}

test("openTargetPlatform opens the refreshed backend URL, not a stale ProjectItem URL", async () => {
    openedUrls.length = 0;
    register({ getRunningProjects: async () => assert.fail("should not query when host state is current") }, "https://new.example.com/runtime");

    await handlers.get("metaml.openTargetPlatform")!({ project, port: 64759, targetPlatformUrl: "https://old.example.com/runtime" });

    assert.deepEqual(openedUrls, ["https://new.example.com/runtime"]);
    assert.equal(openedUrls.includes("https://old.example.com/runtime"), false);
});

test("launchTwinProcess refreshes the affected Twin model immediately after success", async () => {
    const refreshedModels: string[] = [];
    const twinProject = { ...project, identity: { ...project.identity, modelId: "model-1" } };
    register(
        { launchTwinProcess: async () => ({ ok: true, data: { id: "twin-1", status: "RUNNING" } }) },
        undefined,
        { refreshTwins: async (modelId: string) => { refreshedModels.push(modelId); } }
    );

    await handlers.get("metaml.launchTwinProcess")!({ project: twinProject });

    assert.deepEqual(refreshedModels, ["model-1"]);
});

test("connectActivity refreshes the selected Twin model immediately after success", async () => {
    inputBoxResults = ["Task_KYC"];
    const refreshedModels: string[] = [];
    const item = new TwinProcessItem({
        id: "twin-1",
        modelId: "model-1",
        projectId: "project-1",
        status: "RUNNING",
        launchedAt: null,
        activityLinks: [],
    });
    register(
        { connectActivity: async () => ({ ok: true, data: item.twin }) },
        undefined,
        { refreshTwins: async (modelId: string) => { refreshedModels.push(modelId); } }
    );

    await handlers.get("metaml.connectActivity")!(item);

    assert.deepEqual(refreshedModels, ["model-1"]);
});

test("AI integration refreshes the Twin model after it connects a previously unlinked activity", async () => {
    aiProvider = "semantic";
    confirmation = "Confirm & Integrate";
    inputBoxResults = ["Task_KYC", "Assess customer credit risk"];
    const refreshedModels: string[] = [];
    const item = new TwinProcessItem({
        id: "twin-1",
        modelId: "model-1",
        projectId: "project-1",
        status: "RUNNING",
        launchedAt: null,
        activityLinks: [],
    });
    const executionState = {
        activityId: "Task_KYC",
        twinActivityId: "Task_KYC",
        agentName: "credit-risk-agent",
        status: "EXECUTED",
        summary: null,
        output: {},
        activeInstances: [],
    };
    register(
        {
            connectActivity: async () => ({ ok: true, data: item.twin }),
            getActivityExecutionState: async () => ({ ok: true, data: executionState }),
            requestComponentIntegration: async () => ({ ok: true, data: {} }),
            listAgents: async () => ({ ok: true, data: [{
                agentType: "credit-risk-assessor",
                agentName: "credit-risk-agent",
                description: "Assess customer credit risk",
                capabilities: ["credit risk assessment"],
            }] }),
            evolveActivity: async () => ({ ok: true, data: { approved: true, agentName: "credit-risk-agent" } }),
            bridgeActivity: async () => ({ ok: true, data: { approved: true, agentName: "credit-risk-agent" } }),
        },
        undefined,
        { refreshTwins: async (modelId: string) => { refreshedModels.push(modelId); } }
    );

    await handlers.get("metaml.aiIntegrateActivity")!(item);

    assert.deepEqual(refreshedModels, ["model-1"]);
});

test("manual MetaML refresh clears the Twin cache before refreshing project status", async () => {
    const calls: string[] = [];
    register({}, undefined, {
        clearTwinCache: () => { calls.push("clear"); },
        refresh: async () => { calls.push("refresh"); },
    });

    await handlers.get("metaml.refresh")!();

    assert.deepEqual(calls, ["clear", "refresh"]);
});

test("aiResolveCapabilityGap never binds or bridges after malformed Qwen output", async () => {
    aiProvider = "ollama";
    confirmation = "Confirm & Resolve";
    (global as any).fetch = async () => ({ ok: true, json: async () => ({ message: { content: JSON.stringify({ status: "RECOMMENDED", providerId: "credit-risk-agent-01" }) } }) });
    let bindCalls = 0;
    let bridgeCalls = 0;
    register({
        listCapabilityGaps: async () => ({ ok: true, data: [gap()] }),
        listAgents: async () => ({ ok: true, data: [{ agentType: "credit-risk-assessor", agentName: "credit-risk-agent-01", description: "risk", capabilities: ["risk assessment"] }] }),
        bindCapabilityGap: async () => { bindCalls++; return { ok: true, data: { approved: true } }; },
        bridgeActivity: async () => { bridgeCalls++; return { ok: true, data: { approved: true } }; },
    });

    await handlers.get("metaml.aiResolveCapabilityGap")!();

    assert.equal(bindCalls, 0);
    assert.equal(bridgeCalls, 0);
});

test("aiResolveCapabilityGap never binds or bridges after cancellation or governance rejection", async (t) => {
    for (const scenario of ["cancel", "governance-rejected"] as const) {
        await t.test(scenario, async () => {
            aiProvider = "semantic";
            confirmation = scenario === "cancel" ? "Cancel" : "Confirm & Resolve";
            let bindCalls = 0;
            let bridgeCalls = 0;
            register({
                listCapabilityGaps: async () => ({ ok: true, data: [gap()] }),
                listAgents: async () => ({ ok: true, data: [{ agentType: "credit-risk-assessor", agentName: "credit-risk-agent-01", description: "risk", capabilities: ["risk assessment"] }] }),
                rejectCapabilityGap: async () => ({ ok: true, data: gap("REJECTED") }),
                approveCapabilityGap: async () => ({ ok: true, data: { approved: false, reason: "Policy rejected" } }),
                bindCapabilityGap: async () => { bindCalls++; return { ok: true, data: { approved: true } }; },
                bridgeActivity: async () => { bridgeCalls++; return { ok: true, data: { approved: true } }; },
            });

            await handlers.get("metaml.aiResolveCapabilityGap")!();

            assert.equal(bindCalls, 0);
            assert.equal(bridgeCalls, 0);
        });
    }
});
