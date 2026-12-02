"""식단표 사전확률·좌우 반전 TTA가 정확도를 얼마나 올리는지 학식 사진으로 잰다 (MODEL_SPEC 5절 보강).

식단표는 인스타 캡션(그 끼니 메뉴 전체)으로 흉내 낸다. 캡션에 나온 클래스 = label_tool.load_items의 hints.
점수 = logit + log(α) × [식단표에 있는 클래스]. α=inf는 식단표 밖 클래스를 뺀다(식단표가 비면 그대로 둔다).
선택은 val로만 한다. test는 고른 설정으로 마지막에 한 번만 돌린다.

    ../.venv/bin/python prior_eval.py --photos ../data/kentech_photos/instagram_screenshots/food_only_500
    ../.venv/bin/python prior_eval.py --photos ... --split test --alpha 10 --tta --tau 0.6
    ../.venv/bin/python prior_eval.py --photos ... --other               # 클래스 밖 박스를 넣고 τ만 다시 고른다 (val)
    ../.venv/bin/python prior_eval.py --photos ... --other --split test  # val에서 고른 τ로 한 번
"""
import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "data"))
from label_tool import load_items, read_labels  # noqa: E402
from prepare_dataset import date_split  # noqa: E402
from train import MEAN, STD, Letterbox  # noqa: E402

MODELS = HERE.parents[1] / "web" / "public" / "models"
ALPHAS = [1, 2, 5, 10, 30, math.inf]
TAUS = np.round(np.arange(0.30, 0.951, 0.05), 2)
LABELS = HERE.parent / "data" / "kentech_labels.csv"
OTHER = HERE.parent / "data" / "kentech_other_boxes.csv"  # 라벨에서 빠졌던 박스. 이름이 클래스가 아니면 클래스 밖
SAME = {"쌀밥": "잡곡밥"}  # 기존 라벨은 학식 밥을 흰밥까지 잡곡밥으로 붙였다


def load(photos: Path, split: str, classes: list[str], path: Path = LABELS):
    """정답 박스를 prepare_dataset.kentech와 같은 floor/ceil 규칙으로 잘라 정규화한 배열, 정답(클래스 밖 = -1), 식단표 마스크."""
    labels = read_labels(path)
    idx = {c: i for i, c in enumerate(classes)}
    lb, mean, std = Letterbox(), np.array(MEAN, np.float32), np.array(STD, np.float32)
    xs, ys, masks = [], [], []
    for it in load_items(photos, classes):
        regions = [g for g in labels.get(it["file"], []) if g["menu"] in idx or path != LABELS]
        if date_split(it["group"]) != split or not regions:
            continue
        img = ImageOps.exif_transpose(Image.open(photos / it["file"])).convert("RGB")
        W, H = img.size
        menu = np.zeros(len(classes), bool)
        menu[[idx[c] for c in it["hints"]]] = True
        for g in regions:
            box = (math.floor(g["x"] * W), math.floor(g["y"] * H),
                   min(W, math.ceil((g["x"] + g["w"]) * W)), min(H, math.ceil((g["y"] + g["h"]) * H)))
            a = (np.asarray(lb(img.crop(box)), np.float32) / 255 - mean) / std
            xs.append(a.transpose(2, 0, 1))
            ys.append(idx.get(SAME.get(g["menu"], g["menu"]), -1))
            masks.append(menu)
    return np.stack(xs), np.array(ys), np.stack(masks)


def run(x: np.ndarray) -> np.ndarray:
    s = ort.InferenceSession(str(MODELS / "menu_cnn.onnx"), providers=["CPUExecutionProvider"])
    return np.concatenate([s.run(None, {"image": x[i:i + 64]})[0] for i in range(0, len(x), 64)])


def score(logits: np.ndarray, menu: np.ndarray, alpha: float) -> np.ndarray:
    if math.isinf(alpha):
        keep = menu | ~menu.any(1, keepdims=True)
        return np.where(keep, logits, -np.inf)
    return logits + math.log(alpha) * menu


def metrics(s: np.ndarray, y: np.ndarray) -> dict:
    top = np.argsort(-s, 1)[:, :3]
    p = np.exp(s - s.max(1, keepdims=True))
    p /= p.sum(1, keepdims=True)
    hit = top[:, 0] == y
    out = {"top1": float(hit.mean()), "top3": float((top == y[:, None]).any(1).mean())}
    for t in TAUS:
        cov = p.max(1) >= t
        out[f"tau{t:.2f}"] = (float(cov.mean()), float(hit[cov].mean()) if cov.any() else 1.0)  # (Coverage, Precision)
    return out


def pick_tau(m: dict, min_precision=0.95) -> float:
    """HANDOFF의 τ 규칙: Precision ≥ 95% 중 Coverage 최대. 95%에 닿는 τ가 없으면 Precision 최대."""
    ok = [(m[f"tau{t:.2f}"][0], t) for t in TAUS if m[f"tau{t:.2f}"][1] >= min_precision]
    return float(max(ok)[1]) if ok else float(max(TAUS, key=lambda t: m[f"tau{t:.2f}"][1]))


def ood_metrics(s: np.ndarray, y: np.ndarray) -> dict:
    """τ별 (클래스 안 자동 선택률, 클래스 밖까지 넣은 정밀도, 클래스 밖 자동 선택률). 클래스 밖은 자동 선택되면 무조건 오답."""
    p = np.exp(s - s.max(1, keepdims=True))
    p /= p.sum(1, keepdims=True)
    hit, inside = s.argmax(1) == y, y >= 0
    out = {"top1": float(hit[inside].mean())}
    for t in TAUS:
        auto = p.max(1) >= t
        out[f"tau{t:.2f}"] = (float(auto[inside].mean()), float(hit[auto].mean()) if auto.any() else 1.0, float(auto[~inside].mean()))
    return out


