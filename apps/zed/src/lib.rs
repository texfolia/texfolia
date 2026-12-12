use zed::settings::LspSettings;
use zed_extension_api as zed;

struct TexfoliaExtension;

impl zed::Extension for TexfoliaExtension {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        language_server_id: &zed::LanguageServerId,
        worktree: &zed::Worktree,
    ) -> zed::Result<zed::Command> {
        let settings = LspSettings::for_worktree(language_server_id.as_ref(), worktree)?;
        let command = settings
            .binary
            .and_then(|binary| binary.path)
            .or_else(|| worktree.which("texfolia"))
            .ok_or("Install the Texfolia CLI on PATH or set lsp.texfolia.binary.path in Zed.")?;

        Ok(zed::Command {
            command,
            args: vec!["lsp".into(), "--stdio".into()],
            env: worktree.shell_env(),
        })
    }
}

zed::register_extension!(TexfoliaExtension);
