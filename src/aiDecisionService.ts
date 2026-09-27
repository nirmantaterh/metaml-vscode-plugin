// Grounded AI component evaluation over registered MetaML candidates, constrained by candidate validation and human confirmation.

export interface ComponentCandidate {
    agentType: string;
    agentName: string;
    description: string;
    capabilities: string[];
    outputs?: Record<string, unknown>;
}

// MetaML Scope 6, Phase 6: the identity-oriented context for a CapabilityGap-sourced AI decision
// (section 4/5). Every field is identity/shape only - name/type declarations and provider ids -
// never a business value, mirroring CapabilityGap.java/CapabilityContract.java. candidateProviderIds
// is the catalog-constrained set (from the existing deterministic recommend() step) the AI must
// choose within; it must never be asked to, or allowed to, invent a provider outside this set.
export interface CapabilityGapContext {
    gapId: string;
    capabilityId?: string | null;
    requiredOutputs: { name: string; type: string }[];
    requiredInputs: { name: string; type: string }[];
    availableInputs: Record<string, string>;
    candidateProviderIds: string[];
}

// A request represents exactly one decision source: userIntent (free-form human natural language)
// OR capabilityGap (a platform-detected, catalog-constrained gap) - never both, never neither. See
// buildAiDecisionRequest's guard, the single place this invariant is enforced.
export interface AiDecisionRequest {
    activityId: string;
    activityName?: string;
    processKey?: string;
    userIntent?: string;
    capabilityGap?: CapabilityGapContext;
    candidateCatalog: ComponentCandidate[];
}

// The one place an AiDecisionRequest is assembled from either source, so "exactly one of
// userIntent/capabilityGap" is enforced once rather than at every call site.
export function buildAiDecisionRequest(
    base: Omit<AiDecisionRequest, "userIntent" | "capabilityGap">,
    source: { userIntent: string } | { capabilityGap: CapabilityGapContext }
): AiDecisionRequest {
    if ("userIntent" in source) {
        return { ...base, userIntent: source.userIntent };
    }
    return { ...base, capabilityGap: source.capabilityGap };
}

export interface AiDecisionResult {
    status: "RECOMMENDED" | "NO_SUITABLE_CANDIDATE" | "AMBIGUOUS";
    recommendedAgentType: string | null;
    reason: string;
    confidence?: number;
    candidateAlternatives?: string[];
    // MetaML Scope 6, Phase 6. Populated only for a capabilityGap-sourced decision: the specific
    // provider instance id (== candidate.agentName) selected from candidateGap.candidateProviderIds,
    // never invented. This - not recommendedAgentType - is what CapabilityGapService.bind(gapId, ...)
    // needs, since a gap is resolved by provider instance, not merely by family/type.
    recommendedProviderId?: string | null;
}

export interface AiDecisionProvider {
    evaluate(request: AiDecisionRequest): Promise<AiDecisionResult>;
}

