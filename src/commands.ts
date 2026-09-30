// Command handlers wiring tree selection -> WorkbenchClient calls, plus the specific
// success/failure UX for each REST outcome traced against the real Workbench contract.

import * as vscode from "vscode";
import { AgentDecisionRecord, CapabilityGapRecord, DiscoveredProject, RunStatus, TwinActivityExecutionStateRecord, WorkbenchResult } from "./model";
import { WorkbenchClient } from "./workbenchClient";
import { ProjectItem, TwinActivityItem, TwinProcessItem } from "./explorerTreeProvider";
import {
    AiDecisionProvider,
    CapabilityGapContext,
    CatalogSemanticAiProvider,
    OllamaAiDecisionProvider,
    validateAiDecision,
    validateAiDecisionForCapabilityGap,
} from "./aiDecisionService";


export interface CommandHost {
    getProjects(): DiscoveredProject[];
    getStatus(projectId: string): RunStatus;
    setStatus(projectId: string, status: RunStatus): void;
    getPort(projectId: string): number | undefined;
    setPort(projectId: string, port: number | undefined): void;
    getTargetPlatformUrl(projectId: string): string | undefined;
    setTargetPlatformUrl(projectId: string, targetPlatformUrl: string | undefined): void;
    refresh(additionalRoot?: string): Promise<void>;
    refreshTwins(modelId: string): Promise<void>;
    clearTwinCache(): void;
    client: WorkbenchClient;

    /**
     * Reentrancy guard for launch and stop operations, keyed by projectId.
     */
    isBusy(projectId: string): boolean;
    setBusy(projectId: string, busy: boolean): void;
}

export function registerCommands(context: vscode.ExtensionContext, host: CommandHost): void {
    context.subscriptions.push(
        vscode.commands.registerCommand("metaml.generate", (item?: any) => generate(host, item)),
        vscode.commands.registerCommand("metaml.launch", (item?: ProjectItem) => launch(host, item)),
        vscode.commands.registerCommand("metaml.openTargetPlatform", (item?: ProjectItem) => openTargetPlatform(host, item)),
        vscode.commands.registerCommand("metaml.launchTwinProcess", (item?: ProjectItem) => launchTwinProcess(host, item)),
        vscode.commands.registerCommand("metaml.stop", (item?: ProjectItem) => stop(host, item)),
        vscode.commands.registerCommand("metaml.refresh", () => {
            host.clearTwinCache();
            return host.refresh();
        }),
        vscode.commands.registerCommand("metaml.openFile", (filePath: string) => openFile(filePath)),
        vscode.commands.registerCommand("metaml.evolveActivity", (item?: TwinActivityItem) => evolveActivity(host, item)),
        vscode.commands.registerCommand("metaml.aiIntegrateActivity", (item?: TwinActivityItem | TwinProcessItem) => aiIntegrateActivity(host, item)),
        vscode.commands.registerCommand("metaml.bridgeActivity", (item?: TwinActivityItem) => bridgeActivity(host, item)),
        vscode.commands.registerCommand("metaml.connectActivity", (item?: TwinProcessItem) => connectActivity(host, item)),
        vscode.commands.registerCommand("metaml.aiResolveCapabilityGap", () => aiResolveCapabilityGap(host))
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
            host.setTargetPlatformUrl(projectId, result.data.targetPlatformUrl);
            vscode.window.showInformationMessage(
                `MetaML: launched '${projectId}' on port ${result.data.port}.`
            );
            return;
        }

        if (result.status === 404) {
            // Project directory was not found by the backend service.
            vscode.window.showWarningMessage(
                `MetaML: project '${projectId}' was not found by the Workbench. The on-disk folder may be stale, ` +
                    `or the project was deleted/regenerated under a different id. Try Refresh.`
            );
            return;
        }

        vscode.window.showErrorMessage(`MetaML: failed to launch '${projectId}' - ${result.message}`);
    } finally {
        host.setBusy(projectId, false);
// Prevents concurrent operations on the same project using an active ID guard set.
        await host.refresh();
    }
}

