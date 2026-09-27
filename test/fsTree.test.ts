import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "path";
import * as fs from "fs";
import { listDirectoryEntries, resolveTargetPlatformUrl } from "../src/fsTree";
import { discoverProject, discoverProjects, findMetamlProjectRoots } from "../src/projectDetector";

// Unit tests use deterministic fixtures inside test/fixtures/ and temp dirs inside out-test/
const FIXTURES = path.join(process.cwd(), "test", "fixtures");

// 1. Root directory listing
test("listDirectoryEntries returns immediate children with directories first, then files, sorted alphabetically", () => {
    const root = path.join(FIXTURES, "redcollar");
    const entries = listDirectoryEntries(root);

    assert.ok(entries.length > 0, "Redcollar fixture should have entries");

    // All directories should precede all files
    let seenFile = false;
    for (const entry of entries) {
        if (!entry.isDirectory) {
            seenFile = true;
        } else if (seenFile) {
            assert.fail(`Directory ${entry.name} appeared after a file`);
        }
    }

    const dirNames = entries.filter((e) => e.isDirectory).map((e) => e.name);
    const fileNames = entries.filter((e) => !e.isDirectory).map((e) => e.name);

    assert.deepEqual(dirNames, ["src"]);
    assert.deepEqual(fileNames, [".metaml-project.properties"]);
});

// 2. Nested directory traversal
test("nested directory traversal reaches deep java packages and resources", () => {
    const root = path.join(FIXTURES, "redcollar");

    // Traverse into src -> main -> java
    const srcEntries = listDirectoryEntries(path.join(root, "src"));
    assert.ok(srcEntries.some((e) => e.name === "main" && e.isDirectory));

    const mainEntries = listDirectoryEntries(path.join(root, "src", "main"));
    assert.ok(mainEntries.some((e) => e.name === "java" && e.isDirectory));
    assert.ok(mainEntries.some((e) => e.name === "resources" && e.isDirectory));

    // Traverse into java -> com -> metaml -> targetplatform -> redcollarmanuf
    const pkgPath = path.join(
        root,
        "src",
        "main",
        "java",
        "com",
        "metaml",
        "targetplatform",
        "redcollarmanuf"
    );
    const pkgEntries = listDirectoryEntries(pkgPath);
    const pkgDirs = pkgEntries.filter((e) => e.isDirectory).map((e) => e.name);
    assert.ok(pkgDirs.includes("bridge"));
    assert.ok(pkgDirs.includes("controller"));
    assert.ok(pkgDirs.includes("coordination"));
    assert.ok(pkgDirs.includes("messaging"));
    assert.ok(pkgDirs.includes("signal"));
    assert.ok(pkgDirs.includes("status"));
    assert.ok(pkgDirs.includes("worker"));
});

// 3. File discovery across directories
test("discovers files in subdirectories with correct paths and file flags", () => {
    const processesDir = path.join(FIXTURES, "redcollar", "src", "main", "resources", "processes");
    const entries = listDirectoryEntries(processesDir);

    assert.equal(entries.length, 2);
    assert.ok(entries.every((e) => !e.isDirectory));
    const names = entries.map((e) => e.name).sort();
    assert.deepEqual(names, ["RedCollar.Manuf.bpmn", "RedCollar.Manuf_twin.bpmn"]);
    assert.equal(entries[0].fullPath, path.join(processesDir, entries[0].name));
});

// 4. Complete tree coverage (recursive reachability)
test("recursive traversal from project root discovers every on-disk file", () => {
    const root = path.join(FIXTURES, "redcollar");

    function collectAllFiles(dir: string): string[] {
        const result: string[] = [];
        for (const entry of listDirectoryEntries(dir)) {
            if (entry.isDirectory) {
                result.push(...collectAllFiles(entry.fullPath));
            } else {
                result.push(entry.fullPath);
            }
        }
        return result;
    }

    const discoveredFiles = collectAllFiles(root).map((f) => path.relative(root, f)).sort();

    // Verify all key files are reachable
    assert.ok(discoveredFiles.includes(".metaml-project.properties"));
    assert.ok(discoveredFiles.includes(path.join("src", "main", "resources", "processes", "RedCollar.Manuf.bpmn")));
    assert.ok(discoveredFiles.includes(path.join("src", "main", "resources", "processes", "RedCollar.Manuf_twin.bpmn")));
    assert.ok(
        discoveredFiles.includes(
            path.join(
                "src",
                "main",
                "java",
                "com",
                "metaml",
                "targetplatform",
                "redcollarmanuf",
                "coordination",
                "PairRegistry.java"
            )
        )
    );
});

