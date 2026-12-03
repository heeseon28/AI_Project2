// 사진을 올리면 음식 칸 박스를 먼저 그려 준다. 학습한 모델이 아니라 규칙 기반 영상 처리다.
// A. 식판 바닥(매끈하고 색이 고른 곳)과 다른 픽셀을 음식으로 보고, 덩어리마다 박스를 만든다.
// B. A가 박스를 못 찾으면 학식 사진 라벨(kentech_labels.csv)에서 자주 나온 칸 배치를 깔아 준다.
// 어느 쪽이든 사용자가 옮기고 지우고 더 그린다. 나중에 학습한 검출 모델이 생기면 proposeBoxes 자리만 바꾼다.

export type Box = { x: number; y: number; w: number; h: number }; // 사진 크기 대비 비율 (0~1), tray.ts Region과 같은 단위
export type Pixels = { data: ArrayLike<number>; width: number; height: number }; // RGBA, ImageData와 같은 모양
export type Proposal = { boxes: Box[]; source: "model" | "auto" | "template" };

export type ProposeOptions = {
  /** 식판 바닥색과의 Lab 거리(ΔE)가 이보다 크면 음식 후보 */
  color: number;
  /** 5×5 밝기 표준편차가 이보다 크면(질감이 있으면) 음식 후보 */
  texture: number;
  /** 식판 윗면으로 볼 수 있는 질감 상한. 식판 표면의 잔무늬·사진 잡음은 음식 질감 기준(texture)보다 클 수 있다 */
  bgTexture: number;
  /** 바닥색으로 볼 매끈한 픽셀 색 묶음 수 (스테인리스의 밝은 면·그늘을 같이 잡으려고 여러 개) */
  bgBins: number;
  /** 바닥색 묶음이 매끈한 픽셀 중 이 비율 이상일 때만 바닥색으로 쓴다 (사진 배경이 넓으면 식판 윗면 몫이 작다) */
  bgMinShare: number;
  /** 잡티를 지우는 열기 반지름(픽셀, 작업 크기 기준) */
  open: number;
  /** 한 음식의 조각을 잇는 닫기 반지름 */
  close: number;
  /** 붙은 반찬을 떼려고 덩어리를 최대 이만큼(픽셀) 깎아 본다. 이 두 배보다 가는 다리는 끊어진다. 0이면 안 뗀다 */
  split: number;
  /** 음식 픽셀을 나눌 색 묶음 수. 서로 다른 색의 반찬은 붙어 있어도 따로 박스가 된다. 1이면 색으로 안 나눈다 */
  colors: number;
  /** 색 묶음의 중심이 이보다 가까우면(ΔE, 밝기는 절반 무게) 같은 음식의 밝은 곳·그늘로 보고 합친다 */
  colorMerge: number;
  /** 바닥 번져 나가기: 이웃 픽셀과 색 차이(ΔE)가 이보다 작으면 같은 식판 면으로 본다 (조명 때문에 서서히 밝아지는 면) */
  grow: number;
  /** 식판 윗면과 색조(a,b) 차이가 이보다 작으면 식판색. 식판보다 어두운 식판색 덩어리는 빈 칸·벽·그늘로 보고 버린다 */
  grayChroma: number;
  /** 가로세로 비율이 이보다 길쭉한 덩어리는 칸 벽·테두리로 보고 버린다 */
  maxAspect: number;
  /** 음식 덩어리에 둘러싸인 이 넓이(사진 대비) 이하의 빈 곳은 음식으로 메운다 (밥 가운데 매끈한 곳) */
  holeArea: number;
  /** 사진 넓이 대비 이보다 작은 덩어리는 버린다 */
  minArea: number;
  /** 박스 수 상한. 넘으면 큰 것부터 남긴다 */
  maxBoxes: number;
};

// 학식 val 93장(675칸)에서 좌표 하강으로 고름 (합성 테스트를 깨는 bgTexture 8은 뺐다): IoU≥0.5 재현율 44.4% → 69.5%, 정밀도 69.0% → 71.9% (2026-12-02)
export const DEFAULT_PROPOSE: ProposeOptions = {
  color: 26,
  texture: 6,
  bgTexture: 6,
  bgBins: 7,
  bgMinShare: 0.02,
  open: 0,
  close: 0,
  split: 1,
  colors: 8,
  colorMerge: 8,
  grow: 3,
  grayChroma: 6,
  maxAspect: 3,
  holeArea: 0.02,
  minArea: 0.004,
  maxBoxes: 12,
};

