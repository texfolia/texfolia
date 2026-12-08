use std::fs;
use std::thread;

use lsp_server::{Connection, Message, Notification, Request, RequestId};
use lsp_types::notification::{
    DidChangeTextDocument, DidChangeWatchedFiles, DidCloseTextDocument, DidOpenTextDocument,
    DidSaveTextDocument, Exit, Initialized, Notification as LspNotification, PublishDiagnostics,
};
use lsp_types::request::{
    CodeActionRequest, Formatting, Initialize, Request as LspRequest, Shutdown,
};
use lsp_types::{
    ClientCapabilities, CodeActionContext, CodeActionKind, CodeActionOrCommand, CodeActionParams,
    DidChangeTextDocumentParams, DidChangeWatchedFilesParams, DidCloseTextDocumentParams,
    DidOpenTextDocumentParams, DidSaveTextDocumentParams, DocumentFormattingParams, FileChangeType,
    FileEvent, FormattingOptions, InitializeParams, InitializedParams, NumberOrString, Position,
    PublishDiagnosticsParams, Range, TextDocumentContentChangeEvent, TextDocumentIdentifier,
    TextDocumentItem, TextEdit, Uri, VersionedTextDocumentIdentifier,
};
use tempfile::tempdir;
use texfolia_lsp::convert::CODE_ACTION_FIX_ALL_TEXFOLIA;
use texfolia_lsp::uri::path_to_uri;
use texfolia_lsp::{LspOptions, run_connection};

struct TestClient {
    client: Connection,
    server_thread: Option<thread::JoinHandle<()>>,
    next_id: i32,
}

impl TestClient {
    fn start(options: LspOptions) -> Self {
        let (server, client) = Connection::memory();
        let server_thread = thread::spawn(move || {
            run_connection(server, options).expect("LSP server exited with error");
        });
        let mut this = Self {
            client,
            server_thread: Some(server_thread),
            next_id: 1,
        };
        this.initialize();
        this
    }

    fn next_id(&mut self) -> RequestId {
        let id = RequestId::from(self.next_id);
        self.next_id += 1;
        id
    }

    fn request<R: LspRequest>(&mut self, params: R::Params) -> R::Result {
        let id = self.next_id();
        let req = Request::new(id.clone(), R::METHOD.to_string(), params);
        self.client
            .sender
            .send(Message::Request(req))
            .expect("send request");
        loop {
            match self.client.receiver.recv().expect("recv response") {
                Message::Response(resp) if resp.id == id => {
                    assert!(
                        resp.error.is_none(),
                        "unexpected LSP error: {:?}",
                        resp.error
                    );
                    return serde_json::from_value(resp.result.expect("result"))
                        .expect("decode response");
                }
                Message::Notification(_) | Message::Request(_) => {}
                Message::Response(other) => {
                    panic!("unexpected response id {:?} (expected {:?})", other.id, id);
                }
            }
        }
    }

    fn notify<N: LspNotification>(&self, params: N::Params) {
        let not = Notification::new(N::METHOD.to_string(), params);
        self.client
            .sender
            .send(Message::Notification(not))
            .expect("send notification");
    }

    fn initialize(&mut self) {
        #[allow(deprecated)]
        let params = InitializeParams {
            capabilities: ClientCapabilities::default(),
            ..InitializeParams::default()
        };
        let result = self.request::<Initialize>(params);
        assert!(result.capabilities.document_formatting_provider.is_some());
        assert!(result.capabilities.code_action_provider.is_some());
        self.notify::<Initialized>(InitializedParams {});
    }

    fn open(&self, uri: &Uri, language_id: &str, version: i32, text: &str) {
        self.notify::<DidOpenTextDocument>(DidOpenTextDocumentParams {
            text_document: TextDocumentItem {
                uri: uri.clone(),
                language_id: language_id.to_string(),
                version,
                text: text.to_string(),
            },
        });
    }

