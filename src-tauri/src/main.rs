#![windows_subsystem = "windows"]
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::{
    collections::HashSet,
    io::{BufRead, BufReader},
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Command, Stdio},
    sync::Mutex,
};
use tauri::{Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
static CANCEL: AtomicBool = AtomicBool::new(false);
#[tauri::command]
fn stop_scan() {
    CANCEL.store(true, Ordering::Release);
}
type Files = Mutex<HashSet<PathBuf>>;
fn register(app: &tauri::AppHandle, paths: Vec<PathBuf>) -> Vec<String> {
    let mut out = vec![];
    for p in paths {
        let ext = p
            .extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase();
        if !p.is_file()
            || !matches!(
                ext.as_str(),
                "mp4" | "m4v" | "mov" | "avi" | "mkv" | "webm" | "srt" | "vtt"
            )
        {
            continue;
        }
        if app.asset_protocol_scope().allow_file(&p).is_err() {
            continue;
        }
        app.state::<Files>().lock().unwrap().insert(p.clone());
        out.push(p.to_string_lossy().into_owned());
    }
    out
}
#[tauri::command]
async fn pick(app: tauri::AppHandle) -> Vec<String> {
    let files = app
        .dialog()
        .file()
        .add_filter(
            "Video or captions",
            &["mp4", "mov", "webm", "mkv", "m4v", "avi", "srt", "vtt"],
        )
        .blocking_pick_files()
        .unwrap_or_default();
    register(
        &app,
        files
            .into_iter()
            .filter_map(|f| f.into_path().ok())
            .collect(),
    )
}
fn tool(name: &str) -> Result<Command, String> {
    let p = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name(format!("{name}.exe"));
    if !p.exists() {
        return Err(format!("Missing {name}.exe beside Framecheck"));
    }
    let mut c = Command::new(p);
    c.creation_flags(0x08000000);
    Ok(c)
}
fn inspect(app: tauri::AppHandle, path: String) -> Result<Value, String> {
    let p = PathBuf::from(&path);
    if !app.state::<Files>().lock().unwrap().contains(&p) {
        return Err("Select the file again".into());
    }
    let info = p.metadata().map_err(|_| "File unavailable")?;
    if path.to_lowercase().ends_with(".srt") || path.to_lowercase().ends_with(".vtt") {
        if info.len() > 8000000 {
            return Err("Caption file exceeds 8 MB".into());
        }
        return std::fs::read_to_string(p)
            .map(Value::String)
            .map_err(|_| "Expected UTF-8 captions".into());
    }
    let input = ["-protocol_whitelist", "file", "-i", &path];
    let probe=tool("ffprobe")?.args(["-v","error"]).args(input).args(["-show_entries","stream=index,codec_type,width,height,duration,avg_frame_rate:stream_disposition=attached_pic:format=duration","-of","json"]).output().map_err(|e|e.to_string())?;
    let meta: Value = serde_json::from_slice(&probe.stdout).map_err(|_| "Cannot read media")?;
    let streams = meta["streams"]
        .as_array()
        .ok_or("Unsupported or damaged video")?;
    let v = streams
        .iter()
        .find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"] != 1)
        .ok_or("No video stream")?;
    let audio = streams.iter().any(|s| s["codec_type"] == "audio");
    let duration = [&v["duration"], &meta["format"]["duration"]]
        .iter()
        .find_map(|s| {
            s.as_str()?
                .parse::<f64>()
                .ok()
                .filter(|t| t.is_finite() && *t > 0.)
        })
        .ok_or("Unknown video length")?;
    let mut c = tool("ffmpeg")?;
    c.args(["-nostdin","-hide_banner","-nostats","-xerror"]).args(input).arg("-map").arg(format!("0:{}",v["index"])).args(["-vf","showinfo=checksum=0,blackdetect=d=0:pic_th=0.98:pix_th=0.10,metadata=print,freezedetect=n=-50dB:d=1"]);
    if audio {
        c.args(["-map","0:a:0","-af","aresample=48000,asetnsamples=n=4800:p=0,astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=Peak_level,silencedetect=n=-50dB:d=0.75,ametadata=print"]);
    }
    let mut child = c
        .args(["-f", "null", "-"])
        .stderr(Stdio::piped())
        .stdout(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut lines = vec![];
    let mut size = String::new();
    let mut progress = 0;
    for bytes in BufReader::new(child.stderr.take().unwrap())
        .split(b'\n')
        .map_while(Result::ok)
    {
        if CANCEL.load(Ordering::Acquire) || app.webview_windows().is_empty() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Scan stopped".into());
        }
        let line = String::from_utf8_lossy(&bytes);
        let Some((prefix, msg)) = line.split_once("] ") else {
            continue;
        };
        let m = msg.trim();
        if prefix.starts_with("[Parsed_showinfo_") {
            if let Some((_, tail)) = m.split_once("pts_time:") {
                let t = tail
                    .split_whitespace()
                    .next()
                    .unwrap_or("")
                    .parse::<f64>()
                    .unwrap_or_default();
                let pct = (t / duration * 100.) as i32;
                if pct > progress {
                    progress = pct;
                    let _ = app.emit("progress", pct);
                }
                if let Some(dim) = m.split_whitespace().find_map(|w| w.strip_prefix("s:")) {
                    if !size.is_empty() && size != dim {
                        lines.push(format!("size {t} {size} {dim}"))
                    }
                    if size != dim {
                        size = dim.to_owned()
                    }
                }
            }
        } else if prefix.starts_with("[Parsed_ametadata_")
            || prefix.starts_with("[Parsed_metadata_")
            || prefix.starts_with("[freezedetect")
            || prefix.starts_with("[Parsed_freezedetect")
        {
            lines.push(m.to_owned())
        }
    }
    if !child.wait().map_err(|e| e.to_string())?.success() {
        return Err("Decode failed. Check the original export.".into());
    }
    Ok(
        json!({"duration":duration,"audio":audio,"lines":lines,"bytes":info.len(),"name":p.file_name().unwrap().to_string_lossy(),"size":format!("{}x{}",v["width"],v["height"]),"frameRate":v["avg_frame_rate"]}),
    )
}
#[tauri::command]
async fn scan(app: tauri::AppHandle, path: String) -> Result<Value, String> {
    CANCEL.store(false, Ordering::Release);
    tauri::async_runtime::spawn_blocking(move || inspect(app, path))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn startup(app: tauri::AppHandle) -> Vec<String> {
    register(
        &app,
        std::env::args_os()
            .skip(1)
            .filter_map(|s| std::fs::canonicalize(s).ok())
            .map(|p| PathBuf::from(p.to_string_lossy().trim_start_matches(r"\\?\")))
            .collect(),
    )
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Files::default())
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = e {
                let _ = w.emit("files", register(w.app_handle(), paths.clone()));
            }
        })
        .invoke_handler(tauri::generate_handler![pick, scan, startup, stop_scan])
        .run(tauri::generate_context!())
        .expect("Framecheck startup");
}
