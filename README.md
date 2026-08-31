# MetaML Workbench Explorer (VS Code extension)

Developer-tooling layer for inspecting and operating generated MetaML **Target Platform**
projects from inside VS Code, **and** a VS Code front end for AI-driven Twin activity evolution
against the MetaML Workbench's existing REST API: a complete filesystem Explorer tree of the
generated Target Platform, direct file navigation into any generated file (Java, BPMN,
configuration, pom.xml), Launch / Running Status / Open Target Platform / Stop lifecycle controls,
Twin/Twin-activity discovery, and natural-language component evolution with governance, binding,
bridging, and real execution output all observable from inside VS Code.

**Scope note:** this is Task 6 of the MetaML class task list - explicitly *not* one of Team 3's
assigned tasks (Team 3 owns Task 1 primary, Task 2 partial, Task 3). Building it is self-initiated
work extending past the team's required scope; keep that framing in any demo or writeup.

## AI-Driven Twin Activity Evolution

With a Twin already launched from the Workbench frontend (Evolve → Twin Workflow - the plugin does
not itself create Twins) for a project you have generated and launched from this extension:

1. Expand **MetaML Target Platforms → \<project\> → Twin Processes → \<twin\> →** and select a
   Twin activity (e.g. `Task_KYC`).
2. Right-click it → **MetaML: AI Integrate Component (Natural Language)**, or use the inline
   sparkle icon.
3. Enter an intent, e.g. *"Evaluate financial credit risk and compliance exposure for this
   customer loan application."*
4. The extension queries the **authoritative Node Manager candidate catalog** (live, not
   hardcoded), sends the intent + catalog to a local **Ollama** model (default `qwen2.5:3b`,
   configurable via `metaml.ollamaModel`/`metaml.ollamaBaseUrl`/`metaml.aiProvider`), and
   validates the model's response against that same catalog - a recommendation naming anything
   outside it is rejected, never silently substituted.
5. You are shown the recommendation and asked to **confirm** before anything is bound.
6. On confirmation, the extension calls the Workbench's `evolve` endpoint - **governance** runs
   here (quota/tenant policy) before binding; a denial is reported back verbatim, nothing is bound.
7. **MetaML: Bridge Twin Activity** (separate action, same context menu/inline icon) explicitly
   asks the backend to advance the bound activity toward its automation task. Worded as
   "accepted", not "executed" - the bridge response alone does not confirm the bound
   `ComponentExecutor` ran (see `src/commands.ts`'s own comments for why).
8. The extension then polls the Workbench's execution-state endpoint and, once the twin activity
   reaches `EXECUTED`, shows the **real, resolved executor's identity and output** (e.g.
   `CreditRiskAssessorExecutor` / `riskScore=85` / `riskFlagged=true`) in an information message
   and the **"MetaML Execution"** output channel - never a fixed schema, never derived from the
   AI response or the event log, always the actual `ComponentExecutor` output read back from the
   Twin's own process state.

This flow is covered by a deterministic (no live-LLM dependency), backend-integrated regression
test using the real compiled `WorkbenchClient` - see `test/live/README.md` for how to run it. The
live-AI half specifically (steps 3-4 above) is covered separately and manually - see
`scratch/canonical_live_causal_trace.js`.

## Target Platform Lifecycle & Tree View

The extension displays the **actual filesystem tree** of the detected MetaML Target Platform:

```text
MetaML Target Platforms
└── RedCollar.Manuf [Running]                     [Open Target Platform] [Stop]
    ├── .github
    ├── .mvn
    ├── src
    │   └── main
    │       ├── java
    │       │   └── com/...
    │       └── resources
    │           └── processes/...
    ├── pom.xml
    ├── README.md
    └── .metaml-project.properties
```

- **Stopped state**: Displays the **Launch** (`$(play)`) inline button.
- **Running state**: Displays the **Open Target Platform** (`$(browser)`) and **Stop** (`$(stop)`) inline buttons.
- **Open Target Platform**: Discovers the dynamically allocated port from the Workbench and opens `http://127.0.0.1:<port>/` in the user's browser using `vscode.env.openExternal`.
- **Navigation**: Clicking any file opens the real file in VS Code's editor.

## Requirements

- The MetaML Workbench backend (`wbapi` + `workbench` modules) running locally at
  `http://127.0.0.1:8082` (configurable via the `metaml.workbenchBaseUrl` setting) - required for
  every feature.
- **For AI-driven evolution specifically**: the MetaML Node Manager (`:8083`, no plugin setting -
  reached via the Workbench) for the authoritative candidate catalog, and a local **Ollama**
  instance (`:11434` by default, `metaml.ollamaBaseUrl`) with the configured model pulled
  (`metaml.ollamaModel`, default `qwen2.5:3b`). Neither is needed for Target Platform
  discovery/lifecycle alone.
- VS Code ^1.85.0. Node is used only inside the extension host - no external HTTP dependency,
  no shell/process spawning anywhere in this codebase.

## Develop

```bash
npm install
npm run compile      # tsc: src/ -> out/
npm run watch        # tsc --watch
npm run test:unit    # tsc (test config) + node --test, against the fixtures in test/fixtures/
```

Press F5 in VS Code (with this folder open) to launch an Extension Development Host and open a
generated Target Platform project directory in it.

## More guides

This README covers what the extension does and how to develop it. For everything else:

- [INSTALLATION.md](INSTALLATION.md) — cross-platform install/build/package steps for end users.
- [LOCAL_RUN_GUIDE.md](LOCAL_RUN_GUIDE.md) — the same ground, Windows-oriented, with troubleshooting.
- [USER_GUIDE.md](USER_GUIDE.md) — full operator reference for the Target Platform lifecycle
  (Explorer tree, Launch/Stop, Open Target Platform).

All three predate AI-driven Twin activity evolution and say so at the top; this README's
[AI-Driven Twin Activity Evolution](#ai-driven-twin-activity-evolution) section above is current
for that workflow.
