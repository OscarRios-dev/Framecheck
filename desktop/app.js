import { captions, detector } from "./analysis.js";
const $ = (id) => document.getElementById(id),
  v = document.querySelector("video"),
  api = window.__TAURI__,
  jobs = [],
  pending = [],
  colors = {
    "Black frames": "#7ae4cb",
    Freeze: "#bea4ff",
    "Fast caption": "#ff93b5",
    Silence: "#85caff",
    Peak: "#ff8681",
    Resolution: "#d3e98e",
    "Missing audio": "#f4cb84",
    "Size change": "#92aaff",
  };
const cache = new WeakMap();
function keyOrNull(e) {
  return e ? key(e) : null;
}
function key(e) {
  return JSON.stringify([e.kind, e.start, e.end, e.detail]);
}
let data,
  active,
  visible = [],
  loop = false,
  point = 0,
  busy = false,
  profile = JSON.parse(
    localStorage.profile ||
      '{"name":"General","size":"","cps":20,"audio":false}',
  ),
  records = JSON.parse(localStorage.records || "[]");
const stamp = (t) => {
  const ms = Math.round(t * 1000);
  return (
    Math.floor(ms / 60000) +
    ":" +
    String(Math.floor(ms / 1000) % 60).padStart(2, "0") +
    "." +
    String(ms % 1000).padStart(3, "0")
  );
};
function node(parent, tag, text) {
  let el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}
