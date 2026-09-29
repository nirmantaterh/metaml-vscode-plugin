# MetaML VS Code Plugin Setup and Review Guide

**Prepared for:** MetaML VS Code plugin setup and review  
**Repository:** `https://github.com/nirmantaterh/metaml-vscode-plugin`  
**Verified checkout:** `master` at commit `2dc31e8`

## 1. Overview

The MetaML VS Code plugin provides a developer-facing VS Code interface over the MetaML Workbench APIs. It helps developers discover local MetaML projects, inspect generated Target Platform files, launch Target Platform and Workbench Twin Process flows, connect existing activities, request governed component binding, use AI-assisted component selection, trigger bridge requests, and retrieve execution-state evidence from the backend.

The plugin is a VS Code client and orchestrator. The Workbench backend remains the source of truth for process state, governance decisions, evolution records, execution coordination, and execution-state reporting. The plugin does not run Camunda, execute components locally, directly mutate BPMN XML, or structurally insert new BPMN nodes.

## 2. Repository and Branch

| Item | Verified value |
| --- | --- |
| Plugin repository | `https://github.com/nirmantaterh/metaml-vscode-plugin` |
| Branch | `master` |
| Current commit | `2dc31e8` (`feat: finalize plugin review workflow updates`) |
| Backup branch | `backup-master-before-plugin-snapshot-20260927` |

The backup branch is present and preserves the earlier review point for comparison. The current review should use `master`.

## 3. Pull Latest Code

For a fresh checkout:

~~~bash
git clone https://github.com/nirmantaterh/metaml-vscode-plugin.git
cd metaml-vscode-plugin
git checkout master
~~~

For an existing checkout:

~~~bash
git checkout master
git pull origin master
~~~

Use the backup branch only when comparing the current review state with the previous snapshot:

~~~bash
git diff backup-master-before-plugin-snapshot-20260927..master
~~~

## 4. Install and Compile

Install dependencies and compile the TypeScript extension source:

~~~bash
npm install
npm run compile
~~~

The verified checkout compiled successfully with no TypeScript errors.

## 5. Run the Extension in VS Code

1. Open the plugin repository folder in VS Code.
2. Run `npm install` if dependencies are not installed.
3. Run `npm run compile`.
4. Open **Run and Debug**.
5. Select **Run MetaML Extension** and start the Extension Development Host.
6. If the launch configuration is not visible, inspect `package.json` and `.vscode/launch.json`.

The Extension Development Host is useful for reviewing the Explorer tree, commands, project discovery, and backend interaction states. Full MetaML flows require the backend and supporting runtime services described below.

## 6. Runtime Dependencies for Full Flows

The plugin can be inspected and compiled independently. Full lifecycle, binding, bridge, and execution-state flows require the relevant services to be running.

| Runtime component | Role |
| --- | --- |
| Workbench backend / `wbapi` | Provides project, Target Platform, Twin, governance, bridge, capability-gap, and execution-state APIs. |
| Node Manager or agent catalog service | Provides the authoritative set of available component candidates. |
| AI provider, such as Ollama | Produces a recommendation from the valid candidate context when the AI path is selected. |
| Generated Target Platform | Provides the generated runtime process used by lifecycle and execution flows. |
| RabbitMQ and Camunda, where required by the generated flow | Support runtime communication and process execution in the backend/generated platform stack. |

### AI Provider Configuration

The plugin supports two AI provider modes through `metaml.aiProvider`: `ollama` and `semantic`. `ollama` is the default model-backed path and uses a locally running Ollama instance. By default, it calls `http://127.0.0.1:11434/api/chat` using the `qwen2.5:3b` model. `semantic` is currently implemented as an offline in-process fallback and does not call a model endpoint. The plugin source does not define a separately named demo provider or a hosted open/free provider endpoint. Regardless of provider mode, recommendations are validated against backend/catalog candidates before binding proceeds.

The Ollama settings can be adjusted through `metaml.ollamaBaseUrl` and `metaml.ollamaModel`. The provider path also supports the `OLLAMA_BASE_URL` and `OLLAMA_MODEL` environment variables for direct provider callers and live-test configuration.

For Workbench lifecycle, binding, bridge, and execution-state flows, the plugin communicates through Workbench backend APIs. In Ollama mode, the AI recommendation provider calls the configured local Ollama endpoint directly. The plugin does not host Camunda, RabbitMQ, generated Target Platform runtimes, or component executors inside VS Code.

## 7. Plugin Architecture

The architecture is shown below as a layered view of ownership and runtime boundaries. The plugin coordinates requests through `WorkbenchClient`; the backend owns authoritative governance, state, and execution coordination; supporting services provide catalog, AI, runtime, and messaging capabilities.

