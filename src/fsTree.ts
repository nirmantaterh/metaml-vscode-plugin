// Pure filesystem tree utilities for MetaML Target Platform projects.
// Contains zero vscode imports so it can be unit-tested directly in Node.js.

import * as fs from "fs";
import * as path from "path";

export interface FsEntry {
    name: string;
    fullPath: string;
    isDirectory: boolean;
}

// Minimal generic exclusion set for build/cache/VCS internals to prevent flooding the tree.
// Developer-relevant files and folders (.github, .mvn, src, pom.xml, README.md, etc.) are always included.
export const DEFAULT_EXCLUDES = new Set([".git", "node_modules", "target", ".vscode-test"]);

/** Reads directory entries sorted alphabetically (directories first), returning empty array on error. */
export function listDirectoryEntries(dirPath: string, excludes: Set<string> = DEFAULT_EXCLUDES): FsEntry[] {
    let dirents: fs.Dirent[];
    try {
        dirents = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
        return [];
    }

    const entries: FsEntry[] = [];
    for (const d of dirents) {
        if (excludes.has(d.name)) {
            continue;
        }
        entries.push({
            name: d.name,
            fullPath: path.join(dirPath, d.name),
            isDirectory: d.isDirectory(),
        });
    }

    entries.sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) {
            return a.isDirectory ? -1 : 1;
        }
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
    });

    return entries;
}

/** Resolves the browser-accessible URL for a running Target Platform. */
export function resolveTargetPlatformUrl(targetPlatformUrl: string | undefined, port: number | undefined): string | undefined {
    if (targetPlatformUrl) {
        return targetPlatformUrl;
    }
    if (port === undefined || !Number.isInteger(port) || port <= 0 || port > 65535) {
        return undefined;
    }
    return `http://127.0.0.1:${port}/`;
}
