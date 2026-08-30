// Grounded AI component evaluation over registered MetaML candidates, constrained by candidate validation and human confirmation.

export interface ComponentCandidate {
    agentType: string;
    agentName: string;
    description: string;
    capabilities: string[];
    outputs?: Record<string, unknown>;
}

export interface AiDecisionRequest {
    activityId: string;
    activityName?: string;
    processKey?: string;
    userIntent: string;
    candidateCatalog: ComponentCandidate[];
}

export interface AiDecisionResult {
    status: "RECOMMENDED" | "NO_SUITABLE_CANDIDATE" | "AMBIGUOUS";
    recommendedAgentType: string | null;
    reason: string;
    confidence?: number;
    candidateAlternatives?: string[];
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
        const intentLower = request.userIntent.toLowerCase().trim();
        const activityLower = `${request.activityId} ${request.activityName ?? ""} ${request.processKey ?? ""}`.toLowerCase();
        const fullContext = `${intentLower} ${activityLower}`;

        if (!intentLower) {
            return {
                status: "NO_SUITABLE_CANDIDATE",
                recommendedAgentType: null,
                reason: "User intent was empty. Please provide a description of the desired capability.",
            };
        }

        // Score each available candidate based on semantic overlap with capabilities and descriptions
        const scoredCandidates = request.candidateCatalog.map((candidate) => {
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
                reason: `No available MetaML component in the candidate catalog matches the requested capability ("${request.userIntent}").`,
            };
        }

        // Check for genuine ambiguity between top two candidates
        const runnerUp = scoredCandidates[1];
        if (runnerUp && runnerUp.score === best.score && best.score > 0) {
            return {
                status: "AMBIGUOUS",
                recommendedAgentType: best.candidate.agentType,
                reason: `Multiple components equally match the intent: '${best.candidate.agentType}' and '${runnerUp.candidate.agentType}'. Selected '${best.candidate.agentType}' based on process context.`,
                candidateAlternatives: [best.candidate.agentType, runnerUp.candidate.agentType],
            };
        }

        const capsText = best.matchedCapabilities.length > 0
            ? best.matchedCapabilities.join(", ")
            : best.candidate.capabilities.slice(0, 2).join(", ");

        return {
            status: "RECOMMENDED",
            recommendedAgentType: best.candidate.agentType,
            reason: `Component '${best.candidate.agentType}' directly satisfies capability (${capsText}) requested for activity '${request.activityId}'.`,
            confidence: Math.min(1.0, 0.6 + best.score * 0.05),
            candidateAlternatives: scoredCandidates.slice(1, 3).filter((s) => s.score > 0).map((s) => s.candidate.agentType),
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
        const candidateListStr = request.candidateCatalog
            .map((c) => `- Component: "${c.agentType}" (Agent Name: "${c.agentName}"): ${c.description} Capabilities: [${c.capabilities.join(", ")}]`)
            .join("\n");

        const systemPrompt = `You are a MetaML component selection engine.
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

        const userPrompt = `Activity Context:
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

            const reason = typeof parsed.reason === "string" && parsed.reason.trim().length > 0
                ? parsed.reason.trim()
                : "Model provided decision without explanation.";

            return {
                status,
                recommendedAgentType: status === "RECOMMENDED" ? rawAgentType : null,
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
