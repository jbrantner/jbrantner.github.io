# ✨ P-H3 Image

Pruna's P-H3-Image (MiniMax H3 fine-tuned for still pictures) on Jordan's PCs. Edit a picture (Picture 1 changes, Pictures 2-9 are
references named in the request) or make a new one. Copyright (c) 2026 Jordan Brantner. All rights reserved.

- Live: https://jbrantner.github.io/rd-ca7a819000b8/ph3/ (`?h=1` saves under Hidden). Opened from Render Deck's ✨ P-H3 tab button.
- `index.html` is the whole page. It reads Render Deck's saved PC list (same site), Render first; Auto picks the first PC that has everything.
- One ComfyUI job of core nodes (ComfyUI 0.44.0+), as Comfy-Org's templates image_p_h3_t2i / image_p_h3_image_edit:
  `UNETLoader` minimax_h3_fl2va_pruned_int8_convrot → `LoraLoaderModelOnly` p-h3-image_lora_bf16 1.0 (skipped when a standalone
  p-h3-image_* diffusion model is there) → `MiniMaxH3SigmaShift` 1.0/1.0 → `BasicGuider` ← `PH3ImageConditioning` (p-h3-image text
  encoder + VAE; `images.image_N`) ; `RandomNoise` + `KSamplerSelect` er_sde + `ManualSigmas` (Pruna's 8-step grid) → `SamplerCustomAdvanced`
  → `VAEDecode` → `SaveImage` RenderDeck/ph3/ph3.
- Auto prompt: "Aspect ratio: R\nRequest: …" + the pictures → `TextGenerateV2` (p-h3-image_prompt_upsampler, greedy, 1536; thinking on for new pictures, off for edits: with it on, whole-picture edits came back rotated 180° on Render)
  → the conditioning; `PreviewAny` sends the written prompt back ("The prompt it wrote"). Off: the words go straight in (the node adds "Edit <Picture 1>.").
- Size 2 / 4 / 8 MP (ComfyUI megapixels, 1024²). New pictures: canvas at that ratio, multiples of 32 (8 MP 4:3 = 3360x2496). Edits: Picture 1
  is scaled to that size (`ImageScaleToTotalPixels`) and the canvas set to it, so references are read no bigger.
- How many (1-8, Jordan 2026-11-13): each picture is its own job with the next seed, dealt round every PC that has P-H3 and all its files
  (Render and Main; the PC chips can pin one). Each lands in the list as it finishes; a batch's pictures show as a strip under the result.
  The progress line shows each PC's count left and its step. No before/after slider (Jordan didn't need it).
