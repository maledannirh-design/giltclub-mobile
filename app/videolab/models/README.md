# GMTC Tennis AI model

Place the trained, single-class tennis-ball YOLO ONNX export in this folder:

`tennis-ball.onnx`

Expected model contract:
- Input: float32 RGB tensor `[1, 3, 640, 640]`, normalized to 0..1, letterboxed.
- Output supported by the initial adapter:
  - YOLOv8-style single-class `[1, 5, N]`: center-x, center-y, width, height, confidence.
  - YOLOv5-style single-class `[1, N, 6]`: x1, y1, x2, y2, confidence, class-id.
- Class 0 must be `tennis_ball`.

The model file is intentionally not included yet. A trained checkpoint must be converted/exported to ONNX and its input/output contract validated before enabling real analysis. Do not rename a generic COCO model to this filename: it will not provide reliable tennis-ball detection.

The browser adapter loads ONNX Runtime Web from jsDelivr on first use and loads the ONNX model from this same folder. The runtime can later be vendored locally for fully offline startup. Model inference itself is local in the browser; video frames are not uploaded to a server.

Initial phase currently provides detection decoding, nearest-neighbour association and a fading motion trail. It does not yet calculate calibrated speed, classify serve/forehand/backhand, detect net crossing or detect bounce/landing.
