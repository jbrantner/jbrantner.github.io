# 🎞 Reel

A very simple clip maker on H3 Deck's engine (Jordan 2026-11-20: "an app that uses the same engine as Render Deck but is extremely
simplified … without ruining the current Render Deck").
App: https://jbrantner.github.io/reel-5b1e7c94d2a0/ (add it to the home screen). The whole app is `index.html`; no build step.

## Screen (from Jordan's sketch)
- **Viewport**: the current clip's picked option, looping between its start and end. ▶ Play all plays from this clip to the end
  with two players, so there's no gap between clips. 🔇/🔊 sound.
- **Wheel**: the current clip big in the middle, the clips before and after small at the sides, turned like a wheel. Drag it and it
  snaps the nearest clip into the middle (a flick moves one clip); tap a side clip to go to it.
- **Options**: every option (take) of the current clip. Tap one to use it. ✕ twice removes one (or stops it while rendering).
  Rendering ones show % and time left. A ⚠ line shows when the picked option was made for another option of the clip before or after.
- **↻ Redo**: more options that line up with the clips around it: between two clips it's a ⇿ fill (end of the clip before pinned at
  the start, start of the clip after pinned at the end); with only a clip before it carries on from it; with only a clip after it
  leads into it (⏪); on its own it's the same settings again.