/** 작업 크기: 긴 변 픽셀. 칸 위치만 찾으면 되므로 작게 돌려 휴대폰에서도 수십 ms 안에 끝낸다 */
export const WORK_SIZE = 192;
const STD_R = 2; // 질감(밝기 표준편차) 창 반지름: 5×5, 받은 사진 해상도 기준
const DARKER = 20; // 식판 윗면보다 이만큼(L) 어두운 식판색 덩어리는 빈 칸·그늘 (밥 칸은 10~15 어둡게 나온다)
const SPLIT_COVER = 0.6; // 떼어 낸 박스들이 원래 박스를 이만큼 채워야 붙은 반찬으로 보고 뗀다
const MIN_FILL = 0.2; // 이보다 엉성한 덩어리는 줄기·그물
const CORE_MARGIN = 6; // 밥 본체 = 덩어리 상위 25% 밝기 − 이것 이상 (테두리는 밥보다 15 넘게 어둡다)
const TRAY_FILL = 0.45; // 식판색 덩어리는 이만큼 꽉 차야 밥으로 본다
const TRAY_ASPECT = 2.5; // 식판색 덩어리가 이보다 길쭉하면 수저 칸
const MIN_SIDE = 0.04; // tray.ts MIN_SIZE와 같다: 이보다 좁은 박스는 음식이 안 보인다
const PAD = 0.005; // 가장자리의 흐린 픽셀이 빠지기 쉬워서 박스를 살짝 넓힌다

/**
 * B. 칸 배치 템플릿. 학식 인스타 사진 라벨에서 자주 나온 위치 (왼쪽 반찬 2칸·밥, 가운데 샐러드, 오른쪽 주찬·국).
 * 사진마다 배치가 달라 잘 맞지 않을 수 있다. A가 실패했을 때 "여기서부터 고쳐 쓰세요"용 출발점이다.
 */
export const TEMPLATE: Box[] = [
  { x: 0.04, y: 0.1, w: 0.25, h: 0.18 },
  { x: 0.04, y: 0.32, w: 0.24, h: 0.18 },
  { x: 0.04, y: 0.55, w: 0.3, h: 0.32 },
  { x: 0.31, y: 0.28, w: 0.26, h: 0.21 },
  { x: 0.58, y: 0.12, w: 0.28, h: 0.36 },
  { x: 0.49, y: 0.52, w: 0.38, h: 0.36 },
];

/** A 실패 시 B로 넘어간다. 박스는 큰 것부터. */
export function proposeBoxes(px: Pixels, opts: ProposeOptions = DEFAULT_PROPOSE): Proposal {
  const boxes = findFoodBoxes(px, opts);
  return boxes.length ? { boxes, source: "auto" } : { boxes: TEMPLATE.map((b) => ({ ...b })), source: "template" };
}

/** A. 음식 덩어리 박스. 못 찾으면 빈 배열 */
/** debug: 단계별 중간 영상(작업 크기)을 받아 보는 개발용 훅 */
export type Debug = (stage: string, W: number, H: number, v: ArrayLike<number>) => void;

