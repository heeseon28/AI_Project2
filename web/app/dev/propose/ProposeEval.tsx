"use client";

// 자동 칸(lib/propose.ts)을 학식 사진 라벨과 비교한다. 사진과 CSV는 이 브라우저 안에서만 읽고 어디에도 보내지 않는다.
// 정답: ml/data/kentech_labels.csv + kentech_other_boxes.csv의 모든 박스 (메뉴 구분 없이 "음식").
// train 사진은 빠진 박스가 있어서 정밀도가 실제보다 낮게 나온다. 재현율과 대체 비율 위주로 본다.
import { useState } from "react";
import { DEFAULT_PROPOSE, matchCount, photoPixels, proposeBoxes, type Box, type Proposal, type ProposeOptions } from "@/lib/propose";

type Row = { file: string; truth: number; pred: number; hit5: number; hit3: number; source: Proposal["source"] };

/** file,group,x,y,w,h,menu → 파일 이름(경로 없이)별 박스. 좌표가 빈 줄(음식 없음)은 건너뛴다 */
function parseLabels(texts: string[]) {
  const out = new Map<string, Box[]>();
  for (const text of texts)
    for (const line of text.replace(/^﻿/, "").split(/\r?\n/).slice(1)) {
      const [file, , x, y, w, h] = line.split(",");
      if (!file || !x) continue;
      const name = file.split("/").pop()!;
      (out.get(name) ?? out.set(name, []).get(name)!).push({ x: +x, y: +y, w: +w, h: +h });
    }
  return out;
}

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "N/A");

export function ProposeEval() {
  const [photos, setPhotos] = useState<File[]>([]);
  const [labels, setLabels] = useState<Map<string, Box[]>>(new Map());
  const [opts, setOpts] = useState<ProposeOptions>(DEFAULT_PROPOSE);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    const out: Row[] = [];
    for (const f of photos) {
      const truth = labels.get(f.name);
      if (!truth) continue;
      const image = await createImageBitmap(f, { imageOrientation: "from-image" });
      const p = proposeBoxes(photoPixels(image), opts);
      image.close();
      out.push({
        file: f.name,
        truth: truth.length,
        pred: p.boxes.length,
        hit5: matchCount(p.boxes, truth, 0.5),
        hit3: matchCount(p.boxes, truth, 0.3),
        source: p.source,
      });
    }
    setRows(out);
    setBusy(false);
  }

  const sum = (k: "truth" | "pred" | "hit5" | "hit3", rs = rows) => rs.reduce((a, r) => a + r[k], 0);
  const auto = rows.filter((r) => r.source === "auto");

  return (
    <div className="space-y-4 text-sm">
      <h1 className="text-xl font-bold">자동 칸 평가 (개발용)</h1>
      <p className="text-gray-500">사진과 CSV는 이 브라우저에서만 읽어요. 서버로 보내지 않아요.</p>
      <label className="block">
        사진 폴더
        <input
          type="file"
          multiple
          accept="image/*"
          // @ts-expect-error -- 폴더 선택 (Chrome·Edge·Safari 지원, React 타입에 없음)
          webkitdirectory=""
          onChange={(e) => setPhotos([...(e.target.files ?? [])])}
          className="block"
        />
      </label>
      <label className="block">
        라벨 CSV (kentech_labels.csv, kentech_other_boxes.csv 같이 선택)
        <input
          type="file"
          multiple
          accept=".csv"
          onChange={async (e) => setLabels(parseLabels(await Promise.all([...(e.target.files ?? [])].map((f) => f.text()))))}
          className="block"
        />
      </label>
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-1 font-semibold">설정 (lib/propose.ts DEFAULT_PROPOSE)</legend>
        {(Object.keys(DEFAULT_PROPOSE) as (keyof ProposeOptions)[]).map((k) => (
          <label key={k} className="flex items-center gap-2">
            <span className="w-24">{k}</span>
            <input
              type="number"
              step="any"
              value={opts[k]}
              onChange={(e) => setOpts({ ...opts, [k]: Number(e.target.value) })}
              className="w-24 rounded border px-1"
            />
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        onClick={run}
        disabled={busy || !photos.length || !labels.size}
        className="min-h-11 rounded-2xl btn-primary px-4 font-semibold text-white disabled:opacity-40"
      >
        {busy ? "도는 중…" : `평가 (라벨 있는 사진 ${photos.filter((f) => labels.has(f.name)).length}장)`}
      </button>
      {rows.length > 0 && (
        <>
          <table className="w-full text-left">
            <thead>
              <tr>
                <th></th>
                <th>사진</th>
                <th>재현율 IoU≥0.5</th>
                <th>재현율 IoU≥0.3</th>
                <th>정밀도 IoU≥0.5</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["전체", rows],
                ["자동(A)만", auto],
              ].map(([name, rs]) => (
                <tr key={name as string}>
                  <td>{name as string}</td>
                  <td>{(rs as Row[]).length}</td>
                  <td>{pct(sum("hit5", rs as Row[]), sum("truth", rs as Row[]))}</td>
                  <td>{pct(sum("hit3", rs as Row[]), sum("truth", rs as Row[]))}</td>
                  <td>{pct(sum("hit5", rs as Row[]), sum("pred", rs as Row[]))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            템플릿(B)으로 넘어간 사진 {rows.length - auto.length}장 ({pct(rows.length - auto.length, rows.length)}) · 사진당 정답 {(sum("truth") / rows.length).toFixed(1)}칸, 제안{" "}
            {(sum("pred") / rows.length).toFixed(1)}칸
          </p>
          <details>
            <summary>사진별</summary>
            <ul className="font-mono text-xs">
              {rows.map((r) => (
                <li key={r.file}>
                  {r.file} {r.source} 정답 {r.truth} 제안 {r.pred} 맞음 {r.hit5}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