- **✂ Edit**: ✂ Length (drag the two handles). Trimming the end of a clip that has a clip after it can 🪄 blend the end into the next
  clip: the last 0.5–2 s are made again (H3 Deck's ⇿ fill from the new end to the next clip's first frame), which shows up as a small
  🪄 clip between them with its own options. 🎨 Change it = H3 Deck's ↻ redo of a stretch with new words and "How much it changes"
  (denoise); the frames just outside the stretch are pinned (the last half second too when there's a clip after it), so it still lines up.
  🗑 Remove this clip.
- **➕ Next / ⇿ Insert**: Next carries on from the end of the clip (H3 Motion Context, the `[0s-1s]` anchor line, only the new part
  is made). When there's already a clip after it, the button is ⇿ Insert: new seconds between the two.
- ✍ New clip / 📤 Upload a clip start an empty reel. 🎞 the reel name opens the reels list (＋ New reel, rename, delete).
  ⚙ model and shape for new clips, PCs.
- 👥 Who's in it: H3 Deck's 📚 Library characters. Tapping one puts the name in the words; any Library character named in the words
  is sent as `<Subject n>` with her pictures.

- **🎨 Match colours** (Jordan 2026-11-29: "a color match for selected clips … based on one of the clips and have the rest mimic it"): the 🎨 chip on the viewport. Tap clips in or out, ★ the reference (the clip on screen to start). Each picked clip's picked option is graded on a PC toward the ★ clip's look (no model, nothing redrawn, same length/sound) and comes back as a new picked option with the same trim (meta.grade, same = source). How much: Light 0.5 / Medium 0.75 / Full 1; "Match the brightness too" off = colour only. Engine `H3Engine.grade` → `H3Combine` with `grade` (one part) → `gradeGraph`: the helper's `RenderDeckClipColorMatch` (one Lab mean+covariance MKL grade for the whole clip, read from the stretch on screen and the reference's middle ≤4 s, so no flicker), else KJNodes ColorMatch mkl frame by frame toward the reference's middle frame (the sheet warns). Queued like other jobs, moves to a free PC, 🌙 worker follows it. Test: tests/t_grade.js (CLIP).
- **🎨 Hold the look on ➕ Next** (Jordan 2026-12-06: "with tri it almost bakes its look the longer you continue on a clip"): every carry-on starts from the clip before's last frames, so any colour/contrast/saturation push the model adds (TriPRISM most) piled up clip after clip. Now each ➕ carry-on (➕ Next, ↻ Redo carrying on, 🔗 Then keep going) gets one steady `RenderDeckClipColorMatch` grade (whole new clip, same on every frame) part of the way toward the first clip of its linked run (its middle 1.5 s); the 1.5 s seam ramp to the clip before's last frame still runs after it. ⚙ Off / Light 0.4 / Medium 0.6 / Strong 0.85 (default since the 2026-12-06 Render test, `S.hold`). Engine: `carry({hold:{take,a,b,str}})` → `t.hold`, skipped on a PC without the helper node. Test: tests/t_hold.js.
- **🧭 Steady carry-ons on TriPRISM** (⚙, on by default, `S.steady`; 2026-12-06 Render test of 5 chained carry-ons at Jordan's settings): TriPRISM ➕ carry-ons sample res_multistep / simple (same 6 steps) instead of the creator's lcm / beta57, which turned the kitchen into another room by the 3rd clip and aged her face. Same render time. First clips unchanged. Engine `carry({steady})` → `t.triRm` → `triSteady(t)` in pieceGraph. Test in tests/t_hold.js.
- **➕ How carry-ons start** (⚙, `S.carryCtx`; Jordan 2026-12-06: still overbaked when continuing, "maybe the seam isn't perfect … I always run the seam smoother"): Render test of 5 carry-ons in a row showed the bake came from the 22 pinned Motion Context frames (texture fell to under half a first clip's by clip 3-5), not the first frame. **Light** (default): context 5 frames (the node offers 5/22/39/56), first-clip texture, near-smooth seams, ~8% faster. **Full**: 22, the old way. **Fresh**: no context, the clip before's last frame as `<Ref Image 1>` via `E.make({refs, hold})` (looks like a first clip, small jump at each join; 🧵 after). All go through Reel's `carryX`. Engine: `carry({ctx})` → `S.f.ctxN` → `plan(…, cont=ctx)` / `context_length`; `make({hold})` → `t.holdFresh`. Test in tests/t_hold.js.
- **📺 Finish it** (Jordan 2026-11-29, Pilgrim: "bring back RIFE and ESRGAN"): under 🎬 Final pass › ⬇ Export, once the export is done. Sends the exported mp4 to the helper's `/renderdeck/h3finish` (the same 📺 4K 60 finish H3 Deck uses; no helper update): RIFE in-betweens (never across a cut), then Real-ESRGAN (🎨 animevideov3 or 📷 general-x4v3), HEVC, sound copied, saved as `<export>_4K.mp4` next to it. Frame rate 48 (2×, default) / 60 / Keep 24 (no RIFE); size 2× the export's long side (default) or 4K (3840). `R().k4` tracks it; a new export drops it. Smooth stuttery clips first (RIFE copies a stutter). Test in tests/t_reel.js.

## 📚 Library tab (Jordan 2026-11-20: "a library tab like Render Deck does")
- 🎞 Reel / 📚 Library tabs under the header. The Library lists H3 Deck's 📚 Library characters plus ones made here (＋ New: name,
  what she looks like, 1–4 pictures). Tap one to put her in this reel (`reel.cast`); the reel's characters are picked in 👥 Who's in it
  for every new clip. 👥 In this reel shows them under the options (＋ opens the Library).
- Characters made in Reel live in the engine's own save (`L.reel`), kept next to H3 Deck's Library on every start; H3 Deck's save is
  never written. H3 Deck's own characters are changed in H3 Deck.

## Engine
The page loads `../h3-a875336252cb/?engine=1` in a hidden frame (same site, so same storage). In engine mode H3 Deck:
- keeps its own save under `h3reel_engine` (its own takes and form), and on every start reads H3 Deck's `h3deck` save for the 📚 Library
  (plus those pictures' media entries), the PCs and the look (model, size, quality). Pictures are in the shared IndexedDB; the engine
  never deletes any.
- never writes H3 Deck's copies on the PCs (`h3deck_takes.json`, `h3deck_films.json`, `h3deck_run.json`), never wakes or adopts the
  🌙 hidden copy, doesn't open Films, and follows its takes under its own tab lock (`h3reel_lead`) and client id (`h3reelcid`).
- exposes `window.H3Engine` (make, again, carry, fill, lead, redo, upload, info, lib, pcs, models, setLook, forget, stop, retry); its
  messages show as Reel toasts.
Reel's own save is `h3reel` (reels → clips → takes, picks, in/out) and `h3reel_th` (small frame pictures of the options).

Test: `CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_reel.js` (from the repo root).

## 📁 Folders: one cast for a reel's parts (Jordan 2026-11-30)
"i duplicate something for a part 2 or 3 so the characters stay in the scene. maybe a folder is a good way to go."
- `S.folders = [{id, name, cast, mt}]`; a reel in one has `r.folder`. Who's in a reel (`castOf()`) = the folder's cast + the reel's own `r.cast`. Reels in no folder work as before.
- 🎞 Reels sheet: folders first (fold open, 👥 shared cast, ＋ New reel here, ✏ Rename, Remove folder keeps its reels with the whole cast, ↩ Undo), then loose reels. The reel name opens it; ✏ ⧉ 📁 🗑 beside it.
- 📁 on a reel: Move here (its own list drops who the folder has), Take it out (keeps everyone as its own), ＋ New folder with this reel (its cast becomes the folder's).
- A character card in a folder reel: Not in it / This reel only / 📁 Whole folder. ＋ New character there goes in the folder.
- ＋ New reel here copies the folder's newest reel's looks (attrs, fit, art, doff, scene, lfirst, ltime), Jordan's pick on the card. ⧉ copies stay in the folder.
- Folders are in the PC copy (h3reel_reels.json `folders`, `goneF`), newer `mt` wins. Test `tests/t_folders.js`.

## 🔗 Link / ⛓️‍💥 unlink a clip (Jordan 2026-11-29)
Under the wheel, clip 2 onwards shows **🔗 Linked to clip N** or **⛓️‍💥 Not linked to clip N**; tap to switch (also in ↻ Redo's sheet).
`c.link` true/false overrides the clip's kind (✍ new shot, 📤 upload, 🎬 angle start unlinked; ➕ Next / ⇿ / 🪄 start linked) via `isCut`.
Linked: ↻ Redo carries on from the clip before (motion context, first frame, last frame as a picture). Unlinked: ↻ Redo is free (a clip
first made as a carry-on is made fresh from its words, people and look), and ⬆ / 🎬 Final pass / 🧵 seams / ⚠ treat the join as a cut.
Test: `tests/t_link.js`.

🧵 seam fixes (2026-11-29, Pilgrim part 1): each seam's words are now only the two clips around it, retimed into the joined video (engine
`seamWords`; before, every clip's words ran together with their own [0s-…] times, so a join picked up another clip's scene). Blended clips
point at each other (no false ⚠). 🔑 Keep every 4th frame (default on, `S.seamKeys`, engine `seam.keys`) pins every 4th frame of the repainted
stretch except the ones closer than 4 frames to the join.
🔑 Both clips from keyframes (2026-11-29, Jordan): 🧵 Blend into clip N › 🔑 joins the two clips and redoes them all the way through
(engine `seam.whole`, seamGraph windows of WHOLE_NEW=72 new frames + 24 context), every 4th frame kept except within `half` of the join,
words = both clips' own retimed (`seamWords(parts, -1)`), first clip's pictures, at the picked options' size; 1-4 versions (each a job),
all come back as options of both clips (`seamPlace(..., any)`), the first is picked.

## 🔗 Re-link (Jordan 2026-11-25, her drawings)
After re-rolling a middle clip and picking an option, **🔗 Re-link to the clips around it** (under the options, or the link in a "may jump"
warning) makes that option again at a strength (Light 0.35 / Medium 0.5 / Strong 0.65): one window = the clip before's last 22 frames
(guide clip at frame 0) + this clip's own frames (VAE-encoded start, spread over a length rounded to MiniMax's 17-frame blocks, within ⅓ s)
+ the clip after's first 22 frames (guide clip on a block). Only this clip's frames are kept; its own sound is pinned; its first and last
1.5 s are colour-matched (mkl ramp) to the frame it meets on each side. Same words and settings as the clip; it comes back as a new option of
the same clip and is picked (meta.relink = the option it came from), so the reel keeps the same number of clips. New-shot cuts and
unfinished neighbours are left out. Engine `relink` → H3 Deck's `H3Relink` (lead take with `lead.base`).

Keep-things-the-same line: clips made to line up (➕ Next, ⇿ Insert / ↻ Redo between clips, ⏪ lead-in, 🔗 Re-link) get a sentence saying
the same people, clothes, objects and props stay in place and nothing appears or disappears unless said (➕ Next: after the [0s-1s] anchor,
never in it). `keep:false` on the engine call leaves it out. Test: `tests/t_relink.js`.

## 🔑 Phase 2: keyframes (Jordan 2026-11-24, `keys/`)
**HIDDEN since 2026-11-25** (Jordan: confusing, gets in the way of the workflow, may rethink later). Code and page kept; open Reel with `?p2=1` to show the buttons.
🔑 Phase 2 on the viewport (or 🎬 › Move on to Phase 2) opens `keys/?reel=<id>`. The reel is joined into one video on a PC (the export
helper) and turned like a wheel under a fixed centre needle (drag + fling, 64 px = 1 s). It starts BLANK the first time (Jordan 2026-11-25); a "· keyframed" reel's Phase 2 opens with the keyframes, redraws and chunks of the Phase 2 it came from (at their shown times): ＋ Keyframe
adds one at the needle, tap a dot to bring it to the needle. Hold a dot ~⅓ s and drag a line: every keyframe the line reaches within 5 s
joins one chunk, the ones inside as breakdowns (press and hold the chunk bar to disconnect it; a tap opens ✂ Disconnect; the keyframe editor has ✂ Disconnect its chunk). Drag the dot under the needle to retime it: a
breakdown moves between its neighbours (in-betweens faster cyan / slower orange, ¼–4×), a chunk's end takes the rest of the reel along;
outside chunks the reel keeps its own pace. Below, the nearest keyframe, the next one
sliding in as you get closer. Each keyframe: 🖌 paint / 🧽 erase a mask, 🎯 Character focus (on by default, BiRefNet cut-out), words,
👤 saved characters under the words (💾 Save as a character = name + Danbooru description, kept on the phone in `illus_chars` for every reel; tap a name to put it in front of the words, again to take it out; ✎ edit/delete), How much changes (0.6), ✨ Redraw = Render Deck's Illustrious recipe (BismuthIlMix_v8, one L, found on any PC + afk_style_condensed_v2 at 1, 28 steps, CFG 5.5,
euler_ancestral normal, finishing pass, Fix faces 0.35/32) on the mask's box zoomed to 1344×768, put back with a soft edge.
🎬 Redo the in-betweens: only the chunks, each from the joined reel retimed to the new timing (strength like
✂ Edit's 🎨 Change), every keyframe in it pinned (engine `keys` → H3 Deck's `H3KeyPass`), the base take = the clip it's mostly in.
The result is a new reel "· keyframed" in Phase 1: the original takes trimmed around each chunk, one clip per chunk. Phase 2's own save is in IndexedDB `reelkeys`/kv/'all' (moved out of localStorage `h3reel_keys` 2026-11-25: the 5 MB localStorage is shared with Render Deck/H3 Deck/Reel and filled up). Hold a dot and drag its line onto the needle = 🎯 move it to the needle's time (a free keyframe gets joined to the one before).
Test: `CLIP=<a ~5 s webm> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_keys.js`.

- 👥 Characters made in Reel are kept on the PCs too (`h3reel_chars.json` in ComfyUI's user files), like H3 Deck's Library: a character missing on the phone comes back with her pictures, the newer edit wins, a deleted one stays deleted (2026-11-25, after one vanished). Test: `h3-a875336252cb/tests/t_reel_chars.js`.

## 🗑 Stopped and removed options leave nothing behind (Jordan 2026-11-26)
An option stopped while it renders (✕ twice, or a rendering option of a removed clip or reel, or 🧹 Keep only this) has its own output
folder on its PC deleted: half-made parts and their saved endings (`ctx_*.safetensors`). Engine `stop` marks the take, `forget` queues
its folder (`h3reel_drop` on the phone), and the helper's `POST /renderdeck/h3drop {dirs}` deletes it (only `…/H3Deck/h3_…`, never a ✨
`hqctx_` chain folder). It is tried again 30 s later in case the PC wrote a last file as it stopped; a PC that's off is tried for 7 days.
A folder another option still uses (shared parts, carry-ons) stays. An older helper only gets `/renderdeck/delete` of the videos.
Since later the same day (Jordan: "let's have those delete their files too if they're removed"), finished options you remove go the same
way once their ↩ Undo is gone (✕, 🧹 Keep only this, a removed clip or reel), unless another option carried on from them. Options that
failed on their own keep their files. Test: `tests/t_cancel_drop.js`.

## 🌙 Keeps going with the phone off (Jordan 2026-11-28)
Every 15 s on screen Reel tells Render's helper (`/renderdeck/h3run/beat`) whether anything is still going (engine takes, 🎭 face passes,
🎬 / 🧵 runs). Going into the background with work left, it leaves a copy on Render (`/userdata/h3reel_run.json`: its reels, the engine's
takes, H3 Deck's Library) and holds. After 90 s the helper opens H3 Deck hidden (`?worker=1`); seeing Reel's copy is the newer one, it
goes to `h3-a875336252cb/reelw/`, which loads Reel with this copy and H3 Deck from Render as its engine, and carries on. Back on the phone,
the hidden copy saves and stops, and the phone takes its copy over (one reload, "🌙 Picked up where Render left off"). Test `tests/t_away.js`.

## 🧬 Restyle, keep the acting (2026-11-29, a test)
✂ Edit › 🧬 Restyle: a PC reads the clip's skeleton (DWPose: body, hands, face) and depth (Depth Anything V2 Large) once per clip
(engine `restyle()`, H3 Deck's 🎭 Use as guide), then fresh renders follow them through the MiniMax H3 Fun ControlNet while the new
characters' pictures and the words give the look. Nothing of the old video is pinned or blended in. How closely: Loose 0.35 / Balanced
0.55 / Close 0.75 / Exact 0.9 (H3 Deck's 🎚 Follow); "Follow the depth too" off = skeleton only. Results land as options of the same clip.
↻ the same again on a restyled option keeps the guide; ➕ Next from it doesn't.
Test: `CLIP=<a ~5 s webm> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_restyle.js`.
🦴 Keep the acting (2026-11-29) in ⬆ Upscale / 🎬 Final pass: each clip's own skeleton (+ depth) is read once (engine rsGuide) and steers the
✨ pass through the H3 ControlNet (upGraph `u.act`, same window/padding as the pass), so a Strong pass can restyle while the acting stays.
Uses Restyle's how-closely pick and depth switch (S.rsF, S.rsDepth); S.upAct turns it on.

### Restyle at 0.9 MP fits in 8 GB (2026-12-17)
Jordan 2026-12-11: Render ran out of GPU memory on a 0.9 MP restyle. Any render steered by a 🦴 skeleton/depth guide (🧬 Restyle All new,
🦴 Keep the acting in ↻/🎨) at ≥0.8 MP is now split into ≤2.5 s pieces (`CTL_BIG_PIECE`, engine `ctlCap` in `currentPlan`), joined by
Motion Context like any long clip; standard size keeps 5 s pieces. A piece that still runs out of memory goes again skeleton only (no depth
read, no depth ControlNet). Test in tests/t_restyle.js.

### Restyle carries on, Stronger and All new (2026-11-29)
- 🧬 Restyle › ⛓ Carry on from the clip before (on by default): carries on from the clip before's pick where that clip ends (its last frames pinned, as ➕ Next), rendered from this clip's trim start; the acting guide's first frame is held over the pinned frames so it lines up. First clip / new-shot cut / unlinked = fresh.
- 🧬 Restyle › 📦 Show it the original's set and props (off by default): a middle frame of the clip as a <Ref Image> for the place and props (can pull the old look back in).
- ✨ strengths in 🎬 Final pass and ⬆ Upscale: Light 0.6, Medium 0.75, Strong 0.9, Stronger 0.95, All new 1.0. On H3's shift-12 schedule Strong is 4 of the 8 steps (it skips the layout steps); Stronger is 5; All new is all 8 from pure noise and always follows the acting (🦴 forced on).

### Real clip lengths, no frozen export (2026-11-30)
- An option's length used to come from the frames the engine asked for. A video can come back shorter (Pilgrim part 2: clip oaxe asked for 5.75 s, its file has 104 frames = 4.33 s). Reel's player just moves on when a file ends, but ⬇ Export held the last frame for the missing time, so the export froze for 1.4 s.
- Reel now measures each picked option's video (metadata only, in the background and in the viewport) and keeps it in `S.real[id]` (seconds, whole frames at 24 fps). `info()` never reports an option longer than its file, so trims, the wheel, Play all, ⬇ Export and the seams all use the real length. ⬇ Export measures every clip first.

## ⚙ PCs switched off stay off (Jordan 2026-11-30)
"render keeps turning back on even though i've turned it off… could we have it stay off until I check it back on?" The engine read
H3 Deck's PC list (with H3 Deck's own on/off) on every load, so closing Reel or an update switched Render back on. `engineImport`
now keeps Reel's own on/off per PC URL and takes only the list itself from H3 Deck. A take sent again (↻ or by itself) while its PC
is switched off goes to a PC that's on, from its first part (engine `offMove`; ✨ passes, joins and smooths stay on their PC's files).
Test: `tests/t_pcoff.js`.

## 🏁 Finished renders (Jordan 2026-12-01, build 2026-12-01-14)
"When a final render is finished it stores and saves as a separate combined video so I still don't get all these random video pieces."
A ▶ Run it all that ends with ⬇ Export keeps one video in `R().finals` (newest first): the 📺 finished one if that step ran, otherwise the
export. `runFinal` then deletes the run's in-between pieces (`runTidy(…, false)`), so each clip goes back to the option it had before the run.
The 🏁 Finished renders box under the run bar has ▶ play, 📲 save and ✕ (tap twice; this only takes it off the list, and the mp4 stays in the
PC's output folder). A run without ⬇ Export keeps the old behaviour: finished versions are picked and the rest go to the 🗂 Archive.
Test: `tests/t_runtidy.js`.

## 🤝 Teamwork: both PCs on ▶ Run it all (Jordan 2026-12-01, build 2026-12-01-13)

From her hand-drawn pages ("computer coop upscaling") and the plan agreed in the project chat. The 🛤 lanes below became ⚙ › **🤝 Teamwork**, **on for everyone** (engine `teamInit`, `S.teamV`), plus **🙋 Main helps with final renders** (`S.help`, off by default).
- **Routing** (engine `roleUrl`, `roleSweep`, `rebalance`, `H3Combine`): final steps go to Render (`finUrl`), her shots to Main. With 🙋 on and none of her shots on Main, a final step goes to the less busy PC and ⇄ lets the idle Main take one. A new shot of hers on Main while Main has final work: Main keeps the step it's on, her shot goes next, the waiting final steps go to Render and 🙋 **turns itself off** (`S.helpOffAt`). 🙋 off: Main's waiting final steps go back to Render. Main off: Render keeps final steps ahead of her shots; Render off: Main does her shots first (`roleSweep` (d), generalised). A ✨ chain stays on its PC only while `chainStay` allows it.
- **The run** (`lineTick`, steps `line` / `line+`, now on whenever Teamwork is active): 1 🪄 every clip smoothed at once (`E.smooth({base:true})`: an upscaled pick is smoothed back at its clip's normal size); 2 ✨ clip by clip as one chain from the moment clip 1 is smoothed; 3 🧵 each seam as soon as both its clips are upscaled; 4 ⬇ export; 5 📺 finish on one PC (no split). Settings locked at the start (`P.lock` = `lineLock()`).
- **🔧 Failure steps** (`lineFix`): per piece (`sm:clip`, `up:clip`, `seam:a-b`): again on the same PC → that PC's ComfyUI restarted through the agent (`E.restartPc`, agent v2 `{"clean": false}`, so her other apps stay open) and again there once it answers (`lineHeld`) → the other PC (`E.force`, `FORCE_PC`) → the run pauses with why. A failed ✨ goes again from that clip (`lineRewind`); the chain after it follows. The engine puts every job a restart lost back into that PC's line, oldest first, without using up its tries (`RESTARTS`, `ourRestart`).
- **⏸ Pause** (`pipePause`): ■ Stop and a run that kept failing both pause: unfinished jobs come off the PCs, finished pieces stay hidden, the bar stays frozen with ▶ (`pipeResume`, unfinished pieces go again) and 🗑 (`pipeDelete` = the old `pipeStop`), and shows the pieces' size (`runBytes`, HEAD on each video).
- **🔄 A clip redone mid-run** (`lineRedo`): only its smoothing, its ✨ and the chained ✨ after it, and the seams touching them are made again; a run already past the upscale steps steps back.
- **⏳ One run at a time**: a second ▶ Run it all is `queued` until the running one is done or paused.
- **🔌 A PC gone 4 min**: engine `rescueDown` now also starts its ✨ passes over on the other PC.
- **🧠 Two brains**: the hidden copy on Render beats Main's helper as if it were the phone and leaves Main a copy of everything (`pushRunTo`); if Render goes, Main's helper opens its own hidden copy after 90 s. A hidden copy opening on Render asks Main's to stop and carries on from its copy (`takeBack`). The phone, back, looks at both PCs and takes the newest copy. No helper update needed.
- **🔁 Same setup**: ⚙ lists the nodes / models / LoRAs only one PC has (`E.syncCheck`, the full `/object_info` of each, every 10 min); ▶ Run it all warns when they differ.
- **☕ Awake**: every 4 min during a run each PC's agent gets `POST /agent/awake {"secs": 900}` (agent v2).
Test `tests/t_team.js` (port 8076); `t_lanes`, `t_runtidy` and the ⏸ check in `t_reel` updated.

## 🛤 Run it all on one PC, shots on the other (Jordan 2026-12-01)
"Can we have a toggle where render all goes to render and normal shots go to Main? Then i can turn it off when I want both working on a render all together or if I want Render to help with normal shots."
⚙ › 🛤 switch, **off by default**, and *▶ Run it all goes to* (Render by default, `S.finPc`). Engine `lanesOn()` (two PCs, no 🧪 test or 🎲 Wildcards-only PC) turns on the split's routing (`rolesOn / roleUrl / roleSweep`) even while `ROLES_OFF`, but strictly:
- final passes (🪄 smooth, ✨ / ⬆, 🎭 faces, 🧵 seams, 🎨 grades, ⛓ joins, 🔊) go to the Run it all PC even when it's busy; her shots go to the other one;
- ⇄ `rebalance` only moves a waiting job into its own lane, so an idle PC never takes the other lane's work;
- ⬇ Export and 📺 finish go to the Run it all PC (no split 📺 finish);
- a PC that's off or can't be reached hands its lane to the other one.
API `E.roles().lanes / lanesActive`, `E.setRoles({lanes, fin})`. Test `tests/t_lanes.js` (port 8067). Build 2026-12-01-7.

## 🏭 Split the work (Jordan 2026-11-30, her drawings)
**Switched off 2026-12-01 (build 2026-12-01-6)** at Jordan's ask ("I'm not sure if the split is actually working. Could we roll back part 1 and part 2"): engine `ROLES_OFF` and Reel `LINE_OFF` are on unless localStorage `reel_split` = `'1'` (the tests set it). The ⚙ Split the work switch is hidden; Run it all goes step by step and every job goes to whichever PC is less busy, as before.

"I want to make it so that Render is always working on final render work and Main is always freed up for user inputed renders."
⚙ › 🏭 Split the work (on by default with two PCs) and *Final passes go to* (Render by default). Engine `rolesOn / finUrl / userUrl / finJob / roleUrl / roleSweep`, API `E.roles()`, `E.setRoles({on, fin})`.
- Final-pass work (🪄 smooth, ✨ / ⬆ passes, 🎭 faces, 🧵 seams, ⛓ joins, 🎨 grades, 🔊) is sent to the finishing PC; her renders (✍, ➕, ⇿, ↻…) to the other. A PC that's off or can't run it hands it over. 📺 Finish prefers the finishing PC on a tie.
- `roleSweep` (every ~8 s in the engine's tick, before ⇄ rebalance) only moves work that is waiting, never a running job: (a) the finishing PC has final work → its waiting renders go to the other PC; (b) the other PC has a render of hers → its waiting final steps (and ✨ chain clips lined up behind the one running) go to the finishing PC; (c) the finishing PC has nothing → it takes the other PC's waiting final steps, oldest first, and ✨ chain clips not yet queued; (d) the render PC is off → on the finishing PC her renders go ahead of the waiting final steps (sent again behind them).
- ⇄ rebalance still lets an idle PC take a waiting job (Main helping with finals, Render with renders).
- A ✨ chain can change PC between clips: the next clip loads the clip before's saved ending from the folder of the PC that made it (`chain.from`, shared Dropbox output) and is only queued once that clip's video shows up on its PC (+15 s), up to 20 min.
- Test: `tests/t_roles.js` (fake PCs with real waiting / running lines).

### 🏭 Assembly line (stage 2, 2026-11-30)
▶ Run it all with 🪄 Smooth and ✨ Upscale ticked (no 🎭 face pass) runs them as one step `line` (`line+` when 🧵 seams in 🎯 Graded are ticked too): `lineSteps`, `lineTick`, state in `R().pipe.L`.
- Every clip's smoothing goes out at once (either PC can take them). Clip by clip, in order: once its smoothing is settled (done; or failed for 90 s, since the engine retries), it's picked and its ✨ goes out, carrying on from the clip before's ✨ (`E.final({chain})` returns the chain for the next call). A new-shot cut starts a fresh chain.
- With Split the work on and Main reachable, these ✨ clips go to the front of Render's line (`lineFront`) and each waits until the one before is queued, so the chain stays in order.
- 🧵 Seams go out as soon as both clips of a join are upscaled (round 1: joins 1-2, 3-4…); round 2 (2-3, 4-5…) once the round 1 joins on either side are back. Failures retried once, then skipped.
- ⬇ Export goes to the finishing PC when Split the work is on (build 2026-11-30-13).
- 📺 Finish split at a cut (build 2026-11-30-14, helper `fin_run(a, b, audio)` + `/renderdeck/h3finjoin`): with Split the work on, both PCs on and online and both helpers new enough (`GET /renderdeck/h3finjoin?probe=1`), a film with a cut ≥ 3 s from each end is finished in two stretches split at the cut nearest the middle (⬇ export stores `exp.cuts` / `exp.secs`): the finishing PC does the first (`_4K_p0.mp4`), the other PC the second (`_4K_p1.mp4`), no sound; then the finishing PC joins them (packets end to end when both were encoded alike, else encoded once more) with the film's sound into `_4K.mp4`. A failed half stops the other; ✕ Stop stops both. Otherwise one whole finish as before. Test `tests/t_k4split.js`.
- A run cut short while sending (build 2026-12-01-1; Jordan's Pilgrim part 1 v2 went to the 🌙 worker after 1 of 6 smoothings, so 5 clips were never smoothed and no seams were lined up): `P.L.init` stays false until every smoothing is sent and the seams are lined up, and the next tick sends whatever is missing.
- ■ Stop (Jordan "I hit stop but it keeps restarting"): the ✨ steps already lined up behind the stopped one went out anyway and failed ("no saved latent"). The engine now stops a ✨ whose clip before was stopped or dropped, and doesn't queue one that was cancelled while it was being got ready. Stop also writes Render's 🌙 hand-over copy again (it still said "running").
- 🪄 Smooth / 🔁 loop of a ✨ pick borrowed that take's model, steps and size, and the next Reel render kept them (PIKA only at 8 steps). Engine `lookNow`/`lookBack` puts the look back after the job is sent.
- ✨ Upscale with defaults to MiniMax (vanilla) and is switched to it once for everyone (`S.upHmMx`, build 2026-12-01-2; Jordan: "I will always want Minimax vanilla to be the final upscale model").
- ▶ Run it all uses each clip's picked option as it is, even an upscaled one (build 2026-12-01-4; Jordan: "I need it to use the chosen clip"; build -3 had gone back to the option before its ✨, undone).
- 🪄 Smooth of a finished ✨ option smooths that upscaled video itself at its own size (engine `toSmooth(..., upd)`), not the 640 video it was upscaled from; the smoothed take remembers it (`smOf`), and the ✨ after it keeps that ✨'s look (anime/live upscaler) and boost LoRAs on/off (build 2026-12-01-5; checked on the PCs: clip 1's smoothing had loaded the raw dckf render and its ✨ used the realism recipe).
- Test: the 🏭 and ■ checks in `tests/t_reel.js`.

## 🧹 Bug pass (2026-12-01, build 2026-12-01-8)
Jordan: "an extensive bug fix pass on Reels … a code cleaning and optimization pass". Nothing she uses changed how it looks or works; fixes:
- 🔒 **One engine send at a time** (`eOne`, used by `send()` and every tick that sends by itself: 🎭 face passes, ⬆ after an edit, 🔗 keep going,
  🧵 seams, 🔁 loop). A send sets the engine's shared form, the reel's ✨👗 looks, ⏱ LoRA timing and 🎨 style LoRAs, then the engine finds its
  new options by what's new on its list. Two sends at once (▶ Run it all sending smoothings while she taps Render, or a second sheet sent
  before the first was through) got each other's options and lost one send's words (fake-PC test: both sends came back with all 4 options,
  all with the second send's words). Each send now waits for the one before it to be sent (2 min at most); the renders still run side by side.
- Engine `E.smooth` marks only its own new takes as smoothed from the clip (`smOf`), not anything else sent meanwhile.
- ⬇ Export: its progress poll can start again (`EXPT` was never cleared), so an export that was joining when another reel was opened, or when
  Reel was closed, finishes in the 🎬 sheet, and ▶ Run it all's export step no longer waits forever. Export / 📺 finish stay with the reel they
  were started on. 📺 finish polls once at a time (drawing the sheet started a second poll; with the split finish both could ask to join).
- ⧉ A copy of a reel no longer carries the original's ▶ run, 🧵 seams, 🎭 passes, 🔁 loop, 🔗 keep-going lines or 📺 finish, and its ⇿
  land / free-ending picks follow its own clip ids.
- ⏸ Opening another reel while one has ▶ Run it all, 🧵 seams, 🎭 passes or 🔗 keep going going says that it waits until that reel is open again
  (those only move on for the open reel, here and in 🌙 Render's copy).
- The clip after's start goes through `inOf` everywhere (⇿ Insert, ↻ Redo, ⏪ lead-in, 🪄 blend, ⇿ across the cut, 🔗 Re-link), so a stale trim
  past the end of its video isn't sent. ⬆ after an edit carries on from the clip before's real end (`endOf`). 🌙 counts ⬆-after-edit work on
  every reel, as the sender does.
- Tidy: unused `firstUp` and a stray variable gone; picked pictures reuse one preview link; 📲 save links let go of the video after a minute.
- Test: `tests/t_bugpass.js` (port 8069).

## ▶ Runs on every reel + tidy Run it all (2026-12-01, build 2026-12-01-9)
Jordan 2026-12-01: "Yes" (make runs keep going on every reel), then: "final render … creates a lot of shots that I don't quite know what to
do with. Can we have the final render have its files hidden … and have just a total progress bar so I can see how long it has, what stage
it's at, and if it's canceled or something goes wrong I don't have all these extra videos".
- Every reel, open or not: ▶ Run it all, 🎭 face passes, 🧵 seams, 🔁 loop, 🧵 blends and 🔗 keep going tick for every reel, the open one
  first (`eachReel` / `allReels`), with the reel passed in (`pipeTick(r)`, `seamTick(r)`, `send(…, r)`, `finSend(…, r)`, `expGo(r)`, …).
  A background reel's export / 📺 finish is polled from its run tick (`expPoll1`, `k4Poll1`). 🌙 counts work on any reel (`reelBusy`).
  The "⏸ waits while another reel is open" toast is gone.
- Run it all keeps its in-between videos to itself: `P.base` = the reel when it started, `runMade` = the options it sent. While it runs
  those aren't shown under the clips, and one bar over the options (`#runBox`, `drawRun`) shows the step, overall % (steps weighted by
  rough length, `RUN_W`) and a rough time left, with ■ Stop (tap twice). Finished: each clip keeps its final version picked and the in-between
  ones go into its 🗂 Archive. ■ Stopped or failed: everything it made is stopped and deleted (`runTidy` → `stopForget`, files too) and
  each clip goes back to the option it had.
- Test: `tests/t_runtidy.js` (port 8070); `t_bugpass` now checks a run finishing with another reel open.

## ↻ Run it all retries a step (build 2026-12-01-10)
Jordan 2026-12-01: "it should delete everything, but do the usual retry so it doesn't get to the last stage and fail and then delete all the
progress". A step that goes wrong (couldn't send, ⬇ export or 📺 finish failed, …) is sent again from its start after 1 minute, then
3 minutes (`RUN_TRIES` = 3, `P.tries[step]`, `P.wait`, `runRedo`). Only a third failure of the same step stops the run and deletes what it
made. Steps already done stay done. Test: `t_runtidy.js` checks 4 and 5.

## 🗜 Packed saves (build 2026-12-01-11)
Jordan 2026-12-01 got "H3 Deck's own save space in Safari is full". Safari gives the whole site (Reel, its engine, H3 Deck, Render
Deck) about 5 MB of localStorage, and the engine's save (`h3reel_engine`) inside Reel had filled it. `LZ` (inline in Reel, the engine
and keys/) packs a save over 20,000 characters: LZW over its UTF-8 bytes, one code per character, skipping surrogates. That makes it
about 5-15 times smaller. `LZ.get` unpacks anything starting with `\u0001lz1` and reads everything else as it is, so old saves still load.
Packed keys: `h3reel`, `h3reel_th`, `h3reel_face`, and `h3reel_engine` (engine mode only). `h3deck` stays plain because Film and Touch-up
read it. Inside Reel, only the Reel toast shows now. Test: `tests/t_lz.js` (port 8071).

## ⬆ AFKJ Upscale (2026-12-05, build 2026-12-05-1)
Jordan: "save those settings please and call it 'AFKJ Upscale' and have it sit next to the other upscale … and have the other upscale still be customizable".
A button next to ⬆ Upscale under the options. One tap = one ✨ pass of the picked option (its original if it's already ⬆) with the settings of her 2026-12-04
Pilgrim upscales: MiniMax vanilla (H3 Reference), Strong 0.9 (9 steps), only the `afkj-style-minimax-h3-base-epoch-10` LoRA at 1.0 (none of the clip's own;
engine `final` `slOnly`), no Regenerate LoRA, the clip's own words and pictures, no 🦴 acting, no 🎭 face pass; new seed each tap. Carries on from the clip
before and 🧵 blends into a ⬆ clip after, like ⬆ Upscale (shared `upSend`). ⬆ Upscale's own picks are not used or changed. Option meta `upTag:'AFKJ'`
(rendering card reads ⬆ AFKJ Upscale). Settings in `AFKJ_UP`. Test: tests/t_afkj.js.

## 🎨 Style pick in ⬆ Upscale (2026-12-05, build 2026-12-05-3)
Jordan: "does the upscale keep the quality text … still incorporate style quality tags into an upscale. In something we can select from."
It always did: the ✨ pass copies the take's own H3 settings (`t.h3`: scene style + quality words), so tonight's upscales had the ✏ 2D anime line
and her quality sentences. ⬆ Upscale this option now has a 🎨 Style row: Same as the clip (its style named) + every 🎨 scene style (3D, ✏ 2D
Disney Pixar, Cartoon, Realistic…). The pick is for that upscale only (starts on Same every time); quality words always stay the clip's.
Engine: `final` `scene` → H3Nudge sets `t.h3.scene` (typed style cleared) on the copy and the ✨ recipe look follows it; `E.sceneOf(id)`.
⬆ AFKJ Upscale keeps the clip's own style. Test: tests/t_afkj.js.

## No hidden LoRAs from H3 Deck (2026-12-05, build 2026-12-05-4)
Jordan: "I don't have H3_DR34ML4Y on, is that on by default somehow?" A Reel 11 clip had H3_DR34ML4Y_P1 at 1.0 ahead of her 🎨 AFKJ Final.
Cause: the engine's `deckForm()` copied H3 Deck's own form settings into every Reel clip (`FORM_KEYS`), and that list included the form's
LoRAs, so a LoRA left on in H3 Deck rode on every Reel clip unseen. `loras` is out of `FORM_KEYS` now: Reel clips get only Reel's own picks
(🎨 Style LoRA, 🧩 chips). Quality words, Keep out, H3 style lines still come from H3 Deck's form. H3 Deck's own form is untouched.
Clips made before this keep the LoRA in their own take, so a ✨ pass of one of them still has it. Test: tests/t_noformlora.js (port 8092).
Second fix (build 2026-12-05-7, Jordan: "I did not pick it so it's still being added"): clips made before the first fix still held the LoRA in
their own take, and ↻ Redo (same settings again), ➕ Next, ⇿ Insert, 🔗 Re-link and ✨ passes copy a clip's own settings. The engine now remembers
every LoRA name seen in H3 Deck's form (`S.formLeak`, from this phone's h3deck save and the PCs' copy) and `formLeakOff(t)` takes them off every
new take in `sendPieces` and every ✨ pass before `upGraph`, unless Reel put it there: a 🎨 Style LoRA (`l.style`) or a 🧩 chip (`t.chipLoras`).
Third fix (build 2026-12-05-8): a real ↻ Redo on Render still carried it, because the name list was empty there (the PCs' copy of H3 Deck's
form no longer had the LoRA). `formLeakOff` now goes by where a LoRA came from: on any take the engine sends for Reel, only `l.style` LoRAs
(🎨 Style LoRA, ✨/🎭 pass picks) and 🧩 chip LoRAs (`t.chipLoras`, the take's or its base's 🧩 lines) stay; a 🔄 swap's Flex LoRA is left alone.

## 🤖 Claude inbox (Jordan 2026-12-08)
"I want a way to collaborate with you … you can queue videos and I can see them being rendered as though I did them myself. So you can steer
easily without me needing to give you permission every time and I can steer manually."
- A Claude chat writes requests into **`Dropbox\Comfy_UI_Output\Claude\inbox.json`** (`{"v":1, "reqs":[…]}`); Dropbox brings it to both PCs. The copy
  of Reel in charge (the phone when open, Render's hidden copy when not) reads it through ComfyUI's `/view?subfolder=Claude&type=output` every
  20 s and sends each new request the way its own sheets do. Ops: `new` (✍ new shot; makes the reel if the name is new), `next` (➕ carry-on after
  the last clip or `after`), `more` (↻ more options for `clip`), `upscale` (⬆ of a clip's option in use, `preset:"afkj"` or MiniMax with
  `strength`), `stop` (✕ `takes`). Per-request picks: model, mix, shape, size, turbo, realism, style, loras (+`window`), carry, faces, n, secs.
- Clips and options it makes carry `by:'claude'` and show 🤖; Jordan picks, redoes, edits or ✕s them like her own.
- Each request runs once: its id is kept in `S.cl` and in `state.json`'s `done` (so a lost phone save doesn't re-run them); one with an `at`
  older than 12 h is skipped. An upscale into a reel that isn't open waits on the phone (`waiting`) until that reel is open or Reel is put away.
- Reel writes **`Claude\state.json`** (ComfyUI `/upload/image`, `type=output`, `subfolder=Claude`, overwrite) when anything changed: ⚙ look,
  models, styles, LoRAs, characters, folders, every reel → clip → option (state, %, time left, PC, file path, 🤖), and every request's result.
- ⚙ 🤖 Claude can queue shots (on by default, `S.claudeOn`). While on, the phone hands over to Render's hidden copy whenever it's put away, even
  with nothing rendering, and that copy doesn't stop when idle; it only leaves a new copy when something changed, so the phone needn't reload.
- Render Deck's 🗂 job board (rd-ca7a819000b8/hub/) also appends to inbox.json (read-modify-write, extra fields `job`, `shot`, `by:'hub'`); a request's `job` is echoed in `done[id].job`. Reel also reads an optional `Claude\hub.json` of the same shape. Unknown fields are ignored.
- No helper update. Test: `tests/t_claude.js`.

## 🔀 Upscale with my duo (Jordan 2026-12-23)
"For upscaling lets have an option to use the current model ratio, because I have a duo model ratio that is working quite well."
- ✨ Upscale with (⬆ Upscale, 🎬 Final pass, ▶ Run it all, partial 🧬 Restyle) has **🔀 My duo** while ⚙ is on 🔀 Duo checkpoints: the same two models
  and split. With ⚙ on one model it isn't offered and the pass falls back to MiniMax. MiniMax stays the default; ⬆ AFKJ is unchanged.
- It's sent as `hm:'duo:<model key>@<ratio>'` (`duoNow()`), so a run already going keeps the mix it started with. The engine's `upDuo` finds both files
  on one PC; the take gets `up.fin = {unet, turbo, at, na, n}`.
- The split is of the **pass's own steps** (Strong starts at 0.9, not from noise), so 63/37 stays 63/37 at any strength (`sigDuo`): each model steps at its
  own size (8 or 20 for the whole schedule) and they meet at the same noise level. The second runs with DisableNoise on the first's latent.
- The clip's LoRAs go on both models, except ones set to one half; 🦴 acting steers both; 🎭 faces after the upscale use the second model.
- Claude inbox `upscale` takes `with:"duo"`. Test: `tests/t_upduo.js`.