// Validates raw AI response against the candidate catalog (fails closed on non-matching or unknown candidates).
export function validateAiDecision(
    raw: unknown,
    validCandidates: ComponentCandidate[]
): { valid: true; decision: AiDecisionResult } | { valid: false; error: string } {
    if (!raw || typeof raw !== "object") {
        return { valid: false, error: "AI response is not a valid JSON object." };
    }

    const obj = raw as Record<string, unknown>;
    const status = obj.status;
    const reason = typeof obj.reason === "string" ? obj.reason.trim() : "";

    if (status !== "RECOMMENDED" && status !== "NO_SUITABLE_CANDIDATE" && status !== "AMBIGUOUS") {
        return { valid: false, error: `Invalid AI decision status: '${status}'.` };
    }

    if (!reason) {
        return { valid: false, error: "AI decision missing explanation / reason." };
    }

    if (status === "NO_SUITABLE_CANDIDATE") {
        return {
            valid: true,
            decision: {
                status: "NO_SUITABLE_CANDIDATE",
                recommendedAgentType: null,
                reason,
                candidateAlternatives: Array.isArray(obj.candidateAlternatives)
                    ? (obj.candidateAlternatives.filter((c) => typeof c === "string") as string[])
                    : [],
            },
        };
    }

    if (status === "AMBIGUOUS") {
        return {
            valid: true,
            decision: {
                status: "AMBIGUOUS",
                recommendedAgentType: typeof obj.recommendedAgentType === "string" ? obj.recommendedAgentType : null,
                reason,
                candidateAlternatives: Array.isArray(obj.candidateAlternatives)
                    ? (obj.candidateAlternatives.filter((c) => typeof c === "string") as string[])
                    : [],
            },
        };
    }

    const recommendedType = typeof obj.recommendedAgentType === "string" ? obj.recommendedAgentType.trim() : "";
    if (!recommendedType) {
        return { valid: false, error: "AI recommended status is RECOMMENDED but recommendedAgentType is empty." };
    }

    const matchingCandidate = validCandidates.find(
        (c) =>
            c.agentType.toLowerCase() === recommendedType.toLowerCase() ||
            c.agentName.toLowerCase() === recommendedType.toLowerCase()
    );
    if (!matchingCandidate) {
        return {
            valid: false,
            error: `Candidate validation failed: Recommended agent type '${recommendedType}' is NOT present in the verified candidate catalog.`,
        };
    }

    return {
        valid: true,
        decision: {
            status: "RECOMMENDED",
            recommendedAgentType: matchingCandidate.agentType,
            reason,
            confidence: typeof obj.confidence === "number" ? obj.confidence : undefined,
            candidateAlternatives: Array.isArray(obj.candidateAlternatives)
                ? (obj.candidateAlternatives.filter((c) => typeof c === "string") as string[])
                : [],
        },
    };
}

// MetaML Scope 6, Phase 6: validates a raw AI response for a CapabilityGap decision against
// candidateProviderIds - the catalog-constrained set the existing recommend() step (deterministic,
// CapabilitySatisfaction-backed) already computed. Fails closed exactly like validateAiDecision: any
// providerId not in that set is rejected here, in the client, before the human ever sees it to
// confirm - and CapabilityGapService.bind(gapId, confirmedProviderId) independently re-validates
// again server-side regardless (section 7), so an id can never reach evolveActivity on the strength
// of client-side trust alone.
export function validateAiDecisionForCapabilityGap(
    raw: unknown,
    candidateProviderIds: string[],
    candidateCatalog: ComponentCandidate[]
): { valid: true; decision: AiDecisionResult } | { valid: false; error: string } {
    if (!raw || typeof raw !== "object") {
        return { valid: false, error: "AI response is not a valid JSON object." };
    }

    const obj = raw as Record<string, unknown>;
    const status = obj.status;
    const reason = typeof obj.reason === "string" ? obj.reason.trim() : "";

    if (status !== "RECOMMENDED" && status !== "NO_SUITABLE_CANDIDATE" && status !== "AMBIGUOUS") {
        return { valid: false, error: `Invalid AI decision status: '${status}'.` };
    }
    if (!reason) {
        return { valid: false, error: "AI decision missing explanation / reason." };
    }

    if (status !== "RECOMMENDED") {
        return {
            valid: true,
            decision: {
                status,
                recommendedAgentType: null,
                recommendedProviderId: null,
                reason,
                candidateAlternatives: candidateProviderIds,
            },
        };
    }

    // Accept either a direct providerId or an agentType the model echoed back, resolved through the
    // candidate list actually offered - never a name the model invented. Reads the normalized
    // AiDecisionResult shape (recommendedProviderId/recommendedAgentType) that both AiDecisionProvider
    // implementations return, falling back to the raw Ollama field names for direct callers.
    const rawProviderId = typeof obj.recommendedProviderId === "string" ? obj.recommendedProviderId.trim()
        : (typeof obj.providerId === "string" ? obj.providerId.trim() : "");
    const rawAgentType = typeof obj.recommendedAgentType === "string" ? obj.recommendedAgentType.trim()
        : (typeof obj.agentType === "string" ? obj.agentType.trim() : "");

    let matched = candidateCatalog.find(
        (c) => candidateProviderIds.includes(c.agentName) && c.agentName.toLowerCase() === rawProviderId.toLowerCase()
    );
    if (!matched && rawAgentType) {
        matched = candidateCatalog.find(
            (c) => candidateProviderIds.includes(c.agentName) && c.agentType.toLowerCase() === rawAgentType.toLowerCase()
        );
    }

    if (!matched) {
        return {
            valid: false,
            error: `Candidate validation failed: AI response ('${rawProviderId || rawAgentType}') does not match `
                + `any provider in the gap's catalog-constrained candidate set [${candidateProviderIds.join(", ")}].`,
        };
    }

    return {
        valid: true,
        decision: {
            status: "RECOMMENDED",
            recommendedAgentType: matched.agentType,
            recommendedProviderId: matched.agentName,
            reason,
            confidence: typeof obj.confidence === "number" ? obj.confidence : undefined,
            candidateAlternatives: candidateProviderIds.filter((id) => id !== matched!.agentName),
        },
    };
}

