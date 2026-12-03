"use client";

import Link from "next/link";
import { Char } from "@/app/_components/Char";
import { useEffect, useMemo, useRef, useState, useTransition, type ChangeEvent, type PointerEvent } from "react";
import { loadCnn, predict, type Prediction } from "@/lib/cnn";
import { NUTRIENT_KEYS, NUTRIENT_LABEL, NUTRIENT_UNIT, sumItems } from "@/lib/nutrition";
import { findFoodRegions, loadDetector } from "@/lib/detect";
import type { Proposal } from "@/lib/propose";
import { cropRegion, moveRegion, regionFromPoints, resizeRegion, type Region } from "@/lib/tray";
import { MEAL_LABEL, PORTIONS, type Food, type Meal, type Menu, type Nutrients } from "@/lib/types";
import { saveMeal } from "./actions";
import { FoodSearch } from "./FoodSearch";

// auto: AI가 기본 선택한 메뉴. 사용자가 고르기 전까지는 영역을 옮기면 새 예측으로 바뀐다
// food: "기타 · 직접 입력"으로 고른 식약처 음식 (menuId 대신)
type Pick = { menuId: number | null; food?: Food; portion: number; auto?: boolean };
type AiState = "idle" | "loading" | "ready" | "failed";
const AI_BADGE: Record<AiState, [string, string]> = {
  idle: ["AI 인식", "bg-gray-100 text-gray-700"],
  loading: ["AI 모델 불러오는 중", "bg-gray-100 text-gray-700"],
  ready: ["AI 인식 · 브라우저에서 실행", "bg-brand-soft text-brand"],
  failed: ["AI 모델 불러오기 실패 · 목록에서 고르기", "bg-amber-100 text-amber-900"],
};
// 칸 상태. 사진 속 네모와 목록 번호를 같은 색으로 칠하고, 목록에는 글자로도 적는다 (색만으로 구분하지 않게)
type Tone = "wait" | "check" | "ok";
const TONE: Record<Tone, { box: string; badge: string; text: string }> = {
  wait: { box: "border-dashed border-white bg-black/10", badge: "bg-white text-gray-900 ring-1 ring-gray-300", text: "text-gray-500" },
  check: { box: "border-amber-400 bg-amber-400/15", badge: "bg-amber-400 text-gray-900", text: "text-amber-800" },
  ok: { box: "border-brand bg-brand/10", badge: "bg-brand text-white", text: "text-brand" },
};
type Drag =
  | { mode: "draw"; ax: number; ay: number }
  | { mode: "move" | "resize"; id: number; ax: number; ay: number; orig: Region };

const MIN_DRAG = 0.02; // 이보다 짧게 끌면 탭으로 보고 영역을 만들지 않는다
const MIN_BOX = 0.05; // 한쪽이 이보다 좁으면 스크롤하려던 손짓으로 보고 영역을 만들지 않는다
const MAX_REGIONS = 12; // saveMeal이 받는 최대 칸 수
const CHIP = "min-h-11 rounded-full border px-3 text-sm";
const FILE_BUTTON = "cursor-pointer rounded-xl focus-within:ring-2 focus-within:ring-brand focus-within:ring-offset-2";

