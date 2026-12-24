# Contributing

Install Node.js 24, Chrome, FFmpeg with libx264, and ffprobe. Run `npm ci`, `npm run check` and `npm test`. Use `npx prettier --write .` before submitting a change.

The CLI probes the container, streams FFmpeg output line by line and writes an offline report. Keep parsing and interval logic in analysis.js and playback behavior in report.html. Include threshold cases and small generated fixtures for new detectors. Tests create media in a temporary directory. Set PREVIEW=1 when running tests to refresh docs/report.png.

For a bug report include the FFmpeg version, expected interval and a synthetic reproduction. Leave client footage and private paths out of issues.
