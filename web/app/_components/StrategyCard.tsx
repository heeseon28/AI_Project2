"use client";

import { Char } from "@/app/_components/Char";
import { useEffect, useState } from "react";
import { addDays, daysLeftInWeek } from "@/lib/date";
import { baselineForecast, weeklyDeficit } from "@/lib/forecast";
import { lstmForecast } from "@/lib/lstm";
import { isUndereating, NUTRIENT_LABEL, NUTRIENT_UNIT } from "@/lib/nutrition";
import { recommend, type Recommendation } from "@/lib/recommend";
import { MEAL_LABEL, type Nutrients } from "@/lib/types";
import type { WeekData } from "@/lib/week";

const DAY = ["일", "월", "화", "수", "목", "금", "토"];
const FILL_KEYS = ["kcal", "carb", "protein", "fat"] as const; // 나트륨은 상한이라 부족분으로 보여 주지 않는다
const MIN_LOGGED_DAYS = 3; // PRD O2: 기록이 이보다 적으면 예측 없이 이번 주 누적량만으로 추천한다

type Result = { deficit: Nutrients; recs: Recommendation[]; source: "LSTM" | "최근 평균" | null };

const fmt = (x: number) => Math.round(x).toLocaleString("ko-KR");

/** 부족분 예측 + 메뉴 추천 카드 (PRD M6, M7). 예측은 브라우저에서 돈다. */
export function StrategyCard({ week }: { week: WeekData }) {
  const [result, setResult] = useState<Result | null>(null);
  const daily = week.targets.daily;
  const loggedDays = week.history.filter((d) => d.kcal > 0).length;
  const enough = loggedDays >= MIN_LOGGED_DAYS;

  useEffect(() => {
    let alive = true;
    const daysLeft = daysLeftInWeek(week.today);
    // 추론 중 에러가 나도 "계산 중"에 멈추지 않게 기준선으로 넘어간다
    (enough ? lstmForecast(week.history, daysLeft).catch(() => null) : Promise.resolve(null)).then((lstm) => {
      if (!alive) return;
      const forecast = lstm ?? (enough ? baselineForecast(week.history, daysLeft) : []);
      const deficit = weeklyDeficit(daily, week.eatenThisWeek, forecast);
      setResult({ deficit, recs: recommend(week.candidates, deficit, daily), source: lstm ? "LSTM" : enough ? "최근 평균" : null });
    });
    return () => {
      alive = false;
    };
  }, [week, daily, enough]);

  const when = (date: string) =>
    date === week.today ? "오늘" : date === addDays(week.today, 1) ? "내일" : `${DAY[new Date(date + "T00:00:00Z").getUTCDay()]}요일`;
  const short = result ? FILL_KEYS.filter((k) => result.deficit[k] >= 1) : [];

  return (
    <section className="space-y-3 card p-4">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-semibold">다음 끼니 추천</h2>
        <Char name="usagi-salad" size={48} className="-my-2" />
      </div>
      {isUndereating(week.history, daily) && (
        <p className="rounded-lg bg-amber-100 p-2 text-sm text-amber-900">
          최근 3일 동안 목표보다 많이 적게 드셨어요. 한 끼 더 챙겨 드세요.
        </p>
      )}
      {!result ? (
        <p role="status" className="text-sm text-gray-500">
          이번 주 부족한 영양소를 계산하고 있어요…
        </p>
      ) : (
        <>
          {result.source ? (
            <div className="space-y-2 text-sm">
              {short.length ? (
                <>
                  <p>지금처럼 먹으면 이번 주가 끝날 때 이만큼 모자랄 것 같아요.</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {short.map((k) => (
                      <li key={k} className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">
                        {NUTRIENT_LABEL[k]} {fmt(result.deficit[k])}
                        {NUTRIENT_UNIT[k]}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>지금처럼 먹으면 이번 주 목표를 채울 것 같아요.</p>
              )}
              <p className="text-xs text-gray-500">
                {result.source === "LSTM"
                  ? "최근 14일 기록으로 AI(LSTM)가 남은 요일 섭취량을 예측했어요."
                  : "최근 기록의 하루 평균으로 남은 요일 섭취량을 예상했어요."}{" "}
                추정치예요.
              </p>
            </div>
          ) : (
            <p className="text-sm text-gray-500">
              {loggedDays ? `기록한 날이 ${loggedDays}일뿐이라` : "아직 기록이 없어서"} 이번 주 목표까지 남은 양으로 추천해요.{" "}
              {MIN_LOGGED_DAYS}일 이상 기록하면 남은 요일 섭취량까지 예측해요.
            </p>
          )}

          {result.recs.length ? (
            <>
              <p className="text-xs text-gray-500">이번 주 남은 식단표에서 부족분을 가장 많이 채우는 메뉴예요. 영양값은 추정치예요.</p>
              <ul className="space-y-2">
                {result.recs.map((r) => (
                  <li key={`${r.date}-${r.meal}-${r.menu.id}`} className="rounded-2xl bg-white/70 p-3 text-sm ring-1 ring-white">
                    <p className="text-xs text-gray-500">
                      {when(r.date)} {MEAL_LABEL[r.meal]} · {r.corner}코너
                    </p>
                    <p className="font-semibold">{r.menu.name}</p>
                    {r.fill && (
                      <p className="text-xs text-gray-600">
                        {NUTRIENT_LABEL[r.fill.key]} {fmt(r.menu[r.fill.key])}
                        {NUTRIENT_UNIT[r.fill.key]} · 부족분의 {Math.round(r.fill.ratio * 100)}%를 채워요
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-gray-500">
              {!week.candidates.length
                ? "이번 주 남은 식단표가 아직 없어요. 식단표가 올라오면 추천해 드려요."
                : !short.length
                  ? "부족한 영양소가 없어서 추천할 메뉴가 없어요."
                  : "남은 식단표에는 부족분을 채울 만한 메뉴가 없어요."}
            </p>
          )}
        </>
      )}
    </section>
  );
}
