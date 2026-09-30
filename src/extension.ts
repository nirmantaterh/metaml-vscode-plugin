// Extension activation entry point wiring explorer tree, status bar, and polling services.

import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { DiscoveredProject, RunStatus } from "./model";
import { discoverProjects } from "./projectDetector";
import { WorkbenchClient } from "./workbenchClient";
import { MetamlExplorerTreeProvider } from "./explorerTreeProvider";
import { MetamlStatusBar } from "./statusBar";
import { registerCommands, CommandHost } from "./commands";

export function activate(context: vscode.ExtensionContext): void {
    const config = vscode.workspace.getConfiguration("metaml");
    const client = new WorkbenchClient(config.get<string>("workbenchBaseUrl", "http://localhost:8082"));

    const treeProvider = new MetamlExplorerTreeProvider(client);
    const statusBar = new MetamlStatusBar();
    context.subscriptions.push(statusBar);

    let projects: DiscoveredProject[] = [];
    const statusByProjectId = new Map<string, RunStatus>();
    const portByProjectId = new Map<string, number>();
    const targetPlatformUrlByProjectId = new Map<string, string>();
    const busyProjectIds = new Set<string>();
    const extraRoots = new Set<string>();

    async function refresh(additionalRoot?: string): Promise<void> {
        if (additionalRoot) {
            extraRoots.add(additionalRoot);
            extraRoots.add(path.dirname(additionalRoot));
        }

        const workspaceRoots = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
        const searchRoots = new Set<string>(workspaceRoots);

        for (const extra of extraRoots) {
            if (fs.existsSync(extra)) {
                searchRoots.add(extra);
            }
        }

        // Auto-discover generated-target-platforms relative to workspace folders
        for (const wf of workspaceRoots) {
            let curr = wf;
            for (let i = 0; i < 5; i++) {
                if (path.basename(curr) === "generated-target-platforms") {
                    searchRoots.add(curr);
                }
                const candidate = path.join(curr, "generated-target-platforms");
                if (fs.existsSync(candidate)) {
                    searchRoots.add(candidate);
                }
                const parent = path.dirname(curr);
                if (!parent || parent === curr) break;
                curr = parent;
            }
        }


        projects = discoverProjects(Array.from(searchRoots));

        // Query running projects in a single batch request.
        const runningResult = await client.getRunningProjects();
        if (runningResult.ok) {
            const runningMap = new Map(runningResult.data.map((p) => [p.projectId, p]));
            for (const project of projects) {
                const running = runningMap.get(project.identity.projectId);
                if (running !== undefined) {
                    statusByProjectId.set(project.identity.projectId, "running");
                    portByProjectId.set(project.identity.projectId, running.port);
                    if (running.targetPlatformUrl) {
                        targetPlatformUrlByProjectId.set(project.identity.projectId, running.targetPlatformUrl);
                    } else {
                        targetPlatformUrlByProjectId.delete(project.identity.projectId);
                    }
                    // Propagate modelId from the backend's runtime state. The backend's
                    // modelIdByProjectId is populated at launch time and cleared on restart;
                    // null here means "launched before the current backend session".
                    project.identity.modelId = running.modelId;
                } else {
                    statusByProjectId.set(project.identity.projectId, "stopped");
                    portByProjectId.delete(project.identity.projectId);
                    targetPlatformUrlByProjectId.delete(project.identity.projectId);
                    project.identity.modelId = null;
                }
            }
            treeProvider.update(projects, statusByProjectId, portByProjectId, targetPlatformUrlByProjectId);
            statusBar.update(projects, statusByProjectId, false);
        } else {
            // The call itself failed (Workbench not running, network error, 500) - every project's
            // status is genuinely unknown, never conflated with "stopped".
            for (const project of projects) {
                statusByProjectId.set(project.identity.projectId, "unknown");
                portByProjectId.delete(project.identity.projectId);
                targetPlatformUrlByProjectId.delete(project.identity.projectId);
            }
            treeProvider.update(projects, statusByProjectId, portByProjectId, targetPlatformUrlByProjectId);
            statusBar.update(projects, statusByProjectId, true);
        }
    }


    const commandHost: CommandHost = {
        getProjects: () => projects,
        getStatus: (projectId) => statusByProjectId.get(projectId) ?? "unknown",
        setStatus: (projectId, status) => statusByProjectId.set(projectId, status),
        getPort: (projectId) => portByProjectId.get(projectId),
        setPort: (projectId, port) => (port !== undefined ? portByProjectId.set(projectId, port) : portByProjectId.delete(projectId)),
        getTargetPlatformUrl: (projectId) => targetPlatformUrlByProjectId.get(projectId),
        setTargetPlatformUrl: (projectId, targetPlatformUrl) => (
            targetPlatformUrl ? targetPlatformUrlByProjectId.set(projectId, targetPlatformUrl) : targetPlatformUrlByProjectId.delete(projectId)
        ),
        refresh,
        refreshTwins: (modelId) => treeProvider.refreshTwins(modelId),
        clearTwinCache: () => treeProvider.clearTwinCache(),
        client,
        isBusy: (projectId) => busyProjectIds.has(projectId),
        setBusy: (projectId, busy) => (busy ? busyProjectIds.add(projectId) : busyProjectIds.delete(projectId)),
    };

    context.subscriptions.push(vscode.window.registerTreeDataProvider("metaml.explorer", treeProvider));
    registerCommands(context, commandHost);

    // Re-discover when a project's identity file or BPMN files change on disk (regeneration,
    // deletion, a new generated project appearing) - not just on manual Refresh.
    const propertiesWatcher = vscode.workspace.createFileSystemWatcher("**/.metaml-project.properties");
    const bpmnWatcher = vscode.workspace.createFileSystemWatcher("**/*.bpmn");
    for (const watcher of [propertiesWatcher, bpmnWatcher]) {
        watcher.onDidCreate(() => refresh());
        watcher.onDidChange(() => refresh());
        watcher.onDidDelete(() => refresh());
        context.subscriptions.push(watcher);
    }

    const pollSeconds = config.get<number>("pollIntervalSeconds", 15);
    if (pollSeconds > 0) {
        const interval = setInterval(() => void refresh(), pollSeconds * 1000);
        context.subscriptions.push({ dispose: () => clearInterval(interval) });
    }

    void refresh();
}

export function deactivate(): void {
    // Nothing to tear down beyond what context.subscriptions already disposes - the extension
    // never spawns a process or holds a connection open of its own.
}
