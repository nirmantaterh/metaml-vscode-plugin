// Complete filesystem TreeDataProvider for generated MetaML Target Platform projects.
// Replaces the former curated semantic view (Processes / Components / Messaging / Runtime)
// with the actual generated project directory and file hierarchy on disk, while preserving
// project-level runtime status and lifecycle command hooks.

import * as path from "path";
import * as vscode from "vscode";
import { DiscoveredProject, RunStatus, TwinProcessRecord, ActivityLinkRecord } from "./model";
import { WorkbenchClient } from "./workbenchClient";
import { listDirectoryEntries, FsEntry } from "./fsTree";

export { listDirectoryEntries, FsEntry };

export type MetamlTreeItem = ProjectItem | TwinsSectionItem | TwinProcessItem | TwinActivityItem | DirectoryItem | FileItem | MessageItem;

/** Root tree node representing a discovered Target Platform project with its runtime status and port. */
export class ProjectItem extends vscode.TreeItem {
    public readonly contextValue: string;
    constructor(
        public readonly project: DiscoveredProject,
        public status: RunStatus,
        public readonly port?: number
    ) {
        super(labelFor(project), vscode.TreeItemCollapsibleState.Expanded);
        this.id = project.identity.projectId;
        this.contextValue = status === "running" ? "metaml.project.running" : "metaml.project.stopped";
        this.resourceUri = vscode.Uri.file(project.identity.rootPath);
        this.description = port
            ? `${project.identity.processKey ?? "(unidentified process)"} [:${port}]`
            : (project.identity.processKey ?? "(unidentified process)");
        this.iconPath = new vscode.ThemeIcon(iconForStatus(status));
        this.tooltip = tooltipFor(project, status, port);
    }
}


/** Expandable tree item representing an actual directory in the Target Platform filesystem. */
export class DirectoryItem extends vscode.TreeItem {
    public readonly contextValue = "metaml.directory";
    constructor(public readonly dirPath: string) {
        const name = path.basename(dirPath);
        super(name, vscode.TreeItemCollapsibleState.Collapsed);
        this.id = dirPath;
        this.resourceUri = vscode.Uri.file(dirPath);
        this.iconPath = vscode.ThemeIcon.Folder;
        this.tooltip = dirPath;
    }
}

/** Openable tree item representing an actual file in the Target Platform filesystem. */
export class FileItem extends vscode.TreeItem {
    public readonly contextValue = "metaml.file";
    constructor(public readonly filePath: string) {
        const name = path.basename(filePath);
        super(name, vscode.TreeItemCollapsibleState.None);
        this.id = filePath;
        this.resourceUri = vscode.Uri.file(filePath);
        this.iconPath = vscode.ThemeIcon.File;
        this.tooltip = filePath;
        this.command = {
            command: "metaml.openFile",
            title: "Open File",
            arguments: [filePath],
        };
    }
}

/** Leaf item that carries information (e.g. metadata parse warnings) rather than a file. */
export class MessageItem extends vscode.TreeItem {
    public readonly contextValue = "metaml.message";
    constructor(label: string, icon: string, tooltip?: string) {
        super(label, vscode.TreeItemCollapsibleState.None);
        this.id = `message:${label}:${tooltip ?? ""}`;
        this.iconPath = new vscode.ThemeIcon(icon);
        this.tooltip = tooltip;
    }
}

// Header node grouping discovered Twin Processes under a running Target Platform.
export class TwinsSectionItem extends vscode.TreeItem {
    public readonly contextValue = "metaml.twinsSection";
    constructor(
        public readonly projectId: string,
        public readonly modelId: string,
        count?: number
    ) {
        const label = count !== undefined ? `Twin Processes (${count})` : "Twin Processes";
        super(label, vscode.TreeItemCollapsibleState.Collapsed);
        // Stable id: tied to projectId so it stays unique across projects.
        this.id = `twinsSection:${projectId}`;
        this.iconPath = new vscode.ThemeIcon("git-merge");
        this.tooltip = `Twin Processes for model ${modelId}`;
    }
}

export class TwinProcessItem extends vscode.TreeItem {
    public readonly contextValue = "metaml.twinProcess";
    constructor(public readonly twin: TwinProcessRecord) {
        const statusLabel = twin.status ?? "UNKNOWN";
        const linkCount = twin.activityLinks?.length ?? 0;
        super(statusLabel, vscode.TreeItemCollapsibleState.Collapsed);
        // Use the canonical twinId as stable TreeItem ID.
        this.id = `twin:${twin.id}`;
        this.description = linkCount > 0
            ? `${twin.id.substring(0, 8)}… (${linkCount} link${linkCount === 1 ? "" : "s"})`
            : `${twin.id.substring(0, 8)}…`;
        this.iconPath = new vscode.ThemeIcon(twinStatusIcon(twin.status));
        this.tooltip = [
            `Twin ID: ${twin.id}`,
            `Model ID: ${twin.modelId}`,
            `Status: ${twin.status ?? "UNKNOWN"}`,
            `Connected Activities: ${linkCount}`,
            twin.launchedAt ? `Launched: ${twin.launchedAt}` : undefined,
        ]
            .filter(Boolean)
            .join("\n");
    }
}

