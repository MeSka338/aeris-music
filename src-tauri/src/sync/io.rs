use crate::repository::{Repository, Result};
use std::path::Path;

/// Open/use/drop the connection and its non-Send guard entirely in one worker.
pub(super) async fn with_repository<T: Send + 'static>(
    dir: &Path,
    operation: impl FnOnce(&mut Repository) -> Result<T> + Send + 'static,
) -> Result<T> {
    let dir = dir.to_path_buf();
    crate::blocking::run(move || operation(&mut Repository::open(&dir)?)).await
}

/// Call inside BEGIN IMMEDIATE; cached data may predate another process's commit.
pub(super) fn check_revision(repository: &Repository, expected: u64, message: &str) -> Result<()> {
    let revision: u64 = repository
        .db
        .query_row(
            "SELECT json_extract(body,'$.revision') FROM library WHERE id=1",
            [],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if revision != expected {
        return Err(message.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sync::storage::tests::Temp;
    #[test]
    fn revision_is_checked_against_sql_inside_the_transaction() {
        let temp = Temp::new();
        let mut r = Repository::open(&temp.0).unwrap();
        let expected = r.data.revision;
        let other = rusqlite::Connection::open(temp.0.join("library.sqlite3")).unwrap();
        let mut data = r.data.clone();
        data.revision += 1;
        other
            .execute(
                "UPDATE library SET body=?1 WHERE id=1",
                [serde_json::to_string(&data).unwrap()],
            )
            .unwrap();
        let result = r.transaction(|r| check_revision(r, expected, "stale review"));
        drop(r);
        assert_eq!(result.unwrap_err(), "stale review");
    }
    #[test]
    fn waiting_for_repository_does_not_block_a_single_thread_async_runtime() {
        let temp = Temp::new();
        let dir = temp.0.clone();
        let (ready_tx, ready_rx) = std::sync::mpsc::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel();
        let holder = std::thread::spawn(move || {
            let _r = Repository::open(&dir).unwrap();
            ready_tx.send(()).unwrap();
            let _ = release_rx.recv_timeout(std::time::Duration::from_secs(5));
        });
        ready_rx
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        let responsive = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(async {
                let operation = with_repository(&temp.0, |r| Ok(r.data.revision));
                tokio::pin!(operation);
                let blocked =
                    tokio::time::timeout(std::time::Duration::from_millis(20), &mut operation)
                        .await
                        .is_err();
                release_tx.send(()).unwrap();
                operation.await.unwrap();
                blocked
            });
        holder.join().unwrap();
        assert!(responsive);
    }
}
