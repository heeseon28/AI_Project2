import Link from "next/link";
import { Suspense } from "react";
import { currentMeal } from "@/lib/date";
import { NUTRIENT_KEYS, NUTRIENT_LABEL, NUTRIENT_UNIT, sumItems } from "@/lib/nutrition";
import { getSession } from "@/lib/supabase/server";
import { MEAL_LABEL, type Meal } from "@/lib/types";
import { loadWeekData } from "@/lib/week";
import { StrategyCard } from "./_components/StrategyCard";

const MEALS = Object.keys(MEAL_LABEL) as Meal[];

export default function HomePage() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">불러오는 중…</p>}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const session = await getSession();
  if (!session?.profile) return <Intro />;
  const week = await loadWeekData(session.supabase, session.profile);
  const today = sumItems(week.todayLogs.flatMap((l) => l.meal_items));
  const now = currentMeal();
  const nowLogged = week.todayLogs.some((l) => l.meal === now);

  return (
    <>
      <section className="space-y-1">
        <h1 className="text-xl font-bold">오늘 끼니</h1>
        <p className="text-sm text-gray-500">식판을 찍으면 AI가 메뉴를 알아보고, 부족한 영양소를 채울 다음 끼니를 추천해요.</p>
      </section>

      <Link href="/log/new" className="block rounded-xl bg-brand p-3 text-center text-white">
        {nowLogged ? "식판 찍어서 기록하기" : `식판 찍어서 ${MEAL_LABEL[now]} 기록하기`}
      </Link>

      <section className="card p-4">
        <h2 className="mb-1 font-semibold">오늘 끼니</h2>
        <ul className="divide-y text-sm">
          {MEALS.flatMap((m) => {
            const logs = week.todayLogs.filter((l) => l.meal === m);
            if (!logs.length)
              return [
                <li key={m} className="flex min-h-11 items-center gap-3">
                  <b className="w-8 shrink-0">{MEAL_LABEL[m]}</b>
                  <span className="text-gray-500">아직 기록 안 했어요</span>
                  {m === now && <span className="rounded-full bg-amber-100 px-2 text-xs text-amber-900">지금</span>}
                </li>,
              ];
            return logs.map((l) => (
              <li key={l.id} className="flex min-h-11 items-center gap-3">
                <b className="w-8 shrink-0">{MEAL_LABEL[m]}</b>
                <span className="min-w-0 flex-1 py-2">
                  {l.meal_items.map((i) => (i.portion === 1 ? i.menu.name : `${i.menu.name} ${i.portion}인분`)).join(", ")}
                </span>
                <Link
                  href={`/log/${l.id}`}
                  aria-label={`${MEAL_LABEL[m]} 기록 수정`}
                  className="-mr-3 inline-flex min-h-11 shrink-0 items-center px-3 text-gray-500 underline"
                >
                  수정
                </Link>
              </li>
            ));
          })}
        </ul>
      </section>

      <section className="space-y-2 card p-4">
        <h2 className="font-semibold">
          오늘 달성률 <span className="text-xs font-normal text-gray-500">추정치</span>
        </h2>
        {week.targets.note && (
          <p className="text-xs text-gray-500">
            {week.targets.note}{" "}
            <Link href="/profile" className="underline">
              내 정보
            </Link>
          </p>
        )}
        {NUTRIENT_KEYS.map((k) => {
          const ratio = today[k] / week.targets.daily[k];
          const over = k === "sodium" && ratio > 1; // 나트륨은 상한이라 넘으면 나쁘다
          return (
            <div key={k} className="text-sm">
              <div className="flex justify-between gap-2">
                <span>
                  {NUTRIENT_LABEL[k]}
                  {k === "sodium" && <span className="text-xs text-gray-500"> (상한)</span>}
                </span>
                <span>
                  {Math.round(today[k])} / {Math.round(week.targets.daily[k])}
                  {NUTRIENT_UNIT[k]}{" "}
                  <span className={over ? "font-semibold text-amber-700" : "text-gray-500"}>
                    {over ? `${Math.round(today[k] - week.targets.daily[k])}${NUTRIENT_UNIT[k]} 초과` : `${Math.round(ratio * 100)}%`}
                  </span>
                </span>
              </div>
              <div aria-hidden className="h-2 rounded bg-gray-200">
                <div
                  className={`h-2 rounded ${over ? "bg-amber-500" : k === "sodium" ? "bg-gray-400" : "bg-brand"}`}
                  style={{ width: `${Math.min(100, ratio * 100)}%` }}
                />
              </div>
            </div>
          );
        })}
      </section>

      <StrategyCard week={week} />
    </>
  );
}

