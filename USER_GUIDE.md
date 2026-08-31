# MetaML Workbench Explorer — Operator Guide

> **Note:** this guide predates AI-driven Twin activity evolution and its "nothing else exists"
> feature table (§2) is no longer accurate - the extension now also does Twin/Twin-activity
> discovery and AI-driven component evolution with governance, bridging, and execution-output
> observation. See [README.md](README.md#ai-driven-twin-activity-evolution) for that workflow.
> Everything else below (install, build, Explorer/Launch/Stop) is still accurate.

Every command and path in this guide was run against the actual repositories during this pass. Where something could not be verified, it says `NOT VERIFIED` rather than guessing.

**Scope note** (carried from `README.md`): this extension is Task 6 of the MetaML class task list — not one of Team 3's assigned tasks (Team 1, primary; Task 2, partial; Task 3 are). Keep that framing in any demo.

---

## 1. What the plugin is

`metaml-team3.metaml-workbench-explorer` v0.1.0 — a thin VS Code developer-tooling layer over an already-generated MetaML Target Platform. It introduces no new runtime, no new backend endpoint, no new Camunda/Proxy-Twin/RabbitMQ behavior. Everything it does is either reading files already on disk or calling REST endpoints the Workbench already exposes in production.

## 2. What it can do (exactly — nothing more)

| Feature | How to invoke | What it does | Backend/API involved |
|---|---|---|---|
| Project detection | Automatic on opening a folder | Scans the workspace for `.metaml-project.properties`; activates only if found | None (filesystem only) |
| MetaML Explorer | Explorer sidebar → "MetaML Target Platforms" | Renders complete filesystem tree (.github, .mvn, src, pom.xml, etc.) from the real generated files | None (filesystem only) |
| Artifact navigation | Click any file in the tree | Opens the real file (.java, .bpmn, .xml, .properties) in VS Code's own editor | None |
| Launch | ▶ inline icon on the project row, or Command Palette → "MetaML: Launch Target Platform" | `POST /api/v1/wb/transmute/launch-project {projectId}` | Workbench `wbapi`, port 8082 |
| Runtime status | Automatic (status bar + tree icon), refreshes every 15s by default | `GET /api/v1/wb/transmute/running-projects`, membership check | Workbench `wbapi` |
| Open Target Platform | 🌐 / browser inline icon (when Running), or Command Palette → "MetaML: Open Target Platform" | Opens `http://127.0.0.1:<port>/` in the default browser using VS Code's `openExternal` | Workbench `wbapi` for port resolution |
| Stop | ⊗ inline icon (when Running), or Command Palette → "MetaML: Stop Target Platform" | `POST /api/v1/wb/transmute/stop-project {projectId}` | Workbench `wbapi` |
| Refresh | ↻ icon in the view title bar | Re-scans disk + re-polls status immediately | Workbench `wbapi` |

Nothing else exists. There is no BPMN editor, no RabbitMQ console, no governance UI — those are all out of scope by design.

## 3. Prerequisites

- **VS Code** — engines requirement is `^1.85.0`; verified installed version on this machine: `1.135.0`.
- **Node.js** — used to build the extension. Verified: `v24.16.0`.
- **npm** — verified: `11.16.0`.
- The MetaML Workbench backend (`wbapi` + `workbench` modules) — needed only for Launch/Stop/Status, not for Detection/Explorer/Navigation.

## 4. Build

From `C:\Users\Nirman\Desktop\ITP_a\metaml-vscode-plugin`:

```bash
npm install
npm test
npx tsc -p tsconfig.json
```

Verified output this pass:
```
Node version:        v24.16.0
npm version:          11.16.0
TypeScript version:   5.9.3
VS Code target:       ^1.85.0 (installed: 1.135.0)
Plugin version:       0.1.0
Tests:                36/36 pass (node:test, no external test framework)
Compilation:          clean, 0 errors
```

`npm test` runs `tsc -p tsconfig.test.json && node --test out-test/test/*.test.js` — it compiles both `src/` and `test/` into `out-test/` and runs the suite against real fixture directories under `test/fixtures/`. `npm run compile` (`tsc -p ./`) is the actual shipping build — it only compiles `src/` into `out/`, which is what `package.json`'s `main` field (`./out/extension.js`) points at.

## 5. Package VSIX

`@vscode/vsce` was not present in the repository; it was added as a local devDependency (not global) and used directly:

```bash
npm install --save-dev @vscode/vsce
npx vsce package --allow-missing-repository
```

**A real packaging defect was found and fixed during this pass**: the repository had no `.vscodeignore`, so the first packaging attempt bundled `test/` (43 dev fixture files), `out-test/` (22 compiled test files), `src/` (raw TypeScript, never needed at runtime), and both `tsconfig*.json` into the VSIX — 96 files, 97.54 KB. A `.vscodeignore` was added (excludes `test/**`, `out-test/**`, `src/**`, `tsconfig*.json`, `.gitignore`, `**/*.map`). This is a packaging-hygiene fix only — no behavior change. Re-ran `npm test` and `npx tsc -p tsconfig.json` afterward: still 21/21 pass, still clean compile.

Corrected result:
```
Generated VSIX:    metaml-workbench-explorer-0.1.0.vsix
Exact path:        C:\Users\Nirman\Desktop\ITP_a\metaml-vscode-plugin\metaml-workbench-explorer-0.1.0.vsix
Version:           0.1.0
Package contents:  12 files, 18.71 KB — package.json, readme.md, out/{commands,explorerTreeProvider,
                    extension,model,projectDetector,propertiesParser,statusBar,workbenchClient}.js
```

Two harmless `vsce` warnings remain and were not fixed (not defects, no fabricated info added to satisfy them): no `repository` field in `package.json` (this plugin folder has no git remote to report — `NOT VERIFIED` whether one should exist), and no `LICENSE` file (none was specified by the team; not invented here).

## 6. Install VSIX

**GUI path** (Extensions view → `...` → "Install from VSIX..." → select the file) is the documented VS Code mechanism — not separately screenshotted in this pass, but the equivalent CLI path below was run and verified directly:

```bash
code --install-extension "C:\Users\Nirman\Desktop\ITP_a\metaml-vscode-plugin\metaml-workbench-explorer-0.1.0.vsix"
```

Verified result:
```
Installation result:          "Extension 'metaml-workbench-explorer-0.1.0.vsix' was successfully installed."
Installed extension version:  metaml-team3.metaml-workbench-explorer@0.1.0  (confirmed via `code --list-extensions --show-versions`)
Extension visible:             yes
Activation result:             confirmed live in a NORMAL VS Code window (not the Extension Development
                                Host) — see §19 for the distinction and evidence
```

## 7. Start the MetaML Workbench

Verified directly from `C:\Users\Nirman\Desktop\ITP_a\metaml-workbench-source-of-truth\backend`. The repository ships its own launch script, `run-wbapi.cmd`, which exists specifically because a bare two-step Maven invocation fails on this machine (documented in the script's own comments — `NoDefaultCurrentDirectoryInExePath` and a reactor build-order pitfall):

```
Backend startup:   backend\run-wbapi.cmd
                    (internally: mvnw -pl workbench -am install -DskipTests, then mvnw -pl wbapi spring-boot:run)
Backend port:       8082, bound to 127.0.0.1 only (application.properties:9-10)
Frontend startup:   cd frontend && npm start   (react-scripts start, default CRA port 3000)
Frontend port:      3000 (NOT VERIFIED as pinned anywhere — no PORT override found; CRA default)
Required Java:      OpenJDK 25 (Temurin) — verified on this machine
Required Maven:     Apache Maven 3.9.11 via the repo's own mvnw wrapper — do not need a separate global install
Required Node:      Node 24.16.0 confirmed working for the frontend's own tooling (NOT independently
                    re-verified this pass, carried from earlier session evidence)
Environment vars:   none required beyond what run-wbapi.cmd itself sets
```

**Only the backend (`wbapi`) is required for every plugin feature** (Detection, Explorer, Navigation, Launch, Status, Stop). The frontend is the Workbench's own React authoring UI — needed only if you want to visually build/save a BPMN model before generating; it is not needed once a model already exists, and the plugin never talks to it.

Startup takes roughly 30–60 seconds from a cold `run-wbapi.cmd` (Maven install + Spring Boot + Camunda boot) — confirmed by direct timing during this pass.

## 8. Generate or obtain a real Target Platform

Using the actual Workbench implementation, not a fabricated shortcut:

1. With the backend running, either use the Workbench frontend (`http://localhost:3000`) to author/save a BPMN model, or reuse an already-saved one.
2. Generate: `POST http://localhost:8082/api/v1/wb/transmute/generate-project` with `{"modelId": "<id>"}` (the frontend's own "Generate" action calls this same endpoint — `frontend/src/services/workbench/WorkbenchService.js:53`).
3. The response's `data.directory` field is the exact, real path to open in VS Code.

Verified this pass with two independent real generations:
```
Generation procedure:      POST /api/v1/wb/transmute/generate-project {modelId}
Generated project A:       C:\Users\Nirman\Desktop\ITP_a\generated-target-platforms\joanna-demo
                            (processKey RedCollar.Manuf, projectId 5e6a0511-d1ad-499d-b487-61a77286812b)
Generated project B:       C:\Users\Nirman\Desktop\ITP_a\generated-target-platforms\liveverify-wiretransfer
                            (processKey Process_WireTransfer)
How to find the project:   the generate-project response body's `data.directory` field, or look for
                            .metaml-project.properties files under generated-target-platforms\
```

Never hand-author `.metaml-project.properties` and never copy a test fixture into a real workspace — both would defeat the point of the plugin reading real generator output.

## 9. First launch of the plugin (from a clean state)

1. Start the Workbench backend (§7).
2. Generate or locate a real Target Platform folder (§8).
3. `code "<path to the generated project>"` — open that folder directly as the VS Code workspace root.
4. Confirm the extension is installed and enabled (Extensions view, search "MetaML Workbench Explorer").
5. Open the Explorer sidebar (usually already open) — scroll to the bottom section, **"MetaML Target Platforms"**.
6. Expand it. Within a few seconds you should see one row per detected project, labeled with its `displayName`/`processKey` and a description showing the `processKey`.

If step 6 shows nothing, see §18 "Explorer is empty."

## 10. The MetaML Explorer — exact current UI

```
MetaML Target Platforms
│
└── <displayName>  <processKey>              ← one row per generated project found
    │                                          (tooltip on hover: Project ID / Root path / Status)
    ├── Processes
    │   ├── Proxy: <file>.bpmn                ← opens the real proxy BPMN
    │   └── Twin: <file>.bpmn                 ← opens the real twin BPMN (filename does NOT
    │                                            always contain "_twin" — labelled correctly either way)
    │
    ├── Components
    │   ├── Main                              ← generated Java NOT on the twin side
    │   │   └── <file>.java (one per file)
    │   └── Twin                              ← generated Java that IS on the twin side
    │       └── <file>.java
    │
    ├── Messaging                             ← RabbitMQ/coordination classes (proxy+twin classes
    │   └── <file>.java                          coexist here; never split further — see README)
    │
    └── Runtime                               ← the generated per-instance status controller
        └── <file>.java
```

| Node | Meaning | What it represents | On click |
|---|---|---|---|
| Project row | One discovered Target Platform | `.metaml-project.properties` + everything under that root | Nothing (expand/collapse); hover for tooltip |
| Processes | The BPMN pair | Proxy and Twin `.bpmn` files | Opens the file |
| Components → Main | Non-twin-side generated Java | Delegates/workers/controllers not on the twin side | Opens the file |
| Components → Twin | Twin-side generated Java | Anything whose path contains `twin` | Opens the file |
| Messaging | RabbitMQ + coordination classes | `messaging/` directory contents, `PairRegistry.java` | Opens the file |
| Runtime | Per-instance status endpoint source | `GeneratedProcessStatusController.java` | Opens the file |

A category node is **omitted entirely**, never shown empty, when a project's layout doesn't have it (e.g. a layout with no `coordination/`/`messaging/` directory shows no Messaging node at all — confirmed live against a real generated project during the prior verification pass).

## 11. Launch workflow

```
VS Code
   ↓
MetaML Explorer → hover the project row → click the ▶ inline icon
   (or: Command Palette → "MetaML: Launch Target Platform")
   ↓
POST http://127.0.0.1:8082/api/v1/wb/transmute/launch-project  {"projectId": "<id>"}
   ↓
Existing Workbench launcher (SpringBootProjectLauncher) — picks a free port, starts the
generated project's own JVM
   ↓
Target Platform JVM boots (Spring Boot + embedded Camunda)
   ↓
Running — a toast reads "MetaML: launched '<id>' on port <port>." and the status bar/tree update
```

- The exact `projectId` sent is the one read from that project's own `.metaml-project.properties` (or the containing directory name, if that file predates the `projectId` field).
- Startup normally takes **20–40 seconds** from a cold JVM (confirmed by direct timing this pass) — there is no in-progress spinner in this version; the command simply doesn't return until the Workbench itself has confirmed the app is listening.
- **A real double-click race was found and fixed during the prior verification pass**: clicking Launch twice in quick succession used to surface a confusing "failed to launch" error even though the project ended up running. A reentrancy guard now makes a second click while one is in flight show a benign "already in progress" message instead.
- If Launch fails, see §18 "Launch fails."

## 12. Runtime status workflow

```
Stopped  →  click ▶ Launch  →  Running
Running  →  click ⊗ Stop     →  Stopped
```

The **only** source of truth is `GET http://127.0.0.1:8082/api/v1/wb/transmute/running-projects` — a project is "running" iff its `projectId` appears in that list. This is polled automatically every 15 seconds (`metaml.pollIntervalSeconds` setting) and re-checked immediately after every Launch/Stop/Refresh action.

`GET /api/v1/platform/info` is **never** used for status — it was confirmed absent from the actually-configured production template (`templates/camundademo` only, not the live `../RedCollarTP` template), so it correctly plays no role here.

If the Workbench itself is unreachable (not started, network error), the status bar shows a distinct **"⚠ MetaML: Workbench unreachable"** state — confirmed live during this pass — never conflated with "Stopped."

## 13. Stop workflow

```
VS Code
   ↓
MetaML Explorer → hover the project row → click the ⊗ inline icon
   (or: Command Palette → "MetaML: Stop Target Platform")
   ↓
POST http://127.0.0.1:8082/api/v1/wb/transmute/stop-project  {"projectId": "<id>"}
   ↓
Existing launcher kills only the process tree IT started and tracks for that projectId
(confirmed live: wbapi's own 2 processes survived untouched while only the generated
 app's 2 processes were terminated)
   ↓
Stopped — toast reads "MetaML: stopped '<id>'."
```

If the platform was **already stopped**, clicking Stop again is a deliberate no-op — no error is shown, the status simply confirms "stopped." This was verified directly (a `404` from the backend on an already-stopped project is treated as benign, not an error).

## 14. Inspecting Proxy/Twin/BPMN artifacts

```
Target Platform
      |
      +── Processes → Proxy: <bpmn>          (open to read the proxy process definition)
      |
      +── Processes → Twin: <bpmn>           (open to read the twin process definition)
      |
      +── Components → Main                  (generated proxy-side Java)
      |
      +── Components → Twin                  (generated twin-side Java)
      |
      +── Messaging                          (RabbitMQ/coordination Java)
      |
      +── Runtime                            (per-instance status controller Java)
```

**The extension does not implement Proxy/Twin execution.** It only exposes the already-generated files and operates the already-existing Workbench APIs (Launch/Stop). Actual Proxy↔Twin synchronization happens entirely inside the generated JVM over the existing RabbitMQ broker — confirmed by real `launch.log` evidence (`TASK:`/`RESPONSE:` lines) during the prior verification pass, unmodified by anything in this plugin.

## 15. Red Collar demo procedure

1. Start the Workbench backend (§7): run `backend\run-wbapi.cmd`, wait ~30–60s for it to report ready.
2. Generate/open a Red Collar Target Platform (§8) — a real generation from a Red Collar-shaped model produces `processKey: RedCollar.Manuf`.
3. `code "<generated project path>"` — a **normal** VS Code window, not `--extensionDevelopmentPath`.
4. Confirm the MetaML Explorer shows the project row, labeled with its `processKey`.
5. Expand Processes/Components/Runtime; open the Proxy BPMN and one Twin worker `.java` file to show real generated content.
6. Click ▶ Launch. Wait ~20–40s. Status bar flips to "1/1 running."
7. Confirm Running — the toast names the assigned port.
8. Execute the workflow — the generated app exposes `POST /api/proxy/start?businessKey=<key>` and `POST /api/twin/start?businessKey=<key>` on its own assigned port; starting both with the **same** `businessKey` pairs them (confirmed: role `initiator`/`responder` returned).
9. Observe Proxy/Twin synchronization — tail the generated project's `launch.log` for `TASK:`/`RESPONSE:` RabbitMQ lines (terminal, supporting evidence only).
10. Confirm completion — both process instances reach `{"active": false}` (via the generated app's own `/api/v1/process/{id}/status`, or just watch the log settle).
11. Click ⊗ Stop from VS Code. Status bar flips back to "0/1 running."
12. Confirm Stopped — no error toast even if clicked twice.

## 16. Second-project demonstration (genericity proof)

```
Project A: RedCollar.Manuf — external-task-worker layout, non-suffix twin naming (RedCollar.Twin.bpmn)
Why it works: standard MetaML garment-manufacturing demo process

Project B: Process_WireTransfer — derived-twin naming (Process_WireTransfer_twin.bpmn),
           task-listener-based BPMN (Citi Bank wire-transfer review) — structurally unrelated to A
Why it is structurally different: different process domain, different twin-naming convention,
           different activity type (userTask+taskListener vs external-task)

What remains identical in the plugin: the exact same installed VSIX, zero code paths specific to
           either project name — confirmed by grepping src/ for "RedCollar"/"Manufacturing"/
           "WireTransfer" and finding matches only inside code comments, never in executable logic
```

Open Project B the same way as §9 and repeat the tree/Launch/Status/Stop checks — the identical extension binary handles both without any special-casing.

## 17. Troubleshooting

### Extension does not appear
- Check the installed VS Code version is `1.85.0` or newer.
- Confirm the VSIX actually installed: `code --list-extensions --show-versions | findstr metaml`.
- Confirm it's enabled (Extensions view — not disabled/uninstalled).
- Try "Developer: Reload Window" from the Command Palette.
- Check the Output panel → "Extension Host" channel for activation errors.

### MetaML project is not detected
- Confirm you opened the **generated project's own folder** as the workspace root (not its parent, not the Workbench repo).
- Confirm `.metaml-project.properties` actually exists at that root.
- Confirm the folder has the expected generated structure (`src/main/java`, `src/main/resources/processes`).

### Launch fails
- Confirm the Workbench (`wbapi`) is actually running and reachable at `http://127.0.0.1:8082`.
- Confirm `metaml.workbenchBaseUrl` in Settings matches where wbapi is actually listening.
- Confirm the project wasn't deleted/regenerated under a different id (a 404 here shows a warning naming the stale project — click Refresh).
- Check the Workbench's own console output for a Maven/Spring Boot startup error.

### Status remains Stopped
- Confirm `GET http://127.0.0.1:8082/api/v1/wb/transmute/running-projects` actually returns the project (test directly with `curl` or a browser).
- Confirm no firewall/network issue between VS Code and `127.0.0.1:8082`.
- Click the ↻ Refresh icon to force an immediate re-check.

### Stop fails
- If the platform was already stopped, this is expected to be silent, not an error — see §13.
- Otherwise, confirm the Workbench is reachable and check its console for the actual error.

### Explorer is empty
- Confirm the correct folder is open as the workspace root.
- Confirm `.metaml-project.properties` is present and parses as valid Java properties (a malformed file still shows a degraded row with a warning icon, not nothing at all — true emptiness means zero `.metaml-project.properties` files were found anywhere in the workspace).

### VSIX installs but extension does not activate
- Check `package.json`'s `activationEvents` — currently `workspaceContains:**/.metaml-project.properties`; the extension will **not** activate on an ordinary folder by design.
- Check `engines.vscode` (`^1.85.0`) against your installed VS Code version.
- Check `main` (`./out/extension.js`) actually exists inside the installed extension (it will, since `.vscodeignore` only strips dev files, never `out/`).
- Check the Extension Host log for a stack trace if it still doesn't activate on a folder that does have the marker file.

## 18. The terminal's role

**Required for normal operation:**
- Starting the Workbench backend (`run-wbapi.cmd`) — this repository has no one-click GUI launcher for it.

**Useful for setup/debugging only, never required for the demo itself:**
- Building/packaging the plugin (`npm install`, `npm test`, `vsce package`) — a one-time setup step before the demo, not part of it.
- Tailing `launch.log` to show RabbitMQ traffic — supporting evidence, not the primary demo surface.
- Direct `curl` calls to the Workbench API — only useful for troubleshooting, never needed if the plugin and Workbench frontend are both working.

The demo itself runs entirely through **Workbench (frontend, optional) + VS Code + MetaML Extension** once the backend is up.

## 19. Development Host vs. Normal VS Code — which was used when

| | Development Mode | Normal Mode |
|---|---|---|
| What it is | `code --extensionDevelopmentPath=<repo>` opens an "[Extension Development Host]"-titled window running the extension straight from source | The packaged `.vsix` installed like any other extension into your regular VS Code |
| Used for | The original live-verification pass (backend contract tracing, first UI screenshots, discovery of the double-click race and its fix) | This pass — proving the packaged artifact itself, not just the dev source tree |
| Verified this pass | — | ✅ install via `code --install-extension`, ✅ listed via `--list-extensions`, ✅ activation on a real generated project in a plain (non-dev-host) window, ✅ full Launch→Running→Stop→Stopped cycle, ✅ "Workbench unreachable" status state — all with the window title showing no `[Extension Development Host]` prefix |

**Do not treat Development Host testing as proof of normal installability** — they exercise different code paths (bundling/activation can break in ways source-tree testing can't catch, which is exactly what the `.vscodeignore` defect in §5 was).

## 20. Architecture diagram

```
                    MetaML Workbench
                           |
                      Generation
                           |
                           v
                Generated Target Platform
                           |
                    ONE Camunda Engine
                      /             \
                   Proxy            Twin
                      \             /
                       RabbitMQ
                           ^
                           |
                    Existing runtime
                           |
                    VS Code Plugin
                   /       |       \
              Detect    Explore   Operate
                 |          |         |
                 v          v         v
            Local files   Generated  Existing
            + metadata    artifacts  Workbench APIs
```

Unchanged from the live-verification pass — this operator pass introduced no architecture change, only a packaging fix.

---

## Demo Surface Table

| Action | Workbench | VS Code | Terminal |
|---|---:|---:|---:|
| Generate project | ✅ (or via API) | | (only if scripting the API directly) |
| Open project | | ✅ | (only to launch `code <path>`) |
| Detect project | | ✅ | |
| Explore artifacts | | ✅ | |
| Launch | | ✅ | |
| Observe status | | ✅ | |
| Execute Red Collar | (optional, via frontend) | (via generated app's own API) | supporting: tail `launch.log` |
| Stop | | ✅ | |
| Debug failure | | (Extension Host log) | ✅ (curl, Workbench console) |

---

## Final Operator Checklist

```
[ ] Workbench running (backend\run-wbapi.cmd, wait for readiness)
[ ] Target Platform generated (via frontend or POST /generate-project)
[ ] VSIX built and installed (npm test → npx vsce package → code --install-extension)
[ ] Generated project opened in VS Code as the workspace root
[ ] MetaML Explorer visible in the Explorer sidebar
[ ] Project row detected, correct processKey shown
[ ] Proxy/Twin/BPMN visible under Processes
[ ] Launch works (▶ icon, toast confirms port)
[ ] Running status visible (status bar "N/N running")
[ ] Red Collar workflow runs (POST /api/proxy/start + /api/twin/start with a shared businessKey)
[ ] Proxy/Twin synchronization observed (launch.log TASK:/RESPONSE: lines)
[ ] Stop works (⊗ icon, toast confirms)
[ ] Stopped status visible
[ ] Second project tested (different processKey, same extension binary)
```
