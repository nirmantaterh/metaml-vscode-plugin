// Activation entry point. Wires discovery, the Workbench REST client, the Explorer tree, the
// status bar, and the file watchers/poll interval that keep them fresh. Registers zero commands
// and makes zero network calls until `activationEvents` (workspaceContains:**/.metaml-project.properties,
// see package.json) has already confirmed a MetaML Target Platform is actually present.

import * as vscode from "vscode";
import { DiscoveredProject, RunStatus } from "./model";
import { discoverProjects } from "./projectDetector";
import { WorkbenchClient } from "./workbenchClient";
import { MetamlExplorerTreeProvider } from "./explorerTreeProvider";
import { MetamlStatusBar } from "./statusBar";
import { registerCommands, CommandHost } from "./commands";

export function activate(context: vscode.ExtensionContext): void {
    const config = vscode.workspace.getConfiguration("metaml");
    const client = new WorkbenchClient(config.get<string>("workbenchBaseUrl", "http://127.0.0.1:8082"));

    const treeProvider = new MetamlExplorerTreeProvider();
    const statusBar = new MetamlStatusBar();
    context.subscriptions.push(statusBar);

    let projects: DiscoveredProject[] = [];
    const statusByProjectId = new Map<string, RunStatus>();
    const portByProjectId = new Map<string, number>();
    const busyProjectIds = new Set<string>();

    async function refresh(): Promise<void> {
        const roots = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
        projects = discoverProjects(roots);

        // One running-projects call per refresh, not one per project, per the plan's "keep it
        // simple" status model - membership in this single list is the whole status contract.
        const runningResult = await client.getRunningProjects();
        if (runningResult.ok) {
            const runningMap = new Map(runningResult.data.map((p) => [p.projectId, p.port]));
            for (const project of projects) {
                const port = runningMap.get(project.identity.projectId);
                if (port !== undefined) {
                    statusByProjectId.set(project.identity.projectId, "running");
                    portByProjectId.set(project.identity.projectId, port);
                } else {
                    statusByProjectId.set(project.identity.projectId, "stopped");
                    portByProjectId.delete(project.identity.projectId);
                }
            }
            treeProvider.update(projects, statusByProjectId, portByProjectId);
            statusBar.update(projects, statusByProjectId, false);
        } else {
            // The call itself failed (Workbench not running, network error, 500) - every project's
            // status is genuinely unknown, never conflated with "stopped".
            for (const project of projects) {
                statusByProjectId.set(project.identity.projectId, "unknown");
                portByProjectId.delete(project.identity.projectId);
            }
            treeProvider.update(projects, statusByProjectId, portByProjectId);
            statusBar.update(projects, statusByProjectId, true);
        }
    }

    const commandHost: CommandHost = {
        getProjects: () => projects,
        getStatus: (projectId) => statusByProjectId.get(projectId) ?? "unknown",
        setStatus: (projectId, status) => statusByProjectId.set(projectId, status),
        getPort: (projectId) => portByProjectId.get(projectId),
        setPort: (projectId, port) => (port !== undefined ? portByProjectId.set(projectId, port) : portByProjectId.delete(projectId)),
        refresh,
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