export function findFoodBoxes(px: Pixels, opts: ProposeOptions = DEFAULT_PROPOSE, debug?: Debug): Box[] {
  if (!px.width || !px.height) return [];
  // 질감은 받은 해상도에서 잰다(밥알은 작업 크기에서는 뭉개진다). 나머지는 긴 변 WORK_SIZE 안팎으로 줄여서 한다
  const f = Math.max(1, Math.floor(Math.max(px.width, px.height) / WORK_SIZE));
  const hi = toLab(px);
  const { L, A, B, std, W, H } = shrink(hi.L, hi.A, hi.B, localStd(hi.L, px.width, px.height, STD_R), px.width, px.height, f);
  const n = W * H;

  // 바닥색: 매끈한 픽셀에서 가장 흔한 색 묶음들
  const refs = backgroundColors(L, A, B, std, opts);
  if (!refs.length) return [];

  // 식판 윗면: 사진 가장자리와 이어진 바닥색에서 매끈하게 번져 나간 곳 (한쪽만 밝은 스테인리스도 포함).
  // 칸 테두리 안에 갇힌 것은 식판과 색이 같아도(흰 밥) 여기 들지 않는다. 식판 윗면이 아닌 곳은 전부 음식 후보다
  const bg = growBackground(L, A, B, std, refs, W, H, opts);
  let mask: Uint8Array = bg.map((v) => (v ? 0 : 1));
  debug?.("std", W, H, std);
  debug?.("bg", W, H, bg);
  // 음식과 바닥의 경계에서는 질감 창이 바깥쪽 STD_R픽셀까지 번진다. 그만큼 깎아서 박스가 커지지 않게 한다
  mask = erode(mask, W, H, Math.ceil(STD_R / f));
  mask = erode(dilate(mask, W, H, opts.close), W, H, opts.close); // 닫기: 한 음식의 조각을 잇는다
  // 닫기가 칸 사이의 좁은 식판 윗면까지 메우면 모든 칸이 한 덩어리가 된다. 식판 윗면은 늘 경계로 남긴다
  for (let i = 0; i < n; i++) if (bg[i]) mask[i] = 0;
  mask = fillHoles(mask, W, H, opts.holeArea * n); // 밥 가운데처럼 매끈해서 빠진 곳을 메운다
  mask = dilate(erode(mask, W, H, opts.open), W, H, opts.open); // 열기: 바닥의 반사·잡티를 지운다
  debug?.("mask", W, H, mask);

  // 음식 픽셀을 색 묶음 번호(1부터)로 칠한다. 같은 번호끼리만 이어지므로 김치와 나물이 맞닿아도 나뉜다
  const colored = colorClusters(mask, L, A, B, W, H, opts);
  debug?.("colors", W, H, colored);
  const labels = new Int32Array(n);
  const minPx = opts.minArea * n;
  const all = components(colored, W, H, labels);
  // 바닥 무리(사진 배경, 식판 윗면)마다 평균 밝기·색조. 사진 전체에 색이 끼어 있어도(노란 조명) 식판·금속·밥은
  // 같은 색조이고 밝기만 다르다. 흰 배경과 크림색 식판을 한데 섞어 평균 내면 둘 다와 어긋나므로 따로 둔다
  const groups = new Map<number, { n: number; l: number; a: number; b: number }>();
  for (let i = 0; i < n; i++)
    if (bg[i]) {
      const g = groups.get(bg[i]) ?? { n: 0, l: 0, a: 0, b: 0 };
      g.n++; g.l += L[i]; g.a += A[i]; g.b += B[i];
      groups.set(bg[i], g);
    }
  const trays = groups.size
    ? [...groups.values()].map((g) => ({ l: g.l / g.n, a: g.a / g.n, b: g.b / g.n }))
    : [{ l: refs[0][0], a: refs[0][1], b: refs[0][2] }];
  // 덩어리마다 평균 밝기·색조. 식판 색조이고 식판보다 어두우면 빈 칸 바닥·금속 벽·그늘, 식판만큼 밝으면 밥이다
  const stat = all.map(() => ({ l: 0, a: 0, b: 0 }));
  for (let i = 0; i < n; i++) {
    const id = labels[i];
    if (!id) continue;
    const s = stat[id - 1];
    s.l += L[i];
    s.a += A[i];
    s.b += B[i];
  }
  const comps = all.flatMap((c, k) => {
    if (c.area < minPx) return [];
    // 채움률(넓이 ÷ 박스 넓이)이 낮은 덩어리는 칸 테두리를 따라 이어진 가는 줄기·그물이다.
    // 이런 덩어리의 박스는 식판 전체를 덮어 다른 박스를 모두 삼키므로 버린다. 음식은 뭉쳐 있다
    const fill = c.area / ((c.x1 + 1 - c.x0) * (c.y1 + 1 - c.y0));
    if (fill < MIN_FILL) return [];
    const s = stat[k];
    // 색조가 가장 가까운 바닥 무리와 비교한다
    const ca = s.a / c.area, cb = s.b / c.area;
    const tray = trays.reduce((m, t) => (Math.hypot(t.a - ca, t.b - cb) < Math.hypot(m.a - ca, m.b - cb) ? t : m));
    const trayHue = Math.hypot(tray.a - ca, tray.b - cb) < opts.grayChroma;
    // 식판색 덩어리: 밥(꽉 찬 덩어리)만 남긴다. 금속 테두리 그물은 엉성하고, 그늘진 빈 칸은 식판보다 훨씬 어둡다.
    // (밥 칸은 테두리가 섞여 평균이 식판보다 10~15 어둡게 나오므로 밝기 기준은 넉넉하게 둔다)
    if (!trayHue) return splitTouching(labels, W, c, k + 1, opts.split, minPx);
    if (s.l / c.area < tray.l - DARKER) return [];
    // 밥 덩어리에는 같은 색조의 금속 테두리가 붙어 옆 칸까지 이어지기도 한다. 테두리는 밥보다 어두우므로
    // 밝은 쪽 픽셀의 가장 큰 조각(밥 본체)만 쓴다. 그게 꽉 차 있고 길쭉하지 않아야 밥이다(수저 칸·테두리 그물 제외)
    const core = brightCore(labels, L, W, c, k + 1, CORE_MARGIN);
    if (!core || core.area < minPx) return [];
    const cw = core.x1 + 1 - core.x0, ch = core.y1 + 1 - core.y0;
    if (core.area / (cw * ch) < TRAY_FILL || Math.max(cw / ch, ch / cw) > TRAY_ASPECT) return [];
    return [core];
  });
  let boxes = comps
    .filter((c) => {
      const w = c.x1 + 1 - c.x0, h = c.y1 + 1 - c.y0;
      return Math.max(w / h, h / w) <= opts.maxAspect; // 칸 벽·테두리처럼 가늘고 긴 것은 버린다
    })
    .sort((a, b) => b.area - a.area)
    .map((c) => padBox({ x: c.x0 / W, y: c.y0 / H, w: (c.x1 + 1 - c.x0) / W, h: (c.y1 + 1 - c.y0) / H }))
    .filter((b) => b.w >= MIN_SIDE && b.h >= MIN_SIDE);
  boxes = mergeOverlapping(boxes);
  // 사진을 거의 다 덮는 박스 하나만 남았는데 다른 것도 있었다면 바닥을 음식으로 본 것: 실패로 본다
  if (boxes.length > 1 && boxes[0].w * boxes[0].h > 0.8) return [];
  return boxes.slice(0, opts.maxBoxes);
}

