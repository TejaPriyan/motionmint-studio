# MotionMint Studio

**Live App:** [motionmint-studio-rho.vercel.app](https://motionmint-studio-rho.vercel.app/)

[![CI](https://github.com/TejaPriyan/motionmint-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/TejaPriyan/motionmint-studio/actions/workflows/ci.yml)

A video editor that runs entirely in your browser. Import photos, video and audio, arrange them on a
multi-track timeline, add text, stickers, filters and transitions, start from one of 15 editable
templates, and export a real MP4 (or WebM) file. Nothing is uploaded: there is no backend, no account
and no paid API. Projects and media are stored on your device in IndexedDB.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

| Script              | What it does                                                         |
| ------------------- | -------------------------------------------------------------------- |
| `npm run dev`       | Vite dev server on `localhost:5173`                                  |
| `npm run build`     | Production build into `dist/`                                        |
| `npm run preview`   | Serves the production build on `localhost:4173`                      |
| `npm test`          | Unit tests (Node's built-in runner, TypeScript runs directly)        |
| `npm run typecheck` | `tsc` for the app and for the tests                                  |
| `npm run check`     | Typecheck, tests and build                                           |

Needs Node 22.18 or newer. Use a current Chrome or Edge for the best export. MP4 export needs
WebCodecs, which browsers only offer on `https://` pages or `localhost`, so `npm run dev` and
`npm run preview` work as they are.

## What you can do

**Home screen** — create a project (name and aspect ratio), import media straight into a new project,
reopen recent projects (thumbnail, aspect ratio, last edited), browse and search the 15 templates by
category (Social, Travel, Product, Events, Food, Photo Stories), or start blank. Empty states explain
what to do next.

**Editor**

- Top bar: project name, autosave status, undo, redo, keyboard help, Export.
- Left tools: Media, Templates, Text, Audio, Effects, Stickers, Transitions.
- Centre: preview with play/pause, loop toggle, time and total, volume, aspect ratio. Click and drag on the
  picture to move, scale and rotate the selected clip, with centre snap guides and a live scale/rotation
  readout. Double-click a text layer (or text clip) to edit its words directly. The handles stay within
  reach even when a layer fills or overflows the picture, each drag is one undo step, and `Esc` cancels it.
- Right: an inspector that follows the selection (timing, fit/fill, position, scale, rotation,
  opacity, filters and adjustments with one-click reset, borders and corners, motion, transitions, sound
  up to 200% boost, text styling, and portable project backup).
- Bottom: a multi-track timeline with ruler, playhead, zoom and fit, snapping, one-click close gaps,
  edge auto-scroll while dragging, track labels, hide and mute per track.
- On narrow screens the panels become bottom sheets and the tool rail moves to the bottom edge.

**Timeline** — video, overlay (text and stickers) and audio tracks. Select, move, reorder, duplicate,
delete, trim both ends, split at the playhead. The main video track closes up after itself: trimming,
duplicating, deleting and dragging clips never leave gaps in the middle of your video. Other tracks
keep clips exactly where you put them. Time is in seconds throughout; a clip's place on the timeline
is separate from the point in its source file it starts from, so trimming never moves your media.

**Look** — 5 aspect ratios (9:16, 16:9, 1:1, 4:5, 3:4), resolution up to 4K, 24/25/30/60 fps, fit or
fill, position, scale, rotation, opacity, brightness, contrast, saturation, blur, 10 filter presets,
camera-move presets (zoom, pan), and cut, fade, dissolve, slide, wipe and zoom transitions.

**Text and stickers** — 9 text presets with entrance and exit animations (fade, pop, slide, typewriter
and more), full control of font, size, colour, outline, glow, background box and alignment. Vector
stickers are drawn by the app, so there are no bundled images to license.

**Audio** — import your own MP3, WAV, M4A, AAC, OGG or FLAC. Volume, mute, fade in and out, waveform.
No music is bundled.

**Templates** — 15 real, fully editable templates (not flattened videos): replaceable media slots,
text, stickers, layered clips, transitions and filters. Pick one, drop in many photos at once and they
fill the slots in order, with a preview of which photo lands where. Empty slots show a generated
placeholder. Later you can fill more slots from many photos, or replace a single slot.

**Saving & Backup** — autosave to IndexedDB after every change, with a visible status, a prompt if you try to
leave with unsaved work, and a flush when the tab is hidden. Reopen from the home screen, or download a
portable `.motionmint` project backup (containing the timeline and all media) to archive or move a project
to another browser or computer. If a media file is missing, the project still opens, clips show a striped
placeholder, and you can choose the file again. Undo and redo keep the last 100 steps; a drag or slider
move counts as one step.

**Export** — a real file, checked after it is made, with an inline playback preview right in the export dialog.

- **MP4 (H.264)** through WebCodecs, rendered frame by frame (not real time), with a built-in MP4
  muxer. Audio is AAC when the browser can encode it, otherwise Opus (the dialog tells you).
- **WebM (VP9 + Opus)** through the browser's recorder, in real time, labelled as the fallback.
- Real progress, frames, time left and a Cancel button. A cancelled or failed export offers no file.
- If the browser can do neither, the dialog says so and explains what to use instead.

## Keyboard shortcuts

| Keys                                      | Action                                              |
| ----------------------------------------- | --------------------------------------------------- |
| `Space`                                   | Play / pause                                        |
| `S`                                       | Split the selected clip at the playhead             |
| `Delete` / `Backspace`                    | Delete the selected clip                            |
| `Ctrl/Cmd+Z`                              | Undo                                                |
| `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y`        | Redo                                                |
| `Ctrl/Cmd+D`                              | Duplicate                                           |
| `Ctrl/Cmd+S`                              | Save now                                            |
| `←` / `→`, `Shift+←` / `→`                | Step one frame, one second                          |
| `Alt+←` / `→`                             | Nudge the clip (reorders it on the main track)      |
| `Home` / `End`                            | Jump to start / end                                 |
| `+` / `−`, `0`                            | Zoom the timeline, fit it                           |
| `Esc`, `?`                                | Deselect, show the shortcut list                    |

Hold `Alt` while dragging a clip to turn snapping off. Press `Esc` during a drag to cancel it.

## How it is built

React 19, TypeScript and Vite, with `react-icons` for icons and system fonts only.

```
src/
  core/      pure, DOM-free project model and logic: types, timeline operations (move, trim, split,
             ripple, snap), undo history, templates, presets, stickers, effects. Heavily unit tested.
  engine/    the renderer and playback: one renderFrame() draws the preview, thumbnails and every
             exported frame; Player, audio graph, media resources; export/ holds the MP4 muxer,
             WebCodecs and MediaRecorder pipelines, format detection and the post-export check.
  media/     file validation, probing, waveforms, thumbnails, generated placeholder visuals.
  storage/   IndexedDB persistence (with an in-memory twin for tests).
  state/     editor store, actions, autosave, shortcuts, React hooks.
  editor/    EditorShell, Preview, Transport, ToolRail, TopBar, Timeline (ruler, tracks, clips),
             panels/ (Media, Templates, Text, Audio, Effects, Stickers, Transitions), inspector/,
             ExportDialog.
  home/      HomeScreen, template gallery and setup dialog, recent projects, new project dialog.
  ui/        buttons, sliders, modal stack, tooltips, toasts, confirm dialogs.
  styles/    base.css, home.css, editor.css (design tokens at the top of base.css).
```

Decisions worth knowing:

- **One renderer.** The preview, the thumbnails and the exporter all call the same `renderFrame`, so
  what you see is what you export.
- **Pure timeline logic.** Every edit is a function from a project to a new project. That is what
  makes undo cheap and the logic testable without a browser.
- **Honest media handling.** Object URLs are released when media is removed or a project closes;
  unsupported or oversized files get a plain-language error; nothing leaves the device.

## Tests

`npm test` runs 186 tests across 33 suites: timeline maths (move, reorder, trim, ripple, split, snap,
duplicate, delete, magnetic max duration), undo history, templates (all 15 build, slots fill in order,
text stays above decorations), effects, utilities & color parsing, file validation, MP4 audio-track
probing, the MP4 muxer, the WebM duration fix, portable `.motionmint` backup archives, autosave, the
editor store, keyboard mapping, geometry (including where the preview handles sit), the ruler, and
persistence.

## Limitations

Please read these before relying on the app.

- **Export speed and codecs.** MP4 export is software-encoded unless your browser uses hardware. AAC
  encoding is missing in some Chromium builds; the file then carries Opus audio, which plays in Chrome,
  Edge, Firefox and VLC but may be silent in QuickTime. WebM export runs in real time and the tab must
  stay visible.
- **Safari.** It has no canvas `filter`, so filters, blur and brightness/contrast/saturation are not
  drawn there, in the preview or the export. The app warns you when a project uses them.
- **Touch.** Selecting and trimming by touch works; pinch-to-zoom on the timeline is mouse/trackpad
  Ctrl/Cmd+wheel.
- **Storage & large media.** Projects are stored in this browser's IndexedDB; use **Download project
  backup** (`.motionmint`) to keep an external copy or transfer between devices. Very large videos use
  significant browser memory during decoding and export.
- **Fonts and music.** Text uses system fonts. The "Display" style looks best where Impact is
  installed and falls back to a bold sans-serif elsewhere. No music or stock footage is included.
