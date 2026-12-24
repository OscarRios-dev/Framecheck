# Contributing

Install Node.js 24, Chrome, FFmpeg with libx264, and ffprobe. Run `npm ci`, `npm run check` and `npm test`. Use `npx prettier --write .` before submitting a change.

The CLI probes the container, streams FFmpeg output line by line and writes an offline report. Keep parsing and interval logic in analysis.js and playback behavior in report.html. Include threshold cases and small generated fixtures for new detectors. Tests create media in a temporary directory. Set PREVIEW=1 when running tests to refresh docs/report.png.

For a bug report include the FFmpeg version, expected interval and a synthetic reproduction. Leave client footage and private paths out of issues.

## Windows x64 desktop

Use Rust stable MSVC, Visual Studio C++ Build Tools with the Windows SDK, WebView2, Node 24, curl.exe and tar.exe. Run `npm ci` then `npm run desktop` from the repo root. The unsigned NSIS installer is under `src-tauri/target/release/bundle/nsis`. Users of the installer do not need Node, Rust or a separate FFmpeg installation.

The preparation script downloads a pinned, SHA-256 checked Windows LGPL shared FFmpeg build. It copies the runtime, license and attribution into the package. If the dated asset expires, provide the matching archive at `reports/shared.zip`. Keep its corresponding source and build recipes available before redistributing binaries. The MIT license covers Framecheck code only.

Edit the root analysis.js and the icon in src-tauri/icons. The preparation step mirrors them into desktop. For a smoke test run `node docs/desktop-smoke.mjs` after building. It starts WebView2 with an isolated test profile and a local debugging port, exercises profile selection and exits. For batch checks pass the executable, pattern.mp4, pattern.srt, an audio-silence fixture and a two-black-interval fixture in that order.