async function openTargetPlatform(host: CommandHost, item: ProjectItem | undefined): Promise<void> {
    const project = await resolveProject(host, item);
    if (!project) return;

    const { projectId } = project.identity;
    let url = resolveTargetPlatformUrl(host.getTargetPlatformUrl(projectId), host.getPort(projectId));

    // If the current refresh has no usable URL, ask the Workbench before falling back to a
    // possibly stale tree-item snapshot.
    if (!url) {
        const runningResult = await host.client.getRunningProjects();
        if (runningResult.ok) {
            const found = runningResult.data.find((p) => p.projectId === projectId);
            if (found) {
                host.setPort(projectId, found.port);
                host.setTargetPlatformUrl(projectId, found.targetPlatformUrl);
                host.setStatus(projectId, "running");
                url = resolveTargetPlatformUrl(found.targetPlatformUrl, found.port);
            }
        }
    }

    // A retained ProjectItem is only a fallback after current host/backend state is unavailable.
    url ??= resolveTargetPlatformUrl(item?.targetPlatformUrl, item?.port);
    if (!url) {
        vscode.window.showWarningMessage("Target Platform URL is not available yet.");
        return;
    }

    try {
        await vscode.env.openExternal(vscode.Uri.parse(url));
        vscode.window.showInformationMessage(`MetaML: Opened Target Platform UI at ${url}`);
    } catch (e) {
        vscode.window.showErrorMessage(`MetaML: Failed to open Target Platform UI at ${url} - ${(e as Error).message}`);
    }
}

// Claims activity before AI inference to prevent auto-bridge from advancing default components.
async function launchTwinProcess(host: CommandHost, item: ProjectItem | undefined): Promise<void> {
    const project = await resolveProject(host, item);
    if (!project) return;

    const { projectId, modelId } = project.identity;
    if (!modelId) {
        vscode.window.showWarningMessage(
            `MetaML: no model id is known for '${projectId}', so a Twin cannot be launched. ` +
                `Launch the Target Platform first (the Workbench reports its model id once it is running), then try again.`
        );
        return;
    }

    const result = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `MetaML: Launching Twin process for '${projectId}'...`,
            cancellable: false,
        },
        async () => host.client.launchTwinProcess(modelId)
    );

    if (!result.ok) {
        vscode.window.showErrorMessage(
            `MetaML: failed to launch a Twin process for '${projectId}' - ${result.message}`
        );
        return;
    }

    const twin = result.data;
    await host.refreshTwins(modelId);
    vscode.window.showInformationMessage(
        `MetaML: launched Twin process '${twin.id}' (status ${twin.status ?? "UNKNOWN"}) for model ${modelId}. ` +
            `Expand "Twin Processes" to connect an activity.`
    );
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

async function generate(host: CommandHost, item: any): Promise<void> {
    let modelId: string | undefined;

    if (item) {
        if (typeof item === "string") {
            modelId = item;
        } else if (item.modelId) {
            modelId = item.modelId;
        } else if (item.project && item.project.identity) {
            modelId = item.project.identity.projectId;
        }
    }

    if (!modelId) {
        // Invoked without a direct item target - query Workbench backend for saved model summaries.
        const summariesResult = await host.client.listModelSummaries();
        if (!summariesResult.ok) {
            vscode.window.showErrorMessage(
                `MetaML: could not reach Workbench backend to list saved models - ${summariesResult.message}`
            );
            return;
        }

        const summaries = summariesResult.data ?? [];
        if (summaries.length === 0) {
            vscode.window.showWarningMessage(
                "No saved process models found in MetaML Workbench. Save a model in the Camunda Canvas first."
            );
            return;
        }

        if (summaries.length === 1) {
            modelId = summaries[0].id;
        } else {
            const picked = await vscode.window.showQuickPick(
                summaries.map((s) => ({
                    label: s.name || s.processKey || "Untitled Model",
                    description: s.projectDisplayName ? `${s.projectDisplayName} (${s.id})` : s.id,
                    modelId: s.id,
                })),
                { placeHolder: "Select a saved MetaML process model to generate" }
            );
            if (!picked) return;
            modelId = picked.modelId;
        }
    }

    if (!modelId) return;

    if (host.isBusy(modelId)) {
        vscode.window.showInformationMessage(
            `MetaML: generation or lifecycle operation already in progress for '${modelId}' - please wait.`
        );
        return;
    }

    host.setBusy(modelId, true);
    let generatedDir: string | undefined;
    try {
        const result = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `MetaML: Generating Target Platform for model '${modelId}'...`,
                cancellable: false,
            },
            async () => {
                return host.client.generateProject(modelId!);
            }
        );

        if (result.ok) {
            generatedDir = result.data.directory;
            vscode.window.showInformationMessage(
                `MetaML: generated Target Platform successfully ("${result.data.displayName || result.data.processKey || result.data.projectId}").`
            );
        } else {
            vscode.window.showErrorMessage(`MetaML: failed to generate Target Platform - ${result.message}`);
        }
    } finally {
        host.setBusy(modelId, false);
        await host.refresh(generatedDir);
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

// Connect the original activity to its corresponding Twin activity.
// Validate both process definitions before storing the mapping.
async function connectActivity(host: CommandHost, item?: TwinProcessItem): Promise<void> {
    if (!item) {
        vscode.window.showWarningMessage("Please select a Twin Process in the MetaML Explorer to connect an activity.");
        return;
    }

    const twinProcessId = item.twin.id;

    const activityId = await vscode.window.showInputBox({
        title: `Connect Activity to Twin Process '${twinProcessId.substring(0, 8)}…'`,
        prompt: "Enter the activity ID from the original process definition (e.g. Task_KYC, Checking, Task_AssessCreditRisk):",
        placeHolder: "Activity ID (must exist in both original and twin process definitions)",
        ignoreFocusOut: true,
        validateInput: (value) => {
            if (!value || !value.trim()) {
                return "Activity ID must not be empty";
            }
            return undefined;
        },
    });

    if (!activityId || !activityId.trim()) {
        return;
    }

    const trimmedId = activityId.trim();

    const result = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `MetaML: Connecting activity '${trimmedId}' to twin process...`,
            cancellable: false,
        },
        async () => {
            return host.client.connectActivity(twinProcessId, trimmedId, trimmedId);
        }
    );

    if (result.ok) {
        await host.refreshTwins(item.twin.modelId);
        vscode.window.showInformationMessage(
            `MetaML: Activity '${trimmedId}' connected to twin process. It is now available for component integration.`
        );
    } else {
        vscode.window.showErrorMessage(`MetaML: Failed to connect activity - ${result.message}`);
    }
}

