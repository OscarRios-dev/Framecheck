import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
await mkdir("reports", { recursive: true });
execFileSync("ffmpeg", [
  "-v",
  "error",
  "-y",
  "-f",
  "lavfi",
  "-i",
  "testsrc2=size=640x360:rate=25:duration=8",
  "-vf",
  "drawbox=color=black:t=fill:enable='between(t,2,2.36)',tpad=stop_mode=clone:stop_duration=2",
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "reports/pattern.mp4",
]);
await writeFile(
  "reports/pattern.srt",
  "1\n00:00:05,000 --> 00:00:05,700\nFollow the moving shapes through the frame.\n",
);
execFileSync(
  process.execPath,
  [
    fileURLToPath(new URL("cli.js", import.meta.url)),
    "reports/pattern.mp4",
    "--subs",
    "reports/pattern.srt",
    "--size",
    "1920x1080",
  ],
  { stdio: "inherit" },
);

import { fileURLToPath } from "node:url";
