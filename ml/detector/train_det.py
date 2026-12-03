"""음식 영역 검출기: "음식" 한 클래스만 찾는 SSDLite320-MobileNetV3 (COCO 사전학습 → 학식 사진 미세조정).
잘라 낸 칸의 메뉴 이름은 지금처럼 71클래스 CNN이 맡는다. 웹에서는 lib/propose.ts 규칙 기반 방식 대신 쓴다.

학습 사진: 박스가 빠짐없는 학식 val (kentech_labels.csv + kentech_other_boxes.csv).
train 사진은 메뉴 클래스 음식만 박스가 있어서(사진당 3.8칸, val 7.3칸) 그대로 넣으면 빠진 반찬을 배경으로 배운다 → 아직 안 쓴다.

    python train_det.py cv      # val 날짜 묶음 4분할 교차검증 (설정 고르기, test 안 봄)
    python train_det.py train   # val 전체로 학습 → runs/det/ssd.pt
    python train_det.py test    # test 한 번만: 재현율·정밀도, 밝기·JPEG 흔들림
    python train_det.py export  # web/public/models/food_det.onnx + food_det.json (앵커, 후처리 값)
"""
import csv
import io
import json
import random
import statistics
import sys
import time
from functools import partial
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageEnhance, ImageOps
from torchvision.models import detection
from torchvision.models.detection.ssdlite import SSDLiteClassificationHead
from torchvision.transforms.functional import to_tensor

HERE = Path(__file__).parent
DATA = HERE.parent / "data"
sys.path[:0] = [str(HERE.parent / "menu_cnn"), str(DATA)]
from label_tool import load_items  # noqa: E402
from prepare_dataset import date_split  # noqa: E402

PHOTOS = DATA / "kentech_photos/instagram_screenshots/food_only_500"
WEB = HERE.parents[1] / "web/public/models"
RUN = HERE / "runs/det"
EPOCHS, BATCH, LR = 40, 4, 3e-4
SCORE = 0.5  # cv에서 고름: 재현율 87.7% / 정밀도 87.7%가 만나는 곳
LONG = 384  # 학습 사진을 미리 줄여 두는 크기 (모델 입력은 어차피 320×320으로 늘인다)
dev = torch.device("mps" if torch.backends.mps.is_available() else "cpu")


def boxes() -> dict[str, list[list[float]]]:
    """사진 → [x1,y1,x2,y2] 비율 박스 (메뉴 이름은 안 쓴다)."""
    out: dict[str, list[list[float]]] = {}
    for f in ["kentech_labels.csv", "kentech_other_boxes.csv"]:
        for r in csv.DictReader(open(DATA / f, encoding="utf-8")):
            if r["x"]:
                x, y, w, h = (float(r[k]) for k in "xywh")
                out.setdefault(r["file"], []).append([x, y, x + w, y + h])
    return out


def split_files(split: str):
    labels = json.loads((WEB / "menu_cnn.labels.json").read_text(encoding="utf-8"))["labels"]
    items = {it["file"]: it for it in load_items(PHOTOS, labels)}
    truth = boxes()
    files = sorted(f for f in truth if f in items and date_split(items[f]["group"]) == split)
    return files, {f: items[f]["group"] for f in files}, truth


def load(f: str) -> Image.Image:
    im = ImageOps.exif_transpose(Image.open(PHOTOS / f)).convert("RGB")
    s = LONG / max(im.size)
    return im.resize((round(im.width * s), round(im.height * s)), Image.BILINEAR)


def model():
    m = detection.ssdlite320_mobilenet_v3_large(weights="COCO_V1")
    ch = [m.head.classification_head.module_list[i][0][0].in_channels for i in range(6)]
    m.head.classification_head = SSDLiteClassificationHead(
        ch, m.anchor_generator.num_anchors_per_location(), 2, partial(torch.nn.BatchNorm2d, eps=0.001, momentum=0.03)
    )
    m.detections_per_img = 30
    return m