// ---- 색·질감 ----

function srgbToLinear(v: number) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const LIN = Array.from({ length: 256 }, (_, i) => srgbToLinear(i));
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);

/** sRGB → CIE Lab (D65) */
export function toLab(px: Pixels) {
  const n = px.width * px.height;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = LIN[px.data[i * 4]];
    const g = LIN[px.data[i * 4 + 1]];
    const b = LIN[px.data[i * 4 + 2]];
    const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    L[i] = 116 * fy - 16;
    A[i] = 500 * (fx - fy);
    B[i] = 200 * (fy - fz);
  }
  return { L, A, B };
}

/** 반지름 r 정사각형 창의 표준편차 (적분 영상) */
export function localStd(v: Float32Array, W: number, H: number, r: number) {
  const S = new Float64Array((W + 1) * (H + 1));
  const Q = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = (y + 1) * (W + 1) + x + 1;
      const t = v[y * W + x];
      S[k] = t + S[k - 1] + S[k - W - 1] - S[k - W - 2];
      Q[k] = t * t + Q[k - 1] + Q[k - W - 1] - Q[k - W - 2];
    }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
      const a = y0 * (W + 1), b = y1 * (W + 1);
      const cnt = (x1 - x0) * (y1 - y0);
      const s = S[b + x1] - S[b + x0] - S[a + x1] + S[a + x0];
      const q = Q[b + x1] - Q[b + x0] - Q[a + x1] + Q[a + x0];
      out[y * W + x] = Math.sqrt(Math.max(0, q / cnt - (s / cnt) ** 2));
    }
  return out;
}

/**
 * 식판 바닥 번져 나가기. 바닥색에 아주 가깝고 매끈하며 사진 가장자리와 이어진 픽셀에서 시작해, 매끈하고 이웃과 색 차이가 opts.grow보다 작은
 * 픽셀로 4방향으로 퍼진다. 음식 경계는 색이 갑자기 바뀌거나 질감이 있어 멈춘다.
 * 바닥보다 채도가 GROW_CHROMA 넘게 높은 곳으로는 안 퍼진다 (색 있는 국물·소스로 서서히 새지 않게).
 */
