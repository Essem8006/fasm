import * as vscode from 'vscode';
import { words, FasmInclude } from './fasmScanner';
import { SymbolIndex, IndexedSymbol } from './symbolIndex';

// The order of these arrays defines the numbers sent to VS Code, so the maps below must match.
const tokenTypes = ['macro', 'struct', 'variable'];
const tokenModifiers = ['readonly', 'declaration', 'defaultLibrary'];
export const legend = new vscode.SemanticTokensLegend(tokenTypes, tokenModifiers);

const TYPE = { macro: 0, struct: 1, variable: 2 } as const;
const MODIFIER = { readonly: 1 << 0, declaration: 1 << 1, defaultLibrary: 1 << 2 } as const;

function typeFor(symbol: IndexedSymbol): number | undefined {
    switch (symbol.kind) {
        case 'macro':
            return TYPE.macro;
        case 'struc':
            return TYPE.struct;
        case 'constant':
            return TYPE.variable;
        default:
            return undefined; // labels are collected for future completion but not coloured
    }
}

export class FasmSemanticTokensProvider implements vscode.DocumentSemanticTokensProvider, vscode.Disposable {
    private readonly changed = new vscode.EventEmitter<void>();
    /** Firing this makes VS Code ask again for tokens of every visible fasm editor. */
    readonly onDidChangeSemanticTokens = this.changed.event;

    constructor(
        private readonly index: SymbolIndex,
        private readonly diagnostics: vscode.DiagnosticCollection,
    ) {}

    refresh(): void {
        this.changed.fire();
    }

    dispose(): void {
        this.changed.dispose();
    }

    async provideDocumentSemanticTokens(
        document: vscode.TextDocument,
        cancel: vscode.CancellationToken,
    ): Promise<vscode.SemanticTokens | undefined> {
        const { symbols, ownDefinitions, unresolved } = await this.index.collect(document, cancel);
        if (cancel.isCancellationRequested) {
            return undefined;
        }
        this.reportUnresolved(document, unresolved);

        const declarations = new Set(ownDefinitions.map((d) => `${d.line}:${d.column}`));
        const builder = new vscode.SemanticTokensBuilder(legend);

        for (let line = 0; line < document.lineCount; line++) {
            for (const word of words(document.lineAt(line).text)) {
                const symbol = symbols.get(word.text);
                if (!symbol) {
                    continue;
                }
                const type = typeFor(symbol);
                if (type === undefined) {
                    continue;
                }
                let modifiers = 0;
                if (symbol.kind === 'constant') {
                    modifiers |= MODIFIER.readonly;
                }
                if (symbol.fromInclude) {
                    modifiers |= MODIFIER.defaultLibrary;
                }
                if (declarations.has(`${line}:${word.start}`)) {
                    modifiers |= MODIFIER.declaration;
                }
                builder.push(line, word.start, word.text.length, type, modifiers);
            }
        }
        return builder.build();
    }

    /** Warns on include lines that can't be found, since that's the usual reason macros aren't coloured. */
    private reportUnresolved(document: vscode.TextDocument, unresolved: FasmInclude[]): void {
        this.diagnostics.set(
            document.uri,
            unresolved.map((include) => {
                const range = new vscode.Range(include.line, include.column, include.line, include.column + include.path.length);
                const diagnostic = new vscode.Diagnostic(
                    range,
                    `Cannot find include file '${include.path}'. Set "fasm.includePaths" or "fasm.environment" (INCLUDE) so its macros can be highlighted.`,
                    vscode.DiagnosticSeverity.Warning,
                );
                diagnostic.source = 'fasm';
                return diagnostic;
            }),
        );
    }
}