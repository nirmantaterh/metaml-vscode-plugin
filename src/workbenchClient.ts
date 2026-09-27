// HTTP client communicating with local Workbench REST API endpoints using the extension host fetch API.

import { AgentDecisionRecord, CapabilityGapRecommendationRecord, CapabilityGapRecord, ComponentCandidateRecord, GeneratedProjectInfo, LaunchedProject, ProcessModelSummary, TwinActivityExecutionStateRecord, TwinProcessRecord, WorkbenchResult } from "./model";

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
    // MetaML Scope 6, Phase 6. Mirrors WorkbenchUrlMapping.CAPABILITY_GAPS - not under /wb, since
    // the backend already exposes this as its own top-level boundary (CapabilityGapController).
    capabilityGaps: "/api/v1/capability-gaps",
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

    /** Treats 404 as benign (project already stopped), returning { ok: true, data: false }. */
    async stopProject(projectId: string): Promise<WorkbenchResult<boolean>> {
        return this.postJson<boolean>(PATHS.stop, { projectId });
    }

    async getRunningProjects(): Promise<WorkbenchResult<LaunchedProject[]>> {
        return this.getJson<LaunchedProject[]>(PATHS.running);
    }

    async listModelSummaries(): Promise<WorkbenchResult<ProcessModelSummary[]>> {
        return this.getJson<ProcessModelSummary[]>(PATHS.summaries);
    }

    // Starts a new TwinProcess instance for the model; distinct from launching target harness app.
    async launchTwinProcess(modelId: string): Promise<WorkbenchResult<TwinProcessRecord>> {
        return this.postJson<TwinProcessRecord>(PATHS.launchTwin, { modelId });
    }

    // GET /api/v1/wb/transmute/twins?modelId=<modelId> - returns all twins for the model, empty array when none exist.
    async getTwinProcesses(modelId: string): Promise<WorkbenchResult<TwinProcessRecord[]>> {
        const encoded = encodeURIComponent(modelId);
        return this.getJson<TwinProcessRecord[]>(`${PATHS.twins}?modelId=${encoded}`);
    }

    // Claims activity before agent inference to prevent auto-bridge from advancing default components.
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

    // Binds agentType to activity; optional activityInstanceId targets parallel multi-instance siblings.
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
    // activity and a twin-process activity. The backend validates both activity IDs against
    // their respective process definitions and enforces a one-to-one mapping.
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

    // Advances one Twin activity explicitly, outside AutoBridgeTrigger's listener.
    // A 200 response indicates the bridge request was accepted by the backend.
    async bridgeActivity(twinProcessId: string, activityId: string): Promise<WorkbenchResult<AgentDecisionRecord>> {
        const encodedTwin = encodeURIComponent(twinProcessId);
        const encodedActivity = encodeURIComponent(activityId);
        return this.postJson<AgentDecisionRecord>(`${PATHS.bridge}/${encodedTwin}/${encodedActivity}`, {});
    }

    // Read-only query returning component execution evidence; safe for polling after activity bridging.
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

    // ---- MetaML Scope 6, Phase 6: the CapabilityGap lifecycle boundary. Every method here is a
    // thin pass-through to the existing backend endpoints (CapabilityGapController) - no new
    // client-side evolution or selection logic, only the HTTP calls the P6 command flow chains
    // together (list/get -> recommend -> approve -> bind -> bridge, same as the rest of this
    // client). ----

    // GET /api/v1/capability-gaps?tenantId=... - lists gaps, optionally scoped to a tenant.
    async listCapabilityGaps(tenantId?: string): Promise<WorkbenchResult<CapabilityGapRecord[]>> {
        const suffix = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
        return this.getJson<CapabilityGapRecord[]>(`${PATHS.capabilityGaps}${suffix}`);
    }

    async getCapabilityGap(gapId: string): Promise<WorkbenchResult<CapabilityGapRecord>> {
        return this.getJson<CapabilityGapRecord>(`${PATHS.capabilityGaps}/${encodeURIComponent(gapId)}`);
    }

    // POST .../{gapId}/recommend - OPEN -> RECOMMENDED. Runs the existing, deterministic,
    // CapabilitySatisfaction-backed recommender against the live catalog; this is the
    // catalog-constrained candidate set an AI decision is built from (section 4), not a second
    // selection mechanism.
    async recommendCapabilityGap(gapId: string): Promise<WorkbenchResult<CapabilityGapRecommendationRecord>> {
        return this.postJson<CapabilityGapRecommendationRecord>(
            `${PATHS.capabilityGaps}/${encodeURIComponent(gapId)}/recommend`,
            {}
        );
    }

    // POST .../{gapId}/approve?tenantId=... - RECOMMENDED -> APPROVED (or REJECTED/pending
    // approval), through the existing governance/PolicyDecisionEngine/ApprovalService gate.
    async approveCapabilityGap(gapId: string, tenantId: string): Promise<WorkbenchResult<AgentDecisionRecord>> {
        return this.postJson<AgentDecisionRecord>(
            `${PATHS.capabilityGaps}/${encodeURIComponent(gapId)}/approve?tenantId=${encodeURIComponent(tenantId)}`,
            {}
        );
    }

    // POST .../{gapId}/reject?reason=... - RECOMMENDED -> REJECTED, for an explicit human decline.
    async rejectCapabilityGap(gapId: string, reason?: string): Promise<WorkbenchResult<CapabilityGapRecord>> {
        const suffix = reason ? `?reason=${encodeURIComponent(reason)}` : "";
        return this.postJson<CapabilityGapRecord>(`${PATHS.capabilityGaps}/${encodeURIComponent(gapId)}/reject${suffix}`, {});
    }

    // POST .../{gapId}/bind - APPROVED -> BOUND. Passing confirmedProviderId carries an
    // AI-recommended, human-confirmed provider id into the existing bind lifecycle step; the
    // backend independently re-validates it against the live catalog and CapabilitySatisfaction
    // before ever binding (section 7) - omitting it falls back to the backend's own deterministic
    // recommender-driven bind, unchanged.
    async bindCapabilityGap(gapId: string, confirmedProviderId?: string): Promise<WorkbenchResult<AgentDecisionRecord>> {
        return this.postJson<AgentDecisionRecord>(
            `${PATHS.capabilityGaps}/${encodeURIComponent(gapId)}/bind`,
            confirmedProviderId ? { confirmedProviderId } : {}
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
        // Every endpoint returns a JSON ApiResponse body, including on 404/400/500
        // (message carries error details, data carries payload if present).
        // Raw body is returned on failure so callers can inspect error status codes.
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
