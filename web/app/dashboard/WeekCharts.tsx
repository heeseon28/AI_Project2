"use client";

import { Bar, BarChart, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { daysLeftInWeek } from "@/lib/date";
import { achievement, NUTRIENT_KEYS, NUTRIENT_LABEL } from "@/lib/nutrition";
import type { WeekData } from "@/lib/week";

const fmt = (x: number) => Math.round(x).toLocaleString("ko-KR");

/** PRD M5: 주간 달성률 레이더 + 14일 칼로리 막대. 차트는 그림일 뿐이고 같은 수치를 글로도 보여 준다. */
export function WeekCharts({ week }: { week: WeekData }) {
  const daysSoFar = 7 - daysLeftInWeek(week.today);
  const soFarTarget = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, week.targets.daily[k] * daysSoFar])) as WeekData["eatenThisWeek"];
  const ach = achievement(week.eatenThisWeek, soFarTarget);
  const radar = NUTRIENT_KEYS.map((k) => ({ key: k, name: NUTRIENT_LABEL[k], pct: Math.round(ach[k] * 100), goal: 100 }));
  const bars = week.history.map((d, i) => {
    const [, m, day] = week.historyDates[i].split("-");
    return { date: `${+m}/${+day}`, kcal: Math.round(d.kcal) };
  });
  const logged = week.history.filter((d) => d.kcal > 0);
  const avgKcal = logged.reduce((a, d) => a + d.kcal, 0) / (logged.length || 1);
  const targetKcal = Math.round(week.targets.daily.kcal);

  return (
    <section className="space-y-4 rounded-2xl border p-4">
      <div>
        <h2 className="font-semibold">이번 주 달성률</h2>
        <p className="text-xs text-gray-500">월요일부터 오늘까지 목표 대비 · 추정치</p>
      </div>
      <div className="h-60" aria-hidden>
        <ResponsiveContainer>
          <RadarChart data={radar} outerRadius="70%" accessibilityLayer={false}>
            <PolarGrid />
            <PolarAngleAxis dataKey="name" fontSize={12} />
            <PolarRadiusAxis domain={[0, 150]} tick={false} axisLine={false} />
            <Radar dataKey="goal" stroke="#9ca3af" strokeDasharray="4 4" fillOpacity={0} isAnimationActive={false} />
            <Radar dataKey="pct" fill="#10b981" fillOpacity={0.4} stroke="#10b981" />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-gray-500">초록 실선이 내 섭취, 회색 점선이 목표(100%)예요. 나트륨은 상한이라 점선 안쪽이 좋아요.</p>
      <ul className="grid grid-cols-5 gap-1 text-center text-xs">
        {radar.map((r) => {
          const over = r.key === "sodium" && r.pct > 100;
          return (
            <li key={r.key}>
              <span className="block text-gray-500">{r.name}</span>
              <span className={`block text-sm font-semibold ${over ? "text-amber-700" : ""}`}>{r.pct}%</span>
              {r.key === "sodium" && <span className={`block ${over ? "text-amber-700" : "text-gray-500"}`}>{over ? "상한 초과" : "상한 대비"}</span>}
            </li>
          );
        })}
      </ul>

      <div>
        <h2 className="font-semibold">최근 14일 칼로리</h2>
        <p className="text-xs text-gray-500">
          기록한 날 {logged.length}일 · 하루 평균 {fmt(avgKcal)}kcal · 목표 {fmt(targetKcal)}kcal(점선)
        </p>
      </div>
      <div className="h-48" aria-hidden>
        <ResponsiveContainer>
          <BarChart data={bars} accessibilityLayer={false}>
            <XAxis dataKey="date" fontSize={10} />
            <YAxis fontSize={10} width={36} />
            <ReferenceLine
              y={targetKcal}
              ifOverflow="extendDomain"
              stroke="#9ca3af"
              strokeDasharray="4 4"
              label={{ value: "목표", position: "insideTopRight", fontSize: 10, fill: "#6b7280" }}
            />
            <Bar dataKey="kcal" fill="#10b981" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
