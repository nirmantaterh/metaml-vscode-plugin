// Thin HTTP client over Workbench endpoints that already exist - this adds no backend capability.
// The Workbench binds to 127.0.0.1 with permitAll() and CSRF disabled, so no credentials are needed
// or possible from a local client. Uses the extension host's built-in fetch, so no HTTP dependency.
//
// Running/Stopped is derived from running-projects membership, not from /platform/info - that
// endpoint only exists in the camundademo template, not in a real generated project.

import { AgentDecisionRecord, ComponentCandidateRecord, GeneratedProjectInfo, LaunchedProject, ProcessModelSummary, TwinActivityExecutionStateRecord, TwinProcessRecord, WorkbenchResult } from "./model";

const PATHS = {
    generate: "/api/v1/wb/transmute/generate-project",
    launch: "/api/v1/wb/transmute/launch-project",
    stop: "/api/v1/wb/transmute/stop-project",
    running: "/api/v1/wb/transmute/running-projects",
    summaries: "/api/v1/wb/transmute/model/summaries",
    twins: "/api/v1/wb/transmute/twins",
    twin: "/api/v1/wb/transmute/twin",
    launchTwin: "/api/v1/wb/transmute/launch",
    connect: "/api/v1/wb/transmute/connect",
    evolve: "/api/v1/wb/transmute/evolve",
    integrationClaim: "/api/v1/wb/transmute/integration-claim",
    agents: "/api/v1/wb/transmute/agents",
    bridge: "/api/v1/wb/transmute/bridge",
} as const;


interface ApiResponseEnvelope<T> {
    message: string;
    data: T;
}

export class WorkbenchClient {
    constructor(private readonly baseUrl: string) {}

    async generateProject(modelId: string): Promise<WorkbenchResult<GeneratedProjectInfo>> {
        return this.postJson<GeneratedProjectInfo>(PATHS.generate, { modelId });
    }

    async launchProject(projectId: string): Promise<WorkbenchResult<LaunchedProject>> {
        return this.postJson<LaunchedProject>(PATHS.launch, { projectId });
    }

    /**
     * Note on 404: a 404 here means "no running generated project with this id" - i.e. it was
     * already stopped. Callers (commands.ts) must treat that as a benign, already-satisfied
     * request, not surface it as an error. See ApiResponse's `data: false` on this specific path.
     */
    async stopProject(projectId: string): Promise<WorkbenchResult<boolean>> {
        return this.postJson<boolean>(PATHS.stop, { projectId });
    }

    async getRunningProjects(): Promise<WorkbenchResult<LaunchedProject[]>> {
        return this.getJson<LaunchedProject[]>(PATHS.running);
    }

    async listModelSummaries(): Promise<WorkbenchResult<ProcessModelSummary[]>> {
        return this.getJson<ProcessModelSummary[]>(PATHS.summaries);
    }

    // The only way a Twin comes into existence - every other Twin call here acts on one that already
    // exists. Distinct from launchProject, which starts the generated app and creates no Twin.
    // No duplicate guard server-side: each call yields another independent Twin, so this is only ever
    // invoked from an explicit user action.
    async launchTwinProcess(modelId: string): Promise<WorkbenchResult<TwinProcessRecord>> {
        return this.postJson<TwinProcessRecord>(PATHS.launchTwin, { modelId });
    }

    // GET /api/v1/wb/transmute/twins?modelId=<modelId> - returns all twins for the model, empty array when none exist.
    async getTwinProcesses(modelId: string): Promise<WorkbenchResult<TwinProcessRecord[]>> {
        const encoded = encodeURIComponent(modelId);
        return this.getJson<TwinProcessRecord[]>(`${PATHS.twins}?modelId=${encoded}`);
    }

    // POST /api/v1/wb/transmute/integration-claim - claims an activity for component integration so
    // the backend's auto-bridge holds the twin at it instead of autonomously running its default
    // component the moment the original process reaches it. Must be called BEFORE the slow part of
    // the AI flow (inference + human confirmation), because the auto-bridge fires the instant the
    // activity is reached - there is no grace period to race. Released by the evolve that follows.
    async requestComponentIntegration(
        twinProcessId: string,
        activityId: string,
        activityInstanceId?: string
    ): Promise<WorkbenchResult<TwinProcessRecord>> {
        const body: Record<string, unknown> = { twinProcessId, activityId };
        if (activityInstanceId) {
            body.activityInstanceId = activityInstanceId;
        }
        return this.postJson<TwinProcessRecord>(PATHS.integrationClaim, body);
    }

