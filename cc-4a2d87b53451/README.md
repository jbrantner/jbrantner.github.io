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

## ✂ Split into parts (2026-12-02)
On a finished sheet: ✂ Split into parts sends it to a PC with SAM 3.1 + BiRefNet (the one that made it first). One job: RemoveBackground
(BiRefNet) mask, SAM3_Detect `person:8` and `face:8` with one mask each, all as PreviewImage. The phone cuts: each figure (SAM mask grown a
little, alpha from BiRefNet), each face as a head close-up, and every other piece BiRefNet kept that no figure covers (props, extra drawings).
Tap a part to keep or discard it; name + description; ⬆ Save as a character writes Reel's Library on every PC that is on
(`userdata/h3reel_chars.json`, read and merged; pictures flattened on white to `input/h3deck/h3deck_<media id>.png`). Reel, Pose Collage and
H3 Deck's engine pick her up from there (Reel looks every minute). Saving again updates the same character. For 2 days the app puts her back
if Reel wrote its copy over the file before reading her in. ⬇ Kept parts saves the see-through PNGs to the phone.
Test: `NODE_PATH=$(npm root -g) node cc-4a2d87b53451/tests/t_split.js`

## 📷 Qwen 2.1, realistic sheets (2026-12-09)
Jordan: "add it as an option in that app for a character turn around… accepts 1 character reference photo". The Model list puts
📷 Qwen 2.1 (realistic) first under Realistic when a PC has Qwen-Image 2.1 Turbo (the ✨ P-H3 page's files); every visit still starts on Bismuth.
Picked: the 📷 Reference photo box shows (one photo, kept on the phone in IndexedDB `ref_<id>`, sent to each PC once) and the LoRA box hides.
Job (as the P-H3 page's, Comfy-Org template image_qwen_image_2_1_turbo_*): `UNETLoader` qwen_image_2.1_turbo_int8_convrot → `QwenImage21Cache` →
`CFGGuider` CFG 1 ← `TextEncodeQwenImage21` (qwen3vl_8b int8, type qwen_image; the photo as `images.image_1` at ~1 MP + VAE; empty negative);
euler + Turbo 8-step `ManualSigmas`; `EmptyLatentImage` 1920×1088; `VAEDecode` with the texture-fix VAE when present; saves
`RenderDeck/charcreator/sheet_qwen`. Prompt = sentences (`qwenPromptOf`): a realistic studio turnaround sheet, the woman/man/character (or
"the person from the reference picture, with exactly the same face, hair, body and outfit") + her words, three full-body views left to right
front / side profile / behind, same person, white seamless background, soft even light, no text, real skin and fabric. A photo alone is enough
(no words needed). No LoRAs or Fix faces on Qwen. Test: `NODE_PATH=$(npm root -g) node cc-4a2d87b53451/tests/t_cc_qwen.js`

🙂 Face close-ups (2026-12-09, Qwen only, on by default, On/Off chips in the photo box): the bodies filled only ~40% of the width with ~140 px heads,
so the prompt puts the three full-body views in the left two thirds and two large head-and-shoulders portraits stacked in the right third
(front looking at the camera above, side profile below): "the same woman five times". Her words now get a sentence of their own.
✂ Split into parts finds them with SAM (person / face), so it needs no change.