async function evolveActivity(host: CommandHost, item?: TwinActivityItem): Promise<void> {
    if (!item) {
        vscode.window.showWarningMessage("Please select a Twin Activity in the MetaML Explorer to integrate a component.");
        return;
    }

    const { twinId, link } = item;
    const activityId = link.originalActivityId;

    const agentOptions = [
        { label: "validator", description: "Default validator agent (schema & consistency validation)" },
        { label: "credit-risk-assessor", description: "Credit risk assessor agent (evaluates transaction risk)" },
        { label: "data-enricher", description: "Data enricher agent (enriches transaction context)" },
        { label: "recommender", description: "Workflow action recommender agent" },
        { label: "notifier", description: "External notification dispatch agent" },
    ];

    const picked = await vscode.window.showQuickPick(agentOptions, {
        placeHolder: `Select an automation component / agent type for activity '${activityId}'`,
    });

    if (!picked) return;
    const agentType = picked.label;

    const result = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `MetaML: Integrating component '${agentType}' into Twin activity '${activityId}'...`,
            cancellable: false,
        },
        async () => {
            return host.client.evolveActivity(twinId, activityId, agentType);
        }
    );

    if (result.ok) {
        const decision = result.data;
        if (decision.approved) {
            vscode.window.showInformationMessage(
                `MetaML: Successfully integrated component '${decision.agentName || agentType}' into activity '${activityId}'.`
            );
        } else {
            vscode.window.showWarningMessage(
                `MetaML: Component integration for '${activityId}' not approved: ${decision.reason ?? "Unknown reason"}.`
            );
        }
        await host.refresh();
    } else {
        vscode.window.showErrorMessage(`MetaML: Component integration failed - ${result.message}`);
    }
}

