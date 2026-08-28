// Minimal, dependency-free parser for the Java `.properties` format used by
// `.metaml-project.properties` (written by SpringBootProjectGenerator.writeProjectMetadata via
// java.util.Properties#store). Deliberately small: we only need key=value pairs, `#`/`!`
// comment lines, and tolerance for a missing trailing newline or a leading BOM - java.util.Properties
// itself supports much more (line continuations, unicode escapes) that no generated file uses.

export class PropertiesParseError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "PropertiesParseError";
    }
}

export function parseProperties(text: string): Record<string, string> {
    if (text.charCodeAt(0) === 0xfeff) {
        text = text.slice(1); // strip UTF-8 BOM if present
    }

    const result: Record<string, string> = {};
    const lines = text.split(/\r\n|\r|\n/);

    for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i];
        const line = rawLine.trim();
        if (line.length === 0 || line.startsWith("#") || line.startsWith("!")) {
            continue;
        }

        const separatorIndex = findSeparator(line);
        if (separatorIndex === -1) {
            throw new PropertiesParseError(
                `Line ${i + 1} has no '=' or ':' separator and is not a comment: "${rawLine}"`
            );
        }

        const key = line.slice(0, separatorIndex).trim();
        const value = line.slice(separatorIndex + 1).trim();
        if (key.length === 0) {
            throw new PropertiesParseError(`Line ${i + 1} has an empty key: "${rawLine}"`);
        }
        result[key] = value;
    }

    return result;
}

function findSeparator(line: string): number {
    // First unescaped '=' or ':' is the separator, matching java.util.Properties' own rule.
    // None of our generated files ever escape a separator character, so a simple scan suffices.
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === "=" || ch === ":") {
            return i;
        }
    }
    return -1;
}
