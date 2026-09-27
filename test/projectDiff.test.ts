import { test } from "node:test";
import * as assert from "node:assert/strict";
import { projectSnapshotsEqual, ProjectSnapshot } from "../src/projectDiff";
import { DiscoveredProject } from "../src/model";

// Verifies project discovery snapshots with identical items in different order are treated as equal.

function project(overrides: Partial<DiscoveredProject["identity"]> = {}): DiscoveredProject {
    return {
        identity: {
            rootPath: "C:\\projects\\p1",
            sourceFile: "C:\\projects\\p1\\.metaml-project.properties",
            processKey: "Process_1",
            projectId: "project-1",
            displayName: undefined,
            modelId: null,
            parseError: undefined,
            ...overrides,
        },
        processes: { proxyBpmn: undefined, twinBpmn: undefined, ambiguousBpmns: [] },
        components: { twinFiles: [], mainFiles: [], messagingFiles: [], statusFiles: [] },
    };
}

function snapshot(
    projects: DiscoveredProject[],
    status: Array<[string, "running" | "stopped" | "unknown"]> = [],
    ports: Array<[string, number]> = [],
    targetPlatformUrls: Array<[string, string]> = []
): ProjectSnapshot {
    return {
        projects,
        statusByProjectId: new Map(status),
        portByProjectId: new Map(ports),
        targetPlatformUrlByProjectId: new Map(targetPlatformUrls),
    };
}

test("projectSnapshotsEqual treats two identical snapshots (new array/map identity) as equal", () => {
    const a = snapshot([project()], [["project-1", "running"]], [["project-1", 8080]]);
    const b = snapshot([project()], [["project-1", "running"]], [["project-1", 8080]]);
    assert.equal(projectSnapshotsEqual(a, b), true);
});

test("projectSnapshotsEqual is order-independent across the project list", () => {
    const p1 = project({ projectId: "project-1" });
    const p2 = project({ projectId: "project-2", rootPath: "C:\\projects\\p2" });
    const a = snapshot([p1, p2], [["project-1", "running"], ["project-2", "stopped"]]);
    const b = snapshot([p2, p1], [["project-1", "running"], ["project-2", "stopped"]]);
    assert.equal(projectSnapshotsEqual(a, b), true);
});

test("projectSnapshotsEqual detects a status change", () => {
    const a = snapshot([project()], [["project-1", "running"]]);
    const b = snapshot([project()], [["project-1", "stopped"]]);
    assert.equal(projectSnapshotsEqual(a, b), false);
});

test("projectSnapshotsEqual detects a port change", () => {
    const a = snapshot([project()], [["project-1", "running"]], [["project-1", 8080]]);
    const b = snapshot([project()], [["project-1", "running"]], [["project-1", 8081]]);
    assert.equal(projectSnapshotsEqual(a, b), false);
});

test("projectSnapshotsEqual detects a Target Platform URL refresh", () => {
    const a = snapshot([project()], [["project-1", "running"]], [["project-1", 8080]], [["project-1", "https://tp.acme.internal/runtime"]]);
    const b = snapshot([project()], [["project-1", "running"]], [["project-1", 8080]], [["project-1", "https://tp.acme.internal/new-runtime"]]);
    assert.equal(projectSnapshotsEqual(a, b), false);
});

test("projectSnapshotsEqual detects a newly-discovered project", () => {
    const p1 = project({ projectId: "project-1" });
    const p2 = project({ projectId: "project-2", rootPath: "C:\\projects\\p2" });
    const a = snapshot([p1]);
    const b = snapshot([p1, p2]);
    assert.equal(projectSnapshotsEqual(a, b), false);
});

test("projectSnapshotsEqual detects a modelId change (e.g. backend session restart)", () => {
    const a = snapshot([project({ modelId: "model-a" })]);
    const b = snapshot([project({ modelId: "model-b" })]);
    assert.equal(projectSnapshotsEqual(a, b), false);
});
