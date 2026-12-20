import * as vscode from 'vscode';
import { words } from './fasmScanner';
import { lookupRegister } from './registerDocs';

export class RegisterHoverProvider implements vscode.HoverProvider {
    provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
        const lineText = document.lineAt(position.line).text;

        // Reuse the scanner's word splitter so registers mentioned in comments or strings get no hover.
        const word = [...words(lineText)].find(
            (w) => position.character >= w.start && position.character <= w.start + w.text.length,
        );
        if (!word) {
            return undefined;
        }

        const doc = lookupRegister(word.text);
        if (!doc) {
            return undefined;
        }

        const markdown = new vscode.MarkdownString();
        markdown.appendMarkdown(`**${word.text.toLowerCase()}**`);
        if (doc.size) {
            markdown.appendMarkdown(` — *${doc.size}*`);
        }
        markdown.appendMarkdown(`\n\n${doc.summary}`);
        if (doc.details) {
            markdown.appendMarkdown(`\n\n${doc.details}`);
        }

        const range = new vscode.Range(position.line, word.start, position.line, word.start + word.text.length);
        return new vscode.Hover(markdown, range);
    }
}