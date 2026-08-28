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
const path = __importStar(require("path"));
const projectDetector_1 = require("../src/projectDetector");
// tsc only compiles .ts files, so the fixture data (.properties/.bpmn/.java) never lands under
// out-test/ - read it straight from the source tree instead, relative to the process cwd (npm
// always runs scripts with cwd = package root).
const FIXTURES = path.join(process.cwd(), "test", "fixtures");
// Acceptance test 1: detects the real RedCollar.Manuf-shaped fixture; projectId falls back to
// the directory name because that real on-disk file has no projectId key.
(0, node_test_1.test)("discovers the RedCollar.Manuf-layout fixture with projectId falling back to directory name", () => {
    const root = path.join(FIXTURES, "redcollar");
    const project = (0, projectDetector_1.discoverProject)(root);
    assert.equal(project.identity.processKey, "RedCollar.Manuf");
    assert.equal(project.identity.projectId, "redcollar"); // directory name fallback
    assert.equal(project.identity.parseError, undefined);
    assert.equal(project.processes.proxyBpmn?.processId, "RedCollar.Manuf");
    assert.equal(project.processes.twinBpmn?.processId, "RedCollar.Manuf_twin");
});
// Acceptance test 2: an ordinary non-MetaML folder yields zero discovered project roots.
(0, node_test_1.test)("finds zero project roots in an ordinary non-MetaML folder", () => {
    const roots = (0, projectDetector_1.findMetamlProjectRoots)(path.join(FIXTURES, "notmetaml"));
    assert.deepEqual(roots, []);
});
// Acceptance test 3: classifies a layout-1-style tree correctly, proving no hardcoded
// "manufacturing" - shared-but-non-special files (signal/, bridge/) land in the generic bucket.
(0, node_test_1.test)("classifies the RedCollar.Manuf layout into twin/main/messaging/status buckets", () => {
    const project = (0, projectDetector_1.discoverProject)(path.join(FIXTURES, "redcollar"));
    const basenames = (files) => files.map((f) => path.basename(f)).sort();
    assert.deepEqual(basenames(project.components.twinFiles), ["CuttingTwinWorker.java", "GeneratedTwinController.java"]);
    assert.deepEqual(basenames(project.components.messagingFiles), [
        "PairRegistry.java",
        "TaskQueueListener.java",
        "TwinMessageListener.java",
    ]);
    assert.deepEqual(basenames(project.components.statusFiles), ["GeneratedProcessStatusController.java"]);
    assert.deepEqual(basenames(project.components.mainFiles), [
        "CuttingWorker.java",
        "GeneratedManufacturingController.java",
        "NotificationBridge.java",
        "SignalBroadcaster.java",
    ]);
});
// Acceptance test 3b: the mutually-exclusive delegate-based variant classifies the same way.
(0, node_test_1.test)("classifies the loanApproval (delegate-variant) layout correctly", () => {
    const project = (0, projectDetector_1.discoverProject)(path.join(FIXTURES, "loanapproval"));
    const basenames = (files) => files.map((f) => path.basename(f)).sort();
    assert.equal(project.identity.projectId, "73382598-5bbc-4030-86a8-c79e07c3cca6");
    assert.deepEqual(basenames(project.components.twinFiles), ["TwinAutomationDelegate.java"]);
    assert.deepEqual(basenames(project.components.mainFiles), ["CalculateInterestService.java"]);
    assert.deepEqual(basenames(project.components.messagingFiles), ["PairRegistry.java"]);
    assert.deepEqual(basenames(project.components.statusFiles), ["GeneratedProcessStatusController.java"]);
});
// Acceptance test 4: layout-3-style tree (no coordination/PairRegistry, "proxy" not
// "manufacturing" as the non-twin folder name) - messaging bucket must be empty.
(0, node_test_1.test)("classifies the layout-3 (RedCollarTP) tree without a PairRegistry, messaging bucket empty", () => {
    const project = (0, projectDetector_1.discoverProject)(path.join(FIXTURES, "layout3"));
    const basenames = (files) => files.map((f) => path.basename(f)).sort();
    assert.deepEqual(project.components.messagingFiles, []);
    assert.deepEqual(basenames(project.components.twinFiles), ["CheckoutTwin.java", "CheckoutTwinWorker.java"]);
    assert.deepEqual(basenames(project.components.mainFiles), ["CheckoutProxy.java", "CheckoutWorker.java"]);
    assert.deepEqual(basenames(project.components.statusFiles), ["GeneratedProcessStatusController.java"]);
    // proves the classifier never keys on the literal word "proxy" - CheckoutProxy.java still
    // lands in the generic main bucket alongside CheckoutWorker.java, not a "proxy" bucket.
});
// Acceptance test 5: proxy/twin BPMN pairing via the "other file" rule, not suffix matching -
// Process_WireTransfer.bpmn + RedCollar.Twin.bpmn have no suffix relationship at all.
(0, node_test_1.test)("resolves proxy/twin BPMN pairing without relying on filename suffix", () => {
    const project = (0, projectDetector_1.discoverProject)(path.join(FIXTURES, "wiretransfer"));
    assert.equal(project.processes.proxyBpmn?.processId, "Process_WireTransfer");
    assert.equal(project.processes.twinBpmn?.processId, "RedCollar.Twin");
    assert.deepEqual(project.processes.ambiguousBpmns, []);
});
// Acceptance test 6: a malformed properties file degrades gracefully rather than throwing, and
// does not prevent a sibling well-formed project from being fully discovered.
(0, node_test_1.test)("a malformed properties file degrades to a flagged entry without crashing whole-workspace discovery", () => {
    const projects = (0, projectDetector_1.discoverProjects)([FIXTURES]);
    const malformed = projects.find((p) => p.identity.rootPath === path.join(FIXTURES, "malformed"));
    const redcollar = projects.find((p) => p.identity.rootPath === path.join(FIXTURES, "redcollar"));
    assert.ok(malformed, "malformed project should still appear as a degraded entry");
    assert.notEqual(malformed.identity.parseError, undefined);
    assert.equal(malformed.identity.processKey, undefined);
    assert.equal(malformed.identity.projectId, "malformed"); // directory-name fallback
    assert.ok(redcollar, "a sibling well-formed project must still discover fully");
    assert.equal(redcollar.identity.parseError, undefined);
});
// Acceptance test 7: a workspace root containing multiple generated projects yields one entry
// per project - proven here via the fixtures directory itself, which contains 6 project roots.
(0, node_test_1.test)("discovers every project independently when the workspace root contains multiple", () => {
    const roots = (0, projectDetector_1.findMetamlProjectRoots)(FIXTURES);
    const names = roots.map((r) => path.basename(r)).sort();
    assert.deepEqual(names, ["layout3", "loanapproval", "malformed", "redcollar", "wiretransfer"]);
});
//# sourceMappingURL=projectDetector.test.js.map