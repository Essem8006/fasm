import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { scan, ScanResult, FasmDefinition, FasmInclude } from './fasmScanner';
import { IncludeResolver } from './includeResolver';

export interface IndexedSymbol extends FasmDefinition {
  file: string;
  /** True when the definition came from an included file rather than the document itself. */
  fromInclude: boolean;
}

export interface DocumentSymbols {
  /** Every symbol visible to the document, keyed by name (case-sensitive, like fasm). */
  symbols: Map<string, IndexedSymbol>;
  /** Definitions in the document itself, including repeats (used to mark declarations). */
  ownDefinitions: FasmDefinition[];
  /** The document's own include lines that could not be resolved. */
  unresolved: FasmInclude[];
}

/** Stops runaway include trees (e.g. a bad INCLUDE pointing at a huge directory of .inc files). */
const MAX_FILES = 2000;

/** Normalised path for use as a map key (Windows paths are case-insensitive). */
export function pathKey(p: string): string {
  const normalised = path.normalize(p);
  return process.platform === 'win32' ? normalised.toLowerCase() : normalised;
}

export class SymbolIndex {
  /** Scans of files on disk, reused until the file's modification time changes. */
  private cache = new Map<string, { mtimeMs: number; result: ScanResult }>();

  constructor(private readonly resolver: IncludeResolver) {}

  invalidate(file?: string): void {
    if (file) {
      this.cache.delete(pathKey(file));
    } else {
      this.cache.clear();
    }
  }

    /** Collects every macro, struc, constant and label the document can see through its includes. */
    async collect(document: vscode.TextDocument, cancel?: vscode.CancellationToken): Promise<DocumentSymbols> {
        const mainFile = document.uri.fsPath;
        const own = scan(document.getText());
        const symbols = new Map<string, IndexedSymbol>();
        const unresolved: FasmInclude[] = [];
        const visited = new Set<string>([pathKey(mainFile)]);

        const visit = async (file: string, result: ScanResult, fromInclude: boolean): Promise<void> => {
            for (const def of result.definitions) {
                if (!symbols.has(def.name)) {
                    symbols.set(def.name, { ...def, file, fromInclude });
                }
            }
            for (const include of result.includes) {
                if (cancel?.isCancellationRequested || visited.size >= MAX_FILES) {
                    return;
                }
                const resolved = await this.resolver.resolve(include.path, file, mainFile);
                if (!resolved) {
                    if (!fromInclude) {
                        unresolved.push(include);
                    }
                    continue;
                }
                const key = pathKey(resolved);
                if (visited.has(key)) {
                    continue; // already seen, or an include cycle
                }
                visited.add(key);
                const included = await this.scanFile(resolved);
                if (included) {
                    await visit(resolved, included, true);
                }
            }
        };

        await visit(mainFile, own, false);
        return { symbols, ownDefinitions: own.definitions, unresolved };
    }

    private async scanFile(file: string): Promise<ScanResult | undefined> {
        // An included file that's open with unsaved edits: use what's in the editor.
        const key = pathKey(file);
        const open = vscode.workspace.textDocuments.find((d) => d.isDirty && pathKey(d.uri.fsPath) === key);
        if (open) {
            return scan(open.getText());
        }

        let mtimeMs: number;
        try {
            mtimeMs = (await fs.promises.stat(file)).mtimeMs;
        } catch {
            return undefined;
        }
        const cached = this.cache.get(key);
        if (cached && cached.mtimeMs === mtimeMs) {
            return cached.result;
        }
        // latin1 keeps one byte per character, so old non-UTF-8 sources never fail to read.
        const result = scan(await fs.promises.readFile(file, 'latin1'));
        this.cache.set(key, { mtimeMs, result });
        return result;
    }
}