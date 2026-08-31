// Pure comparison helper, deliberately free of any `vscode` import (see model.ts) so it can be
// unit tested directly without an Extension Host. Used by explorerTreeProvider.ts's update() to
// decide whether a poll-driven discovery/status snapshot actually differs from the last one
// rendered, so the tree only fires a refresh when there is real new data - never unconditionally
// on every poll tick (default every 15s, see extension.ts) regardless of content.

import { DiscoveredProject, RunStatus } from "./model";

export interface ProjectSnapshot {
    projects: DiscoveredProject[];
    statusByProjectId: Map<string, RunStatus>;
    portByProjectId: Map<string, number>;
}

function identitySignature(p: DiscoveredProject): string {
    const id = p.identity;
    return [
        id.projectId,
        id.rootPath,
        id.processKey ?? "",
        id.displayName ?? "",
        id.modelId ?? "",
        id.parseError ?? "",
    ].join("");
}

/**
 * True when two poll snapshots would render an equivalent tree: same set of projects (by
 * identity, order-independent), same status per project, same port per project. Deliberately
 * does not compare `processes`/`components` (the on-disk file buckets) - those only change via
 * an actual file create/change/delete, which is already handled separately by extension.ts's
 * filesystem watchers triggering their own refresh(), not by this periodic status poll.
 */
export function projectSnapshotsEqual(a: ProjectSnapshot, b: ProjectSnapshot): boolean {
    if (a.projects.length !== b.projects.length) {
        return false;
    }
    const aSigs = a.projects.map(identitySignature).sort();
    const bSigs = b.projects.map(identitySignature).sort();
    for (let i = 0; i < aSigs.length; i++) {
        if (aSigs[i] !== bSigs[i]) {
            return false;
        }
    }

    const aIds = new Set(a.projects.map((p) => p.identity.projectId));
    const bIds = new Set(b.projects.map((p) => p.identity.projectId));
    if (aIds.size !== bIds.size) {
        return false;
    }
    for (const id of aIds) {
        if (!bIds.has(id)) {
            return false;
        }
        if (a.statusByProjectId.get(id) !== b.statusByProjectId.get(id)) {
            return false;
        }
        if (a.portByProjectId.get(id) !== b.portByProjectId.get(id)) {
            return false;
        }
    }
    return true;
}