/**
 * Standard candidate catalog matching the real registered MetaML Node Manager agents.
 */
export function getStandardCandidateCatalog(): ComponentCandidate[] {
    return [
        {
            agentType: "validator",
            agentName: "validator-agent-01",
            description: "Default schema, payload integrity, and consistency validator agent.",
            capabilities: ["validation", "verification", "schema checking", "integrity", "format compliance"],
            outputs: {},
        },
        {
            agentType: "credit-risk-assessor",
            agentName: "credit-risk-agent-01",
            description: "Financial credit risk, compliance flagging, and transactional risk assessment agent.",
            capabilities: ["risk assessment", "credit check", "compliance risk", "fraud detection", "scoring", "risk flagging"],
            outputs: { riskFlagged: true },
        },
        {
            agentType: "data-enricher",
            agentName: "data-enricher-agent-01",
            description: "Contextual data augmentation, profile enrichment, and metadata lookup agent.",
            capabilities: ["data enrichment", "context lookup", "profile augmentation", "attribute population", "enrichment"],
            outputs: {},
        },
        {
            agentType: "recommender",
            agentName: "recommender-agent-01",
            description: "Decision support, workflow recommendation, and next-best-action recommendation agent.",
            capabilities: ["recommendation", "decision support", "next-best-action", "optimization", "action suggestion"],
            outputs: {},
        },
        {
            agentType: "notifier",
            agentName: "notifier-agent-01",
            description: "External alert dispatch, stakeholder messaging, and event notification agent.",
            capabilities: ["notification", "alerting", "messaging", "email dispatch", "event broadcast"],
            outputs: {},
        },
    ];
}

/**
 * Semantic capability reasoning provider that evaluates intent, activity context, and available candidates.
 */
