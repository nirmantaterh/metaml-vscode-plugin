# MetaML VS Code Plugin: Local Installation and Run Instructions

> **Note:** This guide covers plugin installation, build steps, and the Target Platform Explorer/Launch/Stop lifecycle. For Twin discovery and AI-driven component evolution, see [README.md](README.md#ai-driven-twin-activity-evolution).

## 1. Prerequisites

You need:
- VS Code (^1.85.0)
- Running MetaML Workbench backend (`wbapi` on port 8082)
- Java 17+ / Maven wrapper (when running the MetaML Workbench)
- Node.js 18+ / npm (only when developing or building the plugin from source)

The plugin communicates with the running MetaML Workbench through its REST API.

## 2. Plugin Location

The extension source resides in:

```text
metaml-vscode-plugin/
```

It is a standalone extension independent of the Workbench repository.

## 3. Install the Local VSIX

To package and install the extension:

```powershell
npx @vscode/vsce package --allow-missing-repository
code --install-extension metaml-workbench-explorer-0.1.0.vsix --force
```

GUI alternative: In VS Code, go to Extensions → `...` → **Install from VSIX...** and select `metaml-workbench-explorer-0.1.0.vsix`.

## 4. Start the MetaML Workbench

```powershell
cd backend
mvn spring-boot:run -pl wbapi
```

Leave it running. The plugin communicates with the Workbench API at:

```text
http://127.0.0.1:8082
```

The Workbench backend manages Target Platform generation, lifecycle tracking, and launch/stop commands.

## 5. Open a Generated Target Platform

Open a generated Target Platform directory in VS Code:

```powershell
code generated-target-platforms/<project-id>
```

The extension detects valid generated MetaML Target Platform projects automatically.

## 6. Open the MetaML View

In VS Code, open **View → Explorer** and navigate to:

```text
MetaML Target Platforms
```

The extension detects valid Target Platform projects containing `.metaml-project.properties`.

## 7. Complete Target Platform Tree

The view exposes the actual filesystem-backed project tree:

```text
MetaML Target Platforms
└── RedCollar.Manuf
    ├── .github
    ├── .mvn
    ├── src
    │   ├── main
    │   │   ├── java
    │   │   └── resources
    │   └── ...
    ├── pom.xml
    ├── README.md
    └── .metaml-project.properties
```

Directories can be expanded and files open in the native VS Code editor.

## 8. Launch

When stopped, the project row exposes the **Launch** action.

Command:
```text
MetaML: Launch Target Platform
```

Lifecycle:
```text
Stopped → Launch → Running
```

## 9. Running State

After launch, the extension queries the Workbench for the dynamically assigned port.

Status indicator:
```text
MetaML: 1/1 running
```

The project row exposes:
```text
[Open Target Platform] [Stop]
```

## 10. Open Target Platform

While running, click **Open Target Platform**.

The extension resolves the dynamic port and opens the URL in the default browser:

```text
http://127.0.0.1:<dynamic-port>/
```

## 11. Stop

While running, click **Stop**.

Lifecycle:
```text
Running → Stop → Stopped
```

The status updates to:
```text
MetaML: 0/1 running
```

## 12. Rebuild and Reinstall After Plugin Changes

When modifying plugin source code:

```powershell
npm test
npm run compile
npx @vscode/vsce package --allow-missing-repository
code --install-extension metaml-workbench-explorer-0.1.0.vsix --force
```

Then reload or restart VS Code.

## 13. Troubleshooting

### Plugin does not appear
Verify the VSIX installation, check VS Code Extensions for **MetaML Workbench Explorer**, and reload the window.

### MetaML Target Platforms is empty
Ensure you have opened the root directory of a generated Target Platform project containing `.metaml-project.properties`.

### Workbench unreachable
Ensure the MetaML Workbench backend is running and listening on `http://127.0.0.1:8082`.

### Launch button missing
Verify the project is detected and in a stopped state. Reload VS Code if needed.

### Open Target Platform does not work
Verify the project has started successfully and a port was assigned by the Workbench.

### Stop does not work
Verify the Workbench is reachable and the project process is active.

---

## Quick Start

```text
1. Package and install the .vsix.
2. Start the MetaML Workbench on port 8082.
3. Open a generated Target Platform folder in VS Code.
4. Open the MetaML Target Platforms view.
5. Click Launch and wait for the Running state.
6. Click Open Target Platform to view the running app.
7. Click Stop to terminate the runtime process.
```

---

## Architecture

```text
Generated Target Platform
          │
          │ filesystem
          ▼
    VS Code Plugin
          │
          │ REST API
          ▼
  MetaML Workbench :8082
          │
          │ launch / stop
          ▼
  Target Platform JVM
          │
          │ dynamic port
          ▼
  http://127.0.0.1:<port>/
```
