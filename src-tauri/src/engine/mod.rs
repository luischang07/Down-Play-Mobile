use std::sync::Arc;
use tauri::AppHandle;

#[cfg(target_os = "android")]
mod android;
#[cfg(not(target_os = "android"))]
mod stub;

#[derive(Debug, Clone)]
pub struct ExecResult {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[async_trait::async_trait]
pub trait MediaEngine: Send + Sync {
    async fn run_ytdlp(
        &self,
        task_id: &str,
        args: Vec<String>,
        on_line: Option<Box<dyn Fn(String) + Send + Sync>>,
    ) -> Result<ExecResult, String>;

    fn cancel(&self, task_id: &str) -> bool;

    async fn run_ffmpeg(&self, args: Vec<String>) -> Result<ExecResult, String>;

    fn run_ffmpeg_blocking(&self, args: Vec<String>) -> Result<ExecResult, String>;

    async fn update(&self) -> Result<(String, Option<String>), String>;

    async fn version(&self) -> (Option<String>, bool);
}

pub fn for_app(app: &AppHandle) -> Arc<dyn MediaEngine> {
    #[cfg(target_os = "android")]
    {
        Arc::new(android::AndroidMediaEngine::new(app.clone()))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Arc::new(stub::StubMediaEngine)
    }
}

#[cfg(not(target_os = "android"))]
pub fn stub_engine() -> Arc<dyn MediaEngine> {
    Arc::new(stub::StubMediaEngine)
}
