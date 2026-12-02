# 🧍 Character Creator

Character turnaround sheets for MiniMax references (Jordan 2026-12-02). A small app of its own on Render Deck's Illustrious engine.
App: https://jbrantner.github.io/cc-4a2d87b53451/ (add it to the home screen). The whole app is `index.html`; no build step.

## Screen
- **Viewport** (16:9): tap it for full screen. The picked sheet, or the one being made with live progress. ⤢ Full screen (tap to zoom), ⬇ Save (share sheet),
  ✎ Use this description, ↻ More like this, 🗑 (takes it out of the Library; the PC keeps the file).
- **Description**: only the character. **Who**: Auto (read from the words: woman/girl/she → 1girl, man/boy/he → 1boy) or Girl/Boy/Other.
- **Model**: Illustrious checkpoints on the PCs that are on; every visit starts on Bismuth.
- **LoRAs**: add / take out, strength, activation words (added to the prompt). disney-pixar-style-illustrious-epoch-10 with
  "Disney Pixar style" is in by default. Added LoRAs take their words from Render Deck (same phone). Video LoRAs are left out of the list.
- **1× / 2× / 4×** then ✨ Create. Jobs go to the PCs that have the model and every LoRA, Render first, spread over both.
- **📚 Library**: every sheet, kept on the phone (IndexedDB `charcreator`) with a copy of the list on each PC (user file
  `charcreator_library.json`); pictures fall back to the PC's file.

## The job (fixed)
Positive: `masterpiece, best quality, amazing quality, newest, absurdres, highres, general, <1girl|1boy|1other>, solo, <LoRA words>,
character sheet, reference sheet, multiple views, turnaround, from front, from side, from behind, full body, standing, straight-on,
<description>, simple background, white background, flat lighting, same character, consistent outfit`.
Negative: Illustrious quality negative + `text, comic, monochrome, greyscale, different outfits, dynamic pose, cropped` + multiple girls/boys
(never `multiple views`).
1344×768, 28 steps, CFG 5.5, euler_ancestral/normal; Finishing pass (steps 22–28 with no added noise, as Render Deck); Fix faces
(FaceDetailer, face_yolov8m + SAM outline, denoise 0.35, feather 32; skipped with a note on a PC without the face model).
Saves `RenderDeck/charcreator/sheet_*.png`.

Test: `NODE_PATH=$(npm root -g) node cc-4a2d87b53451/tests/t_cc.js`