const GROW_CHROMA = 10;
const SPAN = 0.4; // 식판 윗면 덩어리의 박스는 사진의 이 비율 이상을 덮는다 (칸 하나는 이보다 작다)
export function growBackground(
  L: Float32Array, A: Float32Array, B: Float32Array, std: Float32Array,
  refs: readonly (readonly [number, number, number])[], W: number, H: number, opts: ProposeOptions,
) {
  const n = W * H;
  const bg = new Uint8Array(n);
  const stack = new Int32Array(n);
  let top = 0;
  // 픽셀마다 가장 가까운 바닥 후보색의 무리 번호(1부터). 같은 무리끼리만 이어서, 식판에 닿은 빨간 반찬이 식판 덩어리에 끼지 않게 한다.
  // 서로 가까운 후보색(조명 때문에 밝기만 조금 다른 식판 윗면, ΔE < color/2)은 한 무리로 묶는다.
  // 기준이 더 크면 흰 배경과 크림색 식판(ΔE 약 17)이 한 무리가 되어 식판색 판단이 흐려진다
  const group = refs.map((_, r) => r);
  const find = (r: number): number => (group[r] === r ? r : (group[r] = find(group[r])));
  for (let p = 0; p < refs.length; p++)
    for (let q = p + 1; q < refs.length; q++)
      if (Math.hypot(refs[p][0] - refs[q][0], refs[p][1] - refs[q][1], refs[p][2] - refs[q][2]) < opts.color / 2) group[find(q)] = find(p);
  const ref = new Uint8Array(n); // 가장 가까운 후보색 번호 (채도 상한 계산용)
  const seed = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (std[i] > opts.bgTexture) continue;
    let d = Infinity, k = 0;
    refs.forEach(([l, a, b], r) => {
      const v = Math.hypot(L[i] - l, A[i] - a, B[i] - b);
      if (v < d) { d = v; k = r + 1; }
    });
    if (d < opts.color / 2) {
      seed[i] = find(k - 1) + 1;
      ref[i] = k;
    }
  }
  // 시작점은 식판 윗면 덩어리만: 사진 가장자리에 닿았거나(식판·배경), 칸 사이를 그물처럼 지나 사진의 넓은 범위에 걸친 것.
  // 칸 안에 갇힌 같은 색(흰 밥)은 칸 하나 크기라 여기 들지 않는다. 둘 다 없으면 가장 큰 덩어리
  const lab = new Int32Array(n);
  const cs = components(seed, W, H, lab);
  let keep = cs.map(
    (c) => c.x0 === 0 || c.y0 === 0 || c.x1 === W - 1 || c.y1 === H - 1 || (c.x1 + 1 - c.x0) * (c.y1 + 1 - c.y0) >= SPAN * n,
  );
  if (!keep.some(Boolean) && cs.length) {
    const big = cs.reduce((m, c, k) => (c.area > cs[m].area ? k : m), 0);
    keep = cs.map((_, k) => k === big);
  }
  let maxChroma = 0; // 실제로 식판으로 뽑힌 색보다 채도가 GROW_CHROMA 넘게 높은 곳으로는 안 퍼진다
  for (let i = 0; i < n; i++)
    if (lab[i] && keep[lab[i] - 1]) {
      bg[i] = seed[i]; // 무리 번호를 그대로 적는다 (번져 나간 곳도 같은 번호)
      stack[top++] = i;
      maxChroma = Math.max(maxChroma, Math.hypot(refs[ref[i] - 1][1], refs[ref[i] - 1][2]));
    }
  maxChroma += GROW_CHROMA;
  while (top) {
    const i = stack[--top];
    const x = i % W;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
      if (j < 0 || j >= n || bg[j] || std[j] > opts.bgTexture) continue;
      if (Math.hypot(A[j], B[j]) > maxChroma) continue;
      if (Math.hypot(L[j] - L[i], A[j] - A[i], B[j] - B[i]) >= opts.grow) continue;
      bg[j] = bg[i];
      stack[top++] = j;
    }
  }
  return bg;
}

const CELL = 8; // Lab 색 묶음 한 칸 크기
export function backgroundColors(L: Float32Array, A: Float32Array, B: Float32Array, std: Float32Array, opts: ProposeOptions) {
  const bins = new Map<string, { n: number; l: number; a: number; b: number }>();
  let smooth = 0;
  for (let i = 0; i < L.length; i++) {
    if (std[i] > opts.bgTexture) continue;
    smooth++;
    const key = `${Math.floor(L[i] / CELL)},${Math.floor(A[i] / CELL)},${Math.floor(B[i] / CELL)}`;
    const s = bins.get(key) ?? { n: 0, l: 0, a: 0, b: 0 };
    s.n++;
    s.l += L[i];
    s.a += A[i];
    s.b += B[i];
    bins.set(key, s);
  }
  const ranked = [...bins.values()]
    .filter((s) => s.n >= opts.bgMinShare * smooth)
    .sort((p, q) => q.n - p.n)
    .map((s) => [s.l / s.n, s.a / s.n, s.b / s.n] as const);
  // 넓은 매끈한 색 몇 개를 바닥 후보로 둔다: 사진 배경(흰 책상), 식판 윗면(노란 조명이면 크림색), 밝은 면·그늘.
  // 색 있는 국물·밥도 후보가 될 수 있지만, growBackground가 사진 전체에 걸친 덩어리에서만 시작하므로 칸 안의 음식은 바닥이 되지 않는다
  return ranked.slice(0, opts.bgBins);
}

/** f×f 칸 평균으로 줄인다 (f=1이면 그대로). 질감도 칸 평균이다 */
export function shrink(L: Float32Array, A: Float32Array, B: Float32Array, std: Float32Array, w: number, h: number, f: number) {
  if (f === 1) return { L, A, B, std, W: w, H: h };
  const W = Math.floor(w / f), H = Math.floor(h / f);
  const out = [L, A, B, std].map(() => new Float32Array(W * H));
  const src = [L, A, B, std];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      for (let k = 0; k < 4; k++) {
        let s = 0;
        for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += src[k][(y * f + dy) * w + x * f + dx];
        out[k][y * W + x] = s / (f * f);
      }
  return { L: out[0], A: out[1], B: out[2], std: out[3], W, H };
}

