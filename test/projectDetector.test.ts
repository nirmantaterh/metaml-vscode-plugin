import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "path";
import { discoverProject, discoverProjects, findMetamlProjectRoots } from "../src/projectDetector";

// tsc only compiles .ts files, so the fixture data (.properties/.bpmn/.java) never lands under
// out-test/ - read it straight from the source tree instead, relative to the process cwd (npm
// always runs scripts with cwd = package root).
const FIXTURES = path.join(process.cwd(), "test", "fixtures");

// Acceptance test 1: detects the real RedCollar.Manuf-shaped fixture; projectId falls back to
// the directory name because that real on-disk file has no projectId key.
test("discovers the RedCollar.Manuf-layout fixture with projectId falling back to directory name", () => {
    const root = path.join(FIXTURES, "redcollar");
    const project = discoverProject(root);
    assert.equal(project.identity.processKey, "RedCollar.Manuf");
    assert.equal(project.identity.projectId, "redcollar"); // directory name fallback
    assert.equal(project.identity.parseError, undefined);
    assert.equal(project.processes.proxyBpmn?.processId, "RedCollar.Manuf");
    assert.equal(project.processes.twinBpmn?.processId, "RedCollar.Manuf_twin");
});

// Acceptance test 2: an ordinary non-MetaML folder yields zero discovered project roots.
test("finds zero project roots in an ordinary non-MetaML folder", () => {
    const roots = findMetamlProjectRoots(path.join(FIXTURES, "notmetaml"));
    assert.deepEqual(roots, []);
});

// Acceptance test 3: classifies a layout-1-style tree correctly, proving no hardcoded
// "manufacturing" - shared-but-non-special files (signal/, bridge/) land in the generic bucket.
test("classifies the RedCollar.Manuf layout into twin/main/messaging/status buckets", () => {
    const project = discoverProject(path.join(FIXTURES, "redcollar"));
    const basenames = (files: string[]) => files.map((f) => path.basename(f)).sort();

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
test("classifies the loanApproval (delegate-variant) layout correctly", () => {
    const project = discoverProject(path.join(FIXTURES, "loanapproval"));
    const basenames = (files: string[]) => files.map((f) => path.basename(f)).sort();

    assert.equal(project.identity.projectId, "73382598-5bbc-4030-86a8-c79e07c3cca6");
    assert.deepEqual(basenames(project.components.twinFiles), ["TwinAutomationDelegate.java"]);
    assert.deepEqual(basenames(project.components.mainFiles), ["CalculateInterestService.java"]);
    assert.deepEqual(basenames(project.components.messagingFiles), ["PairRegistry.java"]);
    assert.deepEqual(basenames(project.components.statusFiles), ["GeneratedProcessStatusController.java"]);
});

// Acceptance test 4: layout-3-style tree (no coordination/PairRegistry, "proxy" not
// "manufacturing" as the non-twin folder name) - messaging bucket must be empty.
test("classifies the layout-3 (RedCollarTP) tree without a PairRegistry, messaging bucket empty", () => {
    const project = discoverProject(path.join(FIXTURES, "layout3"));
    const basenames = (files: string[]) => files.map((f) => path.basename(f)).sort();

    assert.deepEqual(project.components.messagingFiles, []);
    assert.deepEqual(basenames(project.components.twinFiles), ["CheckoutTwin.java", "CheckoutTwinWorker.java"]);
    assert.deepEqual(basenames(project.components.mainFiles), ["CheckoutProxy.java", "CheckoutWorker.java"]);
    assert.deepEqual(basenames(project.components.statusFiles), ["GeneratedProcessStatusController.java"]);
    // proves the classifier never keys on the literal word "proxy" - CheckoutProxy.java still
    // lands in the generic main bucket alongside CheckoutWorker.java, not a "proxy" bucket.
});

// Acceptance test 5: proxy/twin BPMN pairing via the "other file" rule, not suffix matching -
// Process_WireTransfer.bpmn + RedCollar.Twin.bpmn have no suffix relationship at all.
test("resolves proxy/twin BPMN pairing without relying on filename suffix", () => {
    const project = discoverProject(path.join(FIXTURES, "wiretransfer"));
    assert.equal(project.processes.proxyBpmn?.processId, "Process_WireTransfer");
    assert.equal(project.processes.twinBpmn?.processId, "RedCollar.Twin");
    assert.deepEqual(project.processes.ambiguousBpmns, []);
});

// Acceptance test 6: a malformed properties file degrades gracefully rather than throwing, and
// does not prevent a sibling well-formed project from being fully discovered.
test("a malformed properties file degrades to a flagged entry without crashing whole-workspace discovery", () => {
    const projects = discoverProjects([FIXTURES]);
    const malformed = projects.find((p) => p.identity.rootPath === path.join(FIXTURES, "malformed"));
    const redcollar = projects.find((p) => p.identity.rootPath === path.join(FIXTURES, "redcollar"));

    assert.ok(malformed, "malformed project should still appear as a degraded entry");
    assert.notEqual(malformed!.identity.parseError, undefined);
    assert.equal(malformed!.identity.processKey, undefined);
    assert.equal(malformed!.identity.projectId, "malformed"); // directory-name fallback

    assert.ok(redcollar, "a sibling well-formed project must still discover fully");
    assert.equal(redcollar!.identity.parseError, undefined);
});

// Acceptance test 7: a workspace root containing multiple generated projects yields one entry
// per project - proven here via the fixtures directory itself, which contains 6 project roots.
test("discovers every project independently when the workspace root contains multiple", () => {
    const roots = findMetamlProjectRoots(FIXTURES);
    const names = roots.map((r) => path.basename(r)).sort();
    assert.deepEqual(names, ["layout3", "loanapproval", "malformed", "redcollar", "wiretransfer"]);
});
