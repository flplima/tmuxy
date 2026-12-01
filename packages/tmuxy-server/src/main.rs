// Tests start their own helper processes: clippy.toml's spawn ban holds for
// what ships, which clippy also builds without `cfg(test)`.
#![cfg_attr(test, allow(clippy::disallowed_methods))]

use tmuxy_server::server;

#[tokio::main]
async fn main() {
    if let Some(exe) = tmuxy_core::session::invoked_exe() {
        tmuxy_core::session::set_server_command(exe, None);
    }
    tmuxy_core::logging::init_logging();

    server::run_argv(std::env::args_os()).await;
}