/** 음식에 둘러싸여 사진 가장자리에 닿지 않는 maxPx 이하의 빈 곳을 음식으로 메운다 */
export function fillHoles(mask: Uint8Array, W: number, H: number, maxPx: number) {
  const inv = mask.map((v) => (v ? 0 : 1));
  const lab = new Int32Array(mask.length);
  const holes = components(inv, W, H, lab).map((c) => c.area <= maxPx && c.x0 > 0 && c.y0 > 0 && c.x1 < W - 1 && c.y1 < H - 1);
  const out = mask.slice();
  for (let i = 0; i < out.length; i++) if (lab[i] && holes[lab[i] - 1]) out[i] = 1;
  return out;
}

// ---- 색 묶음 ----

/**
 * 음식 픽셀(mask=1)을 k-평균으로 opts.colors개 색 묶음으로 나눠 번호(1부터)를 칠한 영상. 바닥은 0.
 * 밝기는 절반 무게로 본다(같은 음식의 그늘·반사로 갈라지지 않게). 가까운 묶음은 합치고, 3×3 다수결로 잡티를 지운다.
 * 시작점은 가장 먼 점 고르기라 같은 사진이면 늘 같은 결과다.
 */
export function colorClusters(mask: Uint8Array, L: Float32Array, A: Float32Array, B: Float32Array, W: number, H: number, opts: ProposeOptions) {
  const idx: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) idx.push(i);
  const out = new Uint8Array(mask.length);
  if (!idx.length || opts.colors <= 1) {
    for (const i of idx) out[i] = 1;
    return out;
  }
  // 3×3 평균색 (낱알·잡티 대신 그 자리의 색을 본다)
  const feat = (i: number) => {
    const x = i % W, y = (i - x) / W;
    let l = 0, a = 0, b = 0, c = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        l += L[j]; a += A[j]; b += B[j]; c++;
      }
    return [(0.5 * l) / c, a / c, b / c] as const;
  };
  const F = idx.map(feat);
  const d2 = (p: readonly number[], q: readonly number[]) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

  // 가장 먼 점 고르기로 시작점
  const mean = [0, 1, 2].map((k) => F.reduce((s, f) => s + f[k], 0) / F.length);
  const centers: number[][] = [];
  let far = 0;
  F.forEach((f, i) => { if (d2(f, mean) > d2(F[far], mean)) far = i; });
  centers.push([...F[far]]);
  const near = F.map((f) => d2(f, centers[0]));
  while (centers.length < opts.colors) {
    let k = 0;
    near.forEach((v, i) => { if (v > near[k]) k = i; });
    if (near[k] === 0) break;
    centers.push([...F[k]]);
    F.forEach((f, i) => (near[i] = Math.min(near[i], d2(f, centers[centers.length - 1]))));
  }
  const assign = new Uint8Array(F.length);
  for (let it = 0; it < 10; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    F.forEach((f, i) => {
      let best = 0;
      for (let c = 1; c < centers.length; c++) if (d2(f, centers[c]) < d2(f, centers[best])) best = c;
      assign[i] = best;
      const s = sum[best];
      s[0] += f[0]; s[1] += f[1]; s[2] += f[2]; s[3]++;
    });
    sum.forEach((s, c) => { if (s[3]) centers[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  // 가까운 묶음 합치기 (union-find)
  const root = centers.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let i = 0; i < centers.length; i++)
    for (let j = i + 1; j < centers.length; j++) if (Math.sqrt(d2(centers[i], centers[j])) < opts.colorMerge) root[find(j)] = find(i);
  idx.forEach((p, i) => (out[p] = find(assign[i]) + 1));

  // 3×3 다수결 두 번: 경계의 섞인 픽셀과 점 잡티를 이웃 묶음으로 바꾼다
  for (let pass = 0; pass < 2; pass++) {
    const prev = out.slice();
    for (const p of idx) {
      const x = p % W, y = (p - x) / W;
      const cnt = new Map<number, number>();
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const v = prev[ny * W + nx];
          if (v) cnt.set(v, (cnt.get(v) ?? 0) + 1);
        }
      let best = prev[p], bc = cnt.get(best) ?? 0;
      for (const [v, c] of cnt) if (c > bc) { best = v; bc = c; }
      out[p] = best;
    }
  }
  return out;
}

// ---- 이진 형태학 (정사각형 창, 가로·세로 분리) ----

function morph(m: Uint8Array, W: number, H: number, r: number, grow: boolean) {
  if (r <= 0) return m;
  const hit = grow ? 1 : 0; // 팽창: 창 안에 1이 하나라도 있으면 1. 침식: 0이 하나라도 있으면 0
  const tmp = new Uint8Array(m.length);
  const out = new Uint8Array(m.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let v = 1 - hit;
      for (let k = Math.max(0, x - r); k <= Math.min(W - 1, x + r); k++) if (m[y * W + k] === hit) { v = hit; break; }
      tmp[y * W + x] = v;
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let v = 1 - hit;
      for (let k = Math.max(0, y - r); k <= Math.min(H - 1, y + r); k++) if (tmp[k * W + x] === hit) { v = hit; break; }
      out[y * W + x] = v;
    }
  return out;
}
export const dilate = (m: Uint8Array, W: number, H: number, r: number) => morph(m, W, H, r, true);
export const erode = (m: Uint8Array, W: number, H: number, r: number) => morph(m, W, H, r, false);

type Comp = { area: number; x0: number; y0: number; x1: number; y1: number };

/** 8방향으로 같은 값(0 아님)끼리 이은 덩어리의 넓이와 박스. labels를 주면 픽셀마다 덩어리 번호(1부터)를 적는다 */
export function components(m: Uint8Array, W: number, H: number, labels?: Int32Array) {
  const seen = new Uint8Array(m.length);
  const stack = new Int32Array(m.length);
  const out: Comp[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const v = m[s];
    let top = 0;
    stack[top++] = s;
    seen[s] = 1;
    const c = { area: 0, x0: W, y0: H, x1: -1, y1: -1 };
    while (top) {
      const i = stack[--top];
      const x = i % W;
      const y = (i - x) / W;
      if (labels) labels[i] = out.length + 1;
      c.area++;
      c.x0 = Math.min(c.x0, x);
      c.x1 = Math.max(c.x1, x);
      c.y0 = Math.min(c.y0, y);
      c.y1 = Math.max(c.y1, y);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (m[j] === v && !seen[j]) {
            seen[j] = 1;
            stack[top++] = j;
          }
        }
    }
    out.push(c);
  }
  return out;
}

