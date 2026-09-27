# MetaML Workbench Explorer — Operator Guide

> **Note:** For Twin discovery and AI-driven component evolution workflows, see [README.md](README.md#ai-driven-twin-activity-evolution). This guide details the installation, build, and Target Platform Explorer/Launch/Stop lifecycle operations.

---

## 1. Overview

`metaml-workbench-explorer` is a developer-tooling extension for VS Code that operates with generated MetaML Target Platform projects. It interacts with the MetaML Workbench REST API and inspects generated projects on disk, providing an integrated workflow within VS Code.

## 2. Capabilities

| Feature | How to invoke | What it does | Backend/API involved |
|---|---|---|---|
| Project detection | Automatic on opening a folder | Scans the workspace for `.metaml-project.properties`; activates only if found | Filesystem inspection |
| MetaML Explorer | Explorer sidebar → "MetaML Target Platforms" | Renders complete filesystem tree (.github, .mvn, src, pom.xml, etc.) from the real generated files | Filesystem inspection |
| Artifact navigation | Click any file in the tree | Opens the file (.java, .bpmn, .xml, .properties) in VS Code's editor | None |
| Launch | ▶ inline icon on the project row, or Command Palette → "MetaML: Launch Target Platform" | `POST /api/v1/wb/transmute/launch-project {projectId}` | Workbench `wbapi` (port 8082) |
| Runtime status | Automatic (status bar + tree icon), refreshes periodically | `GET /api/v1/wb/transmute/running-projects`, membership check | Workbench `wbapi` |
| Open Target Platform | 🌐 inline icon (when Running), or Command Palette → "MetaML: Open Target Platform" | Opens `http://127.0.0.1:<port>/` in the default browser using VS Code's `openExternal` | Workbench `wbapi` for port resolution |
| Stop | ⊗ inline icon (when Running), or Command Palette → "MetaML: Stop Target Platform" | `POST /api/v1/wb/transmute/stop-project {projectId}` | Workbench `wbapi` |
| Refresh | ↻ icon in the view title bar | Re-scans disk and polls runtime status immediately | Workbench `wbapi` |

## 3. Prerequisites

- **VS Code**: ^1.85.0
- **Node.js**: 18+ (for building the extension)
- **npm**: Standard npm package manager
- **MetaML Workbench**: Running instance of `wbapi` on port 8082 for Launch/Stop/Status operations

## 4. Build

From the plugin project directory:

```bash
npm install
npm test
npm run compile
```

`npm test` compiles TypeScript and executes the automated test suite against test fixtures. `npm run compile` produces the runtime JavaScript output in `out/`.

## 5. Package VSIX

To generate the `.vsix` distribution package:

```bash
npx @vscode/vsce package --allow-missing-repository
```

This generates `metaml-workbench-explorer-0.1.0.vsix` containing the extension code, manifest, and runtime assets.

## 6. Install VSIX

Install via the VS Code CLI:

```bash
code --install-extension metaml-workbench-explorer-0.1.0.vsix --force
```

Alternatively, open VS Code, go to the Extensions view, click the `...` menu in the top right, and select **Install from VSIX...**.

## 7. Starting the MetaML Workbench

Start the Workbench backend from the repository root:

```bash
backend\run-wbapi.cmd
```

By default:
- Backend port: `8082`, bound to `127.0.0.1`
- Frontend UI (optional): `http://localhost:3000`

The backend provides the API for target platform lifecycle operations.

## 8. Generating a Target Platform

1. With the backend running, create or load a BPMN model in the Workbench.
2. Trigger code generation via the Workbench UI or via POST to `/api/v1/wb/transmute/generate-project` with `{"modelId": "<id>"}`.
3. The response provides the target directory of the generated platform.

## 9. Opening a Target Platform

1. Launch VS Code pointing to the generated Target Platform directory:
   ```bash
   code <path-to-generated-project>
   ```
2. In the Explorer sidebar, navigate to **"MetaML Target Platforms"**.
3. The project row appears labeled with the project's identifier and execution status.

## 10. The MetaML Explorer Tree Structure

```text
MetaML Target Platforms
└── <displayName>  <processKey>
    ├── Processes
    │   ├── Proxy: <file>.bpmn
    │   └── Twin: <file>.bpmn
    ├── Components
    │   ├── Main
    │   │   └── <file>.java
    │   └── Twin
    │       └── <file>.java
    ├── Messaging
    │   └── <file>.java
    └── Runtime
        └── <file>.java
```

- **Processes**: Proxy and Twin `.bpmn` process models.
- **Components → Main**: Generated service delegates and external task workers for the primary process.
- **Components → Twin**: Generated workers and decision agent interfaces for the twin process.
- **Messaging**: AMQP configuration, queue listeners, and publishers coordinating proxy and twin execution.
- **Runtime**: Dynamic process status controller source files.

## 11. Launch Workflow

1. In the MetaML Explorer view, hover over the project row and click **Launch** (▶), or invoke **MetaML: Launch Target Platform** from the Command Palette.
2. The extension issues `POST /api/v1/wb/transmute/launch-project` with the `projectId`.
3. The Workbench launches the Spring Boot application JVM on a dynamically allocated port.
4. When initialized, the status updates to **Running**, displaying the assigned port.

## 12. Runtime Status Workflow

The extension queries `GET /api/v1/wb/transmute/running-projects` periodically (default: 15 seconds) to determine active platforms.

- If the project is running, the status bar displays `MetaML: 1/1 running`.
- If the Workbench backend is stopped or unreachable, the status bar displays `⚠ MetaML: Workbench unreachable`.

## 13. Stop Workflow

1. In the MetaML Explorer view, click **Stop** (⊗) on the running project row.
2. The extension sends `POST /api/v1/wb/transmute/stop-project`.
3. The Workbench terminates the application process.
4. The status bar and tree update to show the project as stopped.

## 14. Troubleshooting

### Extension does not appear
- Ensure VS Code version is ^1.85.0.
- Verify the extension is installed via `code --list-extensions`.
- Reload the window via **Developer: Reload Window**.

### Target Platform is not detected
- Confirm the root folder opened in VS Code contains `.metaml-project.properties`.
- Check that the directory contains the generated project structure (`src/main/java`, `pom.xml`).

### Launch fails
- Confirm the Workbench backend is accessible at `http://127.0.0.1:8082`.
- Verify `metaml.workbenchBaseUrl` in VS Code settings matches the backend URL.
- Review Workbench terminal output for Maven or port binding errors.

### Workbench unreachable
- Verify the Workbench backend process is active and listening on port 8082.

---

## Operator Checklist

```text
[ ] Workbench backend running on 127.0.0.1:8082
[ ] Target Platform generated via Workbench
[ ] Extension packaged and installed
[ ] Generated project directory opened in VS Code
[ ] MetaML Target Platforms tree visible in Explorer
[ ] Project row detected and displaying process metadata
[ ] Artifact navigation opens generated files in editor
[ ] Launch starts the project and assigns a dynamic port
[ ] Status bar updates to Running state
[ ] Open Target Platform opens application in browser
[ ] Stop terminates the Target Platform process
```
