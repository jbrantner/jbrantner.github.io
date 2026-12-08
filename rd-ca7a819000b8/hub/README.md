# Render Deck hub

One front door over the apps (Jordan 2026-12-08: "make render deck just 1 hub for things we build for comfy and for you to pilot … a UI
that I can select items from a menu so I don't have to describe every single setting every time").
App: https://jbrantner.github.io/rd-ca7a819000b8/hub/ (add it to the home screen; server-rack cassette icon). The whole app is `index.html`.

## Screens
- **Home**: four tiles, 🎬 Video, 🖼 Image, 🧍 Characters, 📋 Job board (badge = jobs not done yet), plus links to every app.
- **Video**: the video skills. v1 has one real skill, 🎞 **Shot list / New clip**; the others are "SOON" cards that say what they'll do
  (they're in Reel today). **Image** opens today's Render Deck, **Characters** opens Character Creator.
- **🎞 Shot list**: reel name (new or existing), then shots: who's in it (Library characters from Reel's state.json), what happens,
  camera (presets or Claude picks), seconds, and for shot 2+ ✂ New shot (cut) or ➕ Carries on. Notes for Claude at the bottom.
  ⚙ Settings: 🤖 Claude picks (default) or ✋ I'll set them (model, options, shape, size, carry-on start, face pass).
  📋 Save as job gives it the next number.
- **📋 Job board**: numbered jobs, to do & in progress first, Done folded. Tap a job to expand it: its shots, notes, Claude's note,
  and every video it made (rendering ones show % · time left · PC; finished ones play; tap to open full screen).
  ▶ Render now · 🤖 For Claude (copies "Do job #N") · ✏ Edit · 🎞 Open Reel · ✓ Done · 🗑.

## Files (shared Dropbox output folder, `C:\Users\thejo\Dropbox\Comfy_UI_Output\Claude\`)
Read with ComfyUI's `/view?subfolder=Claude&type=output`, written with `/upload/image` (same as Reel's 🤖 inbox).
- `jobs.json` (hub writes; a Claude chat may edit): `{v, t, jobs:[job], gone:[ids]}`.
  `job = {id, n, at, mt, status: new|claude|sent|done, skill:'video.shots', title, reel, shots:[{id, who[], action, camera, secs, carry}],
  notes, auto, set:{model, n, shape, size, carry, faces}, sent:{shotIndex: reqId}, reqs:[reqId], claudeNote, by}`.
  Merge rule: per job, the higher `mt` wins (bump `mt` to now when a chat edits a job); `gone` lists removed ids.
- `inbox.json` (Reel's 🤖 inbox, see the Reel README): ▶ Render now appends one request per shot, tagged `job: N`, `shot: i`, `by: 'hub'`.
  Cuts go at once; a ➕ carry-on goes (as `op: next`, `after:` the clip) once the shot before has a finished option in use, while the hub
  is open. `words` = action + camera sentence.
  🎯 `refs` = which of each character's pictures go (`{"Mae": ["face"]}`), from the tags on her pictures in Reel's character card
  (🎯 What each picture shows: face / full / back / side / detail). Rule by camera: close-up = face; from behind = back + full body (+ face when
  the action has her turn around); side/orbit = full + side + face; anything else = full + face. "All of them" on a shot sends no refs.
  A character with none of those views tagged sends every picture.
- `state.json` (Reel writes): the board finds a job's videos through `done[reqId]` → reel/clip → takes.

## How a Claude chat does "job #N"
1. Stage `Claude\jobs.json` and `Claude\state.json`, find job `n: N`.
2. Pick the settings and each shot's 🎯 `refs` (see `characters[].pics[].view` in state.json) (or use `set` when `auto` is false), write MiniMax words from each shot's action + camera + notes.
3. Append requests to `Claude\inbox.json` with `"job": N` (and `"shot": i`) on each one, so the board shows their videos.
4. In `jobs.json`, set that job's `status: "sent"`, `claudeNote` (one or two lines: what you chose and why), `mt` = now (ms).

Test: `NODE_PATH=$(npm root -g) node rd-ca7a819000b8/hub/tests/t_hub.js` (from the repo root; fake PCs).
