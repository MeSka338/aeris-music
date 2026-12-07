//! HTTPS transport and the manual sync session lifecycle.
mod client;
mod coordinator;
mod preview;
mod protocol;
mod rpc;
mod server;

pub use client::{Link, connect};
pub use coordinator::{cancel, transfer};
pub use preview::preview;
pub use server::{Host, host};

#[cfg(test)]
mod tests;