function analyze(raw, subs, rules) {
  const { lines, ...d } = raw,
    scan = detector(d.duration),
    events = [],
    peaks = [];
  for (const l of lines) {
    scan.line(l);
    if (l.startsWith("size ")) {
      const [, t, a, b] = l.split(" ");
      events.push({
        kind: "Size change",
        start: +t,
        end: +t + 0.1,
        detail: a + " → " + b,
      });
    }
    if (l.startsWith("lavfi.astats.Overall.Peak_level="))
      peaks.push(Math.pow(10, +l.split("=")[1] / 20));
  }
  events.push(...scan.finish());
  const result = {
    ...d,
    peaks,
    id: crypto.randomUUID(),
    date: new Date().toLocaleString(),
  };
  cache.set(result, { base: events, subs, states: new Map() });
  evaluateRules(result, rules);
  return result;
}
function evaluateRules(d, rules) {
  const { base, subs, states } = cache.get(d);
  for (const e of d.events || []) states.set(key(e), e.state);
  const events = base.slice();
  if (subs) events.push(...captions(subs, rules.cps));
  if (rules.size && d.size !== rules.size)
    events.push({
      kind: "Resolution",
      start: 0,
      end: d.duration,
      detail: d.size + " · expected " + rules.size,
    });
  if (rules.audio && !d.audio)
    events.push({
      kind: "Missing audio",
      start: 0,
      end: d.duration,
      detail: "Audio required by profile",
    });
  for (const e of events) e.state = states.get(key(e));
  d.events = events.sort((a, b) => a.start - b.start);
  d.rules = rules;
}
function report({ path, peaks, ...rest }) {
  return rest;
}
function persist() {
  records = [report(data), ...records.filter((r) => r.id !== data.id)].slice(
    0,
    15,
  );
  try {
    localStorage.records = JSON.stringify(records);
  } catch {
    $("notice").textContent =
      "History full. Export this review before closing.";
  }
}
let stopping = false;
$("stop").onclick = () => {
  stopping = true;
  pending.length = 0;
  api.core.invoke("stop_scan");
};
async function add(files) {
  const stem = (p) => p.replace(/\.[^.]+$/, "").toLowerCase();
  const subs = files.filter((f) => /\.(srt|vtt)$/i.test(f)),
    videos = files.filter((f) => !subs.includes(f));
  if (!videos.length) {
    $("notice").textContent = "Select a video together with optional captions.";
    return;
  }
  for (const path of videos)
    pending.push({
      path,
      sub:
        subs.find((s) => stem(s) === stem(path)) ||
        (videos.length === 1 && subs.length === 1 ? subs[0] : null),
      rules: profile,
    });
  if (busy) return;
  busy = true;
  stopping = false;
  $("stop").hidden = false;
  const errors = [];
  while (pending.length) {
    const { path, sub, rules } = pending.shift();
    $("notice").textContent = "Scanning…";
    try {
      const cue = sub ? await api.core.invoke("scan", { path: sub }) : null;
      if (stopping) break;
      const result = analyze(
        await api.core.invoke("scan", { path }),
        cue,
        rules,
      );
      result.path = path;
      jobs.push(result);
      $("queue").add(
        new Option(
          result.name + " · " + result.events.length + " findings",
          jobs.length - 1,
        ),
      );
      if (!data) show(0);
      const old = data;
      data = jobs.at(-1);
      persist();
      data = old;
    } catch (e) {
      errors.push(path.split(/[\\/]/).pop() + " · " + String(e));
    }
  }
  busy = false;
  $("stop").hidden = true;
  $("notice").textContent =
    errors.join(" / ") || jobs.length + " scanned · Local only";
}
function show(i) {
  loop = false;
  v.pause();
  data = jobs[i];
  $("start").hidden = true;
  $("desk").hidden = false;
  $("queue").value = i;
  refreshRules();
  $("fallback").hidden = true;
  v.src = data.url || api.core.convertFileSrc(data.path);
  draw(data);
  render();
}
function refreshRules() {
  $("live").value = data.rules.name;
  $("live").title = describe(data.rules);
  const filter = $("filter").value;
  $("info").textContent = [
    data.size,
    data.audio ? "Audio checked" : "No audio",
    data.rules.size ? "Target " + data.rules.size : "Any size",
  ].join("  /  ");
  $("end").textContent = stamp(data.duration);
  $("seek").max = data.duration;
  $("filter").replaceChildren(
    new Option("All checks", ""),
    new Option("Unreviewed", "pending"),
    ...[...new Set(data.events.map((e) => e.kind))].map(
      (k) => new Option(k, k),
    ),
  );
  return filter;
}
function draw(d) {
  const wave = $("wave"),
    ctx = wave.getContext("2d");
  wave.hidden = !d.peaks.length;
  ctx.clearRect(0, 0, 1440, 60);
  ctx.fillStyle = "#73bfc6";
  d.peaks.forEach((p, i) => {
    let h = Math.min(30, 30 * p);
    ctx.fillRect(
      (i * 1440) / d.peaks.length,
      30 - h,
      Math.ceil(1440 / d.peaks.length),
      2 * h,
    );
  });
  const strip = $("strip"),
    c = strip.getContext("2d");
  c.clearRect(0, 0, 1440, 84);
  const preview = document.createElement("video");
  preview.muted = true;
  preview.src = v.src;
  let n = 0;
  preview.onloadedmetadata = () => (preview.currentTime = d.duration / 20);
  preview.onseeked = () => {
    if (data !== d) return;
    c.drawImage(preview, 144 * n, 0, 144, 84);
    if (++n < 10) preview.currentTime = (d.duration * (n + 0.5)) / 10;
    else preview.removeAttribute("src");
  };
}
function render(prefer, keepTime = false) {
  const f = $("filter").value;
  visible = data.events.filter(
    (e) => !f || (f === "pending" ? !e.state : e.kind === f),
  );
  $("items").replaceChildren();
  $("lanes").replaceChildren();
  const lanes = new Map();
  for (const e of visible) {
    if (!lanes.has(e.kind)) {
      let lane = node($("lanes"), "div", "");
      lane.style.setProperty("--color", colors[e.kind] || "#b7d8ff");
      lanes.set(e.kind, lane);
    }
    const lane = lanes.get(e.kind),
      bar = node(lane, "button", ""),
      b = node($("items"), "button", "");
    bar.tabIndex = -1;
    bar.title = e.kind + " " + stamp(e.start);
    bar.style.left =
      "min(calc(100% - 3px), " + (100 * e.start) / data.duration + "%)";
    bar.style.width =
      (100 * Math.max(0, Math.min(data.duration, e.end) - e.start)) /
        data.duration +
      "%";
    b.style.setProperty("--color", lane.style.getPropertyValue("--color"));
    node(b, "time", stamp(e.start));
    b.append(e.kind);
    node(b, "small", (e.state ? e.state + " · " : "") + e.detail);
    bar.onclick = b.onclick = () => choose(e);
  }
  $("count").textContent = visible.length + " findings";
  $("prev").disabled = $("next").disabled = visible.length < 2;
  $("summary").textContent =
    data.events.filter((e) => e.state).length +
    " of " +
    data.events.length +
    " reviewed";
  choose(visible.includes(prefer) ? prefer : visible[0], keepTime);
}
function update(t) {
  point = Math.max(0, Math.min(data.duration, t));
  $("seek").value = point;
  $("time").textContent = stamp(point);
  $("cursor").style.left = (100 * point) / data.duration + "%";
}
function seek(t) {
  loop = false;
  $("loop").setAttribute("aria-pressed", "false");
  v.pause();
  update(t);
  if (v.readyState) v.currentTime = point;
}
function choose(e, keepTime = false) {
  if (keepTime) {
    if (loop && keyOrNull(active) !== keyOrNull(e)) {
      loop = false;
      $("loop").setAttribute("aria-pressed", "false");
    }
    if (v.readyState) update(v.currentTime);
  } else seek(e?.start || 0);
  active = e;
  $("review").disabled = $("ignore").disabled = !e;
  $("loop").disabled = !e || !v.readyState;
  $("index").textContent = e
    ? visible.indexOf(e) + 1 + " / " + visible.length
    : "";
  $("detail").textContent = e
    ? stamp(e.start) + " – " + stamp(e.end) + "   " + e.kind + " · " + e.detail
    : "No findings for this view.";
  for (const [i, b] of [...$("items").children].entries()) {
    b.classList.toggle("active", visible[i] === e);
    b.setAttribute("aria-current", visible[i] === e);
    if (visible[i] === e) b.scrollIntoView({ block: "nearest" });
  }
}
function move(n) {
  choose(
    visible[(visible.indexOf(active) + n + visible.length) % visible.length],
  );
}
$("prev").onclick = () => move(-1);
$("next").onclick = () => move(1);
for (const id of ["review", "ignore"])
  $(id).onclick = () => {
    const s = $(id).innerText;
    active.state = active.state === s ? undefined : s;
    persist();
    render(active);
  };
