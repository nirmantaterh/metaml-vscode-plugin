// Discovery engine for generated MetaML Target Platform projects. Uses only Node's built-in
// fs/path - no `vscode` import - so it can be unit tested directly against real or synthetic
// fixture directories on disk, independent of the Extension Development Host.
//
// Contains zero hardcoded project/vendor names. The only structural literals it knows about are
// the ones proven, by inspecting real generated projects, to be stable across all three known
// generated-project layouts: the lowercase path segment "twin", the directory name "messaging",
// the filename "PairRegistry.java", and the directory name "status". The non-twin side's folder
// name ("manufacturing" in one layout, "proxy" or "delegate" in the others) does NOT generalize,
// so it is deliberately never matched on.

import * as fs from "fs";
import * as path from "path";
import { parseProperties, PropertiesParseError } from "./propertiesParser";
import { BpmnFile, ComponentBuckets, DiscoveredProject, ProcessInfo, ProjectIdentity } from "./model";

const METADATA_FILENAME = ".metaml-project.properties";
const PROCESSES_SUBPATH = path.join("src", "main", "resources", "processes");
const JAVA_SUBPATH = path.join("src", "main", "java");

// Directories never worth descending into while searching for project roots - purely a
// performance/noise guard, not part of the discovery contract itself.
const SEARCH_EXCLUDES = new Set(["node_modules", ".git", "target", "out", ".vscode-test"]);

/**
 * Recursively finds every `.metaml-project.properties` file under `searchRoot` and returns the
 * absolute path to each one's containing directory (one entry per distinct Target Platform).
 * Handles both the "single project workspace" case (the workspace folder IS the project root)
 * and the "parent of multiple projects" case (several matches under one opened folder).
 */
export function findMetamlProjectRoots(searchRoot: string): string[] {
    const roots: string[] = [];
    walk(searchRoot);
    return roots;

    function walk(dir: string): void {
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return; // unreadable directory - skip rather than fail the whole scan
        }
        for (const entry of entries) {
            if (entry.isDirectory()) {
                if (SEARCH_EXCLUDES.has(entry.name)) continue;
                walk(path.join(dir, entry.name));
            } else if (entry.isFile() && entry.name === METADATA_FILENAME) {
                roots.push(dir);
            }
        }
    }
}

/**
 * Discovers everything about one generated project rooted at `rootPath`. Never throws: a
 * malformed properties file yields a degraded entry (parseError set, processKey undefined,
 * projectId falls back to the directory name) rather than aborting - one bad project must not
 * take down discovery for the rest of the workspace.
 */
export function discoverProject(rootPath: string): DiscoveredProject {
    const sourceFile = path.join(rootPath, METADATA_FILENAME);
    const identity = readIdentity(rootPath, sourceFile);
    const processes = identity.parseError ? { proxyBpmn: undefined, twinBpmn: undefined, ambiguousBpmns: [] } : findBpmnPair(rootPath, identity.processKey);
    const components = classifyJavaSources(rootPath);
    return { identity, processes, components };
}

/** Convenience: discover every project found under any of the given workspace search roots. */
export function discoverProjects(searchRoots: string[]): DiscoveredProject[] {
    const projectRoots = searchRoots.flatMap(findMetamlProjectRoots);
    const uniqueRoots = Array.from(new Set(projectRoots));
    return uniqueRoots.map(discoverProject);
}


function readIdentity(rootPath: string, sourceFile: string): ProjectIdentity {
    const directoryName = path.basename(rootPath);
    let text: string;
    try {
        text = fs.readFileSync(sourceFile, "utf8");
    } catch (e) {
        return {
            rootPath,
            sourceFile,
            processKey: undefined,
            projectId: directoryName,
            displayName: undefined,
            modelId: null,
            parseError: `Could not read ${METADATA_FILENAME}: ${(e as Error).message}`,
        };
    }

    try {
        const props = parseProperties(text);
        return {
            rootPath,
            sourceFile,
            processKey: props.processKey,
            // Documented fallback: some real fixtures predate the projectId field and only carry
            // processKey - the containing directory name doubles as the identity for those,
            // mirroring SpringBootProjectGenerator's own fallback logic.
            projectId: props.projectId && props.projectId.length > 0 ? props.projectId : directoryName,
            displayName: props.displayName,
            modelId: null,
            parseError: undefined,
        };
    } catch (e) {
        const message = e instanceof PropertiesParseError ? e.message : (e as Error).message;
        return {
            rootPath,
            sourceFile,
            processKey: undefined,
            projectId: directoryName,
            displayName: undefined,
            modelId: null,
            parseError: message,
        };
    }
}

