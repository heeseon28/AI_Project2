// 브라우저 전용. ONNX Runtime Web을 한 번만 불러와 CNN(메뉴 인식)과 LSTM(부족분 예측)이 같이 쓴다.
// 번들에 넣으면 wasm(28MB)이 Workers 자산 한도(25MB)를 넘어서 CDN에서 불러온다. 패키지는 타입용.
// shortcut: 오프라인 시연이 필요하면 ort.wasm.min.mjs와 wasm을 public/에 복사해서 경로를 바꾼다.
const ORT_CDN = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";

let ort: Promise<typeof import("onnxruntime-web")> | null = null;

export function loadOrt() {
  ort ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ ORT_CDN + "ort.wasm.min.mjs").then(
    (m: typeof import("onnxruntime-web")) => {
      m.env.wasm.wasmPaths = ORT_CDN;
      return m;
    },
  );
  return ort;
}