async function aiIntegrateActivity(host: CommandHost, item?: TwinActivityItem | TwinProcessItem): Promise<void> {
    if (!item) {
        vscode.window.showWarningMessage("Please select a Twin Activity or Twin Process in the MetaML Explorer to perform AI-driven integration.");
        return;
    }

    let twinId: string;
    let activityId: string;

    if (item instanceof TwinActivityItem) {
        // Standard path: activity already connected.
        twinId = item.twinId;
        activityId = item.link.originalActivityId;
    } else if (item instanceof TwinProcessItem) {
        // Prompt for the activity ID and connect if not already linked.
        twinId = item.twin.id;

        const inputId = await vscode.window.showInputBox({
            title: `AI-Driven Integration: Select Activity on Twin '${twinId.substring(0, 8)}…'`,
            prompt: "Enter the activity ID from the process definition to integrate a component into:",
            placeHolder: "e.g. Task_KYC, Checking, Task_AssessCreditRisk",
            ignoreFocusOut: true,
            validateInput: (value) => {
                if (!value || !value.trim()) {
                    return "Activity ID must not be empty";
                }
                return undefined;
            },
        });

        if (!inputId || !inputId.trim()) {
            return;
        }
        activityId = inputId.trim();

        // Check if this activity is already connected to the twin.
        const alreadyLinked = item.twin.activityLinks?.some(
            (link) => link.originalActivityId === activityId
        );

        if (!alreadyLinked) {
            const connectResult = await vscode.window.withProgress(
                {
                    location: vscode.ProgressLocation.Notification,
                    title: `MetaML: Connecting activity '${activityId}' to twin process...`,
                    cancellable: false,
                },
                async () => host.client.connectActivity(twinId, activityId, activityId)
            );

            if (!connectResult.ok) {
                vscode.window.showErrorMessage(
                    `MetaML: Failed to connect activity '${activityId}' - ${connectResult.message}`
                );
                return;
            }
            await host.refreshTwins(item.twin.modelId);
        }
    } else {
        vscode.window.showWarningMessage("Please select a Twin Activity or Twin Process in the MetaML Explorer.");
        return;
    }

    // For parallel multi-instance activities with multiple active instances,
    // prompt the user to choose the specific execution instance to target.
    let activityInstanceId: string | undefined;
    const executionState = await host.client.getActivityExecutionState(twinId, activityId);
    const activeInstances = executionState.ok ? executionState.data?.activeInstances ?? [] : [];
    if (activeInstances.length > 1) {
        const picked = await vscode.window.showQuickPick(
            activeInstances.map((instance) => ({
                label: instance.loopCounter !== null
                    ? `Instance ${instance.loopCounter}`
                    : instance.activityInstanceId,
                description: instance.activityInstanceId,
                instance,
            })),
            {
                title: `Activity '${activityId}' has ${activeInstances.length} concurrently active runtime instances`,
                placeHolder: "Select which runtime instance to integrate the component into",
                ignoreFocusOut: true,
            }
        );
        if (!picked) {
            return;
        }
        activityInstanceId = picked.instance.activityInstanceId;
    }

    // Preemptively claim activity for integration before recommendation to avoid default auto-bridge execution.
    const claim = await host.client.requestComponentIntegration(twinId, activityId, activityInstanceId);
    if (!claim.ok) {
        vscode.window.showWarningMessage(
            `MetaML: Could not reserve activity '${activityId}' for integration - ${claim.message}. `
            + `Continuing, but the Twin may execute its default component before this integration completes.`
        );
    }

    const userIntent = await vscode.window.showInputBox({
        title: `AI-Driven Component Integration: Activity '${activityId}'`,
        prompt: `Describe in natural language the capability or objective you want to integrate into this Twin Activity:`,
        placeHolder: `e.g. "Assess customer credit risk for KYC validation" or "Enrich incoming payload with metadata"`,
        ignoreFocusOut: true,
    });

    if (!userIntent || !userIntent.trim()) {
        return;
    }

    const catalogResult = await host.client.listAgents();
    if (!catalogResult.ok || !catalogResult.data || catalogResult.data.length === 0) {
        vscode.window.showErrorMessage(
            `MetaML AI: Failed to discover candidate components from running Node Manager: ${!catalogResult.ok ? catalogResult.message : "Empty agent catalog returned"}`
        );
        return;
    }
    const candidateCatalog = catalogResult.data;

    const config = vscode.workspace.getConfiguration("metaml");
    const aiProviderType = config.get<string>("aiProvider", "ollama");
    const ollamaBaseUrl = config.get<string>("ollamaBaseUrl", "http://127.0.0.1:11434");
    const ollamaModel = config.get<string>("ollamaModel", "qwen2.5:3b");

    const aiProvider: AiDecisionProvider =
        aiProviderType === "ollama"
            ? new OllamaAiDecisionProvider({ baseUrl: ollamaBaseUrl, model: ollamaModel })
            : new CatalogSemanticAiProvider();


    let rawDecision;
    try {
        rawDecision = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `MetaML AI (${aiProviderType === "ollama" ? ollamaModel : "semantic"}): Evaluating candidate components for '${activityId}'...`,
                cancellable: false,
            },
            async () => {
                return aiProvider.evaluate({
                    activityId,
                    userIntent: userIntent.trim(),
                    candidateCatalog,
                });
            }
        );
    } catch (err: any) {
        vscode.window.showErrorMessage(`MetaML AI: Model inference failed - ${err.message}`);
        return;
    }

    const validation = validateAiDecision(rawDecision, candidateCatalog);
    if (!validation.valid) {
        vscode.window.showErrorMessage(`MetaML AI: Decision rejected by candidate validation: ${validation.error}`);
        return;
    }

    const decision = validation.decision;

    if (decision.status === "NO_SUITABLE_CANDIDATE") {
        vscode.window.showWarningMessage(`MetaML AI: ${decision.reason}`);
        return;
    }

    const recommendedComponent = decision.recommendedAgentType!;

    // Human Confirmation Step
    const choice = await vscode.window.showInformationMessage(
        `AI Recommended Component: '${recommendedComponent}'\n\nReason: ${decision.reason}\n\nDo you want to integrate '${recommendedComponent}' into activity '${activityId}'?`,
        { modal: true },
        "Confirm & Integrate",
        "Cancel"
    );

    if (choice !== "Confirm & Integrate") {
        return;
    }

    const result = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `MetaML: Integrating AI-recommended component '${recommendedComponent}'...`,
            cancellable: false,
        },
        async () => {
            return host.client.evolveActivity(twinId, activityId, recommendedComponent, activityInstanceId);
        }
    );

    if (result.ok) {
        const evolveResult = result.data;
        if (evolveResult.approved) {
            vscode.window.showInformationMessage(
                `MetaML: Successfully integrated AI-recommended component '${evolveResult.agentName || recommendedComponent}' into activity '${activityId}'${activityInstanceId ? ` (instance ${activityInstanceId})` : ""}.`
            );

            // Bridge the activity and query execution state after binding so the integrated component executes.
            const bridgeResult = await vscode.window.withProgress(
                {
                    location: vscode.ProgressLocation.Notification,
                    title: `MetaML: Bridging '${activityId}' so the integrated component executes...`,
                    cancellable: false,
                },
                async () => host.client.bridgeActivity(twinId, activityId)
            );

            if (!bridgeResult.ok) {
                vscode.window.showWarningMessage(
                    `MetaML: Component '${evolveResult.agentName || recommendedComponent}' was bound to '${activityId}', but the bridge request failed - ${bridgeResult.message}. Use "MetaML: Bridge Twin Activity" to retry.`
                );
                await host.refresh();
                return;
            }

            const bridgeDecision = bridgeResult.data;
            const bridgeAccepted =
                bridgeDecision.approved || bridgeDecision.reason === ALREADY_FORWARDED_REASON;

            if (!bridgeAccepted) {
                vscode.window.showWarningMessage(
                    `MetaML: Component '${evolveResult.agentName || recommendedComponent}' was bound to '${activityId}', but the bridge was not applied - ${bridgeDecision.reason ?? "Unknown reason"}.`
                );
                await host.refresh();
                return;
            }

            const executionResult = await vscode.window.withProgress(
                {
                    location: vscode.ProgressLocation.Notification,
                    title: `MetaML: Checking execution result for '${activityId}'...`,
                    cancellable: false,
                },
                async () => pollExecutionState(host, twinId, activityId)
            );

            showExecutionResult(activityId, bridgeDecision, executionResult);
            await host.refresh();
            return;
        } else {
            vscode.window.showWarningMessage(
                `MetaML: Component integration for '${activityId}' not approved by governance: ${evolveResult.reason ?? "Unknown reason"}.`
            );
        }
        await host.refresh();
    } else {
        vscode.window.showErrorMessage(`MetaML: Integration request failed - ${result.message}`);
    }
}

