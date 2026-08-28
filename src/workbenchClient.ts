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

import { LaunchedProject, WorkbenchResult } from "./model";

const PATHS = {
    launch: "/api/v1/wb/transmute/launch-project",
    stop: "/api/v1/wb/transmute/stop-project",
    running: "/api/v1/wb/transmute/running-projects",
} as const;

interface ApiResponseEnvelope<T> {
    message: string;
    data: T;
}

export class WorkbenchClient {
    constructor(private readonly baseUrl: string) {}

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
