// Command handlers wiring tree selection -> WorkbenchClient calls, plus the specific
// success/failure UX for each REST outcome traced against the real Workbench contract.

import * as vscode from "vscode";
import { AgentDecisionRecord, DiscoveredProject, RunStatus, TwinActivityExecutionStateRecord, WorkbenchResult } from "./model";
import { WorkbenchClient } from "./workbenchClient";
import { ProjectItem, TwinActivityItem, TwinProcessItem } from "./explorerTreeProvider";
import {
    AiDecisionProvider,
    CatalogSemanticAiProvider,
    OllamaAiDecisionProvider,
    validateAiDecision,
} from "./aiDecisionService";


export interface CommandHost {
    getProjects(): DiscoveredProject[];
    getStatus(projectId: string): RunStatus;
    setStatus(projectId: string, status: RunStatus): void;
    getPort(projectId: string): number | undefined;
    setPort(projectId: string, port: number | undefined): void;
    refresh(additionalRoot?: string): Promise<void>;
    client: WorkbenchClient;

    /**
     * Reentrancy guard for launch/stop, keyed by projectId. Two quick Launch clicks fire two
     * concurrent requests, and the backend stops any existing process before starting a fresh one -
     * so the second call kills the first call's child process and the first reports a failure for an
     * operation that actually succeeded. This only stops the overlapping request being issued.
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
        vscode.commands.registerCommand("metaml.refresh", () => host.refresh()),
        vscode.commands.registerCommand("metaml.openFile", (filePath: string) => openFile(filePath)),
        vscode.commands.registerCommand("metaml.evolveActivity", (item?: TwinActivityItem) => evolveActivity(host, item)),
        vscode.commands.registerCommand("metaml.aiIntegrateActivity", (item?: TwinActivityItem | TwinProcessItem) => aiIntegrateActivity(host, item)),
        vscode.commands.registerCommand("metaml.bridgeActivity", (item?: TwinActivityItem) => bridgeActivity(host, item)),
        vscode.commands.registerCommand("metaml.connectActivity", (item?: TwinProcessItem) => connectActivity(host, item))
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

// Creates the original + Twin process-instance pair for the selected project's model - the step
// between launching the Target Platform and everything the Twin Processes subtree can do.
// Offered only on a running project because modelId comes from the running-projects response: a
// stopped project has none, and guessing would risk creating a Twin for an unrelated model.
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
    vscode.window.showInformationMessage(
        `MetaML: launched Twin process '${twin.id}' (status ${twin.status ?? "UNKNOWN"}) for model ${modelId}. ` +
            `Expand "Twin Processes" to connect an activity.`
    );
    // Existing discovery path: the tree re-reads twins per model on refresh, so the new Twin shows
    // up through the same mechanism as any other, with no tree changes needed here.
    await host.refresh();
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

// Connect an original-process activity to its twin counterpart. This is the generic missing step
// that makes Scope 6 work across arbitrary processes: by convention, twin activity IDs match
// original activity IDs (TwinModelGenerator preserves the id), so the same id is used for both.
// The backend validates both IDs against their respective process definitions and enforces a
// one-to-one mapping, so invalid or duplicate connect attempts fail with a clear message. No
// process-specific logic is involved.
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
            // By convention, twin activity IDs match original activity IDs.
            return host.client.connectActivity(twinProcessId, trimmedId, trimmedId);
        }
    );

    if (result.ok) {
        vscode.window.showInformationMessage(
            `MetaML: Activity '${trimmedId}' connected to twin process. It is now available for component integration.`
        );
        await host.refresh();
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
        // Generalized path: user invokes AI Integrate directly on a Twin Process. Prompt for the
        // activity ID, auto-connect it (the backend validates against the process definition), then
        // proceed with the normal AI evaluation flow. This is what makes Scope 6 work for any
        // process — no pre-connected activities required.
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
            // Auto-connect: by convention, twin activity IDs match original IDs.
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
        }
    } else {
        vscode.window.showWarningMessage("Please select a Twin Activity or Twin Process in the MetaML Explorer.");
        return;
    }

    // Runtime instance discovery (Scope 6 identity fix): evolveActivity's legacy 3-arg overload
    // resolves "the" runtime visit via the backend's currentVisitId() heuristic (most-recently-
    // started still-active visit) - it cannot deterministically target one sibling of a parallel
    // multi-instance activity. Discover live siblings via the same read-only execution-state
    // endpoint the UI already polls after Bridge, and let the user pick one only when there is a
    // genuine choice to make. Read-only and best-effort: any failure here (including the endpoint
    // being unreachable) falls back to zero known instances, i.e. exactly today's behavior - it
    // never blocks the AI-integrate flow on this discovery step.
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

    // Claim the activity for integration BEFORE the slow part of this flow. The backend's
    // auto-bridge binds its own default component and runs the activity the instant the original
    // process reaches it - there is no grace period to race, and evolution is only legal once the
    // activity HAS been reached, so without this claim the default component would always be the
    // one that actually executed and the AI's choice could never take effect. Best-effort: if the
    // claim fails (older backend, twin already ended) the flow continues exactly as before rather
    // than blocking integration on it.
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

            // Binding alone does not run anything: evolveActivity only records WHICH component is
            // bound. Carry the same action through the rest of the chain - bridge the activity to
            // the Twin, then read the Twin's own execution state - so "AI Integrate Component"
            // actually reaches the bound ComponentExecutor instead of stopping at the binding and
            // leaving the user to discover a separate Bridge command. Deliberately reuses the very
            // same bridge call, poll, and renderer the standalone Bridge command uses, so nothing
            // is claimed here that that command would not also have shown.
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

// The reason string bridgeOnce() returns when this activity was already evolved (by a prior
// Evolve / AI Integrate call) for the current visit. WorkbenchServiceImpl#bridgeAndAdvance still
// attempts to advance the twin toward automation in this case - it is the expected outcome of the
// intended "integrate, then bridge" flow, not a failure - so it must be distinguished from every
// other skip reason (not connected, not yet reached, already in flight), which mean nothing was
// attempted at all. Must match WorkbenchServiceImpl#bridgeOnce's literal string exactly.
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

    // The bridge request was accepted - but per workbenchClient.ts#bridgeActivity's own
    // documented reasoning, that alone does not prove the bound ComponentExecutor actually ran.
    // Independently check the Twin's own execution state (real process variables, not the bridge
    // response) before saying anything about execution or output.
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

// Bridging drives the twin synchronously through its automation task on the backend (see
// WorkbenchServiceImpl#bridgeAndAdvance / #advanceTwinActivity), so by the time bridgeActivity's
// own HTTP response has returned, execution has normally already happened or failed - this is a
// small, bounded safety margin for request/response timing, not a substitute for that
// synchronicity, and not a mechanism of its own: it only re-reads the same read-only endpoint.
// Stops as soon as a terminal status (EXECUTED/FAILED) is observed, or once attempts are
// exhausted - never polls indefinitely.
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

// Renders exactly what getActivityExecutionState returned - real bound agent, real derived
// status, and the real output map a ComponentExecutor's own AutomationResult produced. Never
// invents or backfills a field (e.g. a made-up "executor" line): if an executor identity is
// present it is because the executor itself put it in its own output map, same as any other key.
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