function findBpmnPair(rootPath: string, processKey: string | undefined): ProcessInfo {
    const processesDir = path.join(rootPath, PROCESSES_SUBPATH);
    let filenames: string[];
    try {
        filenames = fs.readdirSync(processesDir).filter((f) => f.toLowerCase().endsWith(".bpmn"));
    } catch {
        return { proxyBpmn: undefined, twinBpmn: undefined, ambiguousBpmns: [] };
    }

    const bpmnFiles: BpmnFile[] = filenames.map((filename) => {
        const filePath = path.join(processesDir, filename);
        return { path: filePath, processId: readBpmnProcessId(filePath) };
    });

    // Identify the proxy file via the declared processKey first (primary, most reliable signal).
    // Only fall back to filename matching (<processKey>.bpmn) if no file's declared process id
    // matches - a real fixture proves declared-id matching is required, since twin filenames do
    // not reliably relate to the proxy's filename by suffix (see readme note below).
    let proxyBpmn = processKey ? bpmnFiles.find((f) => f.processId === processKey) : undefined;
    if (!proxyBpmn && processKey) {
        proxyBpmn = bpmnFiles.find((f) => path.basename(f.path) === `${processKey}.bpmn`);
    }
    if (!proxyBpmn && bpmnFiles.length === 1) {
        // Only one BPMN exists at all and we couldn't confirm it by key - still surface it as the
        // proxy rather than leaving the whole project without a process, but do not fabricate a twin.
        proxyBpmn = bpmnFiles[0];
    }

    const remaining = bpmnFiles.filter((f) => f !== proxyBpmn);

    let twinBpmn: BpmnFile | undefined;
    let ambiguousBpmns: BpmnFile[] = [];
    if (remaining.length === 1) {
        // "The other file" rule. Proven necessary: a real fixture pairs `Process_WireTransfer.bpmn`
        // with `RedCollar.Twin.bpmn` - no filename suffix relates them at all - so whenever exactly
        // one candidate remains after identifying the proxy, it IS the twin, not merely "probably".
        twinBpmn = remaining[0];
    } else if (remaining.length > 1) {
        twinBpmn = remaining.find((f) => f.processId?.endsWith("_twin"));
        if (!twinBpmn) {
            // More than one candidate and no `_twin`-suffixed process id to disambiguate - do not
            // guess. Surface everything so the UI can show a warning instead of silently misclassifying.
            ambiguousBpmns = remaining;
        }
    }

    return { proxyBpmn, twinBpmn, ambiguousBpmns };
}

// Deliberately not a full XML parser (no dependency needed for one attribute). Matches
// `<...process ... id="...">` for any namespace prefix (bpmn:, bpmn2:, camunda's own export uses
// bpmn2: throughout this repo's fixtures) and either attribute order (id before or after other
// attributes), since BPMN files are attribute-order-agnostic XML.
const PROCESS_ID_PATTERN = /<(?:[\w-]+:)?process\b[^>]*\bid\s*=\s*"([^"]+)"/i;

function readBpmnProcessId(filePath: string): string | undefined {
    try {
        const text = fs.readFileSync(filePath, "utf8");
        const match = PROCESS_ID_PATTERN.exec(text);
        return match?.[1];
    } catch {
        return undefined;
    }
}

function classifyJavaSources(rootPath: string): ComponentBuckets {
    const javaRoot = path.join(rootPath, JAVA_SUBPATH);
    const buckets: ComponentBuckets = { twinFiles: [], mainFiles: [], messagingFiles: [], statusFiles: [] };

    let files: string[];
    try {
        files = listJavaFilesRecursively(javaRoot);
    } catch {
        return buckets;
    }

    for (const file of files) {
        const relPath = path.relative(javaRoot, file);
        const segments = relPath.split(path.sep).map((s) => s.toLowerCase());
        const filename = path.basename(file);

        if (segments.includes("status")) {
            // Runtime bucket - GeneratedProcessStatusController is generated unconditionally by
            // shared generator code for every layout, so this check alone is layout-agnostic.
            buckets.statusFiles.push(file);
        } else if (filename === "PairRegistry.java" || segments.includes("messaging")) {
            // Messaging bucket. Deliberately never split into proxy/twin sub-buckets: real
            // fixtures show proxy-side (TaskQueueListener, ResponseQueuePublisher,
            // ManufacturingMessageListener) and twin-side (TwinMessageListener) classes coexisting
            // in one flat messaging/ directory - any directory- or filename-based split would be
            // a guess, not a proven rule.
            buckets.messagingFiles.push(file);
        } else if (segments.includes("twin")) {
            // Generalizes across every known layout: worker/twin, delegate/twin, controller/twin,
            // twin/delegates, twin/events, twin/listeners all contain this literal segment.
            buckets.twinFiles.push(file);
        } else {
            // Generic "main/other side" bucket. Deliberately never labelled "proxy" or
            // "manufacturing" - those folder names differ per layout and neither generalizes.
            buckets.mainFiles.push(file);
        }
    }

    return buckets;
}

function listJavaFilesRecursively(dir: string): string[] {
    const result: string[] = [];
    walk(dir);
    return result;

    function walk(current: string): void {
        const entries = fs.readdirSync(current, { withFileTypes: true });
        for (const entry of entries) {
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) {
                walk(full);
            } else if (entry.isFile() && entry.name.endsWith(".java")) {
                result.push(full);
            }
        }
    }
}