export class CatalogSemanticAiProvider implements AiDecisionProvider {
    async evaluate(request: AiDecisionRequest): Promise<AiDecisionResult> {
        // MetaML Scope 6, Phase 6: a capabilityGap-sourced request has no free-text userIntent to
        // score against - it derives an equivalent search string from the gap's own identity
        // (capabilityId + required output names), and is restricted to only the candidates the
        // existing recommend() step already found catalog-constrained/satisfying (section 4), never
        // scored against the full candidate catalog.
        const gap = request.capabilityGap;
        const searchCatalog = gap
            ? request.candidateCatalog.filter((c) => gap.candidateProviderIds.includes(c.agentName))
            : request.candidateCatalog;
        const derivedIntent = gap
            ? [gap.capabilityId, ...gap.requiredOutputs.map((o) => o.name)].filter(Boolean).join(" ")
            : (request.userIntent ?? "");

        const intentLower = derivedIntent.toLowerCase().trim();
        const activityLower = `${request.activityId} ${request.activityName ?? ""} ${request.processKey ?? ""}`.toLowerCase();
        const fullContext = `${intentLower} ${activityLower}`;

        if (!intentLower) {
            return {
                status: "NO_SUITABLE_CANDIDATE",
                recommendedAgentType: null,
                recommendedProviderId: null,
                reason: gap
                    ? "Capability gap has no required outputs to match against."
                    : "User intent was empty. Please provide a description of the desired capability.",
            };
        }

        // Score each available candidate based on semantic overlap with capabilities and descriptions
        const scoredCandidates = searchCatalog.map((candidate) => {
            let score = 0;
            const matchedCapabilities: string[] = [];

            for (const cap of candidate.capabilities) {
                const capTokens = cap.toLowerCase().split(/\s+/);
                const matchesIntent = capTokens.some((tok) => tok.length > 3 && intentLower.includes(tok));
                const matchesFull = capTokens.some((tok) => tok.length > 3 && fullContext.includes(tok));

                if (matchesIntent) {
                    score += 4;
                    matchedCapabilities.push(cap);
                } else if (matchesFull) {
                    score += 1;
                    matchedCapabilities.push(cap);
                }
            }

            // Keyword boosts for specific semantic domains
            if (candidate.agentType === "credit-risk-assessor") {
                if (intentLower.includes("risk") || intentLower.includes("credit") || intentLower.includes("fraud") || intentLower.includes("scoring")) {
                    score += 6;
                    if (!matchedCapabilities.includes("risk assessment")) matchedCapabilities.push("risk assessment");
                }
            } else if (candidate.agentType === "data-enricher") {
                if (intentLower.includes("enrich") || intentLower.includes("augment") || intentLower.includes("context") || intentLower.includes("profile")) {
                    score += 6;
                    if (!matchedCapabilities.includes("data enrichment")) matchedCapabilities.push("data enrichment");
                }
            } else if (candidate.agentType === "validator") {
                if (intentLower.includes("validate") || intentLower.includes("schema") || intentLower.includes("format") || intentLower.includes("compliance")) {
                    score += 6;
                    if (!matchedCapabilities.includes("validation")) matchedCapabilities.push("validation");
                }
            } else if (candidate.agentType === "recommender") {
                if (intentLower.includes("recommend") || intentLower.includes("suggest") || intentLower.includes("decision") || intentLower.includes("next-best")) {
                    score += 6;
                    if (!matchedCapabilities.includes("recommendation")) matchedCapabilities.push("recommendation");
                }
            } else if (candidate.agentType === "notifier") {
                if (intentLower.includes("notify") || intentLower.includes("alert") || intentLower.includes("email") || intentLower.includes("dispatch")) {
                    score += 6;
                    if (!matchedCapabilities.includes("notification")) matchedCapabilities.push("notification");
                }
            }

            return { candidate, score, matchedCapabilities };
        });

        // Sort descending by score
        scoredCandidates.sort((a, b) => b.score - a.score);

        const best = scoredCandidates[0];

        // If no candidate scored any relevance, return NO_SUITABLE_CANDIDATE
        if (!best || best.score === 0) {
            return {
                status: "NO_SUITABLE_CANDIDATE",
                recommendedAgentType: null,
                recommendedProviderId: null,
                reason: gap
                    ? `No candidate provider in the gap's catalog-constrained set matches its required capability.`
                    : `No available MetaML component in the candidate catalog matches the requested capability ("${request.userIntent}").`,
            };
        }

        // Check for score tie between top two candidates
        const runnerUp = scoredCandidates[1];
        if (runnerUp && runnerUp.score === best.score && best.score > 0) {
            return {
                status: "AMBIGUOUS",
                recommendedAgentType: best.candidate.agentType,
                recommendedProviderId: gap ? best.candidate.agentName : null,
                reason: `Multiple components equally match the intent: '${best.candidate.agentType}' and '${runnerUp.candidate.agentType}'. Selected '${best.candidate.agentType}' based on process context.`,
                candidateAlternatives: gap
                    ? [best.candidate.agentName, runnerUp.candidate.agentName]
                    : [best.candidate.agentType, runnerUp.candidate.agentType],
            };
        }

        const capsText = best.matchedCapabilities.length > 0
            ? best.matchedCapabilities.join(", ")
            : best.candidate.capabilities.slice(0, 2).join(", ");

        return {
            status: "RECOMMENDED",
            recommendedAgentType: best.candidate.agentType,
            recommendedProviderId: gap ? best.candidate.agentName : null,
            reason: `Component '${best.candidate.agentType}' directly satisfies capability (${capsText}) requested for activity '${request.activityId}'.`,
            confidence: Math.min(1.0, 0.6 + best.score * 0.05),
            candidateAlternatives: gap
                ? scoredCandidates.slice(1, 3).filter((s) => s.score > 0).map((s) => s.candidate.agentName)
                : scoredCandidates.slice(1, 3).filter((s) => s.score > 0).map((s) => s.candidate.agentType),
        };
    }
}

