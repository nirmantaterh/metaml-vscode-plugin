// A single status-bar item summarizing the discovered projects' runtime state. Kept intentionally
// simple - see workbenchClient.ts / commands.ts for why a plain running/stopped/unknown model is
// sufficient (no richer per-instance status is safely available across every generated layout).

import * as vscode from "vscode";
import { DiscoveredProject, RunStatus } from "./model";

export class MetamlStatusBar implements vscode.Disposable {
    private readonly item: vscode.StatusBarItem;

    constructor() {
        this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
        this.item.command = "metaml.explorer.focus";
        this.item.name = "MetaML Target Platforms";
    }

    /** unreachable=true means the last running-projects call itself failed (network/500). */
    update(projects: DiscoveredProject[], statusByProjectId: Map<string, RunStatus>, unreachable: boolean): void {
        if (projects.length === 0) {
            this.item.hide();
            return;
        }

        if (unreachable) {
            this.item.text = "$(warning) MetaML: Workbench unreachable";
            this.item.tooltip = "Could not reach the Workbench backend to check runtime status.";
            this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
            this.item.show();
            return;
        }

        const runningCount = projects.filter((p) => statusByProjectId.get(p.identity.projectId) === "running").length;
        this.item.text = `$(vm) MetaML: ${runningCount}/${projects.length} running`;
        this.item.tooltip = "Click to open the MetaML Target Platforms view";
        this.item.backgroundColor = undefined;
        this.item.show();
    }

    dispose(): void {
        this.item.dispose();
    }
}