    fn next_diagnostics(&self, expected_uri: &Uri) -> PublishDiagnosticsParams {
        loop {
            match self.client.receiver.recv().expect("recv diagnostics") {
                Message::Notification(not) if not.method == PublishDiagnostics::METHOD => {
                    let params: PublishDiagnosticsParams =
                        serde_json::from_value(not.params).expect("decode diagnostics");
                    if &params.uri == expected_uri {
                        return params;
                    }
                }
                _ => {}
            }
        }
    }

    fn shutdown(mut self) {
        self.request::<Shutdown>(());
        self.notify::<Exit>(());
        if let Some(handle) = self.server_thread.take() {
            handle.join().expect("server thread panicked");
        }
    }
}

#[test]
fn publishes_diagnostics_updates_incrementally_and_clears_on_close() {
    let dir = tempdir().unwrap();
    let tex_path = dir.path().join("paper.tex");
    fs::write(&tex_path, "Wait...").unwrap();
    let uri = path_to_uri(&tex_path).unwrap();

    let client = TestClient::start(LspOptions::default());
    client.open(&uri, "latex", 1, "Wait...");

    let published = client.next_diagnostics(&uri);
    assert_eq!(published.version, Some(1));
    assert!(
        published.diagnostics.iter().any(|d| {
            d.source.as_deref() == Some("texfolia")
                && d.code == Some(NumberOrString::String("ellipsis".to_string()))
        }),
        "expected ellipsis diagnostic, got {:?}",
        published.diagnostics
    );

    // Incrementally replace "..." at columns 4..7 with "\ldots"
    client.notify::<DidChangeTextDocument>(DidChangeTextDocumentParams {
        text_document: VersionedTextDocumentIdentifier {
            uri: uri.clone(),
            version: 2,
        },
        content_changes: vec![TextDocumentContentChangeEvent {
            range: Some(Range::new(Position::new(0, 4), Position::new(0, 7))),
            range_length: None,
            text: "\\ldots".to_string(),
        }],
    });

    let updated = client.next_diagnostics(&uri);
    assert_eq!(updated.version, Some(2));
    assert!(
        updated.diagnostics.is_empty(),
        "expected diagnostics cleared after fix, got {:?}",
        updated.diagnostics
    );

    client.notify::<DidCloseTextDocument>(DidCloseTextDocumentParams {
        text_document: TextDocumentIdentifier { uri: uri.clone() },
    });
    let cleared = client.next_diagnostics(&uri);
    assert!(cleared.diagnostics.is_empty());

    client.shutdown();
}

/// Apply LSP edits (UTF-16 positions) to `text`, last first.
fn apply_edits(text: &str, edits: &[TextEdit]) -> String {
    let offset = |position: lsp_types::Position| {
        let line_start: usize = text
            .split_inclusive('\n')
            .take(position.line as usize)
            .map(str::len)
            .sum();
        let mut units = 0;
        let mut offset = line_start;
        for c in text[line_start..].chars() {
            if units >= position.character as usize {
                break;
            }
            units += c.len_utf16();
            offset += c.len_utf8();
        }
        offset
    };
    let mut output = text.to_string();
    for edit in edits.iter().rev() {
        let range = offset(edit.range.start)..offset(edit.range.end);
        output.replace_range(range, &edit.new_text);
    }
    output
}

