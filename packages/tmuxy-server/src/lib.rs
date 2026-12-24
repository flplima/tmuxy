//! The public surface is what the desktop binary (`tmuxy-tauri-app`) links,
//! `server` to run `tmuxy server …`. Everything else is private, so that
//! rustc's dead-code lint can see what nothing uses any more.

// Tests start their own helper processes: clippy.toml's spawn ban holds for
// what ships, which clippy also builds without `cfg(test)`.
#![cfg_attr(test, allow(clippy::disallowed_methods))]

mod auth;
mod dev;
mod llms;
mod mcp;
mod paste_image;
mod push;
mod request_guard;
pub mod server;
mod service;
mod service_cli;
mod sse;
mod state;
