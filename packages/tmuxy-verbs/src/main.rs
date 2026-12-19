//! `tmuxy-verbs <verb>`: the verbs on a machine with no `tmuxy-server` to run
//! them, which is the in-browser guest (the v86 snapshot).
//! The CLI finds it where it finds no server (`find_server_cmd`).

// Tests start their own helper processes: clippy.toml's spawn ban holds for
// what ships, which clippy also builds without `cfg(test)`.
#![cfg_attr(test, allow(clippy::disallowed_methods))]

use clap::Parser;

#[derive(Parser)]
#[command(
    name = "tmuxy-verbs",
    about = "Run a tmuxy CLI verb without the server"
)]
struct Cli {
    #[command(subcommand)]
    verb: tmuxy_verbs::Verb,
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let cli: Cli = tmuxy_verbs::parse_or_exit(std::env::args_os());
    tmuxy_verbs::run(cli.verb).await;
}