#[test]
fn formats_tex_and_bib_with_workspace_texfolia_toml() {
    let dir = tempdir().unwrap();
    let config_path = dir.path().join("texfolia.toml");
    fs::write(&config_path, "[fmt]\ntabsize = 4\n").unwrap();

    let tex_path = dir.path().join("main.tex");
    let unformatted = "\\begin{itemize}\n\\item Hello\n\\end{itemize}\n";
    fs::write(&tex_path, unformatted).unwrap();
    let tex_uri = path_to_uri(&tex_path).unwrap();

    let mut client = TestClient::start(LspOptions::default());
    client.open(&tex_uri, "latex", 1, unformatted);
    let _ = client.next_diagnostics(&tex_uri);

    let edits: Option<Vec<TextEdit>> = client.request::<Formatting>(DocumentFormattingParams {
        text_document: TextDocumentIdentifier {
            uri: tex_uri.clone(),
        },
        options: FormattingOptions::default(),
        work_done_progress_params: Default::default(),
    });
    let edits = edits.expect("formatting edits");
    // Only the indentation changes: one edit, before `\item`.
    assert_eq!(edits.len(), 1);
    assert_eq!(
        apply_edits(unformatted, &edits),
        "\\begin{itemize}\n    \\item Hello\n\\end{itemize}\n",
        "expected 4-space indentation from texfolia.toml"
    );

    // .sty and .cls files should also format without emitting LaTeX lint diagnostics.
    let sty_path = dir.path().join("custom.sty");
    let unformatted_sty = "\\begin{itemize}\n\\item Style\n\\end{itemize}\n";
    fs::write(&sty_path, unformatted_sty).unwrap();
    let sty_uri = path_to_uri(&sty_path).unwrap();
    client.open(&sty_uri, "latex", 1, unformatted_sty);
    let sty_diags = client.next_diagnostics(&sty_uri);
    assert!(sty_diags.diagnostics.is_empty());
    let sty_edits = client
        .request::<Formatting>(DocumentFormattingParams {
            text_document: TextDocumentIdentifier { uri: sty_uri },
            options: FormattingOptions::default(),
            work_done_progress_params: Default::default(),
        })
        .expect("sty formatting edits");
    assert!(apply_edits(unformatted_sty, &sty_edits).contains("\n    \\item Style\n"));

    // BibTeX files should format without emitting LaTeX lint diagnostics.
    let bib_path = dir.path().join("refs.bib");
    let unformatted_bib = "@article{knuth,\nauthor = {Knuth},\n}\n";
    fs::write(&bib_path, unformatted_bib).unwrap();
    let bib_uri = path_to_uri(&bib_path).unwrap();

    client.open(&bib_uri, "bibtex", 1, unformatted_bib);
    let bib_diags = client.next_diagnostics(&bib_uri);
    assert!(bib_diags.diagnostics.is_empty());

    let bib_edits = client
        .request::<Formatting>(DocumentFormattingParams {
            text_document: TextDocumentIdentifier { uri: bib_uri },
            options: FormattingOptions::default(),
            work_done_progress_params: Default::default(),
        })
        .expect("bib formatting edits");
    assert_eq!(
        apply_edits(unformatted_bib, &bib_edits),
        "@article{knuth,\n    author = {Knuth},\n}\n",
        "expected 4-space indentation in .bib"
    );

    client.shutdown();
}

#[test]
fn provides_quick_fixes_and_fix_all_source_action() {
    let dir = tempdir().unwrap();
    let tex_path = dir.path().join("fixes.tex");
    let source = "Wait... and again...\n";
    fs::write(&tex_path, source).unwrap();
    let uri = path_to_uri(&tex_path).unwrap();

    let mut client = TestClient::start(LspOptions::default());
    client.open(&uri, "latex", 1, source);
    let published = client.next_diagnostics(&uri);
    assert!(published.diagnostics.len() >= 2);

    // Quick fix at the first ellipsis
    let quick_actions = client
        .request::<CodeActionRequest>(CodeActionParams {
            text_document: TextDocumentIdentifier { uri: uri.clone() },
            range: Range::new(Position::new(0, 4), Position::new(0, 7)),
            context: CodeActionContext {
                diagnostics: published.diagnostics.clone(),
                only: Some(vec![CodeActionKind::QUICKFIX]),
                trigger_kind: None,
            },
            work_done_progress_params: Default::default(),
            partial_result_params: Default::default(),
        })
        .expect("code actions");

    assert!(
        quick_actions.iter().any(|item| match item {
            CodeActionOrCommand::CodeAction(action) => {
                action.kind == Some(CodeActionKind::QUICKFIX) && action.edit.is_some()
            }
            _ => false,
        }),
        "expected a quick fix action, got {quick_actions:?}"
    );

    // Fix-all on save via source.fixAll.texfolia
    let fix_all_actions = client
        .request::<CodeActionRequest>(CodeActionParams {
            text_document: TextDocumentIdentifier { uri: uri.clone() },
            range: Range::new(Position::new(0, 0), Position::new(0, 0)),
            context: CodeActionContext {
                diagnostics: vec![],
                only: Some(vec![CodeActionKind::new(CODE_ACTION_FIX_ALL_TEXFOLIA)]),
                trigger_kind: None,
            },
            work_done_progress_params: Default::default(),
            partial_result_params: Default::default(),
        })
        .expect("fix-all actions");

    assert_eq!(fix_all_actions.len(), 1);
    let CodeActionOrCommand::CodeAction(fix_all) = &fix_all_actions[0] else {
        panic!("expected CodeAction");
    };
    assert_eq!(
        fix_all.kind,
        Some(CodeActionKind::new(CODE_ACTION_FIX_ALL_TEXFOLIA))
    );
    #[allow(clippy::mutable_key_type)]
    let changes = fix_all.edit.as_ref().unwrap().changes.as_ref().unwrap();
    let new_text = &changes[&uri][0].new_text;
    assert!(
        !new_text.contains("..."),
        "expected all ellipses fixed, got: {new_text:?}"
    );

    client.shutdown();
}

