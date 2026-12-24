export function captions(text, limit) {
  const events = [];
  for (const block of text
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const index = lines.findIndex((line) => line.includes("-->"));
    if (index < 0) continue;
    const times = lines[index].split("-->").map((value) => {
      const match = value
        .trim()
        .match(/^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})(?:\s|$)/);
      if (!match || +match[2] > 59 || +match[3] > 59)
        throw Error("Invalid caption timestamp");
      return (
        Number(match[1] || 0) * 3600 +
        Number(match[2]) * 60 +
        Number(match[3]) +
        Number(match[4]) / 1000
      );
    });
    const [start, end] = times;
    if (times.length !== 2 || end <= start)
      throw Error("Invalid caption duration");
    const cue = lines
      .slice(index + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();
    const length = Array.from(cue).length;
    const rate = length / (end - start);
    if (rate > limit)
      events.push({
        kind: "Fast caption",
        start,
        end,
        detail: rate.toFixed(1) + " characters/s · " + cue,
      });
  }
  if (!text.includes("-->")) throw Error("No timed cues found");
  return events;
}
export function detector(duration) {
  const events = [];
  let black, frozen, silent, time, peak;
  function add(kind, start, end, detail) {
    if (Number.isFinite(start) && end > start)
      events.push({ kind, start, end, detail });
  }
  function line(value) {
    const number = (key) => {
      const match = value.match(new RegExp(key + "[:=] *([0-9.e+-]+)"));
      return match ? Number(match[1]) : undefined;
    };
    if (value.includes("lavfi.black_start="))
      black = number("lavfi.black_start");
    if (value.includes("lavfi.black_end="))
      closeBlack(number("lavfi.black_end"));
    if (value.includes("freeze_start:")) frozen = number("freeze_start");
    if (value.includes("freeze_end:")) {
      add("Freeze", frozen, number("freeze_end"), "Little or no frame change");
      frozen = undefined;
    }
    if (value.startsWith("lavfi.silence_start="))
      silent = number("silence_start");
    if (value.startsWith("lavfi.silence_end=")) {
      add("Silence", silent, number("silence_end"), "Below −50 dB");
      silent = undefined;
    }
    if (value.startsWith("frame:")) time = number("pts_time");
    if (
      value.startsWith("lavfi.astats.Overall.Peak_level=") &&
      Number.isFinite(time) &&
      Number(value.split("=")[1]) >= -0.1
    ) {
      if (peak && time <= peak.end + 0.02)
        peak.end = Math.min(duration, time + 0.1);
      else {
        peak = {
          kind: "Peak",
          start: time,
          end: Math.min(duration, time + 0.1),
          detail: "At or above −0.1 dBFS",
        };
        events.push(peak);
      }
    }
  }
  function closeBlack(end) {
    if (end - black >= 0.08 - 1e-8)
      add("Black frames", black, end, "At least 98% dark pixels");
    black = undefined;
  }
  function finish() {
    closeBlack(duration);
    add("Freeze", frozen, duration, "Static through end of file");
    add("Silence", silent, duration, "Quiet through end of file");
    return events;
  }
  return { line, finish };
}
