import { test } from "node:test";
import * as assert from "node:assert/strict";
import Module = require("node:module");

class EventEmitter<T> {
    private readonly listeners: Array<(value: T | undefined) => void> = [];
    readonly event = (listener: (value: T | undefined) => void) => {
        this.listeners.push(listener);
        return { dispose: () => undefined };
    };
    fire(value?: T): void {
        for (const listener of this.listeners) {
            listener(value);
        }
    }
}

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
    EventEmitter,
    Uri: { file: (fsPath: string) => ({ fsPath }) },
};

const originalLoad = (Module as any)._load;
(Module as any)._load = function(request: string, parent: unknown, isMain: boolean) {
    if (request === "vscode") return vscodeMock;
    return originalLoad.call(this, request, parent, isMain);
};

const {
    MetamlExplorerTreeProvider,
    TwinsSectionItem,
    TwinProcessItem,
    TwinActivityItem,
    MessageItem,
} = require("../src/explorerTreeProvider") as typeof import("../src/explorerTreeProvider");

function twin(activityLinks: Array<{ originalActivityId: string; twinActivityId: string }> = []) {
    return {
        id: "twin-1",
        modelId: "model-1",
        projectId: "project-1",
        status: "RUNNING",
        launchedAt: "2026-09-30T00:00:00Z",
        activityLinks,
    };
}

function cachedTwins(provider: InstanceType<typeof MetamlExplorerTreeProvider>) {
    return (provider as any).twinsByModelId as Map<string, ReturnType<typeof twin>[]>;
}

test("refreshTwins replaces a cached empty list with the newly launched Twin", async () => {
    const provider = new MetamlExplorerTreeProvider({ getTwinProcesses: async () => ({ ok: true, data: [twin()] }) } as any);
    cachedTwins(provider).set("model-1", []);

    await provider.refreshTwins("model-1");

    const children = await provider.getChildren(new TwinsSectionItem("project-1", "model-1"));
    assert.equal(children.length, 1);
    assert.equal(children[0] instanceof TwinProcessItem, true);
    assert.equal(children[0] instanceof MessageItem, false);
});

test("refreshTwins rebuilds Twin activity children from refreshed activity links", async () => {
    const provider = new MetamlExplorerTreeProvider({
        getTwinProcesses: async () => ({ ok: true, data: [twin([{ originalActivityId: "Task_KYC", twinActivityId: "Task_KYC" }])] }),
    } as any);
    cachedTwins(provider).set("model-1", [twin()]);

    await provider.refreshTwins("model-1");

    const twins = await provider.getChildren(new TwinsSectionItem("project-1", "model-1"));
    const activities = await provider.getChildren(twins[0] as InstanceType<typeof TwinProcessItem>);
    assert.equal(activities.length, 1);
    assert.equal(activities[0] instanceof TwinActivityItem, true);
    assert.equal(activities[0] instanceof MessageItem, false);
});

test("refreshTwins preserves a valid cached list when the Workbench request fails", async () => {
    const provider = new MetamlExplorerTreeProvider({
        getTwinProcesses: async () => ({ ok: false, status: 503, message: "Unavailable" }),
    } as any);
    const existing = [twin()];
    cachedTwins(provider).set("model-1", existing);

    await provider.refreshTwins("model-1");

    assert.equal(cachedTwins(provider).get("model-1"), existing);
});

test("refreshTwins does not emit a tree change for an unchanged snapshot", async () => {
    const provider = new MetamlExplorerTreeProvider({ getTwinProcesses: async () => ({ ok: true, data: [twin()] }) } as any);
    cachedTwins(provider).set("model-1", [twin()]);
    let changes = 0;
    provider.onDidChangeTreeData(() => { changes++; });

    await provider.refreshTwins("model-1");

    assert.equal(changes, 0);
});

test("a stale lazy fetch cannot overwrite a newer targeted Twin refresh", async () => {
    let resolveLazyFetch: ((value: { ok: true; data: ReturnType<typeof twin>[] }) => void) | undefined;
    let calls = 0;
    const provider = new MetamlExplorerTreeProvider({
        getTwinProcesses: () => {
            calls++;
            if (calls === 1) {
                return new Promise((resolve) => { resolveLazyFetch = resolve; });
            }
            return Promise.resolve({ ok: true, data: [twin()] });
        },
    } as any);

    const lazyRefresh = provider.refreshTwins("model-1");
    await provider.refreshTwins("model-1");
    resolveLazyFetch!({ ok: true, data: [] });
    await lazyRefresh;

    assert.deepEqual(cachedTwins(provider).get("model-1"), [twin()]);
});

test("clearTwinCache is explicit while ordinary project updates retain Twin data", () => {
    const provider = new MetamlExplorerTreeProvider({ getTwinProcesses: async () => ({ ok: true, data: [] }) } as any);
    cachedTwins(provider).set("model-1", [twin()]);

    provider.update([], new Map());
    assert.equal(cachedTwins(provider).has("model-1"), true);

    provider.clearTwinCache();
    assert.equal(cachedTwins(provider).has("model-1"), false);
});
