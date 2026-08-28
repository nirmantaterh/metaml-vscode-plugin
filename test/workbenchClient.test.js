"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = require("node:test");
const assert = __importStar(require("node:assert/strict"));
const workbenchClient_1 = require("../src/workbenchClient");
function mockFetchOnce(status, body) {
    global.fetch = async () => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    });
}
function mockFetchReject(message) {
    global.fetch = async () => {
        throw new Error(message);
    };
}
(0, node_test_1.test)("launchProject: 200 returns the LaunchedProject", async () => {
    mockFetchOnce(200, {
        message: "Success!",
        data: { projectId: "p1", processKey: "RedCollar.Manuf", port: 8090, launchedAt: "now", modelId: null, displayName: null },
    });
    const client = new workbenchClient_1.WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.launchProject("p1");
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.equal(result.data.port, 8090);
    }
});
(0, node_test_1.test)("launchProject: 404 surfaces status and message, not ok", async () => {
    mockFetchOnce(404, { message: "Generated project not found: p1", data: null });
    const client = new workbenchClient_1.WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.launchProject("p1");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 404);
        assert.match(result.message, /not found/);
    }
});
(0, node_test_1.test)("stopProject: 200 with data true is ok", async () => {
    mockFetchOnce(200, { message: "Success!", data: true });
    const client = new workbenchClient_1.WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.stopProject("p1");
    assert.equal(result.ok, true);
});
(0, node_test_1.test)("stopProject: 404 (not running) surfaces status 404, distinguishable from a real error", async () => {
    mockFetchOnce(404, { message: "No running generated project with id p1", data: false });
    const client = new workbenchClient_1.WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.stopProject("p1");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 404);
    }
});
(0, node_test_1.test)("stopProject: 500 surfaces status 500", async () => {
    mockFetchOnce(500, { message: "boom", data: null });
    const client = new workbenchClient_1.WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.stopProject("p1");
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, 500);
    }
});
(0, node_test_1.test)("getRunningProjects: network failure returns ok:false with undefined status", async () => {
    mockFetchReject("ECONNREFUSED");
    const client = new workbenchClient_1.WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getRunningProjects();
    assert.equal(result.ok, false);
    if (!result.ok) {
        assert.equal(result.status, undefined);
        assert.match(result.message, /Could not reach the Workbench/);
    }
});
(0, node_test_1.test)("getRunningProjects: 200 with empty array is ok, not an error", async () => {
    mockFetchOnce(200, { message: "Success!", data: [] });
    const client = new workbenchClient_1.WorkbenchClient("http://127.0.0.1:8082");
    const result = await client.getRunningProjects();
    assert.equal(result.ok, true);
    if (result.ok) {
        assert.deepEqual(result.data, []);
    }
});
//# sourceMappingURL=workbenchClient.test.js.map