//! Native sync storage: snapshots, indexed assets, resumable blocks and commits.
mod assets;
mod blocks;
mod commit;
mod snapshot;

pub use assets::{asset, lookup, missing};
pub use blocks::{BLOCK, check_space, offset, read_block, write_block};
pub use commit::{apply, cancel, confirm, is_applied};
pub use snapshot::{device, snapshot, snapshot_repo, validate_blob, validate_snapshot};

#[cfg(test)]
pub(super) mod tests;
