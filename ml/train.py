"""Train YOLOv8s on the prepared PECCD split and export ONNX for the Node API.

Tuned for RTX 3050 6GB + Ryzen 5 + 16GB RAM.
Training stays in Python; the API loads ml/weights/peccd-yolov8n.onnx.
"""

from pathlib import Path
import shutil

import torch
from ultralytics import YOLO

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "ml" / "datasets" / "peccd" / "data.yaml"
RUNS = ROOT / "ml" / "runs"
RUN_DIR = RUNS / "peccd-yolov8s"
LAST = RUN_DIR / "weights" / "last.pt"
BEST = RUN_DIR / "weights" / "best.pt"
# Keep API path stable (vision service expects this filename).
WEIGHTS = ROOT / "ml" / "weights" / "peccd-yolov8n.onnx"


def main() -> None:
    if not DATA.exists():
        raise SystemExit("Dataset split is missing. Run: node ml/prepare-dataset.js")

    if torch.cuda.is_available():
        torch.backends.cudnn.benchmark = True

    # Fresh 40-epoch run from yolov8s (or last.pt only if training was interrupted mid-run).
    interrupted = LAST.exists() and not BEST.exists()
    resume = interrupted
    model = YOLO(str(LAST) if resume else "yolov8s.pt")

    model.train(
        data=str(DATA),
        epochs=40,
        imgsz=640,
        # 16 is safer than 32 on RTX 3050 6GB with yolov8s + AMP.
        batch=16,
        device=0 if torch.cuda.is_available() else "cpu",
        workers=2,
        cache="ram",
        amp=True,
        close_mosaic=10,
        project=str(RUNS),
        name="peccd-yolov8s",
        exist_ok=True,
        patience=20,
        resume=resume,
        plots=True,
        verbose=True,
    )

    source = BEST if BEST.exists() else LAST
    if not source.exists():
        raise SystemExit("No trained weights found after training.")

    trained = YOLO(str(source))
    exported = Path(trained.export(format="onnx", imgsz=640, simplify=True, opset=12))
    WEIGHTS.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(exported, WEIGHTS)
    print(f"ONNX ready: {WEIGHTS}")


if __name__ == "__main__":
    main()
