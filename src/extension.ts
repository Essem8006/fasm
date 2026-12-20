import * as vscode from 'vscode';
import * as path from 'path';
import { IncludeResolver, ResolverOptions } from './includeResolver';
import { SymbolIndex } from './symbolIndex';
import { FasmSemanticTokensProvider, legend } from './semanticTokens';
import { RegisterHoverProvider } from './registerHover';

export function activate(context: vscode.ExtensionContext): void {
	const resolver = new IncludeResolver(readResolverOptions());
	const index = new SymbolIndex(resolver);
	const diagnostics = vscode.languages.createDiagnosticCollection('fasm');
	const provider = new FasmSemanticTokensProvider(index, diagnostics);

	// Editing one file (say, a macros .inc) can change the colours in another open file,
	// so after a short pause ask VS Code to re-request tokens for all visible fasm editors.
	let timer: NodeJS.Timeout | undefined;
	const refreshSoon = () => {
		clearTimeout(timer);
		timer = setTimeout(() => provider.refresh(), 300);
	};

	const onFileChanged = (uri: vscode.Uri) => {
		index.invalidate(uri.fsPath);
		resolver.clearCache();
		refreshSoon();
	};
	const watcher = vscode.workspace.createFileSystemWatcher('**/*.{asm,inc,ash,fasm}');

	context.subscriptions.push(
		diagnostics,
		provider,
		watcher,
		vscode.languages.registerDocumentSemanticTokensProvider({ language: 'fasm' }, provider, legend),
		vscode.languages.registerHoverProvider({ language: 'fasm' }, new RegisterHoverProvider()),
		watcher.onDidChange(onFileChanged),
		watcher.onDidCreate(onFileChanged),
		watcher.onDidDelete(onFileChanged),
		vscode.workspace.onDidChangeTextDocument((e) => {
		if (e.document.languageId === 'fasm' && e.contentChanges.length > 0) {
			refreshSoon();
		}
		}),
		vscode.workspace.onDidCloseTextDocument((doc) => diagnostics.delete(doc.uri)),
		vscode.workspace.onDidChangeConfiguration((e) => {
		if (e.affectsConfiguration('fasm')) {
			resolver.setOptions(readResolverOptions());
			index.invalidate();
			provider.refresh();
		}
		}),
		{ dispose: () => clearTimeout(timer) },
	);
}

export function deactivate(): void {}

function readResolverOptions(): ResolverOptions {
  const config = vscode.workspace.getConfiguration('fasm');
  const workspaceDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

  const includePaths = config.get<string[]>('includePaths', []).map((dir) => {
    const expanded = workspaceDir ? dir.replace(/\$\{workspaceFolder\}/g, workspaceDir) : dir;
    return workspaceDir && !path.isAbsolute(expanded) ? path.resolve(workspaceDir, expanded) : expanded;
  });

  return {
    includePaths,
    environment: config.get<Record<string, string>>('environment', {}),
  };
}