- 🧩 LoRAs (Jordan 2026-12-05, ✨ P-H3 only): ＋ Add a LoRA, each with a strength (0-2) and optional trigger words. They chain as more
  `LoraLoaderModelOnly` nodes after Pruna's P-H3 LoRA, before the shift. The list is every LoRA the PCs have, MiniMax H3 ones first (names with
  minimax/mmh3/h3/afk, or known trigger words: AFKJ Final = "disney pixar style"), the rest under "Other (may not work)"; Pruna's own, turbo and
  Regenerate LoRAs are left out. Trigger words go in front of the prompt writer's text (`StringConcatenate`), or in front of your words with Auto prompt off.
  A batch only uses PCs that have every LoRA picked. 🆕 H3 Image shows a note instead (a separate picture model; H3 video LoRAs don't fit it).
  Test: `ph3/tests/t_ph3_lora.js`.
- 🎨 Style + ✨ Quality words (Jordan 2026-12-05, both models): Reel's 🎨 styles (✏ 2D anime, ✏ 2D Disney Pixar, 🧊 3D animated, 🖍 Cartoon,
  🎥 Realistic; the H3 engine's ARTS) and its ✍ quality word chips (QWORDS), reworded for a still ("The picture is …") with the motion-only ones
  left out. Default words = faces/hands, clothes, sharp image (Reel's default minus motion); light and colour are pick-one. The writer is told the
  style; after it, `StringConcatenate` puts LoRA words + style in front and the quality words after (plain text when Auto prompt is off).
  Test: `ph3/tests/t_ph3_style.js`.
- Missing files get one ⬇ button that downloads them through Render Deck's helper (Hugging Face: Comfy-Org/MiniMax-H3, PrunaAI/p-h3-image-comfy).
- 🆕 H3 Image (Jordan 2026-11-15): a model chip switches to MiniMax's own still-picture model (MiniMaxAI/MiniMax-H3-Image, Nov 10 2026; not Pruna's).
  Job as Comfy-Org's templates image_minimax_h3_image_edit / _t2i (ComfyUI 0.45): `UNETLoader` minimax_h3_image_pruned_w4a8 (int8 if that's what's there)
  → `KSampler` 6 steps, CFG 1, euler/simple ← `MiniMaxH3ImageConditioning` (H3 text encoder qwen3vl_32b_minimax_h3 nvfp4/int8 + minimax_h3_image_vae_fp16,
  `images.image_N`, canvas) with `ConditioningZeroOut` as negative → `VAEDecode` → `SaveImage` RenderDeck/ph3/h3i. Auto prompt = the templates' own writer
  texts (`h3i-prompts.js`, copied unchanged) → `TextGenerateV2` (qwen3.5_9b_w4a8_gptq, thinking on, 8192) → `JsonExtractString` expanded_caption.
  Sizes 4 / 8 / 16 MP (it falls apart under ~4 MP), up to 16 pictures. Files from Comfy-Org/MiniMax-H3-Image. Its licence (not the H3 video one) excludes the USA/EU/UK/Korea.
- Test: `NODE_PATH=$(npm root -g) node ph3/tests/t_ph3.js` (a stand-in ComfyUI checks the job).
- 📷 Qwen 2.1 (Jordan 2026-12-09: one realistic model for characters, with reference pictures): a model chip for Alibaba's Qwen-Image 2.1 Turbo
  (7B, Sept 2026). Job as Comfy-Org's templates image_qwen_image_2_1_turbo_t2i / _turbo_image_edit: `UNETLoader` qwen_image_2.1_turbo_int8_convrot →
  `QwenImage21Cache` → `CFGGuider` CFG 1 ← `TextEncodeQwenImage21` (qwen3vl_8b_int8_convrot, type qwen_image; `images.image_N` + VAE when there are
  pictures; empty negative; resolution 0) ; `KSamplerSelect` euler + `ManualSigmas` (Turbo 8-step) → `SamplerCustomAdvanced` on the encoder's latent
  (edits: Picture 1 scaled to the size picked) or an `EmptyLatentImage` (new picture) → `VAEDecode` (texture-fix VAE when present and the 🧵 switch is
  on) → `SaveImage` RenderDeck/ph3/qwi. New pictures take up to 10 reference pictures too (scaled to ~1 MP each). "Picture N" in the words becomes
  `<imageN>`. Sizes 1 / 2 / 4 MP (2 default). No LoRAs yet. Auto prompt (2026-12-09): Qwen's own Qwen 3.5 9B enhancers → `TextGenerateV2` (t2i file + type stable_diffusion with no pictures; i2i file +
  type qwen_image with pictures, batched with `BatchImagesNode` into images.image1), system prompts copied unchanged into `qwi-prompts.js`, sampling on
  (temp 1, top_k 20, top_p 0.95, presence 1.5 t2i / 0 i2i), thinking off (on can use up the 4096 tokens). One picture: "Picture 1" becomes "the picture" (no tags).
  Files from Comfy-Org/Qwen-Image-2.1. Licence: Qwen Research (non-commercial). Test: `ph3/tests/t_ph3_qwen.js`.
- 👤 Load a character (Jordan 2026-12-10): under the pictures (edits, and 📷 Qwen 2.1 new pictures). Lists Reel's characters (this phone's
  Reel/H3 Deck saves + every PC's userdata `h3reel_chars.json`, where Character Creator's ⬆ Save as a character lands too; deleted ones and
  places left out). Tapping one adds all its pictures, named on their tiles. Tap any picture to switch it on or off: off ones stay in the list,
  dimmed, aren't sent and get no number (Picture 1, 2, … count only the ones on; Picture 1 = the first one on). Each model's cap counts only
  pictures that are on (P-H3 9, H3 Image 16, Qwen 2.1 10); a load that goes over starts the rest switched off. A character's picture goes to
  ComfyUI as Reel's own copy in that PC's `input/h3deck` (sent there first if the PC hasn't got it). Test: `ph3/tests/t_ph3_chars.js`.
