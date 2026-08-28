// Command handlers wiring tree selection -> WorkbenchClient calls, plus the specific
// success/failure UX for each REST outcome traced against the real Workbench contract.

import * as vscode from "vscode";
import { DiscoveredProject, RunStatus } from "./model";
import { WorkbenchClient } from "./workbenchClient";
import { ProjectItem } from "./explorerTreeProvider";

export interface CommandHost {
    getProjects(): DiscoveredProject[];
    getStatus(projectId: string): RunStatus;
    setStatus(projectId: string, status: RunStatus): void;
    getPort(projectId: string): number | undefined;
    setPort(projectId: string, port: number | undefined): void;
    refresh(): Promise<void>;
    client: WorkbenchClient;
    /**
     * Reentrancy guard for launch/stop, keyed by projectId. Found necessary by live testing, not
     * theorized in advance: two Launch clicks close together (a double-click, or two quick
     * presses of the inline icon) fire two concurrent launch-project requests for the same
     * project. SpringBootProjectLauncher.launch() deliberately stop()s any existing process for
     * that projectId before starting a fresh one (so relaunching an already-running project is a
     * supported, idempotent operation) - but that means the SECOND concurrent call kills the
     * FIRST call's freshly-started child process out from under it, so the first call's own HTTP
     * response comes back as a failure even though the project ends up running fine (started by
     * the second call). Without this guard the user sees a scary "failed to launch" error for an
     * operation that actually succeeded. This guard does not change backend behavior - it only
     * stops the plugin from issuing the overlapping request in the first place.
     */
    isBusy(projectId: string): boolean;
    setBusy(projectId: string, busy: boolean): void;
}

export function registerCommands(context: vscode.ExtensionContext, host: CommandHost): void {
    context.subscriptions.push(
        vscode.commands.registerCommand("metaml.launch", (item?: ProjectItem) => launch(host, item)),
        vscode.commands.registerCommand("metaml.openTargetPlatform", (item?: ProjectItem) => openTargetPlatform(host, item)),
        vscode.commands.registerCommand("metaml.stop", (item?: ProjectItem) => stop(host, item)),
        vscode.commands.registerCommand("metaml.refresh", () => host.refresh()),
        vscode.commands.registerCommand("metaml.openFile", (filePath: string) => openFile(filePath))
    );
}

import { resolveTargetPlatformUrl } from "./fsTree";

export { resolveTargetPlatformUrl };

async function resolveProject(host: CommandHost, item: ProjectItem | undefined): Promise<DiscoveredProject | undefined> {
    if (item) {
        return item.project;
    }
    // Invoked from the command palette with no tree selection - let the user pick.
    const projects = host.getProjects();
    if (projects.length === 0) {
        vscode.window.showWarningMessage("No MetaML Target Platform projects were found in this workspace.");
        return undefined;
    }
    if (projects.length === 1) {
        return projects[0];
    }
    const picked = await vscode.window.showQuickPick(
        projects.map((p) => ({
            label: p.identity.displayName ?? p.identity.processKey ?? p.identity.projectId,
            description: p.identity.projectId,
            project: p,
        })),
        { placeHolder: "Select a MetaML Target Platform" }
    );
    return picked?.project;
}

async function launch(host: CommandHost, item: ProjectItem | undefined): Promise<void> {
    const project = await resolveProject(host, item);
    if (!project) return;

    const { projectId } = project.identity;
    if (host.isBusy(projectId)) {
        vscode.window.showInformationMessage(
            `MetaML: a launch or stop is already in progress for '${projectId}' - please wait for it to finish.`
        );
        return;
    }

    host.setBusy(projectId, true);
    try {
        const result = await host.client.launchProject(projectId);

        if (result.ok) {
            host.setStatus(projectId, "running");
            if (result.data.port) {
                host.setPort(projectId, result.data.port);
            }
            vscode.window.showInformationMessage(
                `MetaML: launched '${projectId}' on port ${result.data.port}.`
            );
            return;
        }

        if (result.status === 404) {
            // "Generated project not found" - the on-disk folder is stale or the project was
            // deleted/regenerated under a different id. Explicit warning per the plan, not a
            // silent failure, and we do not mark it running.
            vscode.window.showWarningMessage(
                `MetaML: project '${projectId}' was not found by the Workbench. The on-disk folder may be stale, ` +
                    `or the project was deleted/regenerated under a different id. Try Refresh.`
            );
            return;
        }

        vscode.window.showErrorMessage(`MetaML: failed to launch '${projectId}' - ${result.message}`);
    } finally {
        host.setBusy(projectId, false);
        // Always resync from ground truth after any outcome, not just success/404 - a failure
        // response here does not guarantee the project is actually NOT running (see the
        // concurrent-launch race documented on CommandHost.isBusy), so the tree/status bar must
        // re-ask the Workbench rather than trust the error path's own assumption.
        await host.refresh();
    }
}

async function openTargetPlatform(host: CommandHost, item: ProjectItem | undefined): Promise<void> {
    const project = await resolveProject(host, item);
    if (!project) return;

    const { projectId } = project.identity;
    let port = item?.port ?? host.getPort(projectId);

    // If port is not yet known, attempt to query the Workbench for fresh running projects
    if (!port) {
        const runningResult = await host.client.getRunningProjects();
        if (runningResult.ok) {
            const found = runningResult.data.find((p) => p.projectId === projectId);
            if (found && found.port) {
                port = found.port;
                host.setPort(projectId, port);
                host.setStatus(projectId, "running");
            }
        }
    }

    const url = resolveTargetPlatformUrl(port);
    if (!url) {
        vscode.window.showWarningMessage(
            `MetaML: Target Platform '${projectId}' is not currently running. Please launch it first.`
        );
        return;
    }

    try {
        await vscode.env.openExternal(vscode.Uri.parse(url));
        vscode.window.showInformationMessage(`MetaML: Opened Target Platform UI at ${url}`);
    } catch (e) {
        vscode.window.showErrorMessage(`MetaML: Failed to open Target Platform UI at ${url} - ${(e as Error).message}`);
    }
}

async function stop(host: CommandHost, item: ProjectItem | undefined): Promise<void> {
    const project = await resolveProject(host, item);
    if (!project) return;

    const { projectId } = project.identity;
    if (host.isBusy(projectId)) {
        vscode.window.showInformationMessage(
            `MetaML: a launch or stop is already in progress for '${projectId}' - please wait for it to finish.`
        );
        return;
    }

    host.setBusy(projectId, true);
    try {
        const result = await host.client.stopProject(projectId);

        if (result.ok) {
            host.setStatus(projectId, "stopped");
            host.setPort(projectId, undefined);
            vscode.window.showInformationMessage(`MetaML: stopped '${projectId}'.`);
            return;
        }

        if (result.status === 404) {
            // Already not running. Per the explicit requirement, this must NOT be shown as an
            // error - the desired end state ("not running") is already true, so this is a benign
            // no-op.
            host.setStatus(projectId, "stopped");
            host.setPort(projectId, undefined);
            return;
        }

        vscode.window.showErrorMessage(`MetaML: failed to stop '${projectId}' - ${result.message}`);
    } finally {
        host.setBusy(projectId, false);
        await host.refresh();
    }
}

async function openFile(filePath: string): Promise<void> {
    const uri = vscode.Uri.file(filePath);
    try {
        await vscode.commands.executeCommand("vscode.open", uri);
    } catch {
        const document = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(document);
    }
}
