pub mod config;
pub mod convert;
pub mod format;
pub mod server;
pub mod uri;

use lsp_server::Connection;

pub use crate::server::{LspOptions, Server, server_capabilities};

/// Run the Texfolia language server over standard input and output.
pub fn run_stdio(options: LspOptions) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let (connection, io_threads) = Connection::stdio();
    run_connection(connection, options)?;
    io_threads.join()?;
    Ok(())
}

/// Run the Texfolia language server over an existing `lsp_server::Connection`
/// (such as `Connection::memory()` in tests).
pub fn run_connection(
    connection: Connection,
    options: LspOptions,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let server = Server::new(connection, options);
    server.run()
}
