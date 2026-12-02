"use client";

import { useEffect, useState } from "react";
import { normalize } from "@/lib/food-search";
import type { Food } from "@/lib/types";
import { searchFoods } from "./actions";

/** "기타 · 직접 입력": 모델이 모르는 음식도 식약처 음식 DB에서 찾아 칼로리를 기록한다. */
export function FoodSearch({ label, onPick, onClose }: { label: string; onPick: (f: Food) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Food[] | null>(null);
  const ready = q.trim().length >= 2;

  useEffect(() => {
    if (!ready) return;
    let stale = false; // 입력이 바뀌면 옛 결과는 버린다
    const t = setTimeout(() => {
      searchFoods(q)
        .then((r) => !stale && setResults(r))
        .catch(() => !stale && setResults([]));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q, ready]);

  const shown = ready ? results : null;
  // 검색어 전체가 들어간 이름이 없으면 부분만 겹치는 음식까지 넓힌 결과다
  const widened = !!shown?.length && !shown.some((f) => normalize(f.name).includes(normalize(q)));
  return (
    <div className="space-y-1 rounded-lg border p-2 text-sm">
      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="음식 이름 (예: 된장국, 순대, 겉절이)"
          aria-label={label}
          className="min-w-0 flex-1 rounded border p-1"
        />
        <button type="button" onClick={onClose} className="rounded border px-2">
          닫기
        </button>
      </div>
      {widened && <p className="text-xs text-gray-500">같은 이름이 없어 비슷한 음식을 보여 드려요. 가장 가까운 걸 고르세요.</p>}
      {shown &&
        (shown.length ? (
          <ul className="max-h-48 overflow-y-auto">
            {shown.map((f) => (
              <li key={f.code}>
                <button type="button" onClick={() => onPick(f)} className="w-full rounded px-1 py-1 text-left hover:bg-gray-100">
                  {f.name.replaceAll("_", " ")}{" "}
                  <span className="text-xs text-gray-500">
                    {f.origin.split("(")[0]} · 1인분 {f.serving} · {Math.round(f.kcal)}kcal
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-gray-500">찾는 음식이 없어요. 다른 이름으로 찾아 보세요.</p>
        ))}
      <p className="text-[11px] text-gray-400">영양 정보: 식품의약품안전처 음식 영양성분 DB</p>
    </div>
  );
}
