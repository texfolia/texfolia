use std::collections::HashMap;
use std::path::PathBuf;

use lsp_server::{Connection, ErrorCode, Message, Notification, Request, RequestId, Response};
use lsp_types::notification::{
    DidChangeTextDocument, DidChangeWatchedFiles, DidCloseTextDocument, DidOpenTextDocument,
    DidSaveTextDocument, Notification as LspNotification, PublishDiagnostics,
};
use lsp_types::request::{
    CodeActionRequest, Formatting, RegisterCapability, Request as LspRequest,
};
use lsp_types::{
    CodeAction, CodeActionKind, CodeActionOptions, CodeActionOrCommand, CodeActionParams,
    CodeActionProviderCapability, DidChangeTextDocumentParams, DidChangeWatchedFilesParams,
    DidChangeWatchedFilesRegistrationOptions, DidCloseTextDocumentParams,
    DidOpenTextDocumentParams, DidSaveTextDocumentParams, DocumentFormattingParams, FileChangeType,
    FileSystemWatcher, GlobPattern, InitializeParams, OneOf, PublishDiagnosticsParams,
    Registration, RegistrationParams, SaveOptions, ServerCapabilities, TextDocumentSyncCapability,
    TextDocumentSyncKind, TextDocumentSyncOptions, TextDocumentSyncSaveOptions,
    TextEdit as LspTextEdit, Uri, WatchKind, WorkspaceEdit,
};
use texfolia_core::diagnostics::{Diagnostic as CoreDiagnostic, apply_fixes};
use texfolia_core::{Document, LintOptions, Span, lint};

use crate::config::ConfigStore;
use crate::convert::{
    CODE_ACTION_FIX_ALL_TEXFOLIA, diagnostic_to_lsp, fix_to_code_action, full_document_range,
    lsp_position_to_utf16_offset, ranges_overlap,
};
use crate::format::{format_latex, is_config_file, is_formattable, is_lintable, new_document};
use crate::uri::uri_to_path;

/// Configuration for running the Texfolia language server.
#[derive(Clone, Debug, Default)]
pub struct LspOptions {
    /// Optional explicit path to a `texfolia.toml` file (overrides directory discovery).
    pub config: Option<PathBuf>,
}

struct OpenDocument {
    language_id: String,
    version: i32,
    path: Option<PathBuf>,
    doc: Document<u16>,
    diagnostics: Vec<CoreDiagnostic>,
}

impl OpenDocument {
    fn new(language_id: String, version: i32, path: Option<PathBuf>, text: &str) -> Self {
        let units: Vec<u16> = text.encode_utf16().collect();
        Self {
            language_id,
            version,
            path,
            doc: new_document(units),
            diagnostics: Vec::new(),
        }
    }

    fn text_utf8(&self) -> String {
        String::from_utf16_lossy(self.doc.text())
    }
}

pub fn server_capabilities() -> ServerCapabilities {
    ServerCapabilities {
        text_document_sync: Some(TextDocumentSyncCapability::Options(
            TextDocumentSyncOptions {
                open_close: Some(true),
                change: Some(TextDocumentSyncKind::INCREMENTAL),
                will_save: None,
                will_save_wait_until: None,
                save: Some(TextDocumentSyncSaveOptions::SaveOptions(SaveOptions {
                    include_text: Some(false),
                })),
            },
        )),
        document_formatting_provider: Some(OneOf::Left(true)),
        code_action_provider: Some(CodeActionProviderCapability::Options(CodeActionOptions {
            code_action_kinds: Some(vec![
                CodeActionKind::QUICKFIX,
                CodeActionKind::SOURCE_FIX_ALL,
                CodeActionKind::new(CODE_ACTION_FIX_ALL_TEXFOLIA),
            ]),
            work_done_progress_options: Default::default(),
            resolve_provider: Some(false),
        })),
        ..ServerCapabilities::default()
    }
}

pub struct Server {
    connection: Connection,
    configs: ConfigStore,
    documents: HashMap<Uri, OpenDocument>,
    next_request_id: i32,
}