export function LogForm({
  menus,
  menuClasses,
  menuExtras,
  defaultMeal,
  loggedIn,
}: {
  menus: Menu[];
  menuClasses: Partial<Record<Meal, number[]>>;
  menuExtras: Partial<Record<Meal, { id: number; name: string }[]>>;
  defaultMeal: Meal;
  loggedIn: boolean;
}) {
  const [meal, setMeal] = useState<Meal>(defaultMeal);
  const todayClasses = menuClasses[meal]; // 오늘 이 끼니 식단표 → CNN 후보 가산점
  const extras = menuExtras[meal] ?? []; // 오늘 식단표 중 모델 클래스가 없는 메뉴 → 확인 필요 칸의 추가 칩
  const [searchFor, setSearchFor] = useState<number | null>(null); // 음식 검색창을 연 영역
  const [photo, setPhoto] = useState<{ url: string; aspect: number } | null>(null);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [removed, setRemoved] = useState<{ r: Region; pick: Pick; at: number } | null>(null); // 되돌리기용 마지막으로 지운 칸
  const [draft, setDraft] = useState<Region | null>(null);
  const [dragging, setDragging] = useState(false);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  // r: 이 예측을 낸 영역 객체. 영역을 옮기면 새 객체가 되므로 r이 다르면 "다시 인식 중"이다
  const [preds, setPreds] = useState<Record<number, { r: Region; pred: Prediction; version: string }>>({});
  const [ai, setAi] = useState<AiState>("idle");
  // 사진을 올렸을 때 자동으로 깐 칸 (lib/propose.ts). 안내 문구와 "모두 지우기"에 쓴다
  const [proposed, setProposed] = useState<{ source: Proposal["source"] | "finding"; count: number } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [tried, setTried] = useState(false); // 저장을 눌렀는데 안 고른 칸이 있었다
  const [saving, startSaving] = useTransition();
  const bitmap = useRef<ImageBitmap | null>(null);
  const drag = useRef<Drag | null>(null);
  const nextId = useRef(1);
  const photoSeq = useRef(0); // 칸을 찾는 동안 사진을 또 고르면 옛 결과는 버린다

  // 검출 모델(8.8MB)은 화면이 다 그려진 뒤 한가할 때 미리 받는다. 데이터 절약 모드면 사진을 고를 때 받는다
  useEffect(() => {
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const start = () => void loadDetector();
    if ("requestIdleCallback" in window) {
      const id = requestIdleCallback(start, { timeout: 3000 });
      return () => cancelIdleCallback(id);
    }
    const t = setTimeout(start, 1500);
    return () => clearTimeout(t);
  }, []);

  useEffect(
    () => () => {
      bitmap.current?.close();
    },
    [],
  );
  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);

  // 클래스 → 메뉴 (menus.model_class_id). 연결된 메뉴가 없는 클래스는 후보로 보여 주기만 한다
  const byClass = useMemo(() => new Map(menus.filter((m) => m.model_class_id != null).map((m) => [m.model_class_id!, m.id])), [menus]);

  // 끌기가 끝났을 때, 새로 그렸거나 옮긴 칸만 잘라서 미리보기를 만들고 CNN을 돌린다 (느린 폰에서 칸 하나 옮길 때마다 전부 다시 돌리지 않게)
  useEffect(() => {
    const image = bitmap.current;
    if (dragging || !image) return;
    const todo = regions.filter((r) => preds[r.id]?.r !== r);
    if (!todo.length) return;
    const crops = todo.map((r) => cropRegion(image, r));
    setThumbs((t) => ({ ...t, ...Object.fromEntries(todo.map((r, i) => [r.id, crops[i].toDataURL("image/jpeg", 0.8)])) }));
    let stale = false; // 결과가 오기 전에 영역이 또 바뀌면 옛 결과는 버린다
    predict(crops, todayClasses)
      .then((res) => {
        if (stale || !res) return;
        setPreds((p) => ({ ...p, ...Object.fromEntries(todo.map((r, i) => [r.id, { r, pred: res.predictions[i], version: res.modelVersion }])) }));
        setPicks((p) => {
          const next = { ...p };
          todo.forEach((r, i) => {
            const cur = next[r.id];
            if (!cur || cur.food || (cur.menuId != null && !cur.auto)) return; // 사용자가 고른 건 건드리지 않는다
            const pr = res.predictions[i];
            const menuId = pr.confident ? (byClass.get(pr.top3[0].classId) ?? null) : null;
            next[r.id] = { ...cur, menuId, auto: menuId != null };
          });
          return next;
        });
      })
      .catch((e) => {
        console.warn("CNN 추론 실패", e);
        if (!stale) setAi("failed");
      });
    return () => {
      stale = true;
    };
  }, [regions, preds, dragging, byClass, todayClasses]);

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const image = await createImageBitmap(file, { imageOrientation: "from-image" });
      bitmap.current?.close();
      bitmap.current = image;
      setPhoto({ url: URL.createObjectURL(file), aspect: image.width / image.height });
      setRegions([]);
      setPicks({});
      setPreds({});
      setRemoved(null);
      setSearchFor(null);
      setTried(false);
      setStatus(null);
      setPhotoMsg(null);
      if (ai === "idle") {
        setAi("loading");
        loadCnn().then((m) => setAi(m ? "ready" : "failed"));
      }
      // 음식 칸을 자동으로 그린다 (검출 모델 → 안 되면 규칙 기반). 그동안 직접 그린 칸은 그대로 두고 뒤에 붙인다
      const seq = ++photoSeq.current;
      setProposed({ source: "finding", count: 0 });
      findFoodRegions(image)
        .then((p) => {
          if (seq !== photoSeq.current) return;
          const auto = p.boxes.map((b) => ({ id: nextId.current++, ...b }));
          setRegions((cur) => [...auto, ...cur].slice(0, MAX_REGIONS));
          setPicks((cur) => ({ ...Object.fromEntries(auto.map((r) => [r.id, { menuId: null, portion: 1 }])), ...cur }));
          setProposed({ source: p.source, count: Math.min(auto.length, MAX_REGIONS) });
        })
        .catch((e) => {
          console.warn("자동 칸 찾기 실패, 직접 그리기 사용", e);
          if (seq === photoSeq.current) setProposed(null);
        });
    } catch {
      setPhotoMsg("이 사진은 열 수 없어요(HEIC 등). JPEG나 PNG 사진으로 골라 주세요.");
    }
  }
  const onPhotoInput = (e: ChangeEvent<HTMLInputElement>) => {
    onPhoto(e.target.files?.[0]);
    e.target.value = ""; // 같은 사진을 다시 골라도 onChange가 오게
  };
  // capture: 휴대폰에서 바로 카메라를 연다. 없으면 앨범·파일 선택
  const photoInput = (capture: boolean) => (
    <input type="file" accept="image/*" capture={capture ? "environment" : undefined} className="sr-only" onChange={onPhotoInput} />
  );

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height] as const;
  };

  function onDown(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return; // 두 번째 손가락은 무시한다
    const el = e.target as HTMLElement;
    if (el.closest("button")) return;
    const [x, y] = point(e);
    const target = el.closest<HTMLElement>("[data-region]");
    const r = target && regions.find((g) => g.id === Number(target.dataset.region));
    drag.current = r
      ? { mode: el.closest("[data-handle]") ? "resize" : "move", id: r.id, ax: x, ay: y, orig: r }
      : { mode: "draw", ax: x, ay: y };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    setPhotoMsg(null);
  }

  function onMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || !e.isPrimary) return;
    const [x, y] = point(e);
    if (d.mode === "draw") setDraft(regionFromPoints(0, d.ax, d.ay, x, y));
    else {
      const next = (d.mode === "move" ? moveRegion : resizeRegion)(d.orig, x - d.ax, y - d.ay);
      setRegions((rs) => rs.map((r) => (r.id === d.id ? next : r)));
    }
  }

  function endDrag() {
    drag.current = null;
    setDraft(null);
    setDragging(false);
  }

  function onUp(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || !e.isPrimary) return;
    endDrag();
    if (d.mode !== "draw") return;
    const [x, y] = point(e);
    const dx = Math.abs(x - d.ax);
    const dy = Math.abs(y - d.ay);
    if (Math.max(dx, dy) < MIN_DRAG) return;
    if (Math.min(dx, dy) < MIN_BOX) return setPhotoMsg("네모는 대각선으로 끌어서 그려요. 스크롤은 사진 밖에서 해요.");
    addRegion(regionFromPoints(nextId.current++, d.ax, d.ay, x, y));
  }

  function addRegion(r: Region) {
    if (regions.length >= MAX_REGIONS) return setPhotoMsg(`칸은 ${MAX_REGIONS}개까지 그릴 수 있어요.`);
    setRegions((rs) => [...rs, r]);
    setPicks((p) => ({ ...p, [r.id]: { menuId: null, portion: 1 } }));
    setRemoved(null);
    setTried(false);
  }

  function removeRegion(id: number) {
    const at = regions.findIndex((r) => r.id === id);
    setRemoved({ r: regions[at], pick: picks[id], at });
    setRegions((rs) => rs.filter((r) => r.id !== id));
    setPicks((p) => {
      const next = { ...p };
      delete next[id];
      return next;
    });
    if (searchFor === id) setSearchFor(null);
  }

  function clearRegions() {
    photoSeq.current++; // 아직 찾는 중이면 그 결과도 버린다
    setRegions([]);
    setPicks({});
    setRemoved(null);
    setSearchFor(null);
    setTried(false);
    setProposed(null);
  }

  function undoRemove() {
    if (!removed) return;
    setRegions((rs) => [...rs.slice(0, removed.at), removed.r, ...rs.slice(removed.at)]);
    setPicks((p) => ({ ...p, [removed.r.id]: removed.pick }));
    setRemoved(null);
  }

  const update = (id: number, patch: Partial<Pick>) => setPicks((p) => ({ ...p, [id]: { ...p[id], ...patch } }));
  const pickMenu = (id: number, menuId: number | null) => update(id, { menuId, food: undefined, auto: false });
  const pickFood = (id: number, food: Food) => {
    update(id, { menuId: null, food, auto: false });
    setSearchFor(null);
  };
  const byId = new Map(menus.map((m) => [m.id, m]));
  const nutrientsOf = (p: Pick | undefined): Nutrients | undefined => p?.food ?? (p?.menuId != null ? byId.get(p.menuId) : undefined);
  // 지금 칸 모양에서 낸 CNN top-1. 수정률 집계용으로 같이 저장한다 (칸을 옮긴 뒤 아직 다시 인식 중이면 뺀다)
  const predOf = (r: Region) => {
    const e = preds[r.id];
    if (!e || e.r !== r) return undefined;
    const top = e.pred.top3[0];
    return { menu_id: byClass.get(top.classId) ?? null, confidence: top.prob, model_version: e.version };
  };
  const chosen = regions.flatMap((r): { menu: Nutrients; portion: number; item: Parameters<typeof saveMeal>[0]["items"][number] }[] => {
    const p = picks[r.id];
    const pred = predOf(r);
    if (p?.food) return [{ menu: p.food, portion: p.portion, item: { food_code: p.food.code, portion: p.portion, pred } }];
    const m = p?.menuId != null ? byId.get(p.menuId) : undefined;
    return m ? [{ menu: m, portion: p.portion, item: { menu_id: m.id, portion: p.portion, pred } }] : [];
  });
  const total = sumItems(chosen);
  const open = regions.filter((r) => !nutrientsOf(picks[r.id])); // 아직 메뉴를 안 고른 칸
  const pending = (r: Region) => ai !== "failed" && preds[r.id]?.r !== r;
  const toneOf = (r: Region): Tone => (nutrientsOf(picks[r.id]) ? "ok" : pending(r) ? "wait" : "check");
  const nums = (rs: Region[]) => rs.map((r) => regions.indexOf(r) + 1).join("·");

  function onSave() {
    // 확인 필요 칸을 말없이 빼고 저장하지 않는다 (PRD F3): 첫 칸으로 데려간다
    if (open.length) {
      setTried(true);
      document.getElementById(`menu-${open[0].id}`)?.focus();
      return;
    }
    setStatus(null);
    startSaving(async () => {
      const err = await saveMeal({ meal, items: chosen.map((c) => c.item) });
      if (err) setStatus(`저장하지 못했어요. ${err}`);
    });
  }

  const box = (r: Region) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

  return (
    <div className="space-y-4">
      {!loggedIn && !photo && (
        <div className="flex items-center gap-3 card p-4 text-sm">
          <p className="flex-1">저장하려면 사진을 찍기 전에 로그인해 주세요. 로그인 없이도 인식은 해 볼 수 있어요.</p>
          <Link href="/login?next=/log/new" className="flex min-h-11 shrink-0 items-center rounded-2xl btn-primary px-4 font-semibold text-white">
            로그인
          </Link>
        </div>
      )}

      <div className="flex gap-2" role="group" aria-label="끼니">
        {(Object.keys(MEAL_LABEL) as Meal[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMeal(m);
              setPreds({}); // 식단표 가산점이 바뀌므로 다시 인식한다
            }}
            aria-pressed={m === meal}
            className={`min-h-11 rounded-full border px-4 text-sm ${m === meal ? "bg-brand text-white" : ""}`}
          >
            {MEAL_LABEL[m]}
          </button>
        ))}
      </div>

      {/* 1. 입력: 사진 + 사용자가 그린 음식 영역 */}
      {photo ? (
        <>
          {/* 세로 사진이 화면을 다 덮으면 사진 밖에서 스크롤할 곳이 없어서 높이를 60svh로 묶는다 (비율 유지) */}
          <div
            className="relative mx-auto w-full touch-none select-none overflow-hidden rounded-xl border"
            style={{ aspectRatio: photo.aspect, maxWidth: `calc(60svh * ${photo.aspect})` }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={endDrag}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 blob 미리보기라 next/image가 필요 없다 */}
            <img src={photo.url} alt="선택한 식판 사진" draggable={false} className="pointer-events-none block h-full w-full" />
            {regions.map((r, i) => {
              const t = TONE[toneOf(r)];
              return (
                <div key={r.id} data-region={r.id} className={`absolute cursor-move border-2 ${t.box}`} style={box(r)}>
                  <span className={`absolute left-0 top-0 h-6 min-w-6 px-1 text-center text-xs font-semibold leading-6 ${t.badge}`}>{i + 1}</span>
                  <button
                    type="button"
                    onClick={() => removeRegion(r.id)}
                    aria-label={`${i + 1}번 칸 지우기`}
                    className="absolute right-0 top-0 h-8 w-8 bg-white/90 text-lg leading-8 text-gray-700"
                  >
                    ×
                  </button>
                  {/* 보이는 점은 작게, 잡는 곳은 44px */}
                  <span data-handle aria-hidden className="absolute -bottom-5 -right-5 flex h-11 w-11 cursor-nwse-resize items-center justify-center">
                    <span className={`h-5 w-5 rounded-full border-2 border-white ${t.badge}`} />
                  </span>
                </div>
              );
            })}
            {draft && <div className="absolute border-2 border-dashed border-brand" style={box(draft)} />}
            {!regions.length && !draft && (
              <p className="pointer-events-none absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-xl bg-black/60 p-3 text-center text-sm text-white">
                음식마다 손가락으로 끌어서
                <br />
                네모 칸을 그려 주세요
              </p>
            )}
          </div>
          <div className="flex gap-2 text-sm">
            <button
              type="button"
              onClick={() => {
                const k = 0.2 + (regions.length % 4) * 0.1; // 겹쳐서 안 보이지 않게 조금씩 비켜 놓는다
                addRegion({ id: nextId.current++, x: k, y: k, w: 0.3, h: 0.3 });
              }}
              disabled={regions.length >= MAX_REGIONS}
              className="min-h-11 flex-1 rounded-xl border bg-white/60 px-2 disabled:opacity-40"
            >
              칸 추가
            </button>
            <label className={`${FILE_BUTTON} flex min-h-11 flex-1 items-center justify-center border bg-white/60 px-2`}>
              다시 찍기
              {photoInput(true)}
            </label>
            <label className={`${FILE_BUTTON} flex min-h-11 flex-1 items-center justify-center border bg-white/60 px-2`}>
              앨범에서
              {photoInput(false)}
            </label>
          </div>
          <p className="text-xs text-gray-500">네모 안을 끌면 옮기고, 오른쪽 아래 점을 끌면 크기가 바뀌어요. 사진은 서버로 보내지 않아요.</p>
        </>
      ) : (
        <div className="card space-y-3 p-5 text-center">
          <div aria-hidden className="flex items-end justify-center gap-1">
            <Char name="chiikawa-rice" size={56} className="float" />
            <Char name="usagi-salad" size={66} className="float [animation-delay:-1.5s]" />
            <Char name="hachiware-egg-rice" size={56} className="float [animation-delay:-3s]" />
          </div>
          <p className="text-sm text-gray-600">식판 전체가 보이게 위에서 찍어 주세요. 사진은 서버로 보내지 않아요.</p>
          <label className={`${FILE_BUTTON} block btn-primary p-3 font-semibold`}>
            카메라로 찍기
            {photoInput(true)}
          </label>
          <label className={`${FILE_BUTTON} block border bg-white/60 p-3`}>
            앨범에서 고르기
            {photoInput(false)}
          </label>
        </div>
      )}
      {proposed?.source === "finding" && (
        <p role="status" className="card flex items-center gap-3 p-3 text-sm text-brand">
          <Char name="chiikawa-chef" size={40} className="float shrink-0" />
          AI가 음식 칸을 찾는 중이에요…
        </p>
      )}
      {proposed && proposed.source !== "finding" && regions.length > 0 && (
        <div role="status" className="card flex items-center gap-2 pl-3 text-sm text-gray-800">
          <p className="flex-1 py-2">
            {proposed.source !== "template"
              ? `음식 칸 ${proposed.count}개를 자동으로 그렸어요. 빠졌거나 틀린 칸은 고쳐 주세요.`
              : "음식 위치를 찾지 못해 기본 칸 배치를 깔았어요. 사진에 맞게 옮기거나 지워 주세요."}
          </p>
          <button type="button" onClick={clearRegions} className="min-h-11 shrink-0 px-3 font-semibold underline">
            모두 지우기
          </button>
        </div>
      )}
      {photoMsg && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {photoMsg}
        </p>
      )}
      {removed && (
        <div role="status" className="flex items-center justify-between rounded-xl bg-gray-100 pl-3 text-sm">
          {removed.at + 1}번 칸을 지웠어요.
          <button type="button" onClick={undoRemove} className="min-h-11 px-3 font-semibold underline">
            되돌리기
          </button>
        </div>
      )}

      {/* 2. AI 결과 영역 */}
      <section className="space-y-3 card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">인식 결과</h2>
          <span role="status" className={`flex items-center gap-1 rounded px-2 py-0.5 text-xs ${AI_BADGE[ai][1]}`}>
            {ai === "loading" && <span aria-hidden className="h-3 w-3 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700" />}
            {AI_BADGE[ai][0]}
          </span>
        </div>
        <p className="text-xs text-gray-500">
          {ai === "failed"
            ? "AI 모델을 불러오지 못했어요. 칸마다 메뉴를 직접 골라 주세요."
            : ai === "loading"
              ? "AI 모델을 받는 중이에요. 처음 한 번은 조금 걸려요. 그동안 칸을 그리거나 메뉴를 직접 골라도 돼요."
              : "칸마다 AI 후보 3개와 모델 예측 확률을 보여 줘요. 확률이 낮으면 '확인 필요'로 표시돼요."}
          {ai !== "failed" && todayClasses?.length ? ` 오늘 ${MEAL_LABEL[meal]} 식단표 메뉴를 더 높게 봐요.` : ""}
        </p>
        {!regions.length && (
          <p className="text-sm text-gray-500">{photo ? "사진 위에 칸을 그리면 여기에 메뉴 후보가 나와요." : "사진을 찍으면 시작해요."}</p>
        )}
        <ul className="space-y-3">
          {regions.map((r, i) => {
            const p = picks[r.id] ?? { menuId: null, portion: 1 };
            const tone = toneOf(r);
            const waiting = pending(r);
            const pred = waiting ? undefined : preds[r.id]?.pred;
            const n = nutrientsOf(p);
            const label =
              tone === "ok"
                ? p.auto
                  ? "AI가 골랐어요"
                  : "선택함"
                : tone === "wait"
                  ? "AI가 보는 중…"
                  : ai === "failed"
                    ? "메뉴를 골라 주세요"
                    : "확인 필요";
            return (
              <li key={r.id} className="space-y-2 border-t pt-3 first:border-t-0 first:pt-0">
                <div className="flex items-center gap-2">
                  <span className={`flex h-6 min-w-6 shrink-0 items-center justify-center rounded px-1 text-xs font-semibold ${TONE[tone].badge}`}>
                    {i + 1}
                  </span>
                  {thumbs[r.id] ? (
                    // eslint-disable-next-line @next/next/no-img-element -- 캔버스 crop 미리보기 (모델 입력과 같은 224×224)
                    <img src={thumbs[r.id]} alt={`${i + 1}번 칸 사진`} className="h-14 w-14 shrink-0 rounded" />
                  ) : (
                    <span className="h-14 w-14 shrink-0 animate-pulse rounded bg-gray-100" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className={`text-xs font-medium ${TONE[tone].text}`}>{label}</p>
                    <select
                      id={`menu-${r.id}`}
                      value={p.food ? "food" : (p.menuId ?? "")}
                      onChange={(e) =>
                        e.target.value === "food" ? setSearchFor(r.id) : pickMenu(r.id, e.target.value ? Number(e.target.value) : null)
                      }
                      // text-base: 16px보다 작으면 iOS가 포커스할 때 화면을 확대한다
                      className="min-h-11 w-full rounded-lg border bg-white px-2 text-base"
                      aria-label={`${i + 1}번 칸 메뉴`}
                    >
                      <option value="">{menus.length ? "메뉴 선택" : "메뉴 데이터 준비 중"}</option>
                      {menus.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                      <option value="food">{p.food ? `${p.food.name.replaceAll("_", " ")} (직접 입력)` : "기타 · 직접 입력…"}</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-1">
                  {pred && <p className="text-xs text-gray-500">AI 후보 · 모델 예측 확률</p>}
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${i + 1}번 칸 후보`}>
                    {pred?.top3.map((c) => {
                      const menuId = byClass.get(c.classId);
                      const on = menuId != null && p.menuId === menuId;
                      const pct = Math.round(c.prob * 100);
                      return (
                        <button
                          key={c.classId}
                          type="button"
                          disabled={menuId == null}
                          onClick={() => pickMenu(r.id, menuId!)}
                          aria-pressed={on}
                          aria-label={`${c.name}, 모델 예측 확률 ${pct}%${menuId == null ? ", 메뉴 목록에 없음" : ""}`}
                          className={`${CHIP} ${on ? "bg-brand text-white" : ""} disabled:opacity-40`}
                        >
                          {c.name} {pct}%
                        </button>
                      );
                    })}
                    {/* 확신이 낮으면 모델이 모르는 음식일 수 있다: 오늘 식단표의 클래스 없는 메뉴를 같이 보여 준다 */}
                    {pred &&
                      !pred.confident &&
                      extras.map((m) => (
                        <button
                          key={`menu-${m.id}`}
                          type="button"
                          onClick={() => pickMenu(r.id, m.id)}
                          aria-pressed={p.menuId === m.id}
                          aria-label={`${m.name}, 오늘 식단표`}
                          className={`${CHIP} border-dashed ${p.menuId === m.id ? "bg-brand text-white" : ""}`}
                        >
                          {m.name} <span className="text-xs opacity-60">식단표</span>
                        </button>
                      ))}
                    {/* 확신이 높아도 틀릴 수 있어서(모델이 모르는 음식) 직접 입력은 늘 보인다 */}
                    <button type="button" onClick={() => setSearchFor(r.id)} className={`${CHIP} border-dashed`}>
                      기타 · 직접 입력
                    </button>
                  </div>
                </div>
                {p.food && searchFor !== r.id && (
                  <p className="text-xs text-gray-600">
                    직접 입력: {p.food.name.replaceAll("_", " ")} · 1인분 {p.food.serving}
                  </p>
                )}
                {searchFor === r.id && (
                  <FoodSearch label={`${i + 1}번 칸 음식 검색`} onPick={(f) => pickFood(r.id, f)} onClose={() => setSearchFor(null)} />
                )}
                <div className="flex items-center gap-2">
                  <div role="group" aria-label={`${i + 1}번 칸 양`} className="flex divide-x overflow-hidden rounded-lg border">
                    {PORTIONS.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => update(r.id, { portion: v })}
                        aria-pressed={p.portion === v}
                        aria-label={`${v}인분`}
                        className={`min-h-11 min-w-11 px-2 text-sm ${p.portion === v ? "bg-brand text-white" : ""}`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <span className="text-sm text-gray-500">
                    인분{n ? ` · ${Math.round(n.kcal * p.portion)}kcal` : ""}
                  </span>
                  <button type="button" onClick={() => removeRegion(r.id)} className="ml-auto min-h-11 px-2 text-sm text-gray-500 underline">
                    칸 지우기
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        {chosen.length > 0 && (
          <div className="space-y-1 border-t pt-3">
            <p className="text-sm font-semibold">
              합계{" "}
              <span className="text-xs font-normal text-gray-500">
                추정치{chosen.length < regions.length ? ` · ${regions.length}칸 중 고른 ${chosen.length}칸` : ""}
              </span>
            </p>
            <dl className="grid grid-cols-5 gap-1 text-center">
              {NUTRIENT_KEYS.map((k) => (
                <div key={k}>
                  <dt className="text-[11px] text-gray-500">{NUTRIENT_LABEL[k]}</dt>
                  <dd className="text-sm font-semibold">
                    {Math.round(total[k])}
                    <span className="text-[11px] font-normal">{NUTRIENT_UNIT[k]}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </section>

      {tried && open.length > 0 && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {nums(open)}번 칸 메뉴를 아직 안 골랐어요. 고르거나 지워 주세요.
        </p>
      )}
      {status && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {status}
        </p>
      )}

      {loggedIn ? (
        <button
          type="button"
          onClick={onSave}
          disabled={saving || !regions.length}
          className="w-full rounded-2xl btn-primary p-3 font-semibold text-center text-white disabled:opacity-40"
        >
          {saving ? "저장 중…" : regions.length ? `${regions.length}칸 기록 저장` : "칸을 그리면 저장할 수 있어요"}
        </button>
      ) : (
        <div className="space-y-1">
          <Link
            href="/login?next=/log/new"
            // 같은 탭으로 가면 사진과 칸이 사라진다. 새 탭 열기는 막지 않는다
            onNavigate={(e) => {
              if (regions.length && !confirm("로그인 화면으로 가면 지금 사진과 칸이 사라져요. 갈까요?")) e.preventDefault();
            }}
            className="block rounded-2xl btn-primary p-3 font-semibold text-center text-white"
          >
            로그인하고 저장하기
          </Link>
          {photo && <p className="text-center text-xs text-gray-500">로그인 화면으로 가면 지금 사진과 칸은 사라져요.</p>}
        </div>
      )}
    </div>
  );
}