![MetaML VS Code Plugin layered architecture](assets/plugin_architecture_diagram.svg)

*Figure 1. Layered architecture and ownership boundaries.*

~~~mermaid
flowchart TD
    A[Developer in VS Code] --> B[MetaML VS Code Plugin]
    B --> B1[Extension startup and command wiring]
    B --> B2[Explorer tree and project discovery]
    B --> B3[AI decision and candidate validation]
    B --> C[WorkbenchClient REST boundary]

    C --> D[MetaML Workbench Backend]
    D --> D1[Project and Target Platform APIs]
    D --> D2[Twin Process APIs]
    D --> D3[Connect Activity]
    D --> D4[Evolve and Governance]
    D --> D5[Integration Claim]
    D --> D6[Bridge]
    D --> D7[Execution-State]
    D --> D8[Capability-Gap Lifecycle]

    D --> E[Supporting Services]
    E --> E1[Node Manager and Agent Catalog]
    E --> E2[AI Provider such as Ollama]
    E --> E3[Generated Target Platform]
    E --> E4[RabbitMQ and Camunda where applicable]
~~~

### Boundary summary

| Layer | Responsibility | Boundary |
| --- | --- | --- |
| VS Code plugin | UI commands, Explorer tree, project discovery, client-side validation, and orchestration | Does not own governance, process state, or component execution. |
| `WorkbenchClient` | TypeScript REST calls to Workbench endpoints and response handling | Does not make governance or execution decisions. |
| Workbench backend | Authoritative state, governance, Twin records, activity links, bridge coordination, and execution-state reporting | Does not provide the VS Code UI. |
| AI provider | Recommendation from the supplied candidate context | Does not define the authoritative catalog or bypass governance. |
| Generated Target Platform | Runtime process behavior | Is not plugin logic. |

## 8. Main Files to Inspect

The following files were present in the verified checkout and are the recommended review entry points.

| Area | File | Review focus |
| --- | --- | --- |
| Extension startup | `src/extension.ts` | Activation, configuration, tree provider registration, and command registration. |
| Command wiring | `src/commands.ts` | User-facing workflows including `metaml.launchTwinProcess`, `metaml.evolveActivity`, `metaml.aiResolveCapabilityGap`, and `metaml.bridgeActivity`. |
| REST API boundary | `src/workbenchClient.ts` | `WorkbenchClient`, endpoint paths, request construction, response parsing, and error handling. |
| AI decision logic | `src/aiDecisionService.ts` | Candidate-constrained recommendations and `validateAiDecisionForCapabilityGap`. |
| Project discovery | `src/projectDetector.ts` | Read-only MetaML project discovery and BPMN process ID extraction. |
| Data models | `src/model.ts` | DTOs such as `AgentDecisionRecord`, `TwinProcessRecord`, capability-gap records, and execution-state records. |
| Live bridge evidence | `test/live/bridgeToExecutionState.live.ts` | Binding, bridge acceptance, polling, and execution-state retrieval. |
| Live AI validation | `test/live/capabilityGapAiDecision.live.ts` | Candidate provider IDs and recommendation validation. |
| Backend governance | `../metaml-workbench-source-of-truth/backend/workbench/src/main/java/com/metaml/workbench/service/WorkbenchServiceImpl.java` | Backend-owned evolve and governance behavior. |
| Auto-bridge pause | `../metaml-workbench-source-of-truth/backend/workbench/src/main/java/com/metaml/workbench/bridge/AutoBridgeTrigger.java` | Integration-pending behavior that prevents premature auto-advance. |

The command identifier for launching a Target Platform is `metaml.launch` in the current source. Older wording such as `metaml.launchProject` should be read as the conceptual launch action, not the current registered command name.

## 9. Current Supported Scope

The current implementation establishes a governed binding and execution path using existing process activities and existing catalog candidates.

| Capability | Current status | Notes |
| --- | --- | --- |
| Project discovery | Supported | Uses local project metadata and read-only discovery. |
| Target Platform lifecycle actions | Supported | Orchestrated through plugin and backend APIs. |
| Workbench Twin Process launch | Supported | Creates Workbench-side Twin and evolution state. |
| Connect Activity | Supported | Links existing original and Twin activity IDs. |
| AI-assisted component selection | Supported | Recommends from the candidate set supplied by the catalog-backed flow. |
| Backend-governed evolve and binding | Supported | The backend owns governance and authoritative binding decisions. |
| Integration claim | Supported | Helps prevent premature auto-bridge while integration is pending. |
| Bridge request | Supported | Sends the advance or bridge request through the backend API. |
| Execution-state retrieval | Supported | Reads backend-reported execution state and output evidence. |

