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
