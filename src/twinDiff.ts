// Compares twin process snapshots to prevent unnecessary tree re-renders across poll cycles.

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
 * Sorts twin processes deterministically by twin ID to ensure stable tree rendering.
 */
export function sortTwinProcesses(twins: TwinProcessRecord[]): TwinProcessRecord[] {
    return [...twins].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Returns true if two twin process lists contain equivalent items, statuses, and links.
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