## 10. Current Non-Scope and Limitations

- The plugin binds existing catalog components to existing process or Twin activities.
- The plugin does not structurally insert new BPMN tasks or components.
- The plugin does not write BPMN XML directly.
- The plugin does not mutate a generated process graph.
- The plugin does not run a local Camunda runtime or execute components locally.
- The plugin does not replace backend governance or become the authoritative owner of process state.
- Live integration tests require the full runtime stack and were not run in this verification because the services on ports 8082 and 8083 were unavailable.
- AI output may be invalid or unsupported; recommendations are validated against the backend and catalog candidate set before the workflow proceeds.

## 11. Future Scope

| Future area | Why it matters | Required work |
| --- | --- | --- |
| Structural BPMN component insertion | Adds new tasks or components to the process graph. | BPMN graph mutation, sequence-flow updates, ID generation, layout handling, and validity checks. |
| Safe model mutation workflow | Makes structural changes reviewable and recoverable. | Preview or diff, approval, rollback, and validation. |
| Regeneration and redeployment integration | Keeps modified models and generated runtimes synchronized. | Target Platform regeneration or update orchestration after approved structural edits. |
| Twin remapping and running-instance safety | Protects active process and Twin mappings. | Preserve or reestablish mappings and define behavior for active instances. |
| UI and UX hardening | Makes setup, runtime, and service failures clearer. | Guided setup, clearer error states, status indicators, and recovery actions. |
| Expanded test coverage | Increases confidence beyond unit and client-level tests. | More Extension Development Host coverage and more full-stack live tests. |
| Packaging and distribution | Simplifies installation for reviewers and developers. | VSIX packaging, versioned releases, and clearer installation documentation. |

Structural BPMN insertion is intentionally future scope because it requires graph mutation, validation, persistence, regeneration, Twin remapping, and review or rollback semantics.

### Enterprise AI Provider Support

The current `semantic` mode is an offline in-process fallback, but it provides a natural extension point for enterprise deployments. In a future enterprise setup, this provider path could be extended or replaced with a model-backed implementation that calls an internal AI gateway or enterprise-hosted model alongside the existing local Ollama/Qwen path. For example, `ollama` could continue to support a local Qwen model for development or demos, while an enterprise-backed provider could route requests to a company-approved model endpoint for production or sensitive workflows. With additional implementation, this would allow an enterprise to use two AI model paths without changing the core plugin workflow. The plugin would still validate the returned provider ID against backend/catalog candidates before submitting the choice to backend governance.

## 12. Testing Status

| Check | Result | Notes |
| --- | --- | --- |
| `npm run compile` | Passed | TypeScript compilation completed without errors. |
| `npm test` | Passed | 121 tests passed, 0 failed. |
| `npm run test:live` | Not run | Workbench backend at `127.0.0.1:8082` and Node Manager at `127.0.0.1:8083` were unavailable during verification. |

The unit suite covers AI decision and validation behavior, Workbench client request and response handling, project discovery, diff helpers, Twin process behavior, bridge behavior, and execution-state parsing. The live suite is separate and requires the runtime services to be started first.

## 13. Suggested Review Path

1. Start with `src/workbenchClient.ts` to see the backend API boundary.
2. Review `src/commands.ts` to see command wiring and user-facing orchestration.
3. Review `src/aiDecisionService.ts` to see candidate-constrained AI validation.
4. Review `src/projectDetector.ts` to see read-only project and BPMN discovery.
5. Review `test/workbenchClient.test.ts` and `test/aiDecisionService.test.ts` for unit coverage.
6. Review `test/live/bridgeToExecutionState.live.ts` for bridge and execution-state flow shape.
7. Review `test/live/capabilityGapAiDecision.live.ts` for the catalog-constrained AI path.
8. In the Workbench source-of-truth repository, review `WorkbenchServiceImpl.java` for governance and evolve handling.
9. Review `AutoBridgeTrigger.java` for integration-claim and auto-bridge behavior.

## 14. Short Clarifications

- A bridge `200 OK` means the bridge request was accepted. Execution is confirmed separately through execution-state polling.
- AI recommendations are checked against backend and catalog candidates before binding proceeds.
- The plugin is a client and orchestrator, not the execution engine.
- The backend owns governance, authoritative process state, Twin state, and execution coordination.
- Component binding to existing activities is current scope.
- Structural BPMN insertion is future scope.
- The current registered launch command is `metaml.launch`.


