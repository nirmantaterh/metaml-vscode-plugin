import { test } from "node:test";
import * as assert from "node:assert/strict";
import { twinProcessListsEqual } from "../src/twinDiff";
import { TwinProcessRecord } from "../src/model";

// Regression coverage for the invariant behind the explorerTreeProvider.ts poll-refresh fix:
// a background twin re-fetch that returns identical data must be recognized as "unchanged" so
// the "Twin Processes" tree section is never destructively rebuilt (and any Twin Activity row a
// user is mid-interaction with, e.g. right-clicking Task_KYC, never disappears) when nothing
// about the underlying twins actually changed between two poll ticks.

function twin(overrides: Partial<TwinProcessRecord> = {}): TwinProcessRecord {
    return {
        id: "twin-1",
        modelId: "model-1",
        projectId: "project-1",
        status: "RUNNING",
        launchedAt: "2026-08-30T12:00:00Z",
        activityLinks: [{ originalActivityId: "Task_KYC", twinActivityId: "Task_KYC" }],
        ...overrides,
    };
}

test("twinProcessListsEqual treats two fetches of identical data (new array/object identity) as equal", () => {
    const a = [twin()];
    const b = [twin()]; // same field values, distinct object/array identity - simulates a re-fetch
    assert.equal(twinProcessListsEqual(a, b), true);
});

test("twinProcessListsEqual is true for two undefined lists and false when only one is undefined", () => {
    assert.equal(twinProcessListsEqual(undefined, undefined), true);
    assert.equal(twinProcessListsEqual([twin()], undefined), false);
    assert.equal(twinProcessListsEqual(undefined, [twin()]), false);
});

test("twinProcessListsEqual detects a genuine status change", () => {
    const before = [twin({ status: "RUNNING" })];
    const after = [twin({ status: "ENDED" })];
    assert.equal(twinProcessListsEqual(before, after), false);
});

test("twinProcessListsEqual detects a newly-appeared twin", () => {
    const before = [twin({ id: "twin-1" })];
    const after = [twin({ id: "twin-1" }), twin({ id: "twin-2" })];
    assert.equal(twinProcessListsEqual(before, after), false);
});

test("twinProcessListsEqual detects a newly-connected activity link on an otherwise unchanged twin", () => {
    const before = [twin({ activityLinks: [{ originalActivityId: "Task_KYC", twinActivityId: "Task_KYC" }] })];
    const after = [
        twin({
            activityLinks: [
                { originalActivityId: "Task_KYC", twinActivityId: "Task_KYC" },
                { originalActivityId: "Task_Review", twinActivityId: "Task_Review" },
            ],
        }),
    ];
    assert.equal(twinProcessListsEqual(before, after), false);
});

test("twinProcessListsEqual treats missing activityLinks and an empty array as equivalent", () => {
    const a = [twin({ activityLinks: undefined })];
    const b = [twin({ activityLinks: [] })];
    assert.equal(twinProcessListsEqual(a, b), true);
});
