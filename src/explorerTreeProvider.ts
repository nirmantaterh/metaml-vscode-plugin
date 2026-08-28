// Complete filesystem TreeDataProvider for generated MetaML Target Platform projects.
// Replaces the former curated semantic view (Processes / Components / Messaging / Runtime)
// with the actual generated project directory and file hierarchy on disk, while preserving
// project-level runtime status and lifecycle command hooks.

import * as path from "path";
import * as vscode from "vscode";
import { DiscoveredProject, RunStatus } from "./model";
import { listDirectoryEntries, FsEntry } from "./fsTree";

export { listDirectoryEntries, FsEntry };

export type MetamlTreeItem = ProjectItem | DirectoryItem | FileItem | MessageItem;

/** Root tree node representing a discovered Target Platform project with its runtime status and port. */
export class ProjectItem extends vscode.TreeItem {
    public readonly contextValue: string;
    constructor(
        public readonly project: DiscoveredProject,
        public status: RunStatus,
        public readonly port?: number
    ) {
        super(labelFor(project), vscode.TreeItemCollapsibleState.Expanded);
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
        this.iconPath = new vscode.ThemeIcon(icon);
        this.tooltip = tooltip;
    }
}

export class MetamlExplorerTreeProvider implements vscode.TreeDataProvider<MetamlTreeItem> {
    private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<void>();
    readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

    private projects: DiscoveredProject[] = [];
    private statusByProjectId = new Map<string, RunStatus>();
    private portByProjectId = new Map<string, number>();

    /** Called whenever discovery or status polling produces a fresh snapshot. */
    update(
        projects: DiscoveredProject[],
        statusByProjectId: Map<string, RunStatus>,
        portByProjectId: Map<string, number> = new Map()
    ): void {
        this.projects = projects;
        this.statusByProjectId = statusByProjectId;
        this.portByProjectId = portByProjectId;
        this.onDidChangeTreeDataEmitter.fire();
    }

    getTreeItem(element: MetamlTreeItem): vscode.TreeItem {
        return element;
    }

    getChildren(element?: MetamlTreeItem): MetamlTreeItem[] {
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