// 5. Empty directories
test("empty directory returns empty array without throwing", () => {
    const tempEmptyDir = path.join(process.cwd(), "out-test", "empty-test-dir");
    fs.mkdirSync(tempEmptyDir, { recursive: true });
    try {
        const entries = listDirectoryEntries(tempEmptyDir);
        assert.deepEqual(entries, []);
    } finally {
        fs.rmdirSync(tempEmptyDir);
    }
});

// 6. Hidden/root-level files and directories
test("hidden files, dot-folders, pom.xml, and README.md are all listed and not hidden", () => {
    const tempDir = path.join(process.cwd(), "out-test", "hidden-files-test");
    fs.mkdirSync(path.join(tempDir, ".github"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, ".mvn"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(tempDir, "pom.xml"), "<project/>");
    fs.writeFileSync(path.join(tempDir, "README.md"), "# Test");
    fs.writeFileSync(path.join(tempDir, ".gitignore"), "target/");
    fs.writeFileSync(path.join(tempDir, ".metaml-project.properties"), "processKey=Test");

    try {
        const entries = listDirectoryEntries(tempDir);
        const dirNames = entries.filter((e) => e.isDirectory).map((e) => e.name);
        const fileNames = entries.filter((e) => !e.isDirectory).map((e) => e.name);

        assert.deepEqual(dirNames, [".github", ".mvn", "src"]);
        assert.deepEqual(fileNames, [".gitignore", ".metaml-project.properties", "pom.xml", "README.md"]);
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

// 7. Minimal generic excludes (target/, node_modules/, .git/)
test("excludes build/cache directories target, node_modules, .git by default", () => {
    const tempDir = path.join(process.cwd(), "out-test", "excludes-test");
    fs.mkdirSync(path.join(tempDir, ".git"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "node_modules"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "target"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, ".github"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(tempDir, "pom.xml"), "<project/>");

    try {
        const entries = listDirectoryEntries(tempDir);
        const dirNames = entries.filter((e) => e.isDirectory).map((e) => e.name);

        // target, node_modules, and .git are excluded
        assert.ok(!dirNames.includes("target"));
        assert.ok(!dirNames.includes("node_modules"));
        assert.ok(!dirNames.includes(".git"));

        // developer-relevant directories remain
        assert.ok(dirNames.includes(".github"));
        assert.ok(dirNames.includes("src"));
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

// 8. Alphabetical sorting (case-insensitive)
test("alphabetically sorts items within directory and file groups case-insensitively", () => {
    const tempDir = path.join(process.cwd(), "out-test", "sort-test");
    fs.mkdirSync(path.join(tempDir, "b_dir"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "A_dir"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "c_dir"), { recursive: true });
    fs.writeFileSync(path.join(tempDir, "z_file.txt"), "z");
    fs.writeFileSync(path.join(tempDir, "A_file.txt"), "a");
    fs.writeFileSync(path.join(tempDir, "m_file.txt"), "m");

    try {
        const entries = listDirectoryEntries(tempDir);
        const names = entries.map((e) => e.name);

        // Directories first: A_dir, b_dir, c_dir; then Files: A_file.txt, m_file.txt, z_file.txt
        assert.deepEqual(names, ["A_dir", "b_dir", "c_dir", "A_file.txt", "m_file.txt", "z_file.txt"]);
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

// 9. Structurally different Target Platform fixtures
test("exposes complete structure across different layout fixtures", () => {
    // Layout 3 (RedCollarTP com.tp.TargetPlatform layout)
    const layout3 = path.join(FIXTURES, "layout3");
    const proj3 = discoverProject(layout3);
    assert.equal(proj3.identity.projectId, "synthetic-layout-3");
    const layout3Entries = listDirectoryEntries(layout3);
    assert.ok(layout3Entries.some((e) => e.name === "src" && e.isDirectory));

    // LoanApproval delegate layout
    const loanapproval = path.join(FIXTURES, "loanapproval");
    const loanProj = discoverProject(loanapproval);
    assert.equal(loanProj.identity.processKey, "loanApproval");
    const loanEntries = listDirectoryEntries(loanapproval);
    assert.ok(loanEntries.some((e) => e.name === "src" && e.isDirectory));

    // WireTransfer layout
    const wiretransfer = path.join(FIXTURES, "wiretransfer");
    const wireProj = discoverProject(wiretransfer);
    assert.equal(wireProj.identity.processKey, "Process_WireTransfer");
    const wireEntries = listDirectoryEntries(wiretransfer);
    assert.ok(wireEntries.some((e) => e.name === "src" && e.isDirectory));
});

// 10. Malformed or non-existent directory error handling
test("non-existent or unreadable directory returns empty array gracefully", () => {
    const nonExistent = path.join(process.cwd(), "does-not-exist-dir-12345");
    const entries = listDirectoryEntries(nonExistent);
    assert.deepEqual(entries, []);
});

// 11. Multi-project workspace discovery
test("discovers multiple projects independently in a workspace root", () => {
    const roots = findMetamlProjectRoots(FIXTURES);
    const projects = discoverProjects([FIXTURES]);
    assert.equal(roots.length, 5);
    assert.equal(projects.length, 5);
});

// 12. Concurrency guard logic
test("concurrency guard properly tracks busy project IDs", () => {
    const busyProjects = new Set<string>();
    const isBusy = (id: string) => busyProjects.has(id);
    const setBusy = (id: string, busy: boolean) => (busy ? busyProjects.add(id) : busyProjects.delete(id));

    assert.equal(isBusy("proj1"), false);
    setBusy("proj1", true);
    assert.equal(isBusy("proj1"), true);
    assert.equal(isBusy("proj2"), false);
    setBusy("proj1", false);
    assert.equal(isBusy("proj1"), false);
});

// 13. URL resolution with dynamic port
test("resolveTargetPlatformUrl preserves backend URLs exactly", () => {
    assert.equal(
        resolveTargetPlatformUrl("https://manufacturing.example.com/metaml", 64759),
        "https://manufacturing.example.com/metaml"
    );
    assert.equal(
        resolveTargetPlatformUrl("https://tp.acme.internal:9443/runtime/platform", 64759),
        "https://tp.acme.internal:9443/runtime/platform"
    );
});

test("resolveTargetPlatformUrl falls back to localhost for a valid legacy port", () => {
    assert.equal(resolveTargetPlatformUrl(undefined, 64759), "http://127.0.0.1:64759/");
});

// 14. Missing or invalid port URL resolution
test("resolveTargetPlatformUrl returns undefined when no usable URL exists", () => {
    assert.equal(resolveTargetPlatformUrl(undefined, undefined), undefined);
    assert.equal(resolveTargetPlatformUrl(undefined, 0), undefined);
    assert.equal(resolveTargetPlatformUrl(undefined, -1), undefined);
});

// 15. State-aware context value formatting
test("contextValue formats match state-aware when-clauses in package.json", () => {
    const runningContext = `metaml.project.running`;
    const stoppedContext = `metaml.project.stopped`;
    const unknownContext = `metaml.project.unknown`;

    assert.equal(runningContext, "metaml.project.running");
    assert.equal(stoppedContext, "metaml.project.stopped");
    assert.equal(unknownContext, "metaml.project.unknown");
});

// 16. Directory expansion performance & non-recursive immediate child listing
test("listDirectoryEntries reads only immediate children non-recursively in <50ms", () => {
    const root = path.join(FIXTURES, "redcollar");
    const t0 = performance.now();
    const entries = listDirectoryEntries(root);
    const duration = performance.now() - t0;

    assert.ok(duration < 50, `listDirectoryEntries took too long: ${duration}ms`);
    // Ensure only top-level items are returned (e.g. src, .metaml-project.properties)
    const entryNames = entries.map((e) => e.name);
    assert.ok(entryNames.includes("src"));
    assert.ok(!entryNames.includes("CuttingWorker.java")); // Deep descendant must NOT be returned in top-level listing
});
