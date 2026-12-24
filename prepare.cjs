const fs = require("node:fs"),
  { execFileSync: run } = require("node:child_process"),
  crypto = require("node:crypto");
const src =
    "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-12-24-14-01/ffmpeg-n8.1.4-45-gf8dfad3613-win64-lgpl-shared-8.1.zip",
  sha = "728142245d1275ef2276c6dbc4274a163590655610c3d432adad2837a775bca9",
  dir = "src-tauri/runtime",
  zip = "reports/shared.zip";
fs.mkdirSync(dir, { recursive: true });
fs.mkdirSync("reports", { recursive: true });
if (!fs.existsSync(zip))
  run("curl.exe", ["-fsSL", "--retry", "2", src, "-o", zip]);
if (
  crypto.createHash("sha256").update(fs.readFileSync(zip)).digest("hex") !== sha
)
  throw Error("FFmpeg archive checksum mismatch");
run("tar.exe", [
  "-xf",
  zip,
  "-C",
  dir,
  "--strip-components",
  "2",
  "*/bin/*.dll",
  "*/bin/ffmpeg.exe",
  "*/bin/ffprobe.exe",
]);
fs.writeFileSync(
  dir + "/FFmpeg-LICENSE.txt",
  run("tar.exe", ["-xOf", zip, "*/LICENSE.txt"]),
);
fs.writeFileSync(
  dir + "/FFmpeg-NOTICE.txt",
  "Framecheck launches unmodified FFmpeg and ffprobe as separate programs. Shared build under LGPL.\nBuild: " +
    src +
    "\nSources: https://github.com/FFmpeg/FFmpeg/tree/f8dfad3613\nBuild scripts: https://github.com/FFmpeg-Builds/FFmpeg-Builds\n",
);
fs.copyFileSync("analysis.js", "desktop/analysis.js");
fs.copyFileSync("src-tauri/icons/icon.png", "desktop/icon.png");