/**
 * 덩어리 id에서 밥 본체: 밝기(덩어리 안 5×5 평균)가 "상위 25% 밝기 − margin" 이상인 픽셀의 가장 큰 연결 조각.
 * 5×5 평균은 밥알의 밝은 낱알·어두운 틈이 갈라지지 않게, 상위 25% 기준은 테두리가 덩어리의 절반을 넘게 섞여도
 * 기준이 밥 밝기에 맞춰지게 하려는 것이다. 테두리 띠는 밥보다 15 넘게 어둡다
 */
export function brightCore(labels: Int32Array, L: Float32Array, W: number, c: Comp, id: number, margin: number): Comp | null {
  const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
  const smooth = new Float32Array(bw * bh).fill(NaN);
  const R = 2;
  for (let y = c.y0; y <= c.y1; y++)
    for (let x = c.x0; x <= c.x1; x++) {
      if (labels[y * W + x] !== id) continue;
      let sum = 0, cnt = 0;
      for (let yy = Math.max(c.y0, y - R); yy <= Math.min(c.y1, y + R); yy++)
        for (let xx = Math.max(c.x0, x - R); xx <= Math.min(c.x1, x + R); xx++)
          if (labels[yy * W + xx] === id) { sum += L[yy * W + xx]; cnt++; }
      smooth[(y - c.y0) * bw + x - c.x0] = sum / cnt;
    }
  const vals = Array.from(smooth).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
  if (!vals.length) return null;
  const thr = vals[Math.floor(vals.length * 0.75)] - margin;
  const sub = new Uint8Array(bw * bh);
  for (let i = 0; i < sub.length; i++) if (smooth[i] >= thr) sub[i] = 1;
  const parts = components(sub, bw, bh);
  if (!parts.length) return null;
  const p = parts.reduce((m, q) => (q.area > m.area ? q : m));
  return { area: p.area, x0: c.x0 + p.x0, y0: c.y0 + p.y0, x1: c.x0 + p.x1, y1: c.y0 + p.y1 };
}

/**
 * 칸 벽의 반사·경계선이 다리가 되어 옆 반찬과 한 덩어리가 된 것을 뗀다.
 * 덩어리만 잘라 1~maxR픽셀 깎아 보고, minPx 이상인 조각이 가장 많이 나오는 반지름에서 조각마다 박스를 만든다
 * (깎은 만큼 다시 넓히고 원래 박스 안으로 자른다). 둘로 안 나뉘거나 나뉜 박스들이 원래 박스를 덜 채우면 그대로 둔다.
 */
