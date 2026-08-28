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

/**
 * Reads immediate children of a directory on disk.
 * Returns directories first (alphabetical), then files (alphabetical).
 * Empty or unreadable directories return an empty array without throwing.
 */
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
export function resolveTargetPlatformUrl(port: number | undefined, host: string = "127.0.0.1"): string | undefined {
    if (!port || port <= 0) {
        return undefined;
    }
    return `http://${host}:${port}/`;
}