#[test]
fn reloads_texfolia_toml_live_on_watched_file_change() {
    let dir = tempdir().unwrap();
    let config_path = dir.path().join("texfolia.toml");
    let tex_path = dir.path().join("doc.tex");
    fs::write(&tex_path, "Wait...\n").unwrap();

    let config_uri = path_to_uri(&config_path).unwrap();
    let tex_uri = path_to_uri(&tex_path).unwrap();

    let client = TestClient::start(LspOptions::default());
    client.open(&tex_uri, "latex", 1, "Wait...\n");
    let initial = client.next_diagnostics(&tex_uri);
    assert!(
        initial
            .diagnostics
            .iter()
            .any(|d| d.code == Some(NumberOrString::String("ellipsis".to_string())))
    );

    // Disable the ellipsis rule in texfolia.toml and notify the server.
    fs::write(&config_path, "[lint.rules]\nellipsis = \"off\"\n").unwrap();
    client.notify::<DidChangeWatchedFiles>(DidChangeWatchedFilesParams {
        changes: vec![FileEvent {
            uri: config_uri.clone(),
            typ: FileChangeType::CREATED,
        }],
    });

    let reloaded = client.next_diagnostics(&tex_uri);
    assert!(
        reloaded.diagnostics.is_empty(),
        "expected ellipsis diagnostic disabled after texfolia.toml reload, got {:?}",
        reloaded.diagnostics
    );

    // Also verify invalid texfolia.toml reports config diagnostics when saved.
    fs::write(&config_path, "[lint\n").unwrap();
    client.open(&config_uri, "toml", 1, "[lint\n");
    let cfg_diags = client.next_diagnostics(&config_uri);
    assert!(
        !cfg_diags.diagnostics.is_empty(),
        "expected parse diagnostic for invalid texfolia.toml"
    );

    // Saving a valid texfolia.toml clears config diagnostics and re-enables the rule.
    fs::write(&config_path, "[lint.rules]\nellipsis = \"error\"\n").unwrap();
    client.notify::<DidChangeTextDocument>(DidChangeTextDocumentParams {
        text_document: VersionedTextDocumentIdentifier {
            uri: config_uri.clone(),
            version: 2,
        },
        content_changes: vec![TextDocumentContentChangeEvent {
            range: None,
            range_length: None,
            text: "[lint.rules]\nellipsis = \"error\"\n".to_string(),
        }],
    });
    let cleared_cfg = client.next_diagnostics(&config_uri);
    assert!(cleared_cfg.diagnostics.is_empty());

    client.notify::<DidSaveTextDocument>(DidSaveTextDocumentParams {
        text_document: TextDocumentIdentifier { uri: config_uri },
        text: None,
    });
    let reenabled = client.next_diagnostics(&tex_uri);
    assert!(
        reenabled
            .diagnostics
            .iter()
            .any(|d| d.code == Some(NumberOrString::String("ellipsis".to_string())))
    );

    client.shutdown();
}
