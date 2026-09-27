import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
    CapabilityGapContext,
    CatalogSemanticAiProvider,
    ComponentCandidate,
    getStandardCandidateCatalog,
    validateAiDecision,
    validateAiDecisionForCapabilityGap,
} from "../src/aiDecisionService";

const mockCatalog: ComponentCandidate[] = getStandardCandidateCatalog();

test("aiDecision: recommends credit-risk-assessor for risk evaluation intent", async () => {
    const provider = new CatalogSemanticAiProvider();
    const result = await provider.evaluate({
        activityId: "Task_KYC",
        userIntent: "Assess customer credit risk and check for fraud flags in this KYC activity",
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "RECOMMENDED");
    assert.equal(result.recommendedAgentType, "credit-risk-assessor");
    assert.ok(result.reason.length > 0);

    const validation = validateAiDecision(result, mockCatalog);
    assert.equal(validation.valid, true);
    if (validation.valid) {
        assert.equal(validation.decision.recommendedAgentType, "credit-risk-assessor");
    }
});

test("aiDecision: recommends data-enricher for enrichment intent", async () => {
    const provider = new CatalogSemanticAiProvider();
    const result = await provider.evaluate({
        activityId: "Task_Enrich",
        userIntent: "Enrich customer profile with contextual metadata and address lookup",
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "RECOMMENDED");
    assert.equal(result.recommendedAgentType, "data-enricher");
    assert.ok(result.reason.length > 0);

    const validation = validateAiDecision(result, mockCatalog);
    assert.equal(validation.valid, true);
    if (validation.valid) {
        assert.equal(validation.decision.recommendedAgentType, "data-enricher");
    }
});

test("aiDecision: recommends validator for schema verification intent", async () => {
    const provider = new CatalogSemanticAiProvider();
    const result = await provider.evaluate({
        activityId: "Task_Input",
        userIntent: "Validate incoming JSON payload against schema and verify fields",
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "RECOMMENDED");
    assert.equal(result.recommendedAgentType, "validator");

    const validation = validateAiDecision(result, mockCatalog);
    assert.equal(validation.valid, true);
});

test("aiDecision: recommends notifier for notification and alert intent", async () => {
    const provider = new CatalogSemanticAiProvider();
    const result = await provider.evaluate({
        activityId: "Task_Notify",
        userIntent: "Send alert notification email to external stakeholders",
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "RECOMMENDED");
    assert.equal(result.recommendedAgentType, "notifier");

    const validation = validateAiDecision(result, mockCatalog);
    assert.equal(validation.valid, true);
});

test("aiDecision: returns NO_SUITABLE_CANDIDATE for unsupported capability", async () => {
    const provider = new CatalogSemanticAiProvider();
    const result = await provider.evaluate({
        activityId: "Task_KYC",
        userIntent: "Launch quantum satellite into planetary orbit",
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "NO_SUITABLE_CANDIDATE");
    assert.equal(result.recommendedAgentType, null);
    assert.match(result.reason, /No available MetaML component/);

    const validation = validateAiDecision(result, mockCatalog);
    assert.equal(validation.valid, true);
    if (validation.valid) {
        assert.equal(validation.decision.status, "NO_SUITABLE_CANDIDATE");
    }
});

test("validateAiDecision: rejects hallucinated candidate not in candidate catalog", () => {
    const fakeRawDecision = {
        status: "RECOMMENDED",
        recommendedAgentType: "quantum-risk-agent",
        reason: "Quantum reasoning decided this was optimal.",
    };

    const validation = validateAiDecision(fakeRawDecision, mockCatalog);
    assert.equal(validation.valid, false);
    if (!validation.valid) {
        assert.match(validation.error, /NOT present in the verified candidate catalog/);
    }
});

test("validateAiDecision: rejects malformed or non-object decision", () => {
    assert.equal(validateAiDecision(null, mockCatalog).valid, false);
    assert.equal(validateAiDecision("invalid string", mockCatalog).valid, false);
    assert.equal(validateAiDecision({ status: "UNKNOWN" }, mockCatalog).valid, false);
    assert.equal(validateAiDecision({ status: "RECOMMENDED", recommendedAgentType: "validator" }, mockCatalog).valid, false); // missing reason
});

function mockOllamaFetchOnce(status: number, content: string): void {
    (global as any).fetch = async () =>
        ({
            ok: status >= 200 && status < 300,
            status,
            statusText: status === 200 ? "OK" : "Error",
            json: async () => ({
                model: "gpt-oss:20b",
                message: { role: "assistant", content },
            }),
            text: async () => content,
        } as unknown as Response);
}

function mockOllamaFetchReject(message: string): void {
    (global as any).fetch = async () => {
        throw new Error(message);
    };
}

test("OllamaAiDecisionProvider: 200 parses valid structured response for credit-risk-assessor", async () => {
    const rawContent = JSON.stringify({
        status: "RECOMMENDED",
        agentType: "credit-risk-assessor",
        reason: "Intent specifies customer credit risk analysis matching this component.",
    });
    mockOllamaFetchOnce(200, rawContent);

    const provider = new (require("../src/aiDecisionService").OllamaAiDecisionProvider)();
    const result = await provider.evaluate({
        activityId: "Task_KYC",
        userIntent: "Assess customer credit risk for KYC",
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "RECOMMENDED");
    assert.equal(result.recommendedAgentType, "credit-risk-assessor");
    assert.match(result.reason, /customer credit risk/);

    const validation = validateAiDecision(result, mockCatalog);
    assert.equal(validation.valid, true);
});

test("OllamaAiDecisionProvider: 200 handles NO_SUITABLE_COMPONENT correctly", async () => {
    const rawContent = JSON.stringify({
        status: "NO_SUITABLE_COMPONENT",
        agentType: null,
        reason: "No available candidate supports space rocket propulsion.",
    });
    mockOllamaFetchOnce(200, rawContent);

    const provider = new (require("../src/aiDecisionService").OllamaAiDecisionProvider)();
    const result = await provider.evaluate({
        activityId: "Task_KYC",
        userIntent: "Launch rocket to moon",
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "NO_SUITABLE_CANDIDATE");
    assert.equal(result.recommendedAgentType, null);
    assert.match(result.reason, /rocket propulsion/);

    const validation = validateAiDecision(result, mockCatalog);
    assert.equal(validation.valid, true);
    if (validation.valid) {
        assert.equal(validation.decision.status, "NO_SUITABLE_CANDIDATE");
    }
});

test("OllamaAiDecisionProvider: surfaces error on non-JSON response", async () => {
    mockOllamaFetchOnce(200, "I think credit-risk-assessor is best.");

    const provider = new (require("../src/aiDecisionService").OllamaAiDecisionProvider)();
    await assert.rejects(
        async () => {
            await provider.evaluate({
                activityId: "Task_KYC",
                userIntent: "Assess credit risk",
                candidateCatalog: mockCatalog,
            });
        },
        /not valid JSON/
    );
});

test("OllamaAiDecisionProvider: rejects a RECOMMENDED response without a reason", async () => {
    mockOllamaFetchOnce(200, JSON.stringify({
        status: "RECOMMENDED",
        agentType: "credit-risk-assessor",
    }));

    const provider = new (require("../src/aiDecisionService").OllamaAiDecisionProvider)();
    await assert.rejects(
        () => provider.evaluate({
            activityId: "Task_KYC",
            userIntent: "Assess credit risk",
            candidateCatalog: mockCatalog,
        }),
        /missing an explanation \/ reason/
    );
});

test("OllamaAiDecisionProvider: surfaces connection error when Ollama is unreachable", async () => {
    mockOllamaFetchReject("fetch failed: ECONNREFUSED");

    const provider = new (require("../src/aiDecisionService").OllamaAiDecisionProvider)();
    await assert.rejects(
        async () => {
            await provider.evaluate({
                activityId: "Task_KYC",
                userIntent: "Assess credit risk",
                candidateCatalog: mockCatalog,
            });
        },
        /Could not connect to Ollama/
    );
});

test("OllamaAiDecisionProvider: rejects an unavailable configured model", async () => {
    mockOllamaFetchOnce(404, "model 'missing-qwen' not found");

    const provider = new (require("../src/aiDecisionService").OllamaAiDecisionProvider)({ model: "missing-qwen" });
    await assert.rejects(
        () => provider.evaluate({
            activityId: "Task_KYC",
            userIntent: "Assess credit risk",
            candidateCatalog: mockCatalog,
        }),
        /HTTP 404/
    );
});

test("OllamaAiDecisionProvider: surfaces a timeout without returning a recommendation", async () => {
    (global as any).fetch = async (_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
        });
    });

    const provider = new (require("../src/aiDecisionService").OllamaAiDecisionProvider)({ timeoutMs: 1 });
    await assert.rejects(
        () => provider.evaluate({
            activityId: "Task_KYC",
            userIntent: "Assess credit risk",
            candidateCatalog: mockCatalog,
        }),
        /request timed out/
    );
});

// ---- MetaML Scope 6, Phase 6: CapabilityGap-sourced decisions (section 4). A gap request carries
// no userIntent; the candidate set is restricted to gap.candidateProviderIds - the catalog-
// constrained output of the existing deterministic recommend() step. ----

const riskGapContext: CapabilityGapContext = {
    gapId: "gap-1",
    capabilityId: null,
    requiredOutputs: [{ name: "riskFlagged", type: "BOOLEAN" }],
    requiredInputs: [],
    availableInputs: {},
    candidateProviderIds: ["credit-risk-agent-01"],
};

test("aiDecision (gap): CatalogSemanticAiProvider recommends the sole candidate constrained by candidateProviderIds", async () => {
    const provider = new CatalogSemanticAiProvider();
    const result = await provider.evaluate({
        activityId: "Activity_Assess",
        capabilityGap: riskGapContext,
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "RECOMMENDED");
    assert.equal(result.recommendedProviderId, "credit-risk-agent-01");
    assert.equal(result.recommendedAgentType, "credit-risk-assessor");
});

test("aiDecision (gap): CatalogSemanticAiProvider never recommends a candidate outside candidateProviderIds", async () => {
    // Every capability in the full catalog would otherwise match "notification" strongly - restrict
    // to a gap whose only valid candidate is the risk assessor, and confirm notifier is never picked
    // even though nothing in the (irrelevant) gap context mentions risk.
    const provider = new CatalogSemanticAiProvider();
    const result = await provider.evaluate({
        activityId: "Activity_Assess",
        capabilityGap: { ...riskGapContext, requiredOutputs: [] },
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "NO_SUITABLE_CANDIDATE");
    assert.notEqual(result.recommendedProviderId, "notifier-agent-01");
});

test("aiDecision (gap): an empty authoritative catalog yields no recommendation", async () => {
    const provider = new CatalogSemanticAiProvider();
    const result = await provider.evaluate({
        activityId: "Activity_Assess",
        capabilityGap: riskGapContext,
        candidateCatalog: [],
    });

    assert.equal(result.status, "NO_SUITABLE_CANDIDATE");
    assert.equal(result.recommendedProviderId, null);
});

test("validateAiDecisionForCapabilityGap: accepts a recommendedProviderId within candidateProviderIds", () => {
    const raw = {
        status: "RECOMMENDED",
        recommendedProviderId: "credit-risk-agent-01",
        recommendedAgentType: "credit-risk-assessor",
        reason: "Exactly one candidate satisfies the required contract.",
    };

    const validation = validateAiDecisionForCapabilityGap(raw, riskGapContext.candidateProviderIds, mockCatalog);
    assert.equal(validation.valid, true);
    if (validation.valid) {
        assert.equal(validation.decision.recommendedProviderId, "credit-risk-agent-01");
    }
});

test("validateAiDecisionForCapabilityGap: rejects a provider id the model invented outside candidateProviderIds", () => {
    const raw = {
        status: "RECOMMENDED",
        recommendedProviderId: "quantum-risk-agent-99",
        reason: "Hallucinated provider.",
    };

    const validation = validateAiDecisionForCapabilityGap(raw, riskGapContext.candidateProviderIds, mockCatalog);
    assert.equal(validation.valid, false);
    if (!validation.valid) {
        assert.match(validation.error, /catalog-constrained candidate set/);
    }
});

test("validateAiDecisionForCapabilityGap: rejects a real, cataloged provider that is not in this gap's candidate set", () => {
    // notifier-agent-01 is a genuine entry in mockCatalog, but was never offered as a candidate for
    // this specific gap - it must still be rejected (never bound just because it exists somewhere).
    const raw = {
        status: "RECOMMENDED",
        recommendedProviderId: "notifier-agent-01",
        reason: "Picked an unrelated but real provider.",
    };

    const validation = validateAiDecisionForCapabilityGap(raw, riskGapContext.candidateProviderIds, mockCatalog);
    assert.equal(validation.valid, false);
});

test("validateAiDecisionForCapabilityGap: leaves ambiguous recommendations unbindable", () => {
    const validation = validateAiDecisionForCapabilityGap({
        status: "AMBIGUOUS",
        providerId: "credit-risk-agent-01",
        reason: "Two candidates are equally suitable.",
    }, riskGapContext.candidateProviderIds, mockCatalog);

    assert.equal(validation.valid, true);
    if (validation.valid) {
        assert.equal(validation.decision.status, "AMBIGUOUS");
        assert.equal(validation.decision.recommendedProviderId, null);
    }
});

test("OllamaAiDecisionProvider (gap): 200 parses a providerId recommendation restricted to the gap's candidates", async () => {
    const rawContent = JSON.stringify({
        status: "RECOMMENDED",
        providerId: "credit-risk-agent-01",
        agentType: "credit-risk-assessor",
        reason: "The only candidate offered satisfies riskFlagged:BOOLEAN.",
    });
    mockOllamaFetchOnce(200, rawContent);

    const provider = new (require("../src/aiDecisionService").OllamaAiDecisionProvider)();
    const result = await provider.evaluate({
        activityId: "Activity_Assess",
        capabilityGap: riskGapContext,
        candidateCatalog: mockCatalog,
    });

    assert.equal(result.status, "RECOMMENDED");
    assert.equal(result.recommendedProviderId, "credit-risk-agent-01");

    const validation = validateAiDecisionForCapabilityGap(result, riskGapContext.candidateProviderIds, mockCatalog);
    assert.equal(validation.valid, true);
});

test("OllamaAiDecisionProvider (gap): a providerId outside candidateProviderIds is rejected by validation even though the model returned RECOMMENDED", async () => {
    const rawContent = JSON.stringify({
        status: "RECOMMENDED",
        providerId: "notifier-agent-01",
        reason: "Model ignored the candidate restriction.",
    });
    mockOllamaFetchOnce(200, rawContent);

    const provider = new (require("../src/aiDecisionService").OllamaAiDecisionProvider)();
    const result = await provider.evaluate({
        activityId: "Activity_Assess",
        capabilityGap: riskGapContext,
        candidateCatalog: mockCatalog,
    });

    const validation = validateAiDecisionForCapabilityGap(result, riskGapContext.candidateProviderIds, mockCatalog);
    assert.equal(validation.valid, false);
});