/** 로그인 전 메인: 서비스 목적과 사용 흐름 (과제 Task 1: 서비스 목적을 알리는 메인 페이지) */
function Intro() {
  return (
    <>
      <section className="space-y-3 rounded-3xl bg-brand-soft p-5 pt-6">
        <TrayMark />
        <h1 className="text-3xl text-brand">학식 코치</h1>
        <p className="text-gray-700">KENTECH 학식 식판을 찍으면 AI가 메뉴를 알아보고, 이번 주 부족한 영양소를 채울 다음 끼니 메뉴를 추천해요.</p>
        <Link href="/log/new" className="block rounded-xl bg-brand p-3 text-center font-semibold text-white shadow-sm">
          식판 찍어 보기
        </Link>
        <p className="text-center text-xs text-gray-600">로그인 없이 메뉴 인식과 영양 확인까지 해 볼 수 있어요.</p>
      </section>

      <ol className="space-y-3 card p-4 text-sm">
        {[
          ["찍기", "식판 사진을 찍으면 음식 칸이 자동으로 그려져요. 틀린 칸은 고치면 돼요."],
          ["인식", "AI가 칸마다 메뉴 후보 3개와 예측 확률을 보여 줘요. 틀리면 눌러서 바꿔요."],
          ["기록·추천", "저장하면 오늘 달성률과 이번 주 부족분을 보고, 식단표에서 다음 끼니를 추천받아요."],
        ].map(([title, body], i) => (
          <li key={title} className="flex gap-3">
            <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
              {i + 1}
            </span>
            <p>
              <b>{title}</b> {body}
            </p>
          </li>
        ))}
      </ol>

      <ul className="list-disc space-y-1 card p-4 pl-8 text-sm text-gray-600">
        <li>
          메뉴 인식은 우리 팀이 한국 음식·학식 사진으로 직접 학습한 <b>CNN</b>이 휴대폰 브라우저에서 바로 해요.
        </li>
        <li>AI도 틀릴 수 있어서, 예측 확률이 낮은 칸은 &lsquo;확인 필요&rsquo;로 표시하고 직접 고를 수 있어요.</li>
        <li>영양값은 식약처 음식 DB 1인분 기준 추정치예요.</li>
      </ul>

      <Link href="/login" className="block rounded-xl border p-3 text-center">
        로그인하고 기록 저장하기
      </Link>
    </>
  );
}

/** 식판 모양 표시 (칸 다섯 개). 장식이라 화면 읽기에서는 뺀다 */
function TrayMark() {
  return (
    <svg aria-hidden viewBox="0 0 48 36" className="h-10 w-auto">
      <rect x="1" y="1" width="46" height="34" rx="7" fill="#fff" stroke="var(--color-brand)" strokeWidth="2" />
      <rect x="6" y="6" width="10" height="9" rx="3" fill="#f2b84b" />
      <rect x="19" y="6" width="10" height="9" rx="3" fill="#e4572e" />
      <rect x="32" y="6" width="10" height="9" rx="3" fill="#8bbf6a" />
      <rect x="6" y="19" width="16" height="11" rx="4" fill="#efe7da" />
      <rect x="26" y="19" width="16" height="11" rx="4" fill="#d98c4a" />
    </svg>
  );
}