def other(a, classes: list[str]):
    """클래스 밖 박스를 오답으로 넣어 τ를 고른다. α·TTA는 배포 설정(labels.json menu_prior) 그대로, 식단표 없을 때는 모델 단독."""
    prior = json.loads((MODELS / "menu_cnn.labels.json").read_text(encoding="utf-8"))["menu_prior"]
    parts = [load(a.photos, a.split, classes), load(a.photos, a.split, classes, OTHER)]
    x, y, menu = (np.concatenate(v) for v in zip(*parts))
    plain = run(x)
    lg = (plain + run(x[..., ::-1].copy())) / 2 if prior["tta"] else plain
    print(f"{a.split}: 클래스 안 {(y >= 0).sum()}칸 (빠졌던 박스 {(parts[1][1] >= 0).sum()}칸 포함), 클래스 밖 {(y < 0).sum()}칸")
    chosen = HERE / "runs" / "prior_eval_other_val.json"
    picked = json.loads(chosen.read_text(encoding="utf-8"))["choice"] if a.split == "test" else {}
    res = {"n_in": int((y >= 0).sum()), "n_out": int((y < 0).sum()), "choice": {}}
    for key, s in [("plain", plain), ("menu", score(lg, menu, prior["alpha"]))]:
        m = ood_metrics(s, y)
        print(f"[{'모델 단독' if key == 'plain' else '식단표 α=' + str(prior['alpha'])}] 클래스 안 top-1 {m['top1']:.1%}")
        print(f"{'τ':>5} | 클래스 안 자동 | 클래스 밖 자동 | 정밀도")
        for t in TAUS:
            c, pr, o = m[f"tau{t:.2f}"]
            print(f"{t:5.2f} | {c:13.1%} | {o:13.1%} | {pr:6.1%}")
        tau = picked[key] if picked else pick_tau(m)
        c, pr, o = m[f"tau{tau:.2f}"]
        print(f"→ τ={tau}: 클래스 안 자동 {c:.1%}, 클래스 밖 자동 {o:.1%}, 정밀도 {pr:.1%}\n")
        res[key], res["choice"][key] = m, tau
    out = HERE / "runs" / f"prior_eval_other_{a.split}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--photos", type=Path, required=True)
    ap.add_argument("--split", default="val", choices=["val", "test"])
    ap.add_argument("--alpha", type=float, help="test 전용: val에서 고른 α (inf 가능)")
    ap.add_argument("--tta", action="store_true", help="test 전용: 좌우 반전 평균")
    ap.add_argument("--tau", type=float, help="test 전용: val에서 고른 τ")
    ap.add_argument("--other", action="store_true", help="클래스 밖 박스(kentech_other_boxes.csv)를 넣고 τ만 고른다")
    a = ap.parse_args()
    classes = json.loads((MODELS / "menu_cnn.labels.json").read_text(encoding="utf-8"))["labels"]
    if a.other:
        return other(a, classes)
    x, y, menu = load(a.photos, a.split, classes)
    plain = run(x)
    flip = (plain + run(x[..., ::-1].copy())) / 2
    in_menu = menu[np.arange(len(y)), y]
    print(f"{a.split}: {len(y)}칸, 정답이 식단표(캡션)에 있는 칸 {in_menu.mean():.1%}, 식단표 평균 {menu.sum(1).mean():.1f}개 클래스")
    res = {"n": int(len(y)), "answer_in_menu": float(in_menu.mean())}

    if a.split == "test":
        if a.alpha is None or a.tau is None:
            ap.error("test는 val에서 고른 --alpha, --tau를 넣어야 한다")
        for name, s, tau in [("모델 단독", plain, 0.45), ("식단표 사용", score(flip if a.tta else plain, menu, a.alpha), a.tau)]:
            m = metrics(s, y)
            cov, prec = m[f"tau{tau:.2f}"]
            print(f"{name}: top-1 {m['top1']:.1%}  top-3 {m['top3']:.1%}  τ {tau}: Coverage {cov:.1%} Precision {prec:.1%}")
            res[name] = m
    else:
        print(f"{'α':>6} | {'top-1':>6} {'top-3':>6} | TTA {'top-1':>6} {'top-3':>6}")
        best = {}
        for alpha in ALPHAS:
            row = [metrics(score(lg, menu, alpha), y) for lg in (plain, flip)]
            print(f"{alpha:>6} | {row[0]['top1']:6.1%} {row[0]['top3']:6.1%} | TTA {row[1]['top1']:6.1%} {row[1]['top3']:6.1%}")
            for tta, m in zip((False, True), row):
                key = (m["top3"], m["top1"])
                if tta not in best or key > best[tta][0]:
                    best[tta] = (key, alpha, m)
            res[str(alpha)] = {"plain": row[0], "tta": row[1]}
        use_tta = best[True][0][0] - best[False][0][0] >= 0.005  # TTA는 top-3 +0.5%p 이상일 때만
        _, alpha, m = best[use_tta]
        tau = pick_tau(m)
        cov, prec = m[f"tau{tau:.2f}"]
        print(f"선택: α={alpha} TTA={'사용' if use_tta else '안 씀'} → top-1 {m['top1']:.1%} top-3 {m['top3']:.1%}, "
              f"τ={tau}: Coverage {cov:.1%} Precision {prec:.1%}")
        res["choice"] = {"alpha": alpha, "tta": use_tta, "tau": tau}
    out = HERE / "runs" / f"prior_eval_{a.split}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(res, ensure_ascii=False, indent=1, default=str), encoding="utf-8")


if __name__ == "__main__":
    main()