export function splitTouching(labels: Int32Array, W: number, c: Comp, id: number, maxR: number, minPx: number): Comp[] {
  // 사방에 maxR픽셀 빈 여백을 둔다: 침식은 창이 영상 밖으로 나가면 그쪽을 안 보므로, 여백이 없으면 박스 가장자리의 다리가 안 깎인다
  const M = maxR;
  const bw = c.x1 - c.x0 + 1 + 2 * M;
  const bh = c.y1 - c.y0 + 1 + 2 * M;
  const sub = new Uint8Array(bw * bh);
  for (let y = c.y0; y <= c.y1; y++)
    for (let x = c.x0; x <= c.x1; x++) if (labels[y * W + x] === id) sub[(y - c.y0 + M) * bw + x - c.x0 + M] = 1;
  let best: Comp[] = [c];
  for (let r = 1; r <= maxR; r++) {
    const parts = components(erode(sub, bw, bh, r), bw, bh).filter((p) => p.area >= minPx / 2); // 깎인 조각이라 기준을 반으로
    if (parts.length <= best.length) continue;
    const cand = parts.map((p) => ({
      area: p.area,
      x0: Math.max(c.x0, c.x0 - M + p.x0 - r),
      y0: Math.max(c.y0, c.y0 - M + p.y0 - r),
      x1: Math.min(c.x1, c.x0 - M + p.x1 + r),
      y1: Math.min(c.y1, c.y0 - M + p.y1 + r),
    }));
    // 나란히 붙은 반찬이면 떼어 낸 박스들이 원래 박스를 거의 채운다. 일부만 덮으면 한 음식(국의 미역 조각)이
    // 들쭉날쭉해서 깎다가 갈라진 것이므로 떼지 않는다
    const area = (b: Comp) => (b.x1 + 1 - b.x0) * (b.y1 + 1 - b.y0);
    if (cand.reduce((t, b) => t + area(b), 0) >= SPLIT_COVER * area(c)) best = cand;
  }
  return best;
}

// ---- 박스 정리 ----

function padBox(b: Box): Box {
  const x = Math.max(0, b.x - PAD);
  const y = Math.max(0, b.y - PAD);
  return { x, y, w: Math.min(1, b.x + b.w + PAD) - x, h: Math.min(1, b.y + b.h + PAD) - y };
}

function overlap(a: Box, b: Box) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export function iou(a: Box, b: Box) {
  const i = overlap(a, b);
  return i / (a.w * a.h + b.w * b.h - i);
}

/**
 * 많이 겹치는 박스를 하나로 합친다 (작은 쪽 넓이의 MERGE 이상이 겹치면). 큰 것부터 받아 큰 것부터 돌려준다.
 * 큰 박스 안의 작은 조각, 그리고 샐러드·비빔밥처럼 여러 색이 섞여 색 묶음마다 따로 잡힌 한 음식을 되붙인다.
 * 옆 칸 반찬끼리는 가장자리만 조금 겹치므로 합쳐지지 않는다.
 */
const MERGE = 0.3;
export function mergeOverlapping(sorted: Box[]) {
  const out = sorted.map((b) => ({ ...b }));
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < out.length && !changed; i++)
      for (let j = i + 1; j < out.length && !changed; j++) {
        const a = out[i], b = out[j];
        if (overlap(a, b) / Math.min(a.w * a.h, b.w * b.h) < MERGE) continue;
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        out[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
        out.splice(j, 1);
        changed = true;
      }
  }
  return out.sort((a, b) => b.w * b.h - a.w * a.h);
}

// ---- 평가 (개발용 /dev/propose 화면) ----

/** IoU ≥ t인 짝을 IoU 큰 순서로 1:1로 맺는다. 맞힌 정답 수를 돌려준다 */
export function matchCount(pred: Box[], truth: Box[], t: number) {
  const pairs: [number, number, number][] = [];
  pred.forEach((p, i) => truth.forEach((g, j) => {
    const v = iou(p, g);
    if (v >= t) pairs.push([v, i, j]);
  }));
  pairs.sort((a, b) => b[0] - a[0]);
  const usedP = new Set<number>();
  const usedG = new Set<number>();
  for (const [, i, j] of pairs) {
    if (usedP.has(i) || usedG.has(j)) continue;
    usedP.add(i);
    usedG.add(j);
  }
  return usedG.size;
}

// ---- 브라우저 ----

/** 브라우저 전용. 사진을 긴 변 WORK_SIZE×2로 줄인 RGBA (질감은 이 해상도에서, 나머지는 반으로 줄여서 본다) */
export function photoPixels(image: ImageBitmap, size = WORK_SIZE * 2): Pixels {
  const scale = Math.min(1, size / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * scale));
  const h = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}
