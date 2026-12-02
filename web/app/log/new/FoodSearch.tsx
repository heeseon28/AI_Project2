"use client";

import { useEffect, useRef, useState } from "react";
import { normalize, spellings } from "@/lib/food-search";
import type { Food } from "@/lib/types";
import { searchFoods } from "./actions";

/** "기타 · 직접 입력": 모델이 모르는 음식도 식약처 음식 DB에서 찾아 칼로리를 기록한다. */
export function FoodSearch({ label, onPick, onClose }: { label: string; onPick: (f: Food) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  // 어떤 검색어의 결과인지 같이 둔다. foods가 null이면 검색 오류
  const [res, setRes] = useState<{ term: string; foods: Food[] | null } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const term = normalize(q);
  const ready = term.length >= 2;

  useEffect(() => {
    if (!ready) return;
    let stale = false; // 입력이 바뀌면 옛 결과는 버린다
    const t = setTimeout(() => {
      searchFoods(term)
        .then((foods) => !stale && setRes({ term, foods }))
        .catch(() => !stale && setRes({ term, foods: null }));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [term, ready]);

  const loading = ready && res?.term !== term;
  const foods = ready ? res?.foods : null; // 찾는 동안에는 바로 전 결과를 그대로 둔다
  // 검색어(다른 표기 포함)가 이름에 그대로 든 음식이 없으면 부분만 겹치는 음식까지 넓힌 결과다
  const widened = !loading && !!foods?.length && !foods.some((f) => spellings(term).some((t) => normalize(f.name).includes(t)));
  const status = !ready
    ? "두 글자 이상 입력하면 찾아요."
    : loading
      ? "찾는 중…"
      : foods === null
        ? "검색하지 못했어요. 잠시 뒤 다시 해 주세요."
        : !foods?.length
          ? "찾는 음식이 없어요. 다른 이름으로 찾아 보세요."
          : widened
            ? "같은 이름이 없어서 비슷한 음식을 보여 드려요."
            : `${foods.length}개 찾았어요.`;

  return (
    <div className="space-y-2 rounded-xl border p-2 text-sm">
      <div className="flex gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key !== "Enter") return;
            e.preventDefault(); // 수정 화면에서는 폼 안이라 Enter가 저장을 누르면 안 된다
            const first = list.current?.querySelector("button");
            if (first) first.focus(); // 키보드를 내리고 결과로 (Tab으로 다음 결과)
            else e.currentTarget.blur();
          }}
          autoFocus
          enterKeyHint="search"
          autoComplete="off"
          placeholder="음식 이름 (예: 된장국, 순대)"
          aria-label={label}
          // text-base: iOS는 16px보다 작은 입력창에 포커스하면 화면을 확대한다
          className="min-h-11 min-w-0 flex-1 rounded-lg border px-2 text-base"
        />
        <button type="button" onClick={onClose} className="min-h-11 shrink-0 rounded-lg border px-3">
          닫기
        </button>
      </div>
      <p role="status" className="text-xs text-gray-500">
        {status}
      </p>
      {!!foods?.length && (
        <ul ref={list} className={`divide-y ${loading ? "opacity-50" : ""}`}>
          {foods.map((f) => (
            <li key={f.code}>
              <button type="button" onClick={() => onPick(f)} className="block min-h-11 w-full px-1 py-2 text-left hover:bg-gray-100">
                <span className="block">{f.name.replaceAll("_", " ")}</span>
                <span className="block text-xs text-gray-500">
                  {Math.round(f.kcal)}kcal · 1인분 {f.serving} · {f.origin.split("(")[0]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-gray-400">영양값은 추정치예요 · 출처: 식품의약품안전처 음식 영양성분 DB</p>
    </div>
  );
}