$("seek").oninput = (e) => seek(+e.target.value);
$("timeline").onclick = (e) => {
  if (e.target.closest("button")) return;
  const r = $("timeline").getBoundingClientRect();
  seek((data.duration * (e.clientX - r.left)) / r.width);
};
v.onloadedmetadata = () => {
  v.currentTime = point;
  $("loop").disabled = !active;
};
v.onerror = () => {
  $("fallback").hidden = false;
  $("loop").disabled = true;
};
v.onplay = () => {
  $("play").textContent = "Pause";
  tick();
};
v.onpause = () => {
  $("play").textContent = "Play";
};
function tick() {
  if (v.paused) return;
  if (loop && v.currentTime >= active.end + 1)
    v.currentTime = Math.max(0, active.start - 1);
  update(v.currentTime);
  requestAnimationFrame(tick);
}
v.onended = () => {
  if (loop) {
    v.currentTime = Math.max(0, active.start - 1);
    v.play();
  }
};
$("loop").onclick = () => {
  if (loop) return seek(point);
  loop = true;
  $("loop").setAttribute("aria-pressed", "true");
  v.currentTime = Math.max(0, active.start - 1);
  v.play();
};
$("play").onclick = () => (v.paused ? v.play() : v.pause());
function step(n) {
  const [a, b] = data.frameRate.split("/").map(Number);
  seek(point + n * (a > 0 ? b / a : 1 / 30));
}
$("back").onclick = () => step(-1);
$("forward").onclick = () => step(1);
document.onkeydown = (e) => {
  if (
    !data ||
    document.querySelector("dialog[open]") ||
    e.target.matches("select,video")
  )
    return;
  if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
    e.preventDefault();
    step(e.key === "ArrowLeft" ? -1 : 1);
  }
};
$("filter").onchange = () => render(active);
$("queue").onchange = (e) => show(+e.target.value);
$("export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(report(data), null, 2)], {
      type: "application/json",
    }),
  );
  a.download = data.name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$("history").onclick = () => {
  $("records").replaceChildren();
  $("diff").textContent = records.length ? "" : "No saved reviews.";
  for (const r of records) {
    let b = node(
      $("records"),
      "button",
      r.name + " · " + r.date + " · " + r.events.length + " findings",
    );
    b.onclick = () => {
      let remaining = [...r.events],
        added = 0;
      for (const e of data?.events || []) {
        let i = remaining.findIndex(
          (o) => o.kind === e.kind && Math.abs(o.start - e.start) < 0.1,
        );
        if (i < 0) added++;
        else remaining.splice(i, 1);
      }
      $("diff").textContent =
        (data
          ? added +
            " new · " +
            remaining.length +
            " absent by type and start (±0.1s). "
          : "") +
        r.events.map((e) => stamp(e.start) + " " + e.kind).join(" / ");
    };
  }
  $("panel").showModal();
};
$("clear").onclick = () => {
  records = [];
  localStorage.removeItem("records");
  $("records").replaceChildren();
  $("diff").textContent = "History cleared.";
};
let custom = JSON.parse(localStorage.presets || "[]");
const builtin = Array.from($("preset").options, (o) => o.value);
function populate() {
  $("preset").replaceChildren(
    ...builtin.map((n) => new Option(n, n)),
    ...custom.map((r) => new Option(r.name, r.name)),
  );
  $("live").replaceChildren(
    ...Array.from($("preset").options, (o) => o.cloneNode(true)),
  );
  $("live").value = profile.name;
  $("live").title = describe(profile);
}
populate();
function fill(r) {
  $("custom").value = builtin.includes(r.name) ? "" : r.name;
  $("feedback").textContent = "";
  $("preset").value = r.name;
  $("size").value = r.size;
  $("require").checked = r.audio;
  $("cps").value = r.cps;
}
$("profiles").onclick = () => {
  fill(data?.rules || profile);
  $("settings").showModal();
};
function describe(r) {
  return [
    r.size || "Any size",
    r.cps + " chars/s",
    r.audio ? "Audio required" : "Audio optional",
  ].join(" · ");
}
const overrides = JSON.parse(localStorage.overrides || "{}");
function preset(select) {
  const n = select.selectedIndex;
  return n >= builtin.length
    ? custom[n - builtin.length]
    : overrides[select.value] || {
        name: select.value,
        size: ["", "1920x1080", "1080x1920", "", "1920x1080"][n],
        audio: n > 0,
        cps: n === 2 ? 17 : 20,
      };
}
function apply(r) {
  profile = r;
  localStorage.profile = JSON.stringify(r);
  $("live").value = r.name;
  $("live").title = describe(r);
  if (data) {
    const prev = keyOrNull(active);
    evaluateRules(data, r);
    const filter = refreshRules();
    if ([...$("filter").options].some((o) => o.value === filter))
      $("filter").value = filter;
    $("queue").selectedOptions[0].textContent =
      data.name + " · " + data.events.length + " findings";
    render(
      data.events.find((e) => key(e) === prev),
      true,
    );
    persist();
  }
  $("notice").textContent = data
    ? "Updated · " + data.events.length + " findings"
    : "Ready · " + r.name;
}
$("live").onchange = (e) => apply(preset(e.target));
$("preset").onchange = (e) => fill(preset(e.target));
$("cancel").onclick = () => $("settings").close();
$("rules").onsubmit = (e) => {
  e.preventDefault();
  const name = $("custom").value.trim() || $("preset").value;
  profile = {
    name,
    size: $("size").value,
    audio: $("require").checked,
    cps: +$("cps").value,
  };
  if (!builtin.includes(name)) {
    custom = [profile, ...custom.filter((r) => r.name !== name)];
    localStorage.presets = JSON.stringify(custom);
    populate();
  } else {
    overrides[name] = profile;
    localStorage.overrides = JSON.stringify(overrides);
  }
  apply(profile);
  $("settings").close();
};
$("open").onclick = $("browse").onclick = async () => {
  if (!api) {
    $("notice").textContent = "Open Framecheck Desktop to scan local files.";
    return;
  }
  const files = await api.core.invoke("pick");
  if (files.length) await add(files);
};
$("share").onclick = () => {
  if (!$("rules").reportValidity()) return;
  const r = {
    name: $("custom").value.trim() || $("preset").value,
    size: $("size").value,
    audio: $("require").checked,
    cps: +$("cps").value,
  };
  const a = document.createElement("a");
  a.download = "framecheck-profile.json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(r)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$("import").onclick = () => $("json").click();
$("json").onchange = async (e) => {
  try {
    const file = e.target.files[0];
    if (!file || file.size > 4096) throw Error();
    const r = JSON.parse(await file.text());
    if (
      typeof r.name !== "string" ||
      !r.name.trim() ||
      r.name.length > 32 ||
      typeof r.audio !== "boolean" ||
      !Number.isInteger(r.cps) ||
      r.cps < 1 ||
      r.cps > 200 ||
      typeof r.size !== "string" ||
      (r.size && !/^[1-9][0-9]*x[1-9][0-9]*$/.test(r.size))
    )
      throw Error();
    fill(r);
    if ($("preset").selectedIndex < 0) $("preset").selectedIndex = 0;
    $("feedback").textContent = "Check settings and save to apply.";
  } catch {
    $("feedback").textContent = "Choose a valid Framecheck profile JSON file.";
  }
  e.target.value = "";
};
if (api) {
  api.core
    .invoke("startup")
    .then((files) => {
      if (files.length) add(files);
    })
    .catch((err) => ($("notice").textContent = String(err)));
  api.event.listen("files", (e) => add(e.payload));
  api.event.listen(
    "progress",
    (e) =>
      ($("notice").textContent =
        "Scanning " + e.payload + "% · " + pending.length + " queued"),
  );
}
