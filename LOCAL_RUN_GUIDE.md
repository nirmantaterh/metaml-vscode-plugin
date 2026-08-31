# MetaML VS Code Plugin: Local Installation and Run Instructions

> **Note:** this guide predates AI-driven Twin activity evolution. It still correctly covers
> install/build and the Target Platform Explorer/Launch/Stop lifecycle. For Twin discovery and
> AI-driven component evolution, see [README.md](README.md#ai-driven-twin-activity-evolution).

## 1. Prerequisites

You need:
- Windows
- VS Code
- Access to the MetaML Workbench source-of-truth repository
- Java/Maven when running the MetaML Workbench
- Node.js/npm only when rebuilding the plugin

You do **not** need Node.js/npm to install and use the existing `.vsix`.

The plugin is not currently published on the VS Code Marketplace.

## 2. Plugin Location

```text
C:\Users\Nirman\Desktop\ITP_a\metaml-vscode-plugin
```

The plugin is a standalone VS Code extension. It does **not** need to be placed inside:

```text
C:\Users\Nirman\Desktop\ITP_a\metaml-workbench-source-of-truth
```

It communicates with the running MetaML Workbench through its REST API.

## 3. Install the Local VSIX

Current verified package:

```powershell
code --install-extension "C:\Users\Nirman\Desktop\ITP_a\metaml-vscode-plugin\metaml-workbench-explorer-0.1.0.vsix" --force
```

GUI alternative: VS Code → Extensions → `...` → **Install from VSIX...**

## 4. Start the MetaML Workbench

```powershell
cd "C:\Users\Nirman\Desktop\ITP_a\metaml-workbench-source-of-truth\backend"
mvn spring-boot:run -pl wbapi
```

Leave it running. The plugin expects:

```text
http://127.0.0.1:8082
```

The Workbench is required for Launch, Running/Stopped status, Stop, and Open Target Platform.

## 5. Open a Generated Target Platform

Example:

```powershell
code "C:\Users\Nirman\Desktop\ITP_a\generated-target-platforms\3c759953-df86-44aa-a74f-d9d5971079d9"
```

The extension is generic and is not hardcoded to Red Collar.

## 6. Open the MetaML View

In VS Code, open **View → Explorer** and find:

```text
MetaML Target Platforms
```

The extension detects valid generated MetaML Target Platform projects automatically.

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

It is not a curated semantic representation. Directories can be expanded and actual files open in the native VS Code editor.

## 8. Launch

When stopped, the project row exposes **Launch**.

The registered command is:

```text
MetaML: Launch Target Platform
```

Lifecycle:

```text
Stopped
   ↓
Launch
   ↓
Running
```

## 9. Running State

After launch, the extension obtains the dynamically assigned Target Platform port from the Workbench.

The status bar should show something like:

```text
MetaML: 1/1 running
```

The project row should expose:

```text
[Open Target Platform] [Stop]
```

Do not assume a fixed port.

## 10. Open Target Platform

While running, click **Open Target Platform**.

The extension resolves the dynamic port and opens:

```text
http://127.0.0.1:<dynamic-port>/
```

in the external browser.

The browser shows whatever web application the generated Target Platform actually serves. Different generated templates may expose different UIs.

## 11. Stop

While running, click **Stop**.

Lifecycle:

```text
Running
   ↓
Stop
   ↓
Stopped
```

The status should return to approximately:

```text
MetaML: 0/1 running
```

and **Launch** should become available again.

## 12. Rebuild and Reinstall After Plugin Changes

Only required when modifying plugin source:

```powershell
cd "C:\Users\Nirman\Desktop\ITP_a\metaml-vscode-plugin"

npm test
npm run compile
npx @vscode/vsce package --allow-missing-repository
code --install-extension "C:\Users\Nirman\Desktop\ITP_a\metaml-vscode-plugin\metaml-workbench-explorer-0.1.0.vsix" --force
```

Then reload or restart VS Code.

## 13. Optional Extension Development Host

For development, open:

```text
C:\Users\Nirman\Desktop\ITP_a\metaml-vscode-plugin
```

in VS Code and use the extension-development workflow configured by the current package.

For normal use or demonstration, use the packaged `.vsix` in normal VS Code.

## 14. Troubleshooting

### Plugin does not appear
Verify the VSIX installation, check VS Code Extensions for **MetaML Workbench Explorer**, then reload/restart VS Code.

### MetaML Target Platforms is empty
Open an actual generated MetaML Target Platform containing:

```text
.metaml-project.properties
```

### Workbench unreachable
Verify the Workbench is running at:

```text
http://127.0.0.1:8082
```

### Launch button missing
Verify the project is detected, stopped, and that the latest VSIX is installed. Reload VS Code.

### Open Target Platform does not work
Verify the project is running, a dynamic port was assigned, the Workbench is reachable, and the generated Target Platform actually contains a web UI.

### Stop does not work
Verify the Workbench is reachable and the project is running.

---

# Quick Start

```text
1. Install the .vsix.
2. Start the MetaML Workbench on port 8082.
3. Open a generated Target Platform folder in VS Code.
4. Open MetaML Target Platforms.
5. Click Launch.
6. Wait for Running.
7. Click Open Target Platform.
8. Inspect the actual Target Platform in the browser.
9. Return to VS Code.
10. Click Stop.
```

---

# Architecture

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

The plugin remains a standalone VS Code extension and does not need to be copied into the Workbench source repository.

---

# Verification Checklist

```text
[ ] VSIX installed
[ ] Workbench running on 127.0.0.1:8082
[ ] Generated Target Platform opened in VS Code
[ ] MetaML Target Platforms visible
[ ] Complete filesystem tree visible
[ ] Files open in native VS Code editor
[ ] Launch works
[ ] Running status appears
[ ] Open Target Platform appears
[ ] Actual Target Platform UI opens
[ ] Stop works
[ ] Stopped status returns
```
