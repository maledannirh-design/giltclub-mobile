# GMTC Tennis AI model

## Candidate model configured

The first candidate is `Maxwelli/tennis-ball-detection` on Hugging Face. Its model card describes a YOLOv8n model fine-tuned for tennis-ball detection and lists Apache-2.0 licensing. The repository includes `best.onnx` (about 12.1 MB).

Model URL used by the browser engine:

`https://huggingface.co/Maxwelli/tennis-ball-detection/resolve/main/best.onnx`

The first successful download is cached in browser IndexedDB under `gmtc-ai-model-cache` so later model loads can work without downloading the weights again. ONNX Runtime Web itself is currently loaded from jsDelivr, so first-time setup still requires internet access. For fully offline startup, vendor the runtime JS/WASM files into this repository in a later step.

## Validation status

This is a candidate model, not yet validated against GMTC's night-time Balikpapan court footage. Real-world recall can vary with lighting, distance, motion blur, camera resolution, and ball size. The engine must be tested on the user's uploaded clip before treating detection as reliable.

The initial browser adapter expects a single-class YOLO detection output compatible with either:
- `[1, 5, N]`: center-x, center-y, width, height, confidence.
- `[1, N, 6]`: x1, y1, x2, y2, confidence, class-id.

Input defaults to RGB float32 `[1, 3, 640, 640]`, normalized 0..1 and letterboxed. The adapter reads the model input size from ONNX Runtime metadata when available, otherwise uses 640. If the model's output tensor differs from the supported layouts, the adapter will report a format error rather than invent detections.

## Known limitations

- The first phase only detects a tennis ball and draws a fading trail.
- No shot type (serve / forehand / backhand) classification yet.
- No calibrated speed, net-crossing, bounce or landing-point inference yet.
- Tracking uses simple nearest-neighbour association and is a prototype, not a robust multi-object tracker.
- Browser inference performance depends on the device and supported WebGPU/WASM backend.

Model card: https://huggingface.co/Maxwelli/tennis-ball-detection
