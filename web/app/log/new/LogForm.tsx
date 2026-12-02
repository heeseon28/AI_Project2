"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition, type PointerEvent } from "react";
import { loadCnn, predict, type Prediction } from "@/lib/cnn";
import { NUTRIENT_KEYS, NUTRIENT_LABEL, NUTRIENT_UNIT, sumItems } from "@/lib/nutrition";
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
  ready: ["AI 인식 · 브라우저에서 실행", "bg-emerald-100 text-emerald-900"],
  failed: ["AI 모델 불러오기 실패 · 직접 선택", "bg-amber-100 text-amber-900"],
};
type Drag =
  | { mode: "draw"; ax: number; ay: number }
  | { mode: "move" | "resize"; id: number; ax: number; ay: number; orig: Region };

const MIN_DRAG = 0.02; // 이보다 짧게 끌면 탭으로 보고 영역을 만들지 않는다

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
  const [regions, setRegions] = useState<Region[]>([]);
  const [draft, setDraft] = useState<Region | null>(null);
  const [dragging, setDragging] = useState(false);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const [preds, setPreds] = useState<Record<number, Prediction>>({});
  const [ai, setAi] = useState<AiState>("idle");
  const [status, setStatus] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const bitmap = useRef<ImageBitmap | null>(null);
  const drag = useRef<Drag | null>(null);
  const nextId = useRef(1);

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

  // 끌기가 끝났을 때만 잘라서 미리보기를 만들고 CNN을 돌린다 (끄는 동안 매 프레임 자르면 느리다)
  useEffect(() => {
    const image = bitmap.current;
    if (dragging || !image) return;
    const crops = regions.map((r) => cropRegion(image, r));
    setThumbs(Object.fromEntries(regions.map((r, i) => [r.id, crops[i].toDataURL("image/jpeg", 0.8)])));
    let stale = false; // 결과가 오기 전에 영역이 또 바뀌면 옛 결과는 버린다
    predict(crops, todayClasses)
      .then((res) => {
        if (stale || !res) return;
        setPreds(Object.fromEntries(regions.map((r, i) => [r.id, res.predictions[i]])));
        setPicks((p) => {
          const next = { ...p };
          regions.forEach((r, i) => {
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
  }, [regions, dragging, byClass, todayClasses]);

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
      setStatus(null);
      if (ai === "idle") {
        setAi("loading");
        loadCnn().then((m) => setAi(m ? "ready" : "failed"));
      }
    } catch {
      setStatus("사진을 열 수 없어요. JPEG나 PNG 사진을 골라 주세요.");
    }
  }

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height] as const;
  };

  function onDown(e: PointerEvent<HTMLDivElement>) {
    const [x, y] = point(e);
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-region]");
    const handle = (e.target as HTMLElement).closest("[data-handle]");
    if ((e.target as HTMLElement).closest("button")) return;
    const r = target && regions.find((g) => g.id === Number(target.dataset.region));
    drag.current = r ? { mode: handle ? "resize" : "move", id: r.id, ax: x, ay: y, orig: r } : { mode: "draw", ax: x, ay: y };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  }

  function onMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const [x, y] = point(e);
    if (d.mode === "draw") setDraft(regionFromPoints(0, d.ax, d.ay, x, y));
    else {
      const next = (d.mode === "move" ? moveRegion : resizeRegion)(d.orig, x - d.ax, y - d.ay);
      setRegions((rs) => rs.map((r) => (r.id === d.id ? next : r)));
    }
  }

  function onUp(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    drag.current = null;
    setDraft(null);
    setDragging(false);
    if (d?.mode !== "draw") return;
    const [x, y] = point(e);
    if (Math.abs(x - d.ax) < MIN_DRAG && Math.abs(y - d.ay) < MIN_DRAG) return;
    addRegion(regionFromPoints(nextId.current++, d.ax, d.ay, x, y));
  }

  function addRegion(r: Region) {
    setRegions((rs) => [...rs, r]);
    setPicks((p) => ({ ...p, [r.id]: { menuId: null, portion: 1 } }));
  }

  function removeRegion(id: number) {
    setRegions((rs) => rs.filter((r) => r.id !== id));
    setPicks((p) => {
      const next = { ...p };
      delete next[id];
      return next;
    });
  }

  const update = (id: number, patch: Partial<Pick>) => setPicks((p) => ({ ...p, [id]: { ...p[id], ...patch } }));
  const pickMenu = (id: number, menuId: number | null) => update(id, { menuId, food: undefined, auto: false });
  const pickFood = (id: number, food: Food) => {
    update(id, { menuId: null, food, auto: false });
    setSearchFor(null);
  };
  const byId = new Map(menus.map((m) => [m.id, m]));
  const chosen = regions.flatMap((r): { menu: Nutrients; portion: number; item: Parameters<typeof saveMeal>[0]["items"][number] }[] => {
    const p = picks[r.id];
    if (p?.food) return [{ menu: p.food, portion: p.portion, item: { food_code: p.food.code, portion: p.portion } }];
    const m = p?.menuId != null ? byId.get(p.menuId) : undefined;
    return m ? [{ menu: m, portion: p.portion, item: { menu_id: m.id, portion: p.portion } }] : [];
  });
  const total = sumItems(chosen);

  function onSave() {
    startSaving(async () => {
      const err = await saveMeal({ meal, items: chosen.map((c) => c.item) });
      if (err) setStatus(err);
    });
  }

  const box = (r: Region) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="group" aria-label="끼니">
        {(Object.keys(MEAL_LABEL) as Meal[]).map((m) => (
          <button
            key={m}
            onClick={() => setMeal(m)}
            aria-pressed={m === meal}
            className={`rounded-full border px-3 py-1 text-sm ${m === meal ? "bg-black text-white" : ""}`}
          >
            {MEAL_LABEL[m]}
          </button>
        ))}
      </div>

      {/* 1. 입력: 사진 + 사용자가 그린 음식 영역 */}
      {photo ? (
        <div
          className="relative touch-none select-none overflow-hidden rounded-xl border"
          style={{ aspectRatio: photo.aspect }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 blob 미리보기라 next/image가 필요 없다 */}
          <img src={photo.url} alt="선택한 식판 사진" draggable={false} className="pointer-events-none block h-full w-full" />
          {regions.map((r, i) => (
            <div
              key={r.id}
              data-region={r.id}
              className="absolute cursor-move border-2 border-emerald-500 bg-emerald-500/10"
              style={box(r)}
            >
              <span className="absolute left-0 top-0 bg-emerald-500 px-1 text-[11px] text-white">{i + 1}</span>
              <button
                type="button"
                onClick={() => removeRegion(r.id)}
                aria-label={`영역 ${i + 1} 지우기`}
                className="absolute right-0 top-0 h-6 w-6 bg-white/90 text-sm leading-6 text-gray-700"
              >
                ×
              </button>
              <span
                data-handle
                aria-hidden
                className="absolute -bottom-1.5 -right-1.5 h-5 w-5 cursor-nwse-resize rounded-full border-2 border-white bg-emerald-500"
              />
            </div>
          ))}
          {draft && <div className="absolute border-2 border-dashed border-emerald-600" style={box(draft)} />}
        </div>
      ) : (
        <label className="block cursor-pointer rounded-xl border-2 border-dashed text-center text-sm">
          <span className="block aspect-[4/3] w-full content-center">식판 사진 찍기 / 고르기</span>
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0])} />
        </label>
      )}
      {photo && (
        <div className="flex gap-2 text-sm">
          <button
            type="button"
            onClick={() => addRegion({ id: nextId.current++, x: 0.35, y: 0.35, w: 0.3, h: 0.3 })}
            className="rounded-lg border px-3 py-1"
          >
            영역 추가
          </button>
          <label className="cursor-pointer rounded-lg border px-3 py-1">
            다른 사진
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0])} />
          </label>
        </div>
      )}
      <p className="text-xs text-gray-500">
        사진 위를 끌어서 음식 하나마다 네모를 그려 주세요. 네모를 끌면 이동, 오른쪽 아래 점을 끌면 크기 조절, ×는 삭제예요. 사진은 서버로
        보내지 않아요.
      </p>

      {/* 2. AI 결과 영역 */}
      <section className="space-y-2 rounded-2xl border p-4" aria-live="polite">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">인식 결과</h2>
          <span className={`rounded px-2 py-0.5 text-xs ${AI_BADGE[ai][1]}`}>{AI_BADGE[ai][0]}</span>
        </div>
        <p className="text-xs text-gray-500">
          {ai === "failed"
            ? "AI 모델을 불러오지 못했어요. 잘린 이미지를 보고 직접 골라 주세요."
            : "영역마다 메뉴 후보 3개와 모델 예측 확률을 보여 드려요. 확률이 낮으면 '확인 필요'로 표시돼요. 후보를 누르거나 목록에서 직접 고를 수 있어요."}
          {" 목록에 없는 음식은 '기타 · 직접 입력'으로 찾아요."}
          {ai !== "failed" && todayClasses?.length ? ` 오늘 ${MEAL_LABEL[meal]} 식단표 메뉴에 가산점을 줘요.` : ""}
        </p>
        {!regions.length && (
          <p className="text-sm text-gray-400">{photo ? "음식 영역을 그리면 잘라서 보여 드려요." : "사진을 고르면 시작할 수 있어요."}</p>
        )}
        <ul className="space-y-2">
          {regions.map((r, i) => {
            const p = picks[r.id] ?? { menuId: null, portion: 1 };
            const pred = preds[r.id];
            return (
              <li key={r.id} className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="w-4 text-center text-xs text-gray-500">{i + 1}</span>
                  {thumbs[r.id] ? (
                    // eslint-disable-next-line @next/next/no-img-element -- 캔버스 crop 미리보기 (모델 입력과 같은 224×224)
                    <img src={thumbs[r.id]} alt={`영역 ${i + 1}`} className="h-12 w-12 rounded" />
                  ) : (
                    <span className="h-12 w-12 rounded bg-gray-100" />
                  )}
                  <select
                    value={p.food ? "food" : (p.menuId ?? "")}
                    onChange={(e) =>
                      e.target.value === "food" ? setSearchFor(r.id) : pickMenu(r.id, e.target.value ? Number(e.target.value) : null)
                    }
                    className="min-w-0 flex-1 rounded border p-1 text-sm"
                    aria-label={`영역 ${i + 1} 메뉴`}
                  >
                    <option value="">{menus.length ? "메뉴 선택" : "메뉴 데이터 준비 중"}</option>
                    {menus.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                    <option value="food">{p.food ? `${p.food.name.replaceAll("_", " ")} (직접 입력)` : "기타 · 직접 입력…"}</option>
                  </select>
                  <select
                    value={p.portion}
                    onChange={(e) => update(r.id, { portion: Number(e.target.value) })}
                    className="rounded border p-1 text-sm"
                    aria-label={`영역 ${i + 1} 양`}
                  >
                    {PORTIONS.map((v) => (
                      <option key={v} value={v}>
                        {v}인분
                      </option>
                    ))}
                  </select>
                </div>
                {pred && (
                  <div className="flex flex-wrap items-center gap-1 pl-20 text-xs" aria-label={`영역 ${i + 1} AI 후보`}>
                    {!pred.confident && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">확인 필요</span>}
                    {pred.top3.map((c) => {
                      const menuId = byClass.get(c.classId);
                      const on = menuId != null && p.menuId === menuId;
                      return (
                        <button
                          key={c.classId}
                          type="button"
                          disabled={menuId == null}
                          onClick={() => pickMenu(r.id, menuId!)}
                          aria-pressed={on}
                          className={`rounded-full border px-2 py-0.5 ${on ? "bg-black text-white" : ""} disabled:cursor-default`}
                        >
                          {c.name} {Math.round(c.prob * 100)}%
                        </button>
                      );
                    })}
                    {/* 확신이 낮으면 모델이 모르는 음식일 수 있다: 오늘 식단표의 클래스 없는 메뉴와 직접 입력을 같이 보여 준다 */}
                    {!pred.confident &&
                      extras.map((m) => (
                        <button
                          key={`menu-${m.id}`}
                          type="button"
                          onClick={() => pickMenu(r.id, m.id)}
                          aria-pressed={p.menuId === m.id}
                          className={`rounded-full border border-dashed px-2 py-0.5 ${p.menuId === m.id ? "bg-black text-white" : ""}`}
                        >
                          {m.name}
                        </button>
                      ))}
                    {!pred.confident && (
                      <button type="button" onClick={() => setSearchFor(r.id)} className="rounded-full border border-dashed px-2 py-0.5">
                        기타 · 직접 입력
                      </button>
                    )}
                  </div>
                )}
                {p.food && searchFor !== r.id && (
                  <p className="pl-20 text-xs text-gray-600">
                    직접 입력: {p.food.name.replaceAll("_", " ")} · 1인분 {p.food.serving} · {Math.round(p.food.kcal)}kcal{" "}
                    <button type="button" onClick={() => setSearchFor(r.id)} className="underline">
                      바꾸기
                    </button>
                  </p>
                )}
                {searchFor === r.id && (
                  <div className="pl-20">
                    <FoodSearch label={`영역 ${i + 1} 음식 검색`} onPick={(f) => pickFood(r.id, f)} onClose={() => setSearchFor(null)} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {chosen.length > 0 && (
          <p className="text-sm">
            {NUTRIENT_KEYS.map((k) => `${NUTRIENT_LABEL[k]} ${Math.round(total[k])}${NUTRIENT_UNIT[k]}`).join(" · ")}
            <span className="ml-1 text-xs text-gray-400">(추정치)</span>
          </p>
        )}
      </section>

      {status && <p className="text-sm text-gray-600">{status}</p>}

      {loggedIn ? (
        <button onClick={onSave} disabled={saving || !chosen.length} className="w-full rounded-xl bg-black p-3 text-white disabled:opacity-40">
          {saving ? "저장 중…" : "기록 저장"}
        </button>
      ) : (
        <Link href="/login" className="block rounded-xl border p-3 text-center text-sm">
          로그인하면 기록을 저장하고 주간 분석을 볼 수 있어요
        </Link>
      )}
    </div>
  );
}
