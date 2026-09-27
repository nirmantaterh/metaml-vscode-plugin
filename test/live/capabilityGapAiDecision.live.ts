/**
 * MetaML Scope 6, Phase 6: live proof that a CapabilityGap-sourced AI decision request is served by
 * the REAL, configured Ollama + qwen2.5:3b - not a mock, not a deterministic stand-in - and that the
 * response is then validated against a catalog-constrained candidate set (section 5).
 *
 * This test exercises OllamaAiDecisionProvider directly against a locally running Ollama instance.
 * It does NOT start wbapi/Node Manager - the rest of the CapabilityGap -> governance -> binding ->
 * execution -> P4 -> RESOLVED -> gateway chain is proven separately, with a real embedded Camunda
 * engine and real ComponentExecutor, in
 * backend/workbench/src/test/java/com/metaml/workbench/service/CapabilityGapRuntimeLifecycleEndToEndTest.java
 * (confirmedProviderBindResolvesTheGapAndTakesThe{True,False}GatewayBranch). Architecturally,
 * CapabilityGapService.bind(gapId, confirmedProviderId) treats a provider id identically regardless
 * of where it came from (AI-confirmed here, or supplied directly there) - it is independently
 * re-validated against the live catalog and CapabilitySatisfaction either way (section 7).
 */

import * as assert from "node:assert/strict";
import { test, before } from "node:test";
import {
    CapabilityGapContext,
    ComponentCandidate,
    OllamaAiDecisionProvider,
    validateAiDecisionForCapabilityGap,
} from "../../src/aiDecisionService";

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:3b";

async function requireOllamaReachableWithModel(): Promise<void> {
    let tags: { models?: { name: string }[] };
    try {
        const r = await fetch(`${OLLAMA_BASE_URL}/api/tags`);
        if (!r.ok) {
            throw new Error(`HTTP ${r.status}`);
        }
        tags = (await r.json()) as { models?: { name: string }[] };
    } catch (err: any) {
        throw new Error(
            `Ollama is not reachable at ${OLLAMA_BASE_URL} - this live test requires a real, running `
            + `Ollama server. (${err.message})`
        );
    }
    const hasModel = (tags.models ?? []).some((m) => m.name === OLLAMA_MODEL || m.name.startsWith(`${OLLAMA_MODEL.split(":")[0]}:`));
    if (!hasModel) {
        throw new Error(
            `Ollama is reachable but '${OLLAMA_MODEL}' is not pulled. Run: ollama pull ${OLLAMA_MODEL}`
        );
    }
}

before(async () => {
    await requireOllamaReachableWithModel();
});

// A generic, independently-invented synthetic domain (a document-approval activity requiring a
// boolean 'approvalRecommended' decision output) - no RedCollar, no enterprise-specific naming.
const genericGapContext: CapabilityGapContext = {
    gapId: "live-test-gap-1",
    capabilityId: null,
    requiredOutputs: [{ name: "approvalRecommended", type: "BOOLEAN" }],
    requiredInputs: [{ name: "documentText", type: "STRING" }],
    availableInputs: { documentText: "STRING" },
    // The catalog-constrained candidate set an existing recommend() call would have computed - the
    // real Ollama/Qwen call below must choose only from within this set (section 4).
    candidateProviderIds: ["recommender-agent-01"],
};

const genericCandidateCatalog: ComponentCandidate[] = [
    {
        agentType: "recommender",
        agentName: "recommender-agent-01",
        description: "Decision support and next-best-action recommendation agent.",
        capabilities: ["recommendation", "decision support", "next-best-action"],
    },
    // A real, cataloged provider that is NOT a candidate for this gap - proves the AI is
    // catalog-constrained to candidateProviderIds, not the full agent catalog.
    {
        agentType: "notifier",
        agentName: "notifier-agent-01",
        description: "External alert dispatch and stakeholder messaging agent.",
        capabilities: ["notification", "alerting", "messaging"],
    },
];