export class TwinActivityItem extends vscode.TreeItem {
    public readonly contextValue = "metaml.twinActivity";
    constructor(public readonly twinId: string, public readonly link: ActivityLinkRecord) {
        const label = link.originalActivityId === link.twinActivityId
            ? link.originalActivityId
            : `${link.originalActivityId} → ${link.twinActivityId}`;
        super(label, vscode.TreeItemCollapsibleState.None);
        this.id = `twin:${twinId}:activity:${link.originalActivityId}:${link.twinActivityId}`;
        this.iconPath = new vscode.ThemeIcon("symbol-event");
        this.tooltip = [
            `Original Activity ID: ${link.originalActivityId}`,
            `Twin Activity ID: ${link.twinActivityId}`,
            `Twin Process ID: ${twinId}`,
        ].join("\n");
        if (link.originalActivityId !== link.twinActivityId) {
            this.description = `(mapped to ${link.twinActivityId})`;
        }
    }
}


export class MetamlExplorerTreeProvider implements vscode.TreeDataProvider<MetamlTreeItem> {
    private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<void>();
    readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

    private projects: DiscoveredProject[] = [];
    private statusByProjectId = new Map<string, RunStatus>();
    private portByProjectId = new Map<string, number>();
    // Cache: modelId → resolved twins (populated lazily on first expand; cleared on refresh).
    private twinsByModelId = new Map<string, TwinProcessRecord[]>();

    constructor(private readonly client: WorkbenchClient) {}

    /** Called whenever discovery or status polling produces a fresh snapshot. */
    update(
        projects: DiscoveredProject[],
        statusByProjectId: Map<string, RunStatus>,
        portByProjectId: Map<string, number> = new Map()
    ): void {
        this.projects = projects;
        this.statusByProjectId = statusByProjectId;
        this.portByProjectId = portByProjectId;
        // Clear twin cache so Refresh fetches fresh data.
        this.twinsByModelId.clear();
        this.onDidChangeTreeDataEmitter.fire();
    }

    getTreeItem(element: MetamlTreeItem): vscode.TreeItem {
        return element;
    }

    async getChildren(element?: MetamlTreeItem): Promise<MetamlTreeItem[]> {
        if (!element) {
            // Root level: one ProjectItem per discovered Target Platform
            return this.projects.map((p) => {
                const status = this.statusByProjectId.get(p.identity.projectId) ?? "unknown";
                const port = this.portByProjectId.get(p.identity.projectId);
                return new ProjectItem(p, status, port);
            });
        }

        if (element instanceof ProjectItem) {
            const items: MetamlTreeItem[] = [];
            if (element.project.identity.parseError) {
                items.push(
                    new MessageItem(
                        "Could not parse .metaml-project.properties",
                        "error",
                        element.project.identity.parseError
                    )
                );
            }

            // Show Twin Processes section only when the project is running and has a modelId.
            const isRunning = this.statusByProjectId.get(element.project.identity.projectId) === "running";
            const modelId = element.project.identity.modelId;
            if (isRunning && modelId) {
                const cached = this.twinsByModelId.get(modelId);
                const count = cached?.length;
                items.push(new TwinsSectionItem(element.project.identity.projectId, modelId, count));
            }

            const entries = listDirectoryEntries(element.project.identity.rootPath);
            for (const entry of entries) {
                items.push(
                    entry.isDirectory
                        ? new DirectoryItem(entry.fullPath)
                        : new FileItem(entry.fullPath)
                );
            }
            return items;
        }

        if (element instanceof TwinsSectionItem) {
            // Check the cache first; if not yet fetched, fetch now and re-fire.
            const cached = this.twinsByModelId.get(element.modelId);
            if (cached !== undefined) {
                if (cached.length === 0) {
                    return [new MessageItem("No Twin Processes found", "info")];
                }
                return cached.map((t) => new TwinProcessItem(t));
            }

            // Fetch from the backend asynchronously, then re-render.
            this.client.getTwinProcesses(element.modelId).then((result) => {
                if (result.ok) {
                    this.twinsByModelId.set(element.modelId, result.data);
                } else {
                    // Store empty so we don't loop; the error message node will show.
                    this.twinsByModelId.set(element.modelId, []);
                }
                this.onDidChangeTreeDataEmitter.fire();
            });

            // While fetching, show a loading placeholder.
            return [new MessageItem("Loading Twin Processes…", "loading~spin")];
        }

        if (element instanceof TwinProcessItem) {
            const links = element.twin.activityLinks;
            if (!links || links.length === 0) {
                return [new MessageItem("No connected activities", "info")];
            }
            return links.map((link) => new TwinActivityItem(element.twin.id, link));
        }

        if (element instanceof DirectoryItem) {
            const entries = listDirectoryEntries(element.dirPath);
            return entries.map((entry) =>
                entry.isDirectory
                    ? new DirectoryItem(entry.fullPath)
                    : new FileItem(entry.fullPath)
            );
        }

        return [];
    }
}

function labelFor(project: DiscoveredProject): string {
    return project.identity.displayName ?? project.identity.processKey ?? project.identity.projectId;
}

function iconForStatus(status: RunStatus): string {
    switch (status) {
        case "running":
            return "vm-running";
        case "stopped":
            return "vm-outline";
        default:
            return "question";
    }
}

function twinStatusIcon(status: string | null | undefined): string {
    switch (status) {
        case "RUNNING":
            return "vm-running";
        case "ENDED":
            return "vm-outline";
        default:
            return "question";
    }
}

function tooltipFor(project: DiscoveredProject, status: RunStatus, port?: number): string {
    const lines = [
        `Project ID: ${project.identity.projectId}`,
        `Root: ${project.identity.rootPath}`,
        `Status: ${status}`,
    ];
    if (port) {
        lines.push(`URL: http://127.0.0.1:${port}/`);
    }
    return lines.join("\n");
}
