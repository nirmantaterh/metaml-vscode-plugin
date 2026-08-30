import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
    CatalogSemanticAiProvider,
    ComponentCandidate,
    getStandardCandidateCatalog,
    validateAiDecision,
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
