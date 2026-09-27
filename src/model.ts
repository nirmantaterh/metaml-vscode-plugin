// Plain data types shared across the extension. Deliberately free of any `vscode` import so
// this file (and anything that only depends on it, like projectDetector.ts) can be unit tested
// without spinning up the Extension Development Host.

/** Identity read from a generated project's `.metaml-project.properties` file. */
export interface ProjectIdentity {
    /** Absolute path to the generated project's root directory. */
    rootPath: string;
    /** Absolute path to the `.metaml-project.properties` file itself. */
    sourceFile: string;
    /** Always present in a well-formed file; undefined only for a degraded/malformed entry. */
    processKey: string | undefined;
    /** Generated project ID, or fallback directory name for legacy projects. */
    projectId: string;
    /** Optional, only present if explicitly supplied at generation time. */
    displayName: string | undefined;
    /** ProcessModel ID this project was generated from, or null if unlinked to current session. */
    modelId: string | null;
    /** Set only when the properties file could not be parsed - see propertiesParser.ts. */
    parseError: string | undefined;
}

/** One discovered `.bpmn` file plus the process id it declares, used to pair proxy/twin. */
export interface BpmnFile {
    path: string;
    processId: string | undefined;
}

export interface ProcessInfo {
    proxyBpmn: BpmnFile | undefined;
    twinBpmn: BpmnFile | undefined;
    /** BPMN files that could not be confidently classified as proxy or twin - never guessed. */
    ambiguousBpmns: BpmnFile[];
}

/** Categorized Java source files for a generated project. */
export interface ComponentBuckets {
    twinFiles: string[];
    mainFiles: string[];
    messagingFiles: string[];
    statusFiles: string[];
}

export interface DiscoveredProject {
    identity: ProjectIdentity;
    processes: ProcessInfo;
    components: ComponentBuckets;
}

export type RunStatus = "running" | "stopped" | "unknown";

/** Mirrors the Workbench's `LaunchedProject` record exactly (see WorkbenchClient). */
export interface LaunchedProject {
    projectId: string;
    processKey: string;
    port: number;
    launchedAt: string;
    modelId: string | null;
    displayName: string | null;
    /** Backend-authoritative Target Platform URL; absent for older Workbench versions. */
    targetPlatformUrl?: string;
}

/** Response from POST /api/v1/wb/transmute/generate-project. */
export interface GeneratedProjectInfo {
    projectId: string;
    directory: string;
    processKey: string;
    displayName: string | null;
}

/** Summary of a saved process model from GET /api/v1/wb/transmute/model/summaries. */
export interface ProcessModelSummary {
    id: string;
    name: string;
    projectId: string | null;
    projectDisplayName: string | null;
    processKey: string | null;
}

// Mirrors backend ActivityLink.
export interface ActivityLinkRecord {
    originalActivityId: string;
    twinActivityId: string;
}

// Mirrors backend TwinProcess.
export interface TwinProcessRecord {
    id: string;
    modelId: string;
    projectId: string;
    status: string | null;
    launchedAt: string | null;
    activityLinks?: ActivityLinkRecord[];
}

export type WorkbenchResult<T> =
    | { ok: true; data: T }
    | { ok: false; status: number | undefined; message: string };

// Mirrors backend AgentDecision DTO (POST /api/v1/wb/transmute/evolve).
export interface AgentDecisionRecord {
    agentType: string;
    approved: boolean;
    agentName: string | null;
    reason: string | null;
    riskFlagged?: boolean;
    governanceDecision?: string | null;
}

// Mirrors backend AgentAvailabilityResult DTO (GET /api/v1/wb/transmute/agents).
export interface ComponentCandidateRecord {
    agentType: string;
    agentName: string;
    description: string;
    capabilities: string[];
    outputs?: Record<string, unknown>;
}

/** Mirrors backend TwinActivityExecutionState DTO. */
export interface TwinActivityExecutionStateRecord {
    activityId: string;
    twinActivityId: string | null;
    agentName: string | null;
    status: "NOT_STARTED" | "BOUND" | "EXECUTED" | "FAILED";
    summary: string | null;
    output: Record<string, unknown>;
    /** Active runtime instances for parallel multi-instance activities. */
    activeInstances: ActiveRuntimeInstanceRecord[];
}

/** Mirrors backend ActiveRuntimeInstance. loopCounter is display-only disambiguation - never an
 * alternative identity; callers must round-trip activityInstanceId itself. */
export interface ActiveRuntimeInstanceRecord {
    activityInstanceId: string;
    loopCounter: number | null;
}

// MetaML Scope 6, Phase 6. Mirrors backend CapabilityContract - identity/shape only, never a
// business value: name/type declarations, not values (see CapabilityContract.java).
export interface CapabilityContractRecord {
    capabilityId: string | null;
    requiredInputs: { name: string; type: string; required: boolean }[];
    producedOutputs: { name: string; type: string; required: boolean }[];
    executionMode: string;
    constraints: Record<string, unknown>;
    governanceLabels: string[];
}

// Mirrors backend CapabilityGap (GET/POST /api/v1/capability-gaps...). availableInputs is
// name -> IoType only, never a value (section 7).
export interface CapabilityGapRecord {
    gapId: string;
    processDefinitionId: string;
    activityId: string;
    activityInstanceId: string | null;
    loopCounter: number | null;
    processInstanceId: string | null;
    requiredContract: CapabilityContractRecord;
    availableInputs: Record<string, string>;
    candidateProviderIds: string[];
    tenantId: string | null;
    origin: string;
    status: "OPEN" | "RECOMMENDED" | "APPROVED" | "BOUND" | "RESOLVED" | "REJECTED" | "EXPIRED";
    detectedAt: string;
    lastTransitionAt: string;
    approvalId: string | null;
    boundProviderId: string | null;
}

// Mirrors backend CapabilityGapRecommendation (POST .../capability-gaps/{gapId}/recommend). The
// deterministic, CapabilitySatisfaction-backed candidate set an AI decision is constrained to -
// identity only (recommendedProviderId), never a business value.
export interface CapabilityGapRecommendationRecord {
    gapId: string;
    recommendedProviderId: string | null;
    rationale: string;
    confidence: number;
    alternatives: string[];
    status: "RECOMMENDED" | "NO_SUITABLE_PROVIDER" | "AMBIGUOUS";
}
