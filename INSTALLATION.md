# MetaML VS Code Plugin: Installation and Run Instructions

> **Note:** this guide predates AI-driven Twin activity evolution (Twin discovery, natural-language
> component evolution, governance, bridge, execution output). It still correctly covers
> install/build and the Target Platform Explorer/Launch/Stop lifecycle. For the AI-evolution
> workflow, see [README.md](README.md#ai-driven-twin-activity-evolution).

## 1. Prerequisites

You need:
- Any OS (Windows, macOS, Linux)
- VS Code (version `^1.85.0` or higher)
- Java 17+ and Maven (required when running the MetaML Workbench backend)
- Node.js and npm (only required if building or packaging the plugin from source)

> [!NOTE]
> You do **not** need Node.js or npm just to install and use the pre-packaged `.vsix` extension file.

The plugin is distributed as a standalone `.vsix` package and is not currently published on the public VS Code Marketplace.

---

## 2. Architecture & Repositories

The plugin is a **standalone extension** that operates independently from the MetaML Workbench source codebase. It communicates with the MetaML Workbench backend via its local REST API.

```text
Generated Target Platform Project
          │
          │ (direct filesystem access)
          ▼
   VS Code Plugin (MetaML Workbench Explorer)
          │
          │ (REST API on http://localhost:8082)
          ▼
 MetaML Workbench Backend
          │
          │ (launch / stop / status)
          ▼
 Target Platform JVM (Spring Boot)
          │
          │ (dynamically allocated port)
          ▼
 http://127.0.0.1:<dynamic_port>/ (Target Platform Web UI)
```

---

## 3. Step-by-Step Setup & Run Guide

### Step 1: Install the Extension (`.vsix`)

Open a terminal in the extension directory, or provide the path to `metaml-workbench-explorer-0.1.0.vsix`:

```bash
code --install-extension ./metaml-workbench-explorer-0.1.0.vsix --force
```

**GUI Alternative:**
1. Open VS Code.
2. Go to the **Extensions** view (`Ctrl+Shift+X` / `Cmd+Shift+X`).
3. Click the `...` menu (Views and More Actions) at the top right of the Extensions panel.
4. Select **Install from VSIX...** and choose the `metaml-workbench-explorer-0.1.0.vsix` file.

---

### Step 2: Start the MetaML Workbench Backend

Clone the canonical MetaML repository and build its checked-in backend modules before starting
`wbapi`. From the MetaML repository root:

```powershell
cd .\backend
.\mvnw.cmd -pl wbapi -am install -DskipTests
.\mvnw.cmd -pl wbapi spring-boot:run
```

Leave this process running in the background. By default, the Workbench listens at:
```text
http://localhost:8082
```
Verify the plugin reachability endpoint in a second terminal:

```powershell
curl.exe http://localhost:8082/api/v1/wb/transmute/running-projects
```

For macOS/Linux, replace `mvnw.cmd` with `./mvnw`. The complete two-repository handoff guide is
available in the [MetaML repository](https://github.com/nirmantaterh/metaml_su_2026/blob/master/VS_CODE_PLUGIN_HANDOFF.md).
If your Workbench runs on a custom port or host, customize `metaml.workbenchBaseUrl` in VS Code Settings.

---

### Step 3: Open a Generated Target Platform Project in VS Code

Open any generated MetaML Target Platform directory in VS Code:

```bash
code /path/to/generated-target-platform
```

> [!TIP]
> The extension automatically detects any workspace containing a valid `.metaml-project.properties` descriptor file.

---

### Step 4: Explore the Target Platform Filesystem Tree

1. Open the VS Code Explorer sidebar (`Ctrl+Shift+E` / `Cmd+Shift+E`).
2. Scroll to the **MetaML Target Platforms** tree view.
3. The root item displays your detected project with its current status (`Stopped` or `Running`).
4. Expand the tree to browse the complete generated project structure (`src/main/java`, `processes/*.bpmn`, `static/index.html`, `pom.xml`, etc.).
5. Click on any file to open and view it in the native VS Code editor.

---

### Step 5: Launch the Target Platform

1. When stopped, click the inline **Launch** button (`▶`) on the project row, or open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and select:
   ```text
   MetaML: Launch Target Platform
   ```
2. The Workbench starts the project as a background process and dynamically assigns an available network port.
3. Once running:
   - The status icon switches to `vm-running`.
   - The status bar updates to indicate the running project count.
   - The inline controls update to show **Open Target Platform** and **Stop**.

---

### Step 6: Open the Target Platform Browser Application

1. Click the inline **Open Target Platform** button (`🌐` / `$(browser)`) on the project row, or run from the Command Palette:
   ```text
   MetaML: Open Target Platform
   ```
2. VS Code resolves the dynamic port assigned by the Workbench and opens your default browser at:
   ```text
   http://127.0.0.1:<dynamic_port>/
   ```
3. You will see the live, user-facing Target Platform web application dashboard served by the running Spring Boot instance.

---

### Step 7: Stop the Target Platform

1. When finished, click the inline **Stop** button (`⊗` / `$(stop)`) on the project row, or run from the Command Palette:
   ```text
   MetaML: Stop Target Platform
   ```
2. The background process is terminated, and the project returns to the `Stopped` state with the `Launch` action restored.

---

## 4. Building & Packaging from Source (For Developers)

If you modify the extension source code, build and package a new `.vsix` with:

```bash
# Navigate to the extension project folder
cd /path/to/metaml-vscode-plugin

# Install dependencies and run tests
npm install
npm test

# Compile TypeScript and package VSIX
npm run compile
npx @vscode/vsce package --allow-missing-repository

# Reinstall into VS Code
code --install-extension ./metaml-workbench-explorer-0.1.0.vsix --force
```

After installing, reload VS Code (`Developer: Reload Window` via Command Palette).

---

## 5. Troubleshooting

| Issue | Cause | Solution |
|---|---|---|
| **Plugin does not appear in VS Code** | Extension not installed or workspace not activated | Check installed extensions for *MetaML Workbench Explorer*. Open a folder containing `.metaml-project.properties`. Reload window (`Ctrl+R` / `Cmd+R`). |
| **Status shows "Workbench unreachable"** | Workbench backend is not running, or its running-projects endpoint is unavailable | From `backend`, run `./mvnw`/`mvnw.cmd -pl wbapi -am install -DskipTests`, then start `wbapi`. Verify `http://localhost:8082/api/v1/wb/transmute/running-projects`. |
| **Launch button is missing** | Project already running or context not recognized | If the project is running, `[Open Target Platform]` and `[Stop]` are shown instead. If stopped, verify the latest VSIX package is installed. |
| **Open Target Platform fails to open browser** | Target Platform is stopped or port is unresolved | Ensure the project is in `Running` state and the Workbench returned an assigned port. |

---

## 6. Quick Verification Checklist

```text
[ ] Extension VSIX installed in VS Code
[ ] Workbench running on http://localhost:8082
[ ] Generated Target Platform project folder opened in VS Code
[ ] "MetaML Target Platforms" view visible in Explorer
[ ] Complete filesystem tree visible and files open on click
[ ] Launch starts background process and transitions to Running
[ ] Open Target Platform opens http://127.0.0.1:<port>/ in browser
[ ] Stop terminates background process and returns to Stopped
```
