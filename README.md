# Framecheck

Review a video export before delivery. Framecheck decodes a local file with FFmpeg and puts potential problems on a timeline. Click a marker to inspect the cut in context.

![A ten-second calibration clip with four findings on the timeline](docs/report.png)

[Download the sample kit](https://github.com/OscarRios-dev/Framecheck/releases/download/v1.1.1/review.zip). Extract it, open review.html and choose **Load video** to select pattern.mp4. The black interval starts two seconds in. The final shot stops moving just before eight seconds.

## Review a cut

1. Choose **Black frames** in the sample list or select its timeline marker. The playhead moves to 0:02.000. You can inspect timestamps before loading the clip.
2. With the original loaded, choose **Loop ±1 s** to replay the finding with one extra second on each side, clipped to the video boundaries. **Stop loop** pauses playback. A full-length resolution warning loops the whole clip.
3. Use **Previous** and **Next** to cycle through the filtered list. Selecting another finding, changing the filter or dragging the report slider ends the loop. Tab to a control and press Space to activate it. The slider also accepts arrow keys.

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
| Freeze       | FFmpeg frame difference noise tolerance of −50 dB for at least one second           |
| Silence      | Audio below −50 dB for at least 750 ms                                              |
| Peak         | Sample peak at or above −0.1 dBFS in 100 ms windows after resampling to 48 kHz      |
| Fast caption | More than 20 characters per second by default. Supply a UTF-8 SRT or WebVTT sidecar |
| Resolution   | Initial encoded dimensions compared with optional --size                            |
| Size change  | A change in decoded frame dimensions. The marker spans 100 ms for visibility        |

A fade, title card or pause may be intentional. A high sample peak alone cannot establish distortion. Listen to the original before adjusting levels.

## Scope

The first video stream excluding cover art and the first audio stream are checked. Missing audio is labeled separately. Use ordinary exports with known durations and aligned tracks. Rotation metadata, discontinuities, stream offsets and format changes can affect timing or reset FFmpeg filters. Browser seeking is approximate. Caption speed counts Unicode code points after removing simple tags and joining lines with spaces.

For a reproducible example run `npm run demo` with libx264 available. This regenerates reports/pattern.mp4 and reports/pattern.srt. Keep personal files outside that directory.

[Development](CONTRIBUTING.md) · [Privacy](SECURITY.md) · [MIT license](LICENSE)
