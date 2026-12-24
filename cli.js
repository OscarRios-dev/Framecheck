import { execFileSync, spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { resolve, basename } from "node:path";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { captions, detector } from "./analysis.js";
if (process.argv.slice(2).includes("--help") || process.argv.length === 2) {
  console.log(
    "Usage: npm run scan -- clip.mp4 [--subs cues.srt] [--size 1920x1080] [--cps 20]\nTry npm run demo for a sample review.",
  );
  process.exit(process.argv.length === 2 ? 1 : 0);
}
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    subs: { type: "string" },
    size: { type: "string" },
    cps: { type: "string", default: "20" },
  },
});
if (
  positionals.length !== 1 ||
  !(+values.cps > 0 && Number.isFinite(+values.cps)) ||
  (values.size && !/^[1-9]\d*x[1-9]\d*$/.test(values.size))
)
  throw Error(
    "Usage: npm run scan -- clip.mp4 [--subs cues.srt] [--size 1920x1080] [--cps 20]",
  );
const path = resolve(positionals[0]);
const info = await stat(path);
if (!info.isFile()) throw Error("Expected a local media file");
const input = ["-protocol_whitelist", "file", "-i", path];
const meta = JSON.parse(
  execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      ...input,
      "-show_entries",
      "stream=avg_frame_rate,index,codec_type,width,height,duration:stream_disposition=attached_pic:format=duration",
      "-of",
      "json",
    ],
    { encoding: "utf8" },
  ),
);
const video = meta.streams.find(
  (s) => s.codec_type === "video" && !s.disposition?.attached_pic,
);
const audio = meta.streams.some((s) => s.codec_type === "audio");
const duration = Number(video?.duration || meta.format.duration);
if (!video || !Number.isFinite(duration) || duration <= 0)
  throw Error("Expected a video with known duration");
const size = video.width + "x" + video.height;
const events = values.subs
  ? captions(await readFile(values.subs, "utf8"), +values.cps)
  : [];
if (values.size && values.size !== size)
  events.push({
    kind: "Resolution",
    start: 0,
    end: duration,
    detail: size + " • expected " + values.size,
  });
const scan = detector(duration);
let previousSize;
const args = [
  "-nostdin",
  "-hide_banner",
  "-nostats",
  "-xerror",
  ...input,
  "-map",
  "0:" + video.index,
  "-vf",
  "showinfo=checksum=0,blackdetect=d=0:pic_th=0.98:pix_th=0.10,metadata=print,freezedetect=n=-50dB:d=1",
];
if (audio)
  args.push(
    "-map",
    "0:a:0",
    "-af",
    "aresample=48000,asetnsamples=n=4800:p=0,astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=Peak_level,silencedetect=n=-50dB:d=0.75,ametadata=print:file=-",
  );
const proc = spawn("ffmpeg", [...args, "-f", "null", "-"], {
  stdio: ["ignore", "pipe", "pipe"],
});
let tail = "";
createInterface({ input: proc.stdout }).on("line", scan.line);
createInterface({ input: proc.stderr }).on("line", (line) => {
  tail = line;
  const frame = line.match(
    /^\[Parsed_showinfo_\d+ @ .*?pts_time:([.\d+-]+).*? s:(\d+x\d+) /,
  );
  if (frame) {
    const [, time, dimensions] = frame;
    if (previousSize && previousSize !== dimensions)
      events.push({
        kind: "Size change",
        start: Number(time),
        end: Number(time) + 0.1,
        detail: previousSize + " → " + dimensions,
      });
    previousSize = dimensions;
  }
  if (/\[(?:Parsed_)?(?:metadata|freezedetect)[_ @]/.test(line))
    scan.line(line);
});
const [code] = await once(proc, "close");
if (code !== 0) throw Error("Decode failed: " + tail);
events.push(...scan.finish());
events.sort((a, b) => a.start - b.start);
const report = {
  name: basename(path),
  bytes: info.size,
  frameRate: video.avg_frame_rate,
  duration,
  size,
  audio,
  events,
};
const template = await readFile(
  new URL("report.html", import.meta.url),
  "utf8",
);
const file = "reports/framecheck-" + Date.now() + ".html";
await mkdir("reports", { recursive: true });
await writeFile(
  file,
  template.replace(/\/\*DATA\*\/\s*null/, () =>
    JSON.stringify(report).replaceAll("<", "\\u003c"),
  ),
  { flag: "wx" },
);
console.log(events.length + " findings");
console.log(file);