impl Server {
    pub fn new(connection: Connection, options: LspOptions) -> Self {
        Self {
            connection,
            configs: ConfigStore::new(options.config),
            documents: HashMap::new(),
            next_request_id: 1,
        }
    }

    pub fn run(mut self) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let server_caps = serde_json::to_value(server_capabilities())?;
        let init_value = self.connection.initialize(server_caps)?;
        let init_params: InitializeParams = serde_json::from_value(init_value)?;

        self.register_config_watcher(&init_params)?;

        for msg in &self.connection.receiver.clone() {
            match msg {
                Message::Request(req) => {
                    if self.connection.handle_shutdown(&req)? {
                        break;
                    }
                    self.handle_request(req)?;
                }
                Message::Notification(not) => {
                    self.handle_notification(not)?;
                }
                Message::Response(_) => {}
            }
        }

        Ok(())
    }

    fn register_config_watcher(
        &mut self,
        init_params: &InitializeParams,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let supports_dynamic_watch = init_params
            .capabilities
            .workspace
            .as_ref()
            .and_then(|w| w.did_change_watched_files)
            .and_then(|w| w.dynamic_registration)
            .unwrap_or(false);

        if !supports_dynamic_watch {
            return Ok(());
        }

        let watch_options = DidChangeWatchedFilesRegistrationOptions {
            watchers: vec![FileSystemWatcher {
                glob_pattern: GlobPattern::String("**/texfolia.toml".to_string()),
                kind: Some(WatchKind::Create | WatchKind::Change | WatchKind::Delete),
            }],
        };

        let params = RegistrationParams {
            registrations: vec![Registration {
                id: "texfolia-config-watcher".to_string(),
                method: DidChangeWatchedFiles::METHOD.to_string(),
                register_options: Some(serde_json::to_value(watch_options)?),
            }],
        };

        let id = RequestId::from(self.next_request_id);
        self.next_request_id += 1;
        let req = Request::new(id, RegisterCapability::METHOD.to_string(), params);
        self.connection.sender.send(Message::Request(req))?;
        Ok(())
    }

    fn handle_request(
        &mut self,
        req: Request,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let id = req.id.clone();
        match req.method.as_str() {
            Formatting::METHOD => {
                let params: DocumentFormattingParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(err) => {
                        self.send_error(id, ErrorCode::InvalidParams, err.to_string())?;
                        return Ok(());
                    }
                };
                let result = self.handle_formatting(params);
                self.send_ok(id, result)?;
            }
            CodeActionRequest::METHOD => {
                let params: CodeActionParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(err) => {
                        self.send_error(id, ErrorCode::InvalidParams, err.to_string())?;
                        return Ok(());
                    }
                };
                let result = self.handle_code_action(params);
                self.send_ok(id, result)?;
            }
            other => {
                self.send_error(
                    id,
                    ErrorCode::MethodNotFound,
                    format!("Unhandled method: {other}"),
                )?;
            }
        }
        Ok(())
    }

    fn handle_notification(
        &mut self,
        not: Notification,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        match not.method.as_str() {
            DidOpenTextDocument::METHOD => {
                if let Ok(params) = serde_json::from_value::<DidOpenTextDocumentParams>(not.params)
                {
                    self.on_did_open(params)?;
                }
            }
            DidChangeTextDocument::METHOD => {
                if let Ok(params) =
                    serde_json::from_value::<DidChangeTextDocumentParams>(not.params)
                {
                    self.on_did_change(params)?;
                }
            }
            DidSaveTextDocument::METHOD => {
                if let Ok(params) = serde_json::from_value::<DidSaveTextDocumentParams>(not.params)
                {
                    self.on_did_save(params)?;
                }
            }
            DidCloseTextDocument::METHOD => {
                if let Ok(params) = serde_json::from_value::<DidCloseTextDocumentParams>(not.params)
                {
                    self.on_did_close(params)?;
                }
            }
            DidChangeWatchedFiles::METHOD => {
                if let Ok(params) =
                    serde_json::from_value::<DidChangeWatchedFilesParams>(not.params)
                {
                    self.on_did_change_watched_files(params)?;
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn on_did_open(
        &mut self,
        params: DidOpenTextDocumentParams,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let td = params.text_document;
        let path = uri_to_path(&td.uri);
        let open_doc = OpenDocument::new(td.language_id, td.version, path, &td.text);
        self.documents.insert(td.uri.clone(), open_doc);
        self.lint_and_publish(&td.uri)?;
        Ok(())
    }

    fn on_did_change(
        &mut self,
        params: DidChangeTextDocumentParams,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let uri = params.text_document.uri;
        let Some(open_doc) = self.documents.get_mut(&uri) else {
            return Ok(());
        };
        open_doc.version = params.text_document.version;

        for change in params.content_changes {
            let replacement: Vec<u16> = change.text.encode_utf16().collect();
            if let Some(range) = change.range {
                let from = lsp_position_to_utf16_offset(open_doc.doc.text(), range.start);
                let to = lsp_position_to_utf16_offset(open_doc.doc.text(), range.end);
                let span = Span::new(from.min(to), to.max(from));
                if open_doc.doc.replace(span, &replacement).is_err() {
                    // Fallback to full replacement if client sent an out-of-sync range.
                    open_doc.doc = new_document(replacement);
                }
            } else {
                open_doc.doc = new_document(replacement);
            }
        }

        self.lint_and_publish(&uri)?;
        Ok(())
    }

    fn on_did_save(
        &mut self,
        params: DidSaveTextDocumentParams,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let uri = params.text_document.uri;
        let path = uri_to_path(&uri);
        if is_config_file(path.as_deref()) {
            self.configs.invalidate();
            self.relint_all_open()?;
        } else if self.documents.contains_key(&uri) {
            self.lint_and_publish(&uri)?;
        }
        Ok(())
    }

    fn on_did_close(
        &mut self,
        params: DidCloseTextDocumentParams,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let uri = params.text_document.uri;
        self.documents.remove(&uri);
        self.publish_diagnostics(uri, None, Vec::new())?;
        Ok(())
    }

    fn on_did_change_watched_files(
        &mut self,
        params: DidChangeWatchedFilesParams,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let mut config_changed = false;
        let mut deleted_configs = Vec::new();
        let mut changed_configs = Vec::new();

        for event in params.changes {
            let path = uri_to_path(&event.uri);
            if is_config_file(path.as_deref()) {
                config_changed = true;
                if event.typ == FileChangeType::DELETED {
                    deleted_configs.push(event.uri);
                } else {
                    changed_configs.push((event.uri, path));
                }
            }
        }

        if !config_changed {
            return Ok(());
        }

        self.configs.invalidate();

        for uri in deleted_configs {
            if !self.documents.contains_key(&uri) {
                self.publish_diagnostics(uri, None, Vec::new())?;
            }
        }

        for (uri, path) in changed_configs {
            if !self.documents.contains_key(&uri)
                && let Some(path) = path
            {
                let loaded = self.configs.load_file(&path);
                let text = std::fs::read_to_string(&path).unwrap_or_default();
                let units: Vec<u16> = text.encode_utf16().collect();
                let lsp_diags = loaded
                    .diagnostics
                    .iter()
                    .filter_map(|d| diagnostic_to_lsp(d, &units))
                    .collect();
                self.publish_diagnostics(uri, None, lsp_diags)?;
            }
        }

        self.relint_all_open()?;
        Ok(())
    }

    fn relint_all_open(&mut self) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let uris: Vec<Uri> = self.documents.keys().cloned().collect();
        for uri in uris {
            self.lint_and_publish(&uri)?;
        }
        Ok(())
    }

    fn lint_and_publish(
        &mut self,
        uri: &Uri,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let Some((language_id, version, path)) = self
            .documents
            .get(uri)
            .map(|d| (d.language_id.clone(), d.version, d.path.clone()))
        else {
            return Ok(());
        };

        if is_config_file(path.as_deref()) {
            let (text, units) = {
                let open_doc = self.documents.get(uri).expect("open doc");
                (open_doc.text_utf8(), open_doc.doc.text().to_vec())
            };
            let loaded = ConfigStore::parse_text(
                path.unwrap_or_else(|| PathBuf::from("texfolia.toml")),
                &text,
            );
            let lsp_diags = loaded
                .diagnostics
                .iter()
                .filter_map(|d| diagnostic_to_lsp(d, &units))
                .collect();
            if let Some(open_doc) = self.documents.get_mut(uri) {
                open_doc.diagnostics = loaded.diagnostics.clone();
            }
            self.publish_diagnostics(uri.clone(), Some(version), lsp_diags)?;
            return Ok(());
        }

        if !is_lintable(&language_id, path.as_deref()) {
            if let Some(open_doc) = self.documents.get_mut(uri) {
                open_doc.diagnostics.clear();
            }
            self.publish_diagnostics(uri.clone(), Some(version), Vec::new())?;
            return Ok(());
        }

        let loaded = self.configs.for_file(path.as_deref());
        let rules = loaded
            .config
            .as_ref()
            .and_then(|c| c.lint.as_ref())
            .and_then(|l| l.rules.as_ref());
        let path_str = path.as_deref().map(|p| p.to_string_lossy().into_owned());

        let lsp_diags = {
            let open_doc = self.documents.get_mut(uri).expect("open doc");
            let options = LintOptions {
                rules,
                path: path_str.as_deref(),
            };
            let mut diags = open_doc.doc.diagnostics(options);
            sort_diagnostics(&mut diags);
            let lsp_diags = diags
                .iter()
                .filter_map(|d| diagnostic_to_lsp(d, open_doc.doc.text()))
                .collect();
            open_doc.diagnostics = diags;
            lsp_diags
        };

        self.publish_diagnostics(uri.clone(), Some(version), lsp_diags)?;
        Ok(())
    }

    fn handle_formatting(&mut self, params: DocumentFormattingParams) -> Option<Vec<LspTextEdit>> {
        let uri = &params.text_document.uri;
        let open_doc = self.documents.get(uri)?;
        if !is_formattable(&open_doc.language_id, open_doc.path.as_deref()) {
            return None;
        }

        let path = open_doc.path.clone();
        let loaded = self.configs.for_file(path.as_deref());
        let fmt_cfg = loaded
            .config
            .as_ref()
            .and_then(|c| c.fmt.clone())
            .unwrap_or_default();

        // NAT-585: format the parsed document in place of tex-fmt.
        #[cfg(feature = "format-prototype")]
        if crate::format::prototype_enabled() {
            return crate::format::prototype_text_edits(&open_doc.doc, &fmt_cfg);
        }

        let text = open_doc.text_utf8();
        let range = full_document_range(open_doc.doc.text());
        let formatted = format_latex(&text, &fmt_cfg);
        if formatted == text {
            return Some(Vec::new());
        }

        Some(vec![LspTextEdit {
            range,
            new_text: formatted,
        }])
    }

    fn handle_code_action(&mut self, params: CodeActionParams) -> Vec<CodeActionOrCommand> {
        let uri = &params.text_document.uri;
        let Some(open_doc) = self.documents.get(uri) else {
            return Vec::new();
        };
        if !is_lintable(&open_doc.language_id, open_doc.path.as_deref()) {
            return Vec::new();
        }

        let only = params.context.only.as_deref();
        let wants_quickfix = match only {
            None => true,
            Some(kinds) => kinds.iter().any(|k| {
                let s = k.as_str();
                s == CodeActionKind::QUICKFIX.as_str() || s.starts_with("quickfix.")
            }),
        };
        let wants_fix_all = match only {
            None => true,
            Some(kinds) => kinds.iter().any(|k| {
                let s = k.as_str();
                s == CodeActionKind::SOURCE.as_str()
                    || s == CodeActionKind::SOURCE_FIX_ALL.as_str()
                    || s == CODE_ACTION_FIX_ALL_TEXFOLIA
            }),
        };

        let mut actions = Vec::new();

        if wants_quickfix {
            let units = open_doc.doc.text();
            for diag in &open_doc.diagnostics {
                if diag.fixes.is_empty() {
                    continue;
                }
                let Some(lsp_diag) = diagnostic_to_lsp(diag, units) else {
                    continue;
                };
                if !ranges_overlap(lsp_diag.range, params.range) {
                    continue;
                }
                for fix in &diag.fixes {
                    let action = fix_to_code_action(uri, fix, &lsp_diag, units);
                    actions.push(CodeActionOrCommand::CodeAction(action));
                }
            }
        }

        if wants_fix_all {
            let path = open_doc.path.clone();
            let text = open_doc.text_utf8();
            let full_range = full_document_range(open_doc.doc.text());
            let loaded = self.configs.for_file(path.as_deref());
            let rules = loaded
                .config
                .as_ref()
                .and_then(|c| c.lint.as_ref())
                .and_then(|l| l.rules.as_ref());
            let path_str = path.as_deref().map(|p| p.to_string_lossy().into_owned());
            let options = LintOptions {
                rules,
                path: path_str.as_deref(),
            };

            let fixed_text = apply_safe_fixes_iteratively(&text, options);
            if fixed_text != text {
                #[allow(clippy::mutable_key_type)]
                let mut changes = HashMap::new();
                changes.insert(
                    uri.clone(),
                    vec![LspTextEdit {
                        range: full_range,
                        new_text: fixed_text,
                    }],
                );
                actions.push(CodeActionOrCommand::CodeAction(CodeAction {
                    title: "Fix all auto-fixable Texfolia problems".to_string(),
                    kind: Some(CodeActionKind::new(CODE_ACTION_FIX_ALL_TEXFOLIA)),
                    diagnostics: None,
                    edit: Some(WorkspaceEdit {
                        changes: Some(changes),
                        document_changes: None,
                        change_annotations: None,
                    }),
                    command: None,
                    is_preferred: Some(true),
                    disabled: None,
                    data: None,
                }));
            }
        }

        actions
    }

    fn publish_diagnostics(
        &self,
        uri: Uri,
        version: Option<i32>,
        diagnostics: Vec<lsp_types::Diagnostic>,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let params = PublishDiagnosticsParams {
            uri,
            diagnostics,
            version,
        };
        let not = Notification::new(PublishDiagnostics::METHOD.to_string(), params);
        self.connection.sender.send(Message::Notification(not))?;
        Ok(())
    }

    fn send_ok<T: serde::Serialize>(
        &self,
        id: RequestId,
        result: T,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let resp = Response::new_ok(id, result);
        self.connection.sender.send(Message::Response(resp))?;
        Ok(())
    }

    fn send_error(
        &self,
        id: RequestId,
        code: ErrorCode,
        message: String,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let resp = Response::new_err(id, code as i32, message);
        self.connection.sender.send(Message::Response(resp))?;
        Ok(())
    }
}

fn apply_safe_fixes_iteratively(text: &str, options: LintOptions<'_>) -> String {
    let mut output = text.to_string();
    let mut diagnostics = lint(&output, options);
    sort_diagnostics(&mut diagnostics);

    for _ in 0..10 {
        let (next, applied) = apply_fixes(&output, &diagnostics, false);
        if applied == 0 || next == output {
            break;
        }
        output = next;
        diagnostics = lint(&output, options);
        sort_diagnostics(&mut diagnostics);
    }

    output
}

fn sort_diagnostics(diagnostics: &mut [CoreDiagnostic]) {
    diagnostics.sort_by(|a, b| {
        a.location
            .line
            .cmp(&b.location.line)
            .then_with(|| {
                a.location
                    .column
                    .unwrap_or(0)
                    .cmp(&b.location.column.unwrap_or(0))
            })
            .then_with(|| a.code.cmp(b.code))
    });
}