// MetaML Scope 6, Phase 6: CapabilityGap -> existing AI request (Ollama/Qwen or the semantic
// fallback) -> catalog-constrained recommendation -> existing validation -> mandatory human
// confirmation -> existing evolveActivity (via CapabilityGapService.bind) -> existing
// governance/approval -> existing binding -> real provider execution -> P4 -> RESOLVED -> gateway.
// This is the SAME AiDecisionProvider/OllamaAiDecisionProvider path aiIntegrateActivity already uses
// above, extended (section 4) to also represent a CapabilityGap - not a second AI subsystem, not a
// second evolution engine, not a second governance path.
async function aiResolveCapabilityGap(host: CommandHost): Promise<void> {
    const gapsResult = await host.client.listCapabilityGaps();
    if (!gapsResult.ok) {
        vscode.window.showErrorMessage(`MetaML: Could not list capability gaps - ${gapsResult.message}`);
        return;
    }

    // OPEN/RECOMMENDED/APPROVED are all resumable mid-lifecycle (e.g. a prior attempt stopped at
    // human confirmation) - RESOLVED/REJECTED/EXPIRED/BOUND are not offered again here.
    const actionable = gapsResult.data.filter(
        (g) => g.status === "OPEN" || g.status === "RECOMMENDED" || g.status === "APPROVED"
    );
    if (actionable.length === 0) {
        vscode.window.showInformationMessage("MetaML: No open capability gaps to resolve.");
        return;
    }

    const picked = await vscode.window.showQuickPick(
        actionable.map((g) => ({
            label: `${g.activityId} (${g.status})`,
            description: g.gapId,
            detail: `Required outputs: ${g.requiredContract.producedOutputs.map((o) => o.name).join(", ") || "(none)"}`,
            gap: g,
        })),
        {
            title: "MetaML: Resolve Capability Gap (AI)",
            placeHolder: "Select a capability gap to resolve via the AI decision path",
            ignoreFocusOut: true,
        }
    );
    if (!picked) {
        return;
    }
    let gap: CapabilityGapRecord = picked.gap;

    const catalogResult = await host.client.listAgents();
    if (!catalogResult.ok || !catalogResult.data) {
        vscode.window.showErrorMessage(
            `MetaML AI: Failed to discover candidate components from running Node Manager: ${!catalogResult.ok ? catalogResult.message : "Empty agent catalog returned"}`
        );
        return;
    }
    const candidateCatalog = catalogResult.data;

    // ---- OPEN -> RECOMMENDED: the existing, deterministic, CapabilitySatisfaction-backed
    // recommender computes the catalog-constrained candidate set the AI is restricted to. ----
    if (gap.status === "OPEN") {
        const recResult = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `MetaML: Computing catalog-constrained candidates for gap on '${gap.activityId}'...`,
                cancellable: false,
            },
            async () => host.client.recommendCapabilityGap(gap.gapId)
        );
        if (!recResult.ok) {
            vscode.window.showErrorMessage(`MetaML: Could not recommend for capability gap - ${recResult.message}`);
            return;
        }
        const refreshed = await host.client.getCapabilityGap(gap.gapId);
        if (refreshed.ok) {
            gap = refreshed.data;
        }
        if (recResult.data.status === "NO_SUITABLE_PROVIDER") {
            vscode.window.showWarningMessage(
                `MetaML: No suitable provider currently satisfies this capability gap on '${gap.activityId}'. `
                + `${recResult.data.rationale}`
            );
            return;
        }
    }

    if (gap.candidateProviderIds.length === 0) {
        vscode.window.showWarningMessage(
            `MetaML: Capability gap on '${gap.activityId}' has no candidate providers to choose between.`
        );
        return;
    }

    // ---- The existing AI request/provider path, extended to carry a CapabilityGap instead of a
    // free-text userIntent (section 4). ----
    const gapContext: CapabilityGapContext = {
        gapId: gap.gapId,
        capabilityId: gap.requiredContract.capabilityId,
        requiredOutputs: gap.requiredContract.producedOutputs.map((o) => ({ name: o.name, type: o.type })),
        requiredInputs: gap.requiredContract.requiredInputs.map((i) => ({ name: i.name, type: i.type })),
        availableInputs: gap.availableInputs,
        candidateProviderIds: gap.candidateProviderIds,
    };

    const config = vscode.workspace.getConfiguration("metaml");
    const aiProviderType = config.get<string>("aiProvider", "ollama");
    const ollamaBaseUrl = config.get<string>("ollamaBaseUrl", "http://127.0.0.1:11434");
    const ollamaModel = config.get<string>("ollamaModel", "qwen2.5:3b");

    const aiProvider: AiDecisionProvider =
        aiProviderType === "ollama"
            ? new OllamaAiDecisionProvider({ baseUrl: ollamaBaseUrl, model: ollamaModel })
            : new CatalogSemanticAiProvider();

    let rawDecision;
    try {
        rawDecision = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `MetaML AI (${aiProviderType === "ollama" ? ollamaModel : "semantic"}): Selecting a provider to close the capability gap on '${gap.activityId}'...`,
                cancellable: false,
            },
            async () =>
                aiProvider.evaluate({
                    activityId: gap.activityId,
                    capabilityGap: gapContext,
                    candidateCatalog,
                })
        );
    } catch (err: any) {
        vscode.window.showErrorMessage(`MetaML AI: Model inference failed - ${err.message}`);
        return;
    }

    // ---- Existing validation, fails closed against the gap's own catalog-constrained candidate
    // set - never the AI's word alone. ----
    const validation = validateAiDecisionForCapabilityGap(rawDecision, gap.candidateProviderIds, candidateCatalog);
    if (!validation.valid) {
        vscode.window.showErrorMessage(`MetaML AI: Decision rejected by candidate validation: ${validation.error}`);
        return;
    }
    const decision = validation.decision;

    if (decision.status !== "RECOMMENDED" || !decision.recommendedProviderId) {
        vscode.window.showWarningMessage(`MetaML AI: ${decision.reason}`);
        return;
    }
    const confirmedProviderId = decision.recommendedProviderId;

    // ---- Mandatory human confirmation. AI never automatically binds a provider. ----
    const choice = await vscode.window.showInformationMessage(
        `AI Recommended Provider: '${confirmedProviderId}' (${decision.recommendedAgentType})\n\n`
        + `Reason: ${decision.reason}\n\n`
        + `Confirm binding this provider to resolve the capability gap on activity '${gap.activityId}'?`,
        { modal: true },
        "Confirm & Resolve",
        "Cancel"
    );
    if (choice !== "Confirm & Resolve") {
        // Explicit human rejection (failure-safety category C): decline the gap's own recommendation
        // rather than leaving it dangling at RECOMMENDED.
        await host.client.rejectCapabilityGap(gap.gapId, "Declined by human confirmation in VS Code");
        vscode.window.showInformationMessage(`MetaML: Capability gap resolution for '${gap.activityId}' cancelled.`);
        await host.refresh();
        return;
    }

    // ---- RECOMMENDED -> APPROVED: existing governance/PolicyDecisionEngine/ApprovalService gate,
    // unchanged. ----
    if (gap.status !== "APPROVED") {
        const approveResult = await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `MetaML: Evaluating governance for capability gap on '${gap.activityId}'...`,
                cancellable: false,
            },
            async () => host.client.approveCapabilityGap(gap.gapId, gap.tenantId ?? "")
        );
        if (!approveResult.ok || !approveResult.data.approved) {
            vscode.window.showWarningMessage(
                `MetaML: Capability gap on '${gap.activityId}' was not approved by governance - `
                + `${approveResult.ok ? approveResult.data.reason : approveResult.message}`
            );
            await host.refresh();
            return;
        }
    }

    // ---- APPROVED -> BOUND: the P6 seam. confirmedProviderId is independently re-validated
    // server-side against the live catalog and CapabilitySatisfaction (section 7) before this can
    // ever reach evolveActivity - the AI/human confirmation above is never trusted on its own. ----
    const bindResult = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `MetaML: Binding AI-recommended provider '${confirmedProviderId}' to capability gap...`,
            cancellable: false,
        },
        async () => host.client.bindCapabilityGap(gap.gapId, confirmedProviderId)
    );
    if (!bindResult.ok || !bindResult.data.approved) {
        vscode.window.showErrorMessage(
            `MetaML: Capability gap bind failed - ${bindResult.ok ? bindResult.data.reason : bindResult.message}`
        );
        await host.refresh();
        return;
    }

    if (!gap.processInstanceId) {
        vscode.window.showWarningMessage(
            `MetaML: Capability gap on '${gap.activityId}' was bound, but has no running process instance to `
            + `bridge toward execution.`
        );
        await host.refresh();
        return;
    }

    // ---- Real provider execution: same bridge + poll pattern as aiIntegrateActivity above. On
    // success, the existing P4 boundary (CapabilityOutputPropagator) resolves the gap; on failure or
    // a contract violation, the gap stays BOUND, never fabricated into RESOLVED. ----
    const twinId = gap.processInstanceId;
    const bridgeResult = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `MetaML: Bridging '${gap.activityId}' so the bound provider executes...`,
            cancellable: false,
        },
        async () => host.client.bridgeActivity(twinId, gap.activityId)
    );
    if (!bridgeResult.ok) {
        vscode.window.showWarningMessage(
            `MetaML: Provider '${confirmedProviderId}' was bound to '${gap.activityId}', but the bridge request `
            + `failed - ${bridgeResult.message}. Use "MetaML: Bridge Twin Activity" to retry.`
        );
        await host.refresh();
        return;
    }

    const bridgeDecision = bridgeResult.data;
    const bridgeAccepted = bridgeDecision.approved || bridgeDecision.reason === ALREADY_FORWARDED_REASON;
    if (!bridgeAccepted) {
        vscode.window.showWarningMessage(
            `MetaML: Provider '${confirmedProviderId}' was bound to '${gap.activityId}', but the bridge was not `
            + `applied - ${bridgeDecision.reason ?? "Unknown reason"}.`
        );
        await host.refresh();
        return;
    }

    const executionResult = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `MetaML: Checking execution result for '${gap.activityId}'...`,
            cancellable: false,
        },
        async () => pollExecutionState(host, twinId, gap.activityId)
    );

    showExecutionResult(gap.activityId, bridgeDecision, executionResult);
    await host.refresh();
}

