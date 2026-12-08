use std::{
    io::{BufRead, BufReader, Read},
    path::PathBuf,
    process::{Child, Command, ExitStatus, Stdio},
    thread::JoinHandle,
};

/// Own only the child we spawn. Never leave it running on an early return/unwind.
struct DownloadProcess {
    child: Child,
    readers: Vec<JoinHandle<()>>,
    reaped: bool,
}
impl DownloadProcess {
    fn spawn(command: &mut Command) -> Result<Self, String> {
        let child = command
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| format!("Не удалось запустить yt-dlp: {error}"))?;
        Ok(Self {
            child,
            readers: Vec::new(),
            reaped: false,
        })
    }
    fn wait(&mut self) -> Result<ExitStatus, String> {
        let status = self.child.wait().map_err(|error| error.to_string())?;
        self.reaped = true;
        Ok(status)
    }
    fn join_readers(&mut self) -> Result<(), String> {
        for reader in self.readers.drain(..) {
            reader
                .join()
                .map_err(|_| "Не удалось прочитать вывод загрузчика")?;
        }
        Ok(())
    }
}
impl Drop for DownloadProcess {
    fn drop(&mut self) {
        if !self.reaped {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
        // Kill before joining: a reader may be waiting for this child's EOF.
        for reader in self.readers.drain(..) {
            let _ = reader.join();
        }
    }
}

// Drain both pipes concurrently: a large playlist/process output must never block a child.
pub(crate) fn run_download(
    command: &mut Command,
    mut progress: impl FnMut(f64),
) -> Result<PathBuf, String> {
    let mut process = DownloadProcess::spawn(command)?;
    let stdout = process.child.stdout.take().ok_or("Нет вывода загрузчика")?;
    let stderr = process
        .child
        .stderr
        .take()
        .ok_or("Нет вывода ошибок загрузчика")?;
    let (sender, receiver) = std::sync::mpsc::channel();
    let streams: Vec<(bool, Box<dyn Read + Send>)> =
        vec![(true, Box::new(stdout)), (false, Box::new(stderr))];
    process.readers = streams
        .into_iter()
        .map(|(is_stdout, stream)| {
            let sender = sender.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stream).lines() {
                    if sender.send((is_stdout, line)).is_err() {
                        break;
                    }
                }
            })
        })
        .collect::<Vec<_>>();
    drop(sender);
    let mut errors = Vec::new();
    let mut completed_path = None;
    for (is_stdout, line) in receiver {
        match line {
            Ok(line) => {
                if let Some(percent) = parse_progress(&line) {
                    progress(percent);
                } else if is_stdout {
                    let path = PathBuf::from(line.trim());
                    if path.is_file() {
                        completed_path = Some(path);
                    }
                } else {
                    errors.push(line);
                    if errors.len() > 8 {
                        errors.remove(0);
                    }
                }
            }
            Err(error) => errors.push(error.to_string()),
        }
    }
    let status = process.wait()?;
    process.join_readers()?;
    if !status.success() {
        return Err(error_details(&errors.join("\n")));
    }
    completed_path.ok_or_else(|| error_details(&errors.join("\n")))
}

pub(crate) fn parse_progress(line: &str) -> Option<f64> {
    let percent = line
        .trim()
        .strip_prefix("progress:")?
        .trim()
        .trim_end_matches('%')
        .parse::<f64>()
        .ok()?;
    percent.is_finite().then(|| percent.clamp(0.0, 100.0))
}

pub(crate) fn error_details(stderr: &str) -> String {
    let details = stderr
        .lines()
        .rev()
        .take(6)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect::<Vec<_>>()
        .join("\n");
    if details.trim().is_empty() {
        "Не удалось скачать аудио с YouTube или SoundCloud".into()
    } else {
        details
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{
        fs,
        panic::{AssertUnwindSafe, catch_unwind},
        sync::atomic::{AtomicU64, Ordering},
    };
    static NEXT: AtomicU64 = AtomicU64::new(0);
    struct Temp(PathBuf);
    impl Temp {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "aeris-child-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn both_pipes_are_drained_and_completed_path_and_progress_are_preserved() {
        let temp = Temp::new();
        let audio = temp.0.join("audio.m4a");
        fs::write(&audio, b"test audio").unwrap();
        let mut command = Command::new("sh");
        command.args(["-c", "i=0; while [ $i -lt 4000 ]; do printf 'diagnostic line\\n' >&2; printf 'ignored stdout\\n'; i=$((i + 1)); done; printf 'progress: 52.3%%\\n'; printf '%s\\n' \"$1\"", "test"]).arg(&audio);
        let mut progress = Vec::new();
        assert_eq!(
            run_download(&mut command, |value| progress.push(value)).unwrap(),
            audio
        );
        assert_eq!(progress, vec![52.3]);
    }

    #[test]
    fn failed_child_retains_error_and_does_not_poison_next_process() {
        let mut failed = Command::new("sh");
        failed.args(["-c", "printf 'ERROR: private video\\n' >&2; exit 1"]);
        assert!(
            run_download(&mut failed, |_| {})
                .unwrap_err()
                .contains("private video")
        );
        let temp = Temp::new();
        let audio = temp.0.join("audio.mp3");
        fs::write(&audio, b"test audio").unwrap();
        let mut success = Command::new("sh");
        success
            .args(["-c", "printf '%s\\n' \"$1\"", "test"])
            .arg(&audio);
        assert_eq!(run_download(&mut success, |_| {}).unwrap(), audio);
    }

    #[test]
    fn callback_unwind_kills_and_reaps_only_the_owned_child() {
        let temp = Temp::new();
        let pid_file = temp.0.join("pid");
        let mut command = Command::new("sh");
        command
            .args([
                "-c",
                "printf '%s' \"$$\" > \"$1\"; printf 'progress: 1%%\\n'; exec sleep 30",
                "test",
            ])
            .arg(&pid_file);
        assert!(
            catch_unwind(AssertUnwindSafe(|| run_download(&mut command, |_| panic!(
                "callback failed"
            ))))
            .is_err()
        );
        let pid = fs::read_to_string(pid_file).unwrap();
        let status = Command::new("kill")
            .args(["-0", &pid])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .unwrap();
        assert!(
            !status.success(),
            "the owned child must be terminated and reaped"
        );
    }
}
