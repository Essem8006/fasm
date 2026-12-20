import * as fs from 'fs';
import * as path from 'path';

export interface ResolverOptions {
    /** Extra absolute directories to search (from the fasm.includePaths setting). */
    includePaths: string[];
    /** Overrides for %NAME% expansion and INCLUDE, like the [Environment] section of FASM.INI. */
    environment: Record<string, string>;
}

const isWindows = process.platform === 'win32';

/**
 * Turns the text of an `include '...'` into a real file path.
 *
 * fasm 1.x searches: the including file's directory, then each directory in the
 * INCLUDE environment variable, then the main source file's directory. `%NAME%`
 * in the path is replaced with environment variables, and \ and / both work.
 * fasm.includePaths is searched just before INCLUDE.
 */
export class IncludeResolver {
    private env = new Map<string, string>();
    private cache = new Map<string, string | null>();

    constructor(private options: ResolverOptions) {
        this.rebuildEnv();
    }

    setOptions(options: ResolverOptions): void {
        this.options = options;
        this.rebuildEnv();
        this.clearCache();
    }

    /** Call when files are created or deleted, since cached "not found" answers may now be wrong. */
    clearCache(): void {
        this.cache.clear();
    }

    async resolve(rawPath: string, includingFile: string, mainFile: string): Promise<string | undefined> {
        const key = `${includingFile}\0${mainFile}\0${rawPath}`;
        const cached = this.cache.get(key);
        if (cached !== undefined) {
            return cached ?? undefined;
        }
        const found = await this.search(rawPath, includingFile, mainFile);
        this.cache.set(key, found ?? null);
        return found;
    }

    private async search(rawPath: string, includingFile: string, mainFile: string): Promise<string | undefined> {
        const relative = this.expandVariables(rawPath).replace(/[\\/]+/g, path.sep);
        if (path.isAbsolute(relative)) {
            return findFile(relative);
        }

        const dirs = [
            path.dirname(includingFile),
            ...this.options.includePaths,
            ...this.includeVariableDirs(),
            path.dirname(mainFile),
        ];
        const tried = new Set<string>();
        for (const dir of dirs) {
            const candidate = path.resolve(dir, relative);
            if (tried.has(candidate)) {
                continue;
            }
            tried.add(candidate);
            const found = await findFile(candidate);
            if (found) {
                return found;
            }
        }
        return undefined;
    }

    private expandVariables(text: string): string {
        return text.replace(/%([^%]+)%/g, (whole, name: string) => this.env.get(name.toUpperCase()) ?? whole);
    }

    private includeVariableDirs(): string[] {
        const value = this.env.get('INCLUDE');
        if (!value) {
            return [];
        }
        // fasm separates INCLUDE entries with ';'. On Linux/macOS also accept ':' like PATH.
        return value
            .split(isWindows ? ';' : /[;:]/)
            .map((dir) => dir.trim())
            .filter((dir) => dir.length > 0);
    }

    private rebuildEnv(): void {
        this.env.clear();
        for (const [name, value] of Object.entries(process.env)) {
            if (value !== undefined) {
                this.env.set(name.toUpperCase(), value);
            }
        }
        for (const [name, value] of Object.entries(this.options.environment)) {
            this.env.set(name.toUpperCase(), value);
        }
    }
}

async function findFile(candidate: string): Promise<string | undefined> {
    if (await isFile(candidate)) {
        return candidate;
    }
    // fasm's own headers were written on Windows ('MACRO\PROC32.INC' vs 'macro/proc32.inc'),
    // so on case-sensitive file systems retry while ignoring case.
    return isWindows ? undefined : findIgnoringCase(candidate);
}

async function isFile(p: string): Promise<boolean> {
    try {
        return (await fs.promises.stat(p)).isFile();
    } catch {
        return false;
    }
}

async function findIgnoringCase(candidate: string): Promise<string | undefined> {
    const { root } = path.parse(candidate);
    let current = root;
    for (const part of candidate.slice(root.length).split(path.sep).filter(Boolean)) {
        let entries: string[];
        try {
            entries = await fs.promises.readdir(current);
        } catch {
            return undefined;
        }
        const lower = part.toLowerCase();
        const match = entries.find((e) => e === part) ?? entries.find((e) => e.toLowerCase() === lower);
        if (!match) {
            return undefined;
        }
        current = path.join(current, match);
    }
    return (await isFile(current)) ? current : undefined;
}