// Skip reason indicating the activity was already forwarded during the current visit.
const ALREADY_FORWARDED_REASON = "Activity event already forwarded to twin";

async function bridgeActivity(host: CommandHost, item?: TwinActivityItem): Promise<void> {
    if (!item) {
        vscode.window.showWarningMessage("Please select a Twin Activity in the MetaML Explorer to bridge toward automation.");
        return;
    }

    const { twinId, link } = item;
    const activityId = link.originalActivityId;

    const result = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `MetaML: Bridging Twin activity '${activityId}' toward automation...`,
            cancellable: false,
        },
        async () => {
            return host.client.bridgeActivity(twinId, activityId);
        }
    );

    if (!result.ok) {
        vscode.window.showErrorMessage(`MetaML: Bridge request failed for '${activityId}' - ${result.message}`);
        return;
    }

    const decision = result.data;
    const requestAccepted = decision.approved || decision.reason === ALREADY_FORWARDED_REASON;

    if (!requestAccepted) {
        vscode.window.showWarningMessage(
            `MetaML: Bridge not applied for activity '${activityId}' - ${decision.reason ?? "Unknown reason"}.`
        );
        await host.refresh();
        return;
    }

// Bridges activity and polls execution state to display output evidence in tree view.
    const executionResult = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `MetaML: Checking execution result for '${activityId}'...`,
            cancellable: false,
        },
        async () => pollExecutionState(host, twinId, activityId)
    );

    showExecutionResult(activityId, decision, executionResult);
    await host.refresh();
}