def jpeg(im: Image.Image, q: int) -> Image.Image:
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=q)
    return Image.open(buf).convert("RGB")


def augment(im: Image.Image) -> Image.Image:
    """폰 사진마다 다른 밝기·색·압축에 흔들리지 않게 (규칙 기반 방식의 약점)."""
    im = ImageEnhance.Brightness(im).enhance(random.uniform(0.75, 1.25))
    im = ImageEnhance.Contrast(im).enhance(random.uniform(0.8, 1.2))
    im = ImageEnhance.Color(im).enhance(random.uniform(0.8, 1.2))
    return jpeg(im, random.randint(50, 95)) if random.random() < 0.5 else im


def fit(files, imgs, truth):
    torch.manual_seed(0)
    random.seed(0)
    m = model().to(dev).train()
    opt = torch.optim.AdamW(m.parameters(), lr=LR, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, EPOCHS)
    files = list(files)
    for _ in range(EPOCHS):
        random.shuffle(files)
        for i in range(0, len(files), BATCH):
            if len(files[i : i + BATCH]) < 2:
                continue  # 배치 정규화는 한 장짜리 배치에서 못 돈다 (93장이면 마지막 1장)
            xs, ts = [], []
            for f in files[i : i + BATCH]:
                im, flip = augment(imgs[f]), random.random() < 0.5
                b = torch.tensor(truth[f], dtype=torch.float32) * torch.tensor([im.width, im.height] * 2)
                if flip:
                    im = ImageOps.mirror(im)
                    b[:, [0, 2]] = im.width - b[:, [2, 0]]
                xs.append(to_tensor(im).to(dev))
                ts.append({"boxes": b.to(dev), "labels": torch.ones(len(b), dtype=torch.int64, device=dev)})
            loss = sum(m(xs, ts).values())
            opt.zero_grad()
            loss.backward()
            opt.step()
        sched.step()
    return m.eval()


@torch.no_grad()
def detect(m, im: Image.Image) -> list[tuple[list[float], float]]:
    r = m([to_tensor(im).to(dev)])[0]
    wh = torch.tensor([im.width, im.height] * 2)
    return [(b.tolist(), float(s)) for b, s in zip(r["boxes"].cpu() / wh, r["scores"].cpu())]


def iou(a, b):
    i = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


def match(pred, truth, t=0.5) -> int:
    """lib/propose.ts matchCount와 같은 탐욕 매칭: IoU 큰 쌍부터 1:1."""
    pairs = sorted(((iou(p, g), i, j) for i, p in enumerate(pred) for j, g in enumerate(truth)), reverse=True)
    used_p, used_g = set(), set()
    for v, i, j in pairs:
        if v >= t and i not in used_p and j not in used_g:
            used_p.add(i)
            used_g.add(j)
    return len(used_g)


def report(name, dets, truth, th=SCORE):
    T = P = H = 0
    for f, d in dets.items():
        p = [b for b, s in d if s >= th]
        T, P, H = T + len(truth[f]), P + len(p), H + match(p, truth[f])
    print(f"{name} score≥{th}: 재현율 {H / T:.1%} 정밀도 {H / max(P, 1):.1%} (정답 {T}칸, 제안 {P}칸)")
    return H / T, H / max(P, 1)


def cv():
    files, group, truth = split_files("val")
    imgs = {f: load(f) for f in files}
    gs = sorted(set(group.values()))
    random.Random(0).shuffle(gs)
    fold = {g: i % 4 for i, g in enumerate(gs)}
    dets = {}
    for k in range(4):
        m = fit([f for f in files if fold[group[f]] != k], imgs, truth)
        dets |= {f: detect(m, imgs[f]) for f in files if fold[group[f]] == k}
    for th in [0.3, 0.4, 0.5, 0.6, 0.7]:
        report("cv", dets, truth, th)


