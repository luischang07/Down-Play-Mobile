use super::{ExecResult, MediaEngine};
use tauri::AppHandle;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri_plugin_downplay::{DownPlayExt, YtDlpExecArgs, YtDlpLineEvent};

pub struct AndroidMediaEngine {
    app: AppHandle,
}

impl AndroidMediaEngine {
    pub fn new(app: AppHandle) -> Self {
        Self { app }
    }
}

#[async_trait::async_trait]
impl MediaEngine for AndroidMediaEngine {
    async fn run_ytdlp(
        &self,
        task_id: &str,
        args: Vec<String>,
        on_line: Option<Box<dyn Fn(String) + Send + Sync>>,
    ) -> Result<ExecResult, String> {
        let app = self.app.clone();
        let task_id_owned = task_id.to_string();
        tokio::task::spawn_blocking(move || {
            let channel = on_line.map(|cb| {
                Channel::new(move |event| {
                    if let InvokeResponseBody::Json(raw) = event {
                        if let Ok(parsed) = serde_json::from_str::<YtDlpLineEvent>(&raw) {
                            cb(parsed.line);
                        }
                    }
                    Ok(())
                })
            });

            let res = app
                .downplay()
                .ytdlp_exec(YtDlpExecArgs {
                    task_id: task_id_owned,
                    args,
                    on_line: channel,
                })
                .map_err(|e| e.to_string())?;

            Ok(ExecResult {
                code: res.code,
                stdout: res.stdout,
                stderr: res.stderr,
            })
        })
        .await
        .map_err(|e| format!("yt-dlp task join error: {e}"))?
    }

    fn cancel(&self, task_id: &str) -> bool {
        self.app
            .downplay()
            .ytdlp_cancel(task_id.to_string())
            .map(|r| r.cancelled)
            .unwrap_or(false)
    }

    async fn run_ffmpeg(&self, args: Vec<String>) -> Result<ExecResult, String> {
        let app = self.app.clone();
        tokio::task::spawn_blocking(move || {
            let res = app
                .downplay()
                .ffmpeg_exec(args)
                .map_err(|e| e.to_string())?;
            Ok(ExecResult {
                code: res.code,
                stdout: res.stdout,
                stderr: res.stderr,
            })
        })
        .await
        .map_err(|e| format!("ffmpeg task join error: {e}"))?
    }

    fn run_ffmpeg_blocking(&self, args: Vec<String>) -> Result<ExecResult, String> {
        let res = self
            .app
            .downplay()
            .ffmpeg_exec(args)
            .map_err(|e| e.to_string())?;
        Ok(ExecResult {
            code: res.code,
            stdout: res.stdout,
            stderr: res.stderr,
        })
    }

    async fn update(&self) -> Result<(String, Option<String>), String> {
        let app = self.app.clone();
        tokio::task::spawn_blocking(move || {
            let res = app.downplay().ytdlp_update().map_err(|e| e.to_string())?;
            Ok((res.status, res.version))
        })
        .await
        .map_err(|e| format!("yt-dlp update join error: {e}"))?
    }

    async fn version(&self) -> (Option<String>, bool) {
        let app = self.app.clone();
        tokio::task::spawn_blocking(move || {
            app.downplay()
                .ytdlp_version()
                .map(|r| (r.version, r.ffmpeg_ready))
                .unwrap_or((None, false))
        })
        .await
        .unwrap_or((None, false))
    }
}