const EXECUTION_POLL_ATTEMPTS = 5;
const EXECUTION_POLL_DELAY_MS = 400;

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// Polls execution state until a terminal status (EXECUTED/FAILED) or max attempts are reached.
async function pollExecutionState(
    host: CommandHost,
    twinId: string,
    activityId: string
): Promise<WorkbenchResult<TwinActivityExecutionStateRecord> | undefined> {
    let last: WorkbenchResult<TwinActivityExecutionStateRecord> | undefined;
    for (let attempt = 0; attempt < EXECUTION_POLL_ATTEMPTS; attempt++) {
        last = await host.client.getActivityExecutionState(twinId, activityId);
        if (last.ok && (last.data.status === "EXECUTED" || last.data.status === "FAILED")) {
            return last;
        }
        if (attempt < EXECUTION_POLL_ATTEMPTS - 1) {
            await delay(EXECUTION_POLL_DELAY_MS);
        }
    }
    return last;
}

let executionChannel: vscode.OutputChannel | undefined;
function getExecutionChannel(): vscode.OutputChannel {
    if (!executionChannel) {
        executionChannel = vscode.window.createOutputChannel("MetaML Execution");
    }
    return executionChannel;
}

// Opens Camunda Cockpit in external browser for the running project.
function formatExecutionState(activityId: string, state: TwinActivityExecutionStateRecord): string {
    const lines = [
        `--- Twin Activity: ${activityId} ---`,
        `Agent:   ${state.agentName ?? "(none bound)"}`,
        `Status:  ${state.status}`,
    ];
    if (state.summary) {
        lines.push(`Summary: ${state.summary}`);
    }
    const outputEntries = Object.entries(state.output);
    if (outputEntries.length > 0) {
        lines.push("Output:");
        for (const [key, value] of outputEntries) {
            lines.push(`  ${key} = ${JSON.stringify(value)}`);
        }
    }
    return lines.join("\n");
}

