// Thin HTTP client for the three Workbench endpoints this extension reuses. No new backend
// capability is introduced anywhere here - every call below hits an endpoint that already exists
// and is already load-bearing in production:
//
//   POST {base}/api/v1/wb/transmute/launch-project   {projectId}  -> LaunchedProject
//   POST {base}/api/v1/wb/transmute/stop-project     {projectId}  -> boolean
//   GET  {base}/api/v1/wb/transmute/running-projects              -> LaunchedProject[]
//
// The Workbench binds only to 127.0.0.1 with permitAll()+CSRF disabled (WebSecurityConfig), so no
// auth/credentials are needed or possible from a local client. Uses the global `fetch` built into
// the VS Code extension host's Node runtime - no HTTP dependency required.
//
// GET /api/v1/platform/info is deliberately NOT used anywhere in this client: it only exists in
// the templates/camundademo template, which is not the Workbench's live-configured generation
// template, so a real generated project has no such endpoint. Running/Stopped status is derived
// entirely from running-projects membership - see explorerTreeProvider.ts / commands.ts.

import { AgentDecisionRecord, ComponentCandidateRecord, GeneratedProjectInfo, LaunchedProject, ProcessModelSummary, TwinActivityExecutionStateRecord, TwinProcessRecord, WorkbenchResult } from "./model";

const PATHS = {
    generate: "/api/v1/wb/transmute/generate-project",
    launch: "/api/v1/wb/transmute/launch-project",
    stop: "/api/v1/wb/transmute/stop-project",
    running: "/api/v1/wb/transmute/running-projects",
    summaries: "/api/v1/wb/transmute/model/summaries",
    twins: "/api/v1/wb/transmute/twins",
    twin: "/api/v1/wb/transmute/twin",
    evolve: "/api/v1/wb/transmute/evolve",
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

    // GET /api/v1/wb/transmute/twins?modelId=<modelId> - returns all twins for the model, empty array when none exist.
    async getTwinProcesses(modelId: string): Promise<WorkbenchResult<TwinProcessRecord[]>> {
        const encoded = encodeURIComponent(modelId);
        return this.getJson<TwinProcessRecord[]>(`${PATHS.twins}?modelId=${encoded}`);
    }

    // POST /api/v1/wb/transmute/evolve - binds agentType to twin activity after governance check.
    async evolveActivity(
        twinProcessId: string,
        activityId: string,
        agentType: string
    ): Promise<WorkbenchResult<AgentDecisionRecord>> {
        return this.postJson<AgentDecisionRecord>(PATHS.evolve, {
            twinProcessId,
            activityId,
            agentType,
        });
    }

    // GET /api/v1/wb/transmute/agents - queries candidate catalog from Node Manager.
    async listAgents(): Promise<WorkbenchResult<ComponentCandidateRecord[]>> {
        return this.getJson<ComponentCandidateRecord[]>(PATHS.agents);
    }

    // POST /api/v1/wb/transmute/bridge/{twinProcessId}/{activityId} - explicitly forwards/advances
    // a single Twin activity outside of AutoBridgeTrigger's own listener (which only reacts to the
    // ORIGINAL process moving on its own). Both ids are path variables; the backend handler
    // (WorkbenchController#bridgeActivityEvent -> WorkbenchServiceImpl#bridgeActivityEvent) takes
    // no request body, so an empty object is sent purely to satisfy postJson's signature - Spring
    // ignores it since there is no @RequestBody parameter on that handler.
    //
    // IMPORTANT - what a 200 here does and does NOT prove: WorkbenchServiceImpl#bridgeAndAdvance
    // always attempts to advance the twin's token toward its automation task after this call
    // (via advanceTwinActivity), REGARDLESS of the AgentDecision it returns - including the
    // expected case where this activity was already evolved by a prior evolveActivity() call,
    // where the decision comes back `approved: false, reason: "Activity event already forwarded
    // to twin"` even though the twin is still advanced. Conversely, if that advance step itself
    // fails, the failure is caught and logged server-side (onto the twin's own event log) rather
    // than reflected in this response. So this method - and any caller of it - can only ever
    // confirm the bridge REQUEST was accepted, never that the bound ComponentExecutor actually
    // ran. See commands.ts#bridgeActivity for how the UI is worded to reflect exactly this.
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
