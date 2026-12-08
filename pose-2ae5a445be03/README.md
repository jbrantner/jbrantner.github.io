# 🧍 Pose Collage

Thumbnailing helper (Jordan 2026-12-01): pick a pose + a character, Qwen-Image-Edit 2511 draws the character in that pose,
BiRefNet cuts it out, and the see-through result goes on a canvas to arrange. Export = the transparent canvas PNG plus every
character PNG, together through the phone's share sheet.
App: https://jbrantner.github.io/pose-2ae5a445be03/ (add it to the home screen). The whole app is `index.html`; no build step.

## Screen (from Jordan's sketch)
- **Canvas**: 16:9 / 9:16 / 1:1 / 4:5 (exports 1920x1080, 1080x1920, 1080x1080, 1080x1350), transparent. Drag moves; two fingers
  (or the yellow corner dot, or the mouse wheel / shift+wheel) size and turn. ⇆ flip, ⬆ ⬇ layer order, ⧉ duplicate, 🗑 remove.
- **Pose** slot: the pose library. 📷 From a photo or sketch, or ✨ describe a pose (Qwen, or 🎨 Illustrious for dynamic poses with any checkpoint on the PCs: a faceless grey figure in a grey bodysuit, clip skip 2, 28 steps euler a CFG 5; 4 tries, tap one to keep).
  Poses live on the phone (IndexedDB `posecollage`) with a copy on each PC (input/posecollage + user file posecollage_poses.json).
- **🦴 Trace a skeleton on a sketch** (pose sheet, 2026-12-08): for rough thumbnail sketches that scribble ControlNet or DWPose
  can't read. Pick the sketch photo, then tap the 14 body joints in the order asked (nose, neck, right arm, left arm, right leg,
  left leg; "her right" = your left when she faces you). Hold to aim with the magnifier and lift to place; ⤼ Skip for anything out
  of view; ↶ Undo; two fingers (or the wheel) zoom and move. Eyes and ears are added from the head and shoulders. Afterwards any dot
  drags, 🙈 hides it, ＋ brings a hidden one back. 💾 saves an 18-joint OpenPose skeleton (black page, standard colours, the
  sketch's shape) as a library pose with `skel:true` + `kp` (0-1 coords, null = hidden); the sketch stays on the phone
  (IDB `sketch_<id>`) so ✏ on the card reopens it. Traced poses go to Qwen as they are (guide `traced`: no DWPose/depth, skeleton wording).
- **Character** slot: Reel's characters (Reel's engine save `h3reel_engine` + H3 Deck's Library + the PCs' h3reel_chars.json); tap
  the picture to draw from. Its PC copy (input/h3deck) is used as it is.
- **Pose from 🌗 Depth / 🦴 Skeleton / 🖼 The picture**: depth (default) = Depth Anything V2 Large on the pose picture in the same job; shows pose and facing with no look to copy (skeleton lost the facing direction). The wording calls it the bare body under the character's outfit. Skeleton = DWPose on the pose picture in the same job, Qwen sees only the stick figure (it had copied a detailed grey figure instead of the character). The picture = as before, for sketches DWPose cannot read.
- **✨ Generate 4**: 4 jobs spread over the PCs that have everything, Render first. Options keep per run (‹ ›).
- Tap an option, ＋ Add to canvas. With a canvas character selected, tapping an option swaps its picture and keeps size, place,
  turn and flip. Selecting a canvas character shows the run it came from.

## The job
UNETLoader qwen_image_edit_2511 → Lightning 4-step LoRA → ModelSamplingAuraFlow 3 → CFGNorm; TextEncodeQwenImageEditPlus with
Picture 1 = the character, Picture 2 = the pose; latent = VAEEncode of a light grey page at the pose's shape (~1 MP); KSampler
4 steps CFG 1 euler/simple → VAEDecode → RemoveBackground (BiRefNet) → JoinImageWithAlpha → SaveImage RenderDeck/posecollage/opt.
The phone trims the empty edges off each result.

Tests: `NODE_PATH=$(npm root -g) node pose-2ae5a445be03/tests/t_pose.js` and `tests/t_trace.js` (tracing).