function showExecutionResult(
    activityId: string,
    bridgeDecision: AgentDecisionRecord,
    executionResult: WorkbenchResult<TwinActivityExecutionStateRecord> | undefined
): void {
    if (!executionResult || !executionResult.ok) {
        // The bridge itself was accepted, but the execution-state read failed or never
        // completed - do not claim either success or failure past that point.
        const detail = executionResult && !executionResult.ok ? `: ${executionResult.message}` : "";
        vscode.window.showInformationMessage(
            `MetaML: Bridge accepted for activity '${activityId}'` +
                (bridgeDecision.agentName ? ` (agent on record: '${bridgeDecision.agentName}')` : "") +
                `. Could not confirm execution state${detail} - check the Workbench/Cockpit for the twin's automation output.`
        );
        return;
    }

    const state = executionResult.data;
    getExecutionChannel().appendLine(formatExecutionState(activityId, state));
    getExecutionChannel().show(true);

    if (state.status === "EXECUTED") {
        const outputPreview = Object.entries(state.output)
            .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
            .join(", ");
        vscode.window.showInformationMessage(
            `MetaML: '${activityId}' executed` +
                (state.agentName ? ` by '${state.agentName}'` : "") +
                (outputPreview ? ` - ${outputPreview}` : "") +
                ` (see 'MetaML Execution' output channel for full detail).`
        );
    } else if (state.status === "FAILED") {
        vscode.window.showErrorMessage(
            `MetaML: '${activityId}' automation failed to execute - see the Workbench/Cockpit for the recorded incident.`
        );
    } else {
        // BOUND or NOT_STARTED after polling: bridge was accepted, but automation genuinely has
        // not run (yet, or possibly at all, e.g. if the original hasn't reached this activity) -
        // do not claim execution happened.
        vscode.window.showWarningMessage(
            `MetaML: Bridge accepted for '${activityId}', but automation has not run yet (status: ${state.status}). ` +
                `Check again once the original process has progressed further.`
        );
    }
}