def train():
    files, _, truth = split_files("val")
    m = fit(files, {f: load(f) for f in files}, truth)
    RUN.mkdir(parents=True, exist_ok=True)
    torch.save(m.state_dict(), RUN / "ssd.pt")
    print(f"저장: {RUN / 'ssd.pt'} (val {len(files)}장)")


def trained():
    m = model()
    m.load_state_dict(torch.load(RUN / "ssd.pt", map_location="cpu"))
    return m.to(dev).eval()


def test():
    files, _, truth = split_files("test")
    m, imgs = trained(), {f: load(f) for f in files}
    counts, ms = {}, []
    for cond, fx in [("원본", lambda im: im), ("밝기 -15%", lambda im: ImageEnhance.Brightness(im).enhance(0.85)), ("JPEG 75", lambda im: jpeg(im, 75))]:
        dets = {}
        for f in files:
            t = time.perf_counter()
            dets[f] = detect(m, fx(imgs[f]))
            ms.append((time.perf_counter() - t) * 1000)
            counts.setdefault(f, {})[cond] = sum(s >= SCORE for _, s in dets[f])
        report(f"test {cond}", dets, truth)
    for cond in ["밝기 -15%", "JPEG 75"]:
        print(f"{cond}: 박스 수 바뀐 사진 {sum(c[cond] != c['원본'] for c in counts.values())}/{len(files)}")
    print(f"추론 중앙값 {statistics.median(ms):.0f}ms ({dev})")


class Raw(torch.nn.Module):
    """웹용: 정규화한 320×320 → 앵커별 상자 보정값과 음식 확률. 상자 복원·NMS는 lib/detect.ts가 한다
    (onnxruntime-web에서 NMS 연산자 지원이 들쭉날쭉해서 그래프에 넣지 않는다)."""

    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, x):
        feats = list(self.m.backbone(x).values())
        h = self.m.head(feats)
        return h["bbox_regression"], torch.softmax(h["cls_logits"], -1)[..., 1]


@torch.no_grad()
def export():
    m = trained().cpu()
    x = torch.rand(1, 3, 320, 320)
    images, _ = m.transform([x[0]])
    feats = list(m.backbone(images.tensors).values())
    anchors = m.anchor_generator(images, feats)[0]  # [N,4] 320×320 픽셀 x1,y1,x2,y2
    norm = (x - 0.5) / 0.5  # SSDLite transform: mean 0.5 std 0.5, 320×320로 늘임
    path = WEB / "food_det.onnx"
    raw = Raw(m).eval()  # export가 끝나면 원래 모드로 돌려놓으므로 감싼 모듈도 eval이어야 한다
    torch.onnx.export(raw, norm, path, input_names=["image"], output_names=["deltas", "scores"], opset_version=17, dynamo=False)
    meta = {
        "model_version": f"food_det@{time.strftime('%Y-%m-%d')}",
        "size": 320,
        "score": SCORE,
        "nms": m.nms_thresh,
        "weights": list(m.box_coder.weights),
        "max": m.detections_per_img,
        "anchors": [round(v, 3) for v in anchors.flatten().tolist()],
    }
    (WEB / "food_det.json").write_text(json.dumps(meta), encoding="utf-8")
    # 확인: 내보낸 ONNX 점수가 PyTorch와 같아야 한다
    import onnxruntime as ort

    d, s = ort.InferenceSession(str(path)).run(None, {"image": norm.numpy()})
    rd, rs = raw(norm)
    diff = max(np.abs(d - rd.numpy()).max(), np.abs(s - rs.numpy()).max())
    print(f"ONNX {path} ({path.stat().st_size / 1e6:.1f} MB), 앵커 {len(anchors)}개, max |diff| {diff:.1e}")
    assert diff < 1e-3, "PyTorch와 ONNX 출력이 다름"


if __name__ == "__main__":
    {"cv": cv, "train": train, "test": test, "export": export}[sys.argv[1]]()
