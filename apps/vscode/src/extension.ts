import { chmodSync, statSync } from "node:fs";

import * as vscode from "vscode";
import {
  LanguageClient,
  type LanguageClientOptions,
  type ServerOptions,
} from "vscode-languageclient/node";

import {
  buildServerArgs,
  bundledBinaryPath,
  resolveTexfoliaBinary,
} from "./resolve";

const DOCS_URL = "https://docs.texfolia.com/developers/lsp/";

let client: LanguageClient | undefined;
let outputChannel: vscode.OutputChannel | undefined;

/**
 * Platform-specific VSIXes ship the native binary in bin/. Zip extraction can
 * drop the executable bit, so restore it before resolving.
 */
function prepareBundledBinary(extensionPath: string): string {
  const bundled = bundledBinaryPath(extensionPath);
  if (process.platform === "win32") return bundled;
  try {
    const { mode } = statSync(bundled);
    if ((mode & 0o111) === 0) chmodSync(bundled, mode | 0o755);
  } catch {
    // Universal VSIX: no bundled binary.
  }
  return bundled;
}

function getWorkspaceFolders(): string[] {
  return (vscode.workspace.workspaceFolders ?? []).map(
    (folder) => folder.uri.fsPath,
  );
}

async function stopClient(): Promise<void> {
  if (!client) return;
  const active = client;
  client = undefined;
  await active.stop();
}

async function startClient(context: vscode.ExtensionContext): Promise<void> {
  await stopClient();

  const config = vscode.workspace.getConfiguration("texfolia");
  if (!config.get<boolean>("enable", true)) {
    outputChannel?.appendLine(
      "Texfolia language server is disabled via texfolia.enable.",
    );
    return;
  }

  const configuredPath = config.get<string>("path", "");
  const workspaceFolders = getWorkspaceFolders();
  const resolved = resolveTexfoliaBinary({
    configuredPath,
    bundledPath: prepareBundledBinary(context.extensionPath),
    workspaceFolders,
  });

  if (!resolved) {
    const message = configuredPath.trim()
      ? `Texfolia CLI was not found at configured texfolia.path ("${configuredPath}").`
      : "No Texfolia language server is bundled for this platform and 'texfolia' was not found on PATH. Install the texfolia CLI or set 'texfolia.path'.";
    outputChannel?.appendLine(message);

    const choice = await vscode.window.showWarningMessage(
      message,
      "Open Settings",
      "Installation Docs",
    );
    if (choice === "Open Settings") {
      await vscode.commands.executeCommand(
        "workbench.action.openSettings",
        "texfolia.path",
      );
    } else if (choice === "Installation Docs") {
      await vscode.env.openExternal(vscode.Uri.parse(DOCS_URL));
    }
    return;
  }

  const configPath = config.get<string>("configPath", "");
  const args = buildServerArgs(configPath, workspaceFolders[0]);
  outputChannel?.appendLine(
    `Starting Texfolia language server (${resolved.source}): ${resolved.command} ${args.join(" ")}`,
  );

  const serverOptions: ServerOptions = {
    command: resolved.command,
    args,
    options: {
      cwd: workspaceFolders[0],
    },
  };

  const watcher = vscode.workspace.createFileSystemWatcher("**/texfolia.toml");
  context.subscriptions.push(watcher);

  const clientOptions: LanguageClientOptions = {
    documentSelector: [
      { scheme: "file", language: "latex" },
      { scheme: "file", language: "tex" },
      { scheme: "file", language: "plaintex" },
      { scheme: "file", language: "bibtex" },
      { scheme: "file", pattern: "**/*.{tex,ltx,bib,sty,cls}" },
      { scheme: "file", pattern: "**/texfolia.toml" },
      { scheme: "untitled", language: "latex" },
      { scheme: "untitled", language: "tex" },
      { scheme: "untitled", language: "bibtex" },
    ],
    synchronize: {
      fileEvents: watcher,
    },
    outputChannel,
    traceOutputChannel: outputChannel,
  };

  client = new LanguageClient(
    "texfolia",
    "Texfolia Language Server",
    serverOptions,
    clientOptions,
  );
  await client.start();
}

export async function activate(
  context: vscode.ExtensionContext,
): Promise<void> {
  outputChannel = vscode.window.createOutputChannel("Texfolia");
  context.subscriptions.push(
    outputChannel,
    vscode.commands.registerCommand("texfolia.restartServer", async () => {
      outputChannel?.appendLine("Restarting Texfolia language server...");
      await startClient(context);
    }),
    vscode.commands.registerCommand("texfolia.showOutput", () => {
      outputChannel?.show(true);
    }),
    vscode.workspace.onDidChangeConfiguration(async (event) => {
      if (
        event.affectsConfiguration("texfolia.enable") ||
        event.affectsConfiguration("texfolia.path") ||
        event.affectsConfiguration("texfolia.configPath")
      ) {
        await startClient(context);
      }
    }),
  );

  await startClient(context);
}

export async function deactivate(): Promise<void> {
  await stopClient();
}
