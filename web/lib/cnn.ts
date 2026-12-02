// 브라우저 전용. 팀이 학습한 메뉴 분류 CNN(MobileNetV3)으로 잘린 음식 영역의 메뉴 후보를 고른다 (MODEL_SPEC 6).
// 모델 계약: 입력 "image" float32 [N, 3, 224, 224], 출력 "logits" float32 [N, C]. 클래스 순서와 τ는 labels.json에 있다.
import { loadOrt } from "@/lib/ort";
import { MODEL_INPUT } from "@/lib/tray";

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
const PLANE = MODEL_INPUT * MODEL_INPUT;

export type Candidate = { classId: number; name: string; prob: number };
/** confident: top-1 확률 ≥ τ → 기본 선택. 아니면 "확인 필요" */
export type Prediction = { top3: Candidate[]; confident: boolean };
// menu_prior: 오늘 식단표가 있을 때 쓰는 설정 (ml/menu_cnn/prior_eval.py가 학식 val로 고름). 모델을 다시 내보내면 다시 잰다.
type Meta = { model_version: string; labels: string[]; threshold: number; menu_prior?: { alpha: number; threshold: number; tta: boolean } };
/** 식단표 가산점: ids에 있는 클래스의 logit에 log(alpha)를 더한다. 식단표 밖 클래스도 남겨서 별칭이 빠져도 정답이 사라지지 않는다. */
export type Boost = { ids: Set<number>; alpha: number };

/** 224×224 RGBA 픽셀 → CHW float32 + ImageNet 정규화 (MODEL_SPEC 6.1 4~5단계). out[offset]부터 채운다. flip이면 좌우 반전. */
export function normalizeInto(rgba: ArrayLike<number>, out: Float32Array, offset = 0, flip = false) {
  for (let i = 0; i < PLANE; i++) {
    const col = i % MODEL_INPUT;
    const s = flip ? i - col + MODEL_INPUT - 1 - col : i;
    for (let c = 0; c < 3; c++) out[offset + c * PLANE + i] = (rgba[s * 4 + c] / 255 - MEAN[c]) / STD[c];
  }
}

/** logits 한 줄 → softmax 확률이 높은 순서로 k개 */
export function topK(logits: ArrayLike<number>, labels: string[], k = 3, boost?: Boost): Candidate[] {
  const v = Array.from(logits, (x, i) => (boost?.ids.has(i) ? x + Math.log(boost.alpha) : x));
  const max = Math.max(...v); // 큰 값에서 exp가 넘치지 않게 뺀다
  const exp = v.map((x) => Math.exp(x - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  return exp
    .map((e, classId) => ({ classId, name: labels[classId], prob: e / sum }))
    .sort((a, b) => b.prob - a.prob)
    .slice(0, k);
}

let loaded: Promise<{ meta: Meta; run: (x: Float32Array, n: number) => Promise<Float32Array> } | null> | null = null;

/** 모델을 한 번만 불러온다. 사진을 고를 때 미리 불러 두면 영역을 그리는 동안 받는다. 실패하면 null. */
export function loadCnn() {
  loaded ??= (async () => {
    const res = await fetch("/models/menu_cnn.labels.json");
    if (!res.ok) return null;
    const meta: Meta = await res.json();
    const ort = await loadOrt();
    const session = await ort.InferenceSession.create("/models/menu_cnn.onnx");
    let queue: Promise<unknown> = Promise.resolve(); // 한 세션에서 run이 겹치지 않게 차례로 돌린다
    const run = (x: Float32Array, n: number) => {
      const out = queue.then(() => session.run({ image: new ort.Tensor("float32", x, [n, 3, MODEL_INPUT, MODEL_INPUT]) }));
      queue = out.catch(() => {});
      return out.then((o) => o.logits.data as Float32Array);
    };
    return { meta, run };
  })().catch((e) => {
    console.warn("CNN 로드 실패, 수동 선택 사용", e);
    return null;
  });
  return loaded;
}

/**
 * 잘린 영역(cropRegion의 224×224 캔버스)들을 한 번에 추론한다. 모델이 없으면 null.
 * menuClassIds: 오늘 이 끼니 식단표의 클래스. 있으면 식단표 가산점 + 좌우 반전 평균(TTA) + 그 설정의 τ를 쓴다.
 */
export async function predict(
  crops: HTMLCanvasElement[],
  menuClassIds: number[] = [],
): Promise<{ modelVersion: string; predictions: Prediction[] } | null> {
  const model = await loadCnn();
  if (!model || !crops.length) return null;
  const { meta, run } = model;
  const prior = menuClassIds.length ? meta.menu_prior : undefined;
  const n = crops.length;
  const copies = prior?.tta ? 2 : 1; // 반전본은 뒤쪽 n칸에 둔다
  const x = new Float32Array(copies * n * 3 * PLANE);
  crops.forEach((c, i) => {
    const px = c.getContext("2d")!.getImageData(0, 0, MODEL_INPUT, MODEL_INPUT).data;
    normalizeInto(px, x, i * 3 * PLANE);
    if (copies === 2) normalizeInto(px, x, (n + i) * 3 * PLANE, true);
  });
  const logits = await run(x, copies * n);
  const C = meta.labels.length;
  if (logits.length !== copies * n * C) throw new Error(`labels.json 클래스 ${C}개와 모델 출력 크기가 다름`);
  const boost = prior && { ids: new Set(menuClassIds), alpha: prior.alpha };
  return {
    modelVersion: meta.model_version,
    predictions: crops.map((_, i) => {
      let row = logits.subarray(i * C, (i + 1) * C);
      if (copies === 2) row = row.map((v, j) => (v + logits[(n + i) * C + j]) / 2);
      const top3 = topK(row, meta.labels, 3, boost);
      return { top3, confident: top3[0].prob >= (prior?.threshold ?? meta.threshold) };
    }),
  };
}
