/**
 * Plain-text scanning of classic fasm (1.x) sources.
 *
 * Nothing in this file imports 'vscode', on purpose: if you later move the
 * analysis into a language server, this file moves across unchanged.
 */

export type FasmSymbolKind = 'macro' | 'struc' | 'constant' | 'label';

export interface FasmDefinition {
    name: string;
    kind: FasmSymbolKind;
    line: number;
    column: number;
    /** Parameter names for macros and strucs (handy later for completion and hover). */
    params?: string[];
}

export interface FasmInclude {
    /** The path exactly as written between the quotes. */
    path: string;
    line: number;
    /** Column of the first character of the path (just inside the opening quote). */
    column: number;
}

export interface ScanResult {
    definitions: FasmDefinition[];
    includes: FasmInclude[];
}

export interface WordToken {
    start: number;
    text: string;
}

// fasm symbol names: letters, digits and _ . ? @ $ !, not starting with a digit or $.
const NAME = String.raw`[A-Za-z_.?@][\w.?@$!]*`;
// Macro names are looser (e.g. '.if', 'proc'): anything up to whitespace or a special character.
const MACRO_NAME = String.raw`[^\s{}\[\],;'"]+`;
const NOT_NAME_CHAR = String.raw`(?![\w.?@$!])`;

const RE_INCLUDE = /^(\s*include\s+)(['"])(.*?)\2/i;
const RE_MACRO = new RegExp(String.raw`^(\s*(macro|struc)\s+)(${MACRO_NAME})(.*)$`, 'i');

// Each of these has group 1 = text before the name, group 2 = the name. First match wins.
const SIMPLE_RULES: Array<[RegExp, FasmSymbolKind]> = [
    // 'struct NAME' comes from fasm's MACRO\STRUCT.INC. Case-sensitive, like macro names.
    [new RegExp(String.raw`^(\s*struct\s+)(${NAME})`), 'struc'],
    [new RegExp(String.raw`^(\s*define\s+)(${NAME})`, 'i'), 'constant'],
    [new RegExp(String.raw`^(\s*)(${NAME})\s+(?:equ|fix)${NOT_NAME_CHAR}`, 'i'), 'constant'],
    [new RegExp(String.raw`^(\s*)(${NAME})\s*=(?!=)`), 'constant'],
    [new RegExp(String.raw`^(\s*label\s+)(${NAME})`, 'i'), 'label'],
    [new RegExp(String.raw`^(\s*)(${NAME}):`), 'label'],
    [new RegExp(String.raw`^(\s*)(${NAME})\s+(?:d[bwudpfqt]|r[bwdpfqt]|file)${NOT_NAME_CHAR}`, 'i'), 'label'],
];

/** Finds every include and definition in a file. */
export function scan(text: string): ScanResult {
    const definitions: FasmDefinition[] = [];
    const includes: FasmInclude[] = [];
    const lines = text.split(/\r?\n/);

    for (let line = 0; line < lines.length; line++) {
        const code = stripComment(lines[line]);
        if (code.trim() === '') {
            continue;
        }

        let m = RE_INCLUDE.exec(code);
        if (m) {
            includes.push({ path: m[3], line, column: m[1].length + 1 });
            continue;
        }

        // Matches nested definitions too (a 'macro ends' inside 'macro struct'),
        // because each line is checked on its own regardless of brace depth.
        m = RE_MACRO.exec(code);
        if (m) {
            definitions.push({
                name: m[3],
                kind: m[2].toLowerCase() === 'macro' ? 'macro' : 'struc',
                line,
                column: m[1].length,
                params: parseParams(m[4]),
            });
            continue;
        }

        for (const [re, kind] of SIMPLE_RULES) {
            m = re.exec(code);
            if (m) {
                definitions.push({ name: m[2], kind, line, column: m[1].length });
                break;
            }
        }
    }

    return { definitions, includes };
}

/**
 * Yields every name-like word on a line, skipping strings, numbers and the comment.
 * Used by the semantic token provider to find candidate macro/struc/constant uses.
 */
export function* words(line: string): Generator<WordToken> {
    let i = 0;
    while (i < line.length) {
        const c = line[i];
        if (c === ';') {
            return;
        }
        if (c === "'" || c === '"') {
            i = skipString(line, i);
        } else if (isNameStart(c)) {
            const start = i;
            i = skipNameChars(line, i + 1);
            yield { start, text: line.slice(start, i) };
        } else if ((c >= '0' && c <= '9') || c === '$') {
            // Numbers like 1Fh, $1F, 1.5e3, and the $ / $$ symbols: skip the whole run.
            i = skipNameChars(line, i + 1);
        } else {
            i++;
        }
    }
}

/** Removes a trailing ';' comment, ignoring semicolons inside strings. */
export function stripComment(line: string): string {
    let i = 0;
    while (i < line.length) {
        const c = line[i];
        if (c === ';') {
            return line.slice(0, i);
        }
        i = c === "'" || c === '"' ? skipString(line, i) : i + 1;
    }
    return line;
}

/** Returns the index just past a string starting at `start`. fasm escapes a quote by doubling it. */
function skipString(line: string, start: number): number {
    const quote = line[start];
    let i = start + 1;
    while (i < line.length) {
        if (line[i] === quote) {
            if (line[i + 1] === quote) {
                i += 2;
                continue;
            }
            return i + 1;
        }
        i++;
    }
    return i; // unterminated: runs to end of line
}

function isNameStart(c: string): boolean {
    return /[A-Za-z_.?@]/.test(c);
}

function skipNameChars(line: string, i: number): number {
    while (i < line.length && /[\w.?@$!]/.test(line[i])) {
        i++;
    }
    return i;
}

/** 'msg*, [extra], count:1 {' → ['msg', 'extra', 'count'] */
function parseParams(rest: string): string[] {
    const head = rest.split('{')[0];
    return head
        .split(',')
        .map((p) => p.replace(/[[\]*\s]/g, '').replace(/:.*$/, ''))
        .filter((p) => p.length > 0);
}