// Extension-free comparison helper used by tree provider to avoid spurious re-renders.

import { DiscoveredProject, RunStatus } from "./model";

export interface ProjectSnapshot {
    projects: DiscoveredProject[];
    statusByProjectId: Map<string, RunStatus>;
    portByProjectId: Map<string, number>;
    targetPlatformUrlByProjectId: Map<string, string>;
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
 * Returns true if two project snapshots contain equivalent identities, statuses, and ports.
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
        if (a.targetPlatformUrlByProjectId.get(id) !== b.targetPlatformUrlByProjectId.get(id)) {
            return false;
        }
    }
    return true;
}
