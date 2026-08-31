// Pure comparison helper, deliberately free of any `vscode` import (see model.ts) so it can be
// unit tested directly without an Extension Host. Used by explorerTreeProvider.ts to decide
// whether a background-refetched Twin Processes list actually differs from what is already
// cached/rendered, so the "Twin Processes" tree section only re-renders when there is real new
// data - never destructively on every poll tick regardless of content.

import { TwinProcessRecord } from "./model";

function activityLinksEqual(
    a: TwinProcessRecord["activityLinks"],
    b: TwinProcessRecord["activityLinks"]
): boolean {
    const aLinks = a ?? [];
    const bLinks = b ?? [];
    if (aLinks.length !== bLinks.length) {
        return false;
    }
    return aLinks.every((link, i) => {
        const other = bLinks[i];
        return (
            other !== undefined &&
            link.originalActivityId === other.originalActivityId &&
            link.twinActivityId === other.twinActivityId
        );
    });
}

/**
 * Stable, deterministic ordering for a Twin Process list, keyed by twin id. The backend has no
 * documented ordering guarantee for its Twin Processes response, so relying on "whatever order
 * the response happened to arrive in" is what let a purely cosmetic reordering (same twins, same
 * data, different order) look like a real change - reordering the rendered tree underneath
 * whatever the user was doing, on every poll-driven background refresh, even when nothing about
 * the twins themselves had changed.
 */
export function sortTwinProcesses(twins: TwinProcessRecord[]): TwinProcessRecord[] {
    return [...twins].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * True when two Twin Process snapshots are equivalent for display purposes (same twins, same
 * status, same connected activities) - independent of the order either list arrived in. Field-by-
 * field comparison, not reference or JSON equality, so a re-fetch that returns identical data
 * under a new array/object identity (or a merely reordered one) is still correctly treated as
 * "unchanged". Callers that render/cache the list should use sortTwinProcesses() so the ordering
 * this treats as equivalent is also what's actually displayed - see explorerTreeProvider.ts.
 */
export function twinProcessListsEqual(
    a: TwinProcessRecord[] | undefined,
    b: TwinProcessRecord[] | undefined
): boolean {
    if (a === undefined || b === undefined) {
        return a === b;
    }
    if (a.length !== b.length) {
        return false;
    }
    const sortedA = sortTwinProcesses(a);
    const sortedB = sortTwinProcesses(b);
    return sortedA.every((twin, i) => {
        const other = sortedB[i];
        return (
            other !== undefined &&
            twin.id === other.id &&
            twin.modelId === other.modelId &&
            twin.projectId === other.projectId &&
            twin.status === other.status &&
            twin.launchedAt === other.launchedAt &&
            activityLinksEqual(twin.activityLinks, other.activityLinks)
        );
    });
}