test("LIVE: real Ollama + qwen2.5:3b recommends the sole catalog-constrained candidate for a CapabilityGap", async () => {
    const provider = new OllamaAiDecisionProvider({ baseUrl: OLLAMA_BASE_URL, model: OLLAMA_MODEL });

    const result = await provider.evaluate({
        activityId: "Activity_RecommendApproval",
        activityName: "Recommend Approval",
        processKey: "Process_GenericDocumentReview",
        capabilityGap: genericGapContext,
        candidateCatalog: genericCandidateCatalog,
    });

    // Evidence: the model actually ran and returned a structured decision (not a network/parse
    // failure - evaluate() throws for those, so reaching this line already proves Ollama was
    // contacted and qwen2.5:3b produced a response).
    console.log(`[LIVE Ollama/${OLLAMA_MODEL}] raw decision:`, JSON.stringify(result));

    assert.ok(["RECOMMENDED", "AMBIGUOUS", "NO_SUITABLE_CANDIDATE"].includes(result.status));
    assert.ok(result.reason && result.reason.length > 0, "model must always return a rationale");

    // Existing validation, against the live (here: fixture-supplied) catalog-constrained candidate
    // set - fails closed if the model strayed outside candidateProviderIds.
    const validation = validateAiDecisionForCapabilityGap(
        result,
        genericGapContext.candidateProviderIds,
        genericCandidateCatalog
    );

    if (result.status === "RECOMMENDED") {
        assert.equal(validation.valid, true, `real model recommendation failed catalog validation: `
            + `${!validation.valid ? validation.error : ""}`);
        if (validation.valid) {
            assert.equal(validation.decision.recommendedProviderId, "recommender-agent-01");
            console.log(
                `[LIVE Ollama/${OLLAMA_MODEL}] validated recommendation: providerId=`
                + `${validation.decision.recommendedProviderId}, confidence=${validation.decision.confidence}`
            );
        }
    } else {
        // A real model is not required to always pick RECOMMENDED (e.g. it may hedge to AMBIGUOUS
        // with only one candidate offered) - either way the response must still validate, and the
        // gap must never be resolved from this alone (mandatory human confirmation, section 6).
        assert.equal(validation.valid, true);
        console.log(`[LIVE Ollama/${OLLAMA_MODEL}] model returned ${result.status}, no auto-binding - `
            + `human confirmation would be required either way.`);
    }
});

test("LIVE: real Ollama + qwen2.5:3b never recommends a provider outside the gap's candidate set", async () => {
    const provider = new OllamaAiDecisionProvider({ baseUrl: OLLAMA_BASE_URL, model: OLLAMA_MODEL });

    // Same gap, but candidateProviderIds now excludes the only real match (recommender-agent-01) -
    // proving the client-side restriction (only candidatesForPrompt is ever shown to the model) and
    // server-shaped validation both hold even when Ollama is given nothing valid to choose from.
    const noValidCandidateGap: CapabilityGapContext = {
        ...genericGapContext,
        candidateProviderIds: [],
    };

    const result = await provider.evaluate({
        activityId: "Activity_RecommendApproval",
        capabilityGap: noValidCandidateGap,
        candidateCatalog: genericCandidateCatalog,
    });

    console.log(`[LIVE Ollama/${OLLAMA_MODEL}] raw decision with empty candidate set:`, JSON.stringify(result));

    const validation = validateAiDecisionForCapabilityGap(result, noValidCandidateGap.candidateProviderIds, genericCandidateCatalog);
    // Whatever the model said, an empty candidate set must never validate to a bindable
    // recommendation - failure-safety category A (no suitable provider) at the AI boundary.
    if (result.status === "RECOMMENDED") {
        assert.equal(validation.valid, false, "a RECOMMENDED decision with zero valid candidates must fail validation");
    } else {
        assert.equal(validation.valid, true);
    }
});
