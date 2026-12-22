use super::{ExecResult, MediaEngine};

pub struct StubMediaEngine;

#[async_trait::async_trait]
impl MediaEngine for StubMediaEngine {
    async fn run_ytdlp(
        &self,
        _task_id: &str,
        _args: Vec<String>,
        _on_line: Option<Box<dyn Fn(String) + Send + Sync>>,
    ) -> Result<ExecResult, String> {
        Err("yt-dlp engine is only available on Android runtime".to_string())
    }

    fn cancel(&self, _task_id: &str) -> bool {
        false
    }

    async fn run_ffmpeg(&self, _args: Vec<String>) -> Result<ExecResult, String> {
        Err("ffmpeg engine is only available on Android runtime".to_string())
    }

    fn run_ffmpeg_blocking(&self, _args: Vec<String>) -> Result<ExecResult, String> {
        Err("ffmpeg engine is only available on Android runtime".to_string())
    }

    async fn update(&self) -> Result<(String, Option<String>), String> {
        Err("yt-dlp update is only available on Android runtime".to_string())
    }

    async fn version(&self) -> (Option<String>, bool) {
        (None, false)
    }
}