    // POST /api/v1/wb/transmute/evolve - binds agentType to twin activity after governance check.
    // activityInstanceId is optional (Scope 6 identity fix): when supplied, it targets one
    // specific runtime sibling of a parallel multi-instance activity (WorkbenchController routes
    // to evolveActivity's 4-argument overload); omitted, existing single-instance behavior is
    // unchanged byte-for-byte - the field is only added to the request body when present.
    async evolveActivity(
        twinProcessId: string,
        activityId: string,
        agentType: string,
        activityInstanceId?: string
    ): Promise<WorkbenchResult<AgentDecisionRecord>> {
        const body: Record<string, unknown> = { twinProcessId, activityId, agentType };
        if (activityInstanceId) {
            body.activityInstanceId = activityInstanceId;
        }
        return this.postJson<AgentDecisionRecord>(PATHS.evolve, body);
    }

    // POST /api/v1/wb/transmute/connect - creates an ActivityLink between an original-process
    // activity and a twin-process activity, enabling subsequent evolve/bridge operations on it.
    // The backend (WorkbenchServiceImpl#connectActivity) validates both activity IDs against their
    // respective process definitions and enforces a one-to-one mapping. By convention, twin activity
    // IDs match original activity IDs (see EvolvePage.js#handleConnect, TwinModelGenerator).
    async connectActivity(
        twinProcessId: string,
        originalActivityId: string,
        twinActivityId: string
    ): Promise<WorkbenchResult<unknown>> {
        return this.postJson<unknown>(PATHS.connect, {
            twinProcessId,
            originalActivityId,
            twinActivityId,
        });
    }

    // GET /api/v1/wb/transmute/agents - queries candidate catalog from Node Manager.
    async listAgents(): Promise<WorkbenchResult<ComponentCandidateRecord[]>> {
        return this.getJson<ComponentCandidateRecord[]>(PATHS.agents);
    }

    // Advances one Twin activity explicitly, outside AutoBridgeTrigger's listener. Both ids are path
    // variables and the handler takes no body; the empty object only satisfies postJson's signature.
    //
    // A 200 proves the bridge request was ACCEPTED, never that the executor ran: the backend advances
    // the twin regardless of the AgentDecision it returns, and a failure in that step is logged onto
    // the twin's event log rather than reflected here. See commands.ts#bridgeActivity.
    async bridgeActivity(twinProcessId: string, activityId: string): Promise<WorkbenchResult<AgentDecisionRecord>> {
        const encodedTwin = encodeURIComponent(twinProcessId);
        const encodedActivity = encodeURIComponent(activityId);
        return this.postJson<AgentDecisionRecord>(`${PATHS.bridge}/${encodedTwin}/${encodedActivity}`, {});
    }

    // GET /api/v1/wb/transmute/twin/{twinProcessId}/activity/{activityId}/execution - read-only
    // snapshot of what the bound ComponentExecutor has actually produced for this activity, if
    // anything (WorkbenchService#getActivityExecutionState). Never mutates twin/process state -
    // safe to call repeatedly, including for polling right after bridgeActivity.
    async getActivityExecutionState(
        twinProcessId: string,
        activityId: string
    ): Promise<WorkbenchResult<TwinActivityExecutionStateRecord>> {
        const encodedTwin = encodeURIComponent(twinProcessId);
        const encodedActivity = encodeURIComponent(activityId);
        return this.getJson<TwinActivityExecutionStateRecord>(
            `${PATHS.twin}/${encodedTwin}/activity/${encodedActivity}/execution`
        );
    }

    private async postJson<T>(pathSuffix: string, body: unknown): Promise<WorkbenchResult<T>> {
        try {
            const response = await fetch(this.baseUrl + pathSuffix, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            return await this.toResult<T>(response);
        } catch (e) {
            return { ok: false, status: undefined, message: networkErrorMessage(e) };
        }
    }

    private async getJson<T>(pathSuffix: string): Promise<WorkbenchResult<T>> {
        try {
            const response = await fetch(this.baseUrl + pathSuffix, { method: "GET" });
            return await this.toResult<T>(response);
        } catch (e) {
            return { ok: false, status: undefined, message: networkErrorMessage(e) };
        }
    }

    private async toResult<T>(response: Response): Promise<WorkbenchResult<T>> {
        // Every endpoint in scope always returns a JSON ApiResponse body, including on 404/400/500
        // (message carries e.getMessage(), data carries whatever the failure path set - e.g.
        // `false` for a stop-project 404). We surface the raw body on failure too, since callers
        // (e.g. stop's 404/false case) need to distinguish "not found" from a genuine 500.
        let envelope: ApiResponseEnvelope<T>;
        try {
            envelope = (await response.json()) as ApiResponseEnvelope<T>;
        } catch {
            return {
                ok: false,
                status: response.status,
                message: `Workbench returned a non-JSON response (HTTP ${response.status})`,
            };
        }

        if (response.ok) {
            return { ok: true, data: envelope.data };
        }
        return { ok: false, status: response.status, message: envelope.message ?? `HTTP ${response.status}` };
    }
}

function networkErrorMessage(e: unknown): string {
    const msg = e instanceof Error ? e.message : String(e);
    return `Could not reach the Workbench: ${msg}`;
}
