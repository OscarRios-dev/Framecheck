# Framecheck

Review a video export before delivery. Framecheck decodes a local file with FFmpeg and puts potential problems on a timeline. Click a marker to inspect the cut in context.

## Windows desktop beta

![Desktop review with caption text, timeline and thumbnail strip](docs/desktop.png)

[Download Framecheck 2.0.0 Beta 2 for Windows x64 (70 MiB)](https://github.com/OscarRios-dev/Framecheck/releases/download/v2.0.0-beta.2/Framecheck_2.0.0-beta.2_x64-setup.exe) · [Release notes and checksums](https://github.com/OscarRios-dev/Framecheck/releases/tag/v2.0.0-beta.2)

The installer is unsigned. Windows may display a warning. FFmpeg and FFprobe are included. See [build instructions](CONTRIBUTING.md) to compile from source. The 1.1.1 download below is the earlier browser demo.

1. Start Framecheck from the Start menu. Drop one or more exports or use **Choose videos**. For caption checks include the matching SRT or WebVTT files in the same selection.
2. Use the file menu above the player to switch between completed scans. **Stop queue** cancels the current scan and clears pending files.
3. Select a row, loop the cut, or step with the left and right arrows. Steps use average frame rate. Playback and seeking depend on WebView2 codecs. When preview is unavailable, review the timestamps in your editor.
4. Mark a finding **Reviewed** or **Intentional**. Press the same button again to undo. Filter by **Unreviewed** to finish the pass. Export JSON includes all findings and their states.
5. Open **History** to compare the current export against a previous report. Matching uses the same check and a start time within 100 ms. Changes in duration or detail alone do not register as new.
6. Switch profiles in the top bar to update the current video instantly. Playback stays in place and matching review decisions are kept. The selected profile also applies to future scans. Other queued videos retain their own rules. Use **Edit profile** to set dimensions, caption speed and required audio. Presets are examples. Give custom settings a name to save them locally or exchange JSON with another editor.

Analysis stays on your machine. History retains up to 15 reports including filenames and flagged caption text. Clear it from History. No account or telemetry. Review [privacy and limitations](SECURITY.md) before sharing.

[Changes](CHANGELOG.md) ? [Roadmap](docs/ROADMAP.md)

## Standalone HTML demo

![A ten-second calibration clip with four findings on the timeline](docs/report.png)

[Download the sample kit](https://github.com/OscarRios-dev/Framecheck/releases/download/v1.1.1/review.zip). Extract it, open review.html and choose **Load video** to select pattern.mp4. The black interval starts two seconds in. The final shot stops moving just before eight seconds.

## Review a cut

1. Choose **Black frames** in the sample list or select its timeline marker. The playhead moves to 0:02.000. You can inspect timestamps before loading the clip.
2. With the original loaded, choose **Loop Â±1 s** to replay the finding with one extra second on each side, clipped to the video boundaries. **Stop loop** pauses playback. A full-length resolution warning loops the whole clip.
3. Use **Previous** and **Next** to cycle through the filtered list. Selecting another finding, changing the filter or dragging the report slider ends the loop. Tab to a control and press Space to activate it. In newly generated CLI reports the slider steps by average frame duration with arrow keys, or one second with Shift. Choose **Load original** to attach the scanned video.

## Scan an export

Install Node.js 24 and a recent FFmpeg build with ffprobe on your PATH. The scanner uses Node built-ins. Run these commands from the repository root:

```sh
npm run scan -- "final cut.mp4"
npm run scan -- "final cut.mp4" --size 1920x1080 --subs captions.srt --cps 18
```

Open the printed file under reports/. The HTML contains timings and file metadata. To preview, select the same file by name and byte size. If your browser cannot decode the format, use the timestamps in your editor. Export JSON saves the entire review, including items hidden by the filter.

## Reading the timeline

| Check        | Rule                                                                                |
| ------------ | ----------------------------------------------------------------------------------- |
| Black frames | At least 98% of pixels below the 10% luma threshold for 80 ms or longer             |
| Freeze       | FFmpeg frame difference noise tolerance of âˆ’50 dB for at least one second         |
| Silence      | Audio below âˆ’50 dB for at least 750 ms                                            |
| Peak         | Sample peak at or above âˆ’0.1 dBFS in 100 ms windows after resampling to 48 kHz    |
| Fast caption | More than 20 characters per second by default. Supply a UTF-8 SRT or WebVTT sidecar |
| Resolution   | Initial encoded dimensions compared with optional --size                            |
| Size change  | A change in decoded frame dimensions. The marker spans 100 ms for visibility        |

A fade, title card or pause may be intentional. A high sample peak alone cannot establish distortion. Listen to the original before adjusting levels.

## Scope

The first video stream excluding cover art and the first audio stream are checked. Missing audio is labeled separately. Use ordinary exports with known durations and aligned tracks. Rotation metadata, discontinuities, stream offsets and format changes can affect timing or reset FFmpeg filters. Browser seeking is approximate. Caption speed counts Unicode code points after removing simple tags and joining lines with spaces.

For a reproducible example run `npm run demo` with libx264 available. This regenerates reports/pattern.mp4 and reports/pattern.srt. Keep personal files outside that directory.

[Development](CONTRIBUTING.md) Â· [Privacy](SECURITY.md) Â· [MIT license](LICENSE)
