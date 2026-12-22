use serde::de::DeserializeOwned;

pub const MAX_API_JSON_BYTES: usize = 1024 * 1024; // 1 MB
pub const MAX_HTML_PAGE_BYTES: usize = 4 * 1024 * 1024; // 4 MB

/// Reads an HTTP response body with a strict upper byte cap using streaming chunks.
pub async fn read_body_capped(
    mut resp: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, String> {
    if let Some(len) = resp.content_length() {
        if len > max_bytes as u64 {
            return Err(format!(
                "Response body exceeds limit ({len} > {max_bytes} bytes)"
            ));
        }
    }

    let initial_cap = resp
        .content_length()
        .map(|n| (n as usize).min(max_bytes).min(64 * 1024))
        .unwrap_or(0);
    let mut buf = Vec::with_capacity(initial_cap);

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Failed to read HTTP response body: {e}"))?
    {
        if buf.len().saturating_add(chunk.len()) > max_bytes {
            return Err(format!(
                "Response body exceeded maximum allowed size of {max_bytes} bytes"
            ));
        }
        buf.extend_from_slice(&chunk);
    }

    Ok(buf)
}

pub async fn read_text_capped(
    resp: reqwest::Response,
    max_bytes: usize,
) -> Result<String, String> {
    let bytes = read_body_capped(resp, max_bytes).await?;
    Ok(String::from_utf8(bytes)
        .unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned()))
}

pub async fn read_json_capped<T: DeserializeOwned>(
    resp: reqwest::Response,
    max_bytes: usize,
) -> Result<T, String> {
    let bytes = read_body_capped(resp, max_bytes).await?;
    serde_json::from_slice(&bytes).map_err(|e| format!("Failed to parse JSON response: {e}"))
}