export interface OllamaConfig {
    baseUrl?: string;
    model?: string;
    timeoutMs?: number;
}

// Local LLM provider connecting to Ollama (defaults to qwen2.5:3b).
export class OllamaAiDecisionProvider implements AiDecisionProvider {
    readonly baseUrl: string;
    readonly model: string;
    readonly timeoutMs: number;

    constructor(config?: OllamaConfig) {
        this.baseUrl = config?.baseUrl || process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
        this.model = config?.model || process.env.OLLAMA_MODEL || "qwen2.5:3b";
        this.timeoutMs = config?.timeoutMs || 120000;
    }

    async evaluate(request: AiDecisionRequest): Promise<AiDecisionResult> {
        const gap = request.capabilityGap;

        // MetaML Scope 6, Phase 6: a capabilityGap-sourced request is restricted to only the
        // provider ids the existing recommend() step already found catalog-constrained/satisfying
        // (section 4) - Ollama/Qwen is never shown, and can never pick from, the unrestricted
        // catalog for a gap decision.
        const candidatesForPrompt = gap
            ? request.candidateCatalog.filter((c) => gap.candidateProviderIds.includes(c.agentName))
            : request.candidateCatalog;

        const candidateListStr = candidatesForPrompt
            .map((c) => `- Component: "${c.agentType}" (Agent Name: "${c.agentName}"): ${c.description} Capabilities: [${c.capabilities.join(", ")}]`)
            .join("\n");

        const systemPrompt = gap
            ? `You are a MetaML capability-gap resolution engine.
A Twin Process Activity requires a capability that is not currently bound to a provider. Your task is to select the
single best candidate provider to close this capability gap, from ONLY the candidate list given - every candidate in
that list has already been mechanically verified to satisfy the gap's required contract (required outputs, input
types, and capability id). You are choosing between already-valid candidates, not judging validity yourself.

CRITICAL RULES:
1. ONLY select a provider from the provided candidate list, by its exact "Agent Name" value. Never invent or select
   any unlisted provider, and never return an agent name that is not in the list.
2. If the candidate list is empty, or none of the candidates are a sensible fit for the gap's context, you MUST
   return status "NO_SUITABLE_COMPONENT" with providerId: null.
3. If more than one candidate is an equally reasonable fit and you cannot genuinely distinguish them, return status
   "AMBIGUOUS" and still name your best guess in providerId.
4. Never fabricate a business output value - you are selecting an identity (a provider), nothing else.
5. Output ONLY valid JSON matching this exact schema:
{
  "status": "RECOMMENDED" | "NO_SUITABLE_COMPONENT" | "AMBIGUOUS",
  "providerId": string | null,
  "agentType": string | null,
  "reason": string
}`
            : `You are a MetaML component selection engine.
Your task is to analyze a Twin Process Activity, the user's natural-language intent, and a list of available candidate MetaML components.

CRITICAL RULES:
1. ONLY select a component from the provided candidate list. The "agentType" field MUST be the exact Component value (e.g. "credit-risk-assessor", "validator", "data-enricher", "recommender", "notifier"). Never invent or select any unlisted component.
2. If none of the available candidate components directly support the requested capability, or if the intent is outside the candidate capabilities, you MUST return status "NO_SUITABLE_COMPONENT" with agentType: null.
3. Never stretch or hallucinate an unrelated candidate for an unsupported domain.
4. Output ONLY valid JSON matching this exact schema:
{
  "status": "RECOMMENDED" | "NO_SUITABLE_COMPONENT" | "AMBIGUOUS",
  "agentType": string | null,
  "reason": string
}`;

        const userPrompt = gap
            ? `Activity Context:
- Activity ID: ${request.activityId}
- Activity Name: ${request.activityName ?? request.activityId}
- Process: ${request.processKey ?? "TwinProcess"}

Capability Gap (gapId: ${gap.gapId}):
- Capability Id: ${gap.capabilityId ?? "(none declared)"}
- Required Outputs: ${gap.requiredOutputs.map((o) => `${o.name}:${o.type}`).join(", ") || "(none)"}
- Required Inputs: ${gap.requiredInputs.map((i) => `${i.name}:${i.type}`).join(", ") || "(none)"}
- Available Inputs Right Now: ${Object.entries(gap.availableInputs).map(([k, v]) => `${k}:${v}`).join(", ") || "(none)"}

Already-Valid Candidate Providers (verified against the gap's required contract):
${candidateListStr || "(none - no candidate currently satisfies this gap)"}

Select the single best candidate provider by its exact Agent Name, or return NO_SUITABLE_COMPONENT if the list is empty.`
            : `Activity Context:
- Activity ID: ${request.activityId}
- Activity Name: ${request.activityName ?? request.activityId}
- Process: ${request.processKey ?? "TwinProcess"}

User Natural-Language Intent:
"${request.userIntent}"

Available Candidate MetaML Components:
${candidateListStr}

Select the single best matching component or return NO_SUITABLE_COMPONENT.`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        try {
            const url = `${this.baseUrl.replace(/\/+$/, "")}/api/chat`;
            const response = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    model: this.model,
                    messages: [
                        { role: "system", content: systemPrompt },
                        { role: "user", content: userPrompt },
                    ],
                    format: "json",
                    stream: false,
                    options: {
                        temperature: 0.1,
                    },
                }),
                signal: controller.signal,
            });

            clearTimeout(timer);

            if (!response.ok) {
                const errText = await response.text().catch(() => "");
                throw new Error(`Ollama API returned HTTP ${response.status}: ${errText || response.statusText}`);
            }

            const data = (await response.json()) as { message?: { content?: string } };
            const content = data.message?.content;
            if (!content) {
                throw new Error("Ollama returned an empty response content.");
            }

            let parsed: any;
            try {
                parsed = JSON.parse(content);
            } catch {
                throw new Error(`Ollama response was not valid JSON: ${content}`);
            }

            const status = parsed.status === "NO_SUITABLE_COMPONENT" || parsed.status === "NO_SUITABLE_CANDIDATE"
                ? "NO_SUITABLE_CANDIDATE"
                : parsed.status === "RECOMMENDED"
                ? "RECOMMENDED"
                : parsed.status === "AMBIGUOUS"
                ? "AMBIGUOUS"
                : "NO_SUITABLE_CANDIDATE";

            const rawAgentType = typeof parsed.agentType === "string"
                ? parsed.agentType.trim()
                : (typeof parsed.recommendedAgentType === "string" ? parsed.recommendedAgentType.trim() : null);

            const reason = typeof parsed.reason === "string" ? parsed.reason.trim() : "";
            if (!reason) {
                throw new Error("Ollama response is missing an explanation / reason.");
            }

            const rawProviderId = typeof parsed.providerId === "string" ? parsed.providerId.trim() : null;

            return {
                status,
                recommendedAgentType: status === "RECOMMENDED" ? rawAgentType : null,
                recommendedProviderId: gap && status === "RECOMMENDED" ? rawProviderId : null,
                reason,
            };
        } catch (err: any) {
            clearTimeout(timer);
            if (err.name === "AbortError") {
                throw new Error(`Ollama request timed out after ${this.timeoutMs}ms.`);
            }
            throw new Error(`Could not connect to Ollama (${this.baseUrl}): ${err.message}`);
        }
    }
}
