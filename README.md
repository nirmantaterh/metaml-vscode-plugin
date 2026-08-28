# MetaML Workbench Explorer (VS Code extension)

Developer-tooling layer for inspecting and operating generated MetaML **Target Platform**
projects from inside VS Code: a complete filesystem Explorer tree of the generated Target Platform,
direct file navigation into any generated file (Java, BPMN, configuration, pom.xml), and
Launch / Running Status / Open Target Platform / Stop lifecycle controls wired to the MetaML
Workbench's existing REST API. Introduces no new runtime, protocol, or backend endpoint.

**Scope note:** this is Task 6 of the MetaML class task list - explicitly *not* one of Team 3's
assigned tasks (Team 3 owns Task 1 primary, Task 2 partial, Task 3). Building it is self-initiated
work extending past the team's required scope; keep that framing in any demo or writeup.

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
  `http://127.0.0.1:8082` (configurable via the `metaml.workbenchBaseUrl` setting).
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
