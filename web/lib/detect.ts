// 음식 영역 검출기 (ml/detector/train_det.py가 학습·내보냄). "음식" 한 클래스만 찾고, 메뉴 이름은 cnn.ts가 맡는다.
// 모델은 앵커별 상자 보정값과 음식 확률만 낸다. 상자 복원과 NMS는 여기서 한다 (torchvision SSD 후처리와 같은 식).
import { loadOrt } from "@/lib/ort";
import { photoPixels, proposeBoxes, type Box, type Proposal } from "@/lib/propose";

export type DetMeta = { model_version: string; size: number; score: number; nms: number; weights: number[]; max: number; anchors: number[] };

const CLAMP = Math.log(1000 / 16); // torchvision BoxCoder bbox_xform_clip
const MIN_SIDE = 0.04; // tray.ts MIN_SIZE와 같다: 이보다 좁은 칸은 음식이 안 보인다

const iou = (a: number[], b: number[]) => {
  const i = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i);
};

/** 모델 출력 → 사진 비율 박스 (점수 높은 순). deltas: [N*4], scores: [N] 음식 확률 */
export function decode(deltas: ArrayLike<number>, scores: ArrayLike<number>, meta: DetMeta): Box[] {
  const { anchors: A, weights: [wx, wy, ww, wh], size: S } = meta;
  const cand: { b: number[]; s: number }[] = [];
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] < meta.score) continue;
    const aw = A[4 * i + 2] - A[4 * i], ah = A[4 * i + 3] - A[4 * i + 1];
    const cx = A[4 * i] + aw / 2 + (deltas[4 * i] / wx) * aw;
    const cy = A[4 * i + 1] + ah / 2 + (deltas[4 * i + 1] / wy) * ah;
    const w = Math.exp(Math.min(deltas[4 * i + 2] / ww, CLAMP)) * aw;
    const h = Math.exp(Math.min(deltas[4 * i + 3] / wh, CLAMP)) * ah;
    const c = (v: number) => Math.min(1, Math.max(0, v / S));
    cand.push({ b: [c(cx - w / 2), c(cy - h / 2), c(cx + w / 2), c(cy + h / 2)], s: scores[i] });
  }
  cand.sort((p, q) => q.s - p.s);
  const keep: number[][] = [];
  for (const { b } of cand) {
    if (keep.length >= meta.max) break;
    if (b[2] - b[0] < MIN_SIDE || b[3] - b[1] < MIN_SIDE) continue;
    if (keep.every((k) => iou(k, b) <= meta.nms)) keep.push(b);
  }
  return keep.map(([x1, y1, x2, y2]) => ({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 }));
}

let loaded: Promise<{ meta: DetMeta; run: (x: Float32Array) => Promise<Box[]> } | null> | null = null;

/** 검출기를 한 번만 불러온다 (8.8MB). 실패하면 null → 규칙 기반 방식을 쓴다. */
export function loadDetector() {
  loaded ??= (async () => {
    const res = await fetch("/models/food_det.json");
    if (!res.ok) return null;
    const meta: DetMeta = await res.json();
    const ort = await loadOrt();
    const session = await ort.InferenceSession.create("/models/food_det.onnx");
    const run = async (x: Float32Array) => {
      const o = await session.run({ image: new ort.Tensor("float32", x, [1, 3, meta.size, meta.size]) });
      return decode(o.deltas.data as Float32Array, o.scores.data as Float32Array, meta);
    };
    return { meta, run };
  })().catch((e) => {
    console.warn("검출기 로드 실패, 규칙 기반 칸 찾기 사용", e);
    return null;
  });
  return loaded;
}

/** 사진을 모델 입력(가로세로를 늘여 size×size, 값은 (v/255−0.5)/0.5, CHW)으로 바꾼다 */
function toInput(image: ImageBitmap, size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, size, size);
  const px = ctx.getImageData(0, 0, size, size).data;
  const n = size * size, x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = px[4 * i + c] / 127.5 - 1;
  return x;
}

/** 사진의 음식 칸. 검출기가 없거나 못 찾으면 규칙 기반(lib/propose.ts)으로, 그것도 못 찾으면 기본 배치로 */
export async function findFoodRegions(image: ImageBitmap): Promise<Proposal> {
  try {
    const det = await loadDetector();
    const boxes = det ? await det.run(toInput(image, det.meta.size)) : [];
    if (boxes.length) return { boxes, source: "model" };
  } catch (e) {
    console.warn("검출기 실행 실패, 규칙 기반 칸 찾기 사용", e);
  }
  return proposeBoxes(photoPixels(image));
}
