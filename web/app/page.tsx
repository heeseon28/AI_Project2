import Link from "next/link";
import { Suspense } from "react";
import { Char, Loading, MEAL_CHAR, type CharName } from "@/app/_components/Char";
import { currentMeal } from "@/lib/date";
import { NUTRIENT_KEYS, NUTRIENT_LABEL, NUTRIENT_UNIT, sumItems } from "@/lib/nutrition";
import { getSession } from "@/lib/supabase/server";
import { MEAL_LABEL, type Meal, type Nutrients } from "@/lib/types";
import { loadWeekData } from "@/lib/week";
import { StrategyCard } from "./_components/StrategyCard";

const MEALS = Object.keys(MEAL_LABEL) as Meal[];
// 영양소마다 그 영양소가 많은 음식을 든 캐릭터
const NUTRIENT_CHAR: Record<keyof Nutrients, CharName> = {
  kcal: "kurimanju-tempura",
  carb: "hachiware-rice",
  protein: "hachiware-shrimp",
  fat: "momonga-skewer",
  sodium: "momonga-soup",
};
const GREETING: Record<Meal, string> = { breakfast: "좋은 아침이에요", lunch: "점심 맛있게 드세요", dinner: "오늘도 수고했어요" };

export default function HomePage() {
  return (
    <Suspense fallback={<Loading />}>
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
      <section className="card pop relative overflow-hidden p-5">
        <div className="relative z-10 max-w-[62%] space-y-1">
          <p className="text-sm text-gray-500">{GREETING[now]}</p>
          <h1 className="text-2xl text-brand">오늘 끼니</h1>
          <p className="text-sm text-gray-600">식판을 찍으면 AI가 메뉴를 알아보고, 부족한 영양소를 채울 다음 끼니를 추천해요.</p>
        </div>
        <Char name={MEAL_CHAR[now]} size={104} priority className="float absolute right-3 bottom-2" />
      </section>

      <Link href="/log/new" className="btn-primary block rounded-2xl p-3.5 text-center font-semibold">
        {nowLogged ? "식판 찍어서 기록하기" : `식판 찍어서 ${MEAL_LABEL[now]} 기록하기`}
      </Link>

      <section className="card p-4">
        <h2 className="mb-2 font-semibold">오늘 끼니</h2>
        <ul className="space-y-2 text-sm">
          {MEALS.flatMap((m) => {
            const logs = week.todayLogs.filter((l) => l.meal === m);
            const icon = <Char name={MEAL_CHAR[m]} size={36} className={logs.length ? "" : "opacity-40 grayscale"} />;
            if (!logs.length)
              return [
                <li key={m} className="flex min-h-12 items-center gap-3 rounded-2xl bg-white/50 px-3">
                  {icon}
                  <b className="w-8 shrink-0">{MEAL_LABEL[m]}</b>
                  <span className="flex-1 text-gray-500">아직 기록 안 했어요</span>
                  {m === now && <span className="rounded-full bg-amber-100 px-2 text-xs text-amber-900">지금</span>}
                </li>,
              ];
            return logs.map((l) => (
              <li key={l.id} className="flex min-h-12 items-center gap-3 rounded-2xl bg-white/70 px-3">
                {icon}
                <b className="w-8 shrink-0">{MEAL_LABEL[m]}</b>
                <span className="min-w-0 flex-1 py-2">
                  {l.meal_items.map((i) => (i.portion === 1 ? i.menu.name : `${i.menu.name} ${i.portion}인분`)).join(", ")}
                </span>
                <Link
                  href={`/log/${l.id}/hearing`}
                  aria-label={`${MEAL_LABEL[m]} 메뉴 청문회`}
                  className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-brand-soft px-3 text-xs font-semibold text-brand"
                >
                  청문회
                </Link>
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

      <section className="card space-y-3 p-4">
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
            <div key={k} className="flex items-center gap-3 text-sm">
              <Char name={NUTRIENT_CHAR[k]} size={34} className="shrink-0" />
              <div className="min-w-0 flex-1">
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
                <div aria-hidden className="mt-1 h-2.5 overflow-hidden rounded-full bg-white/70 ring-1 ring-gray-200/70">
                  <div
                    className={`h-full rounded-full ${over ? "bg-amber-500" : k === "sodium" ? "bg-gray-400" : "bg-gradient-to-r from-emerald-400 to-brand"}`}
                    style={{ width: `${Math.min(100, ratio * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <StrategyCard week={week} />
    </>
  );
}

const STEPS: { title: string; body: string; char: CharName }[] = [
  { title: "찍기", body: "식판 사진을 찍으면 AI가 음식 칸을 자동으로 찾아 그려요. 틀린 칸은 고치면 돼요.", char: "chiikawa-rice" },
  { title: "인식", body: "AI가 칸마다 메뉴 후보 3개와 예측 확률을 보여 줘요. 틀리면 눌러서 바꿔요.", char: "hachiware-shrimp" },
  { title: "기록·추천", body: "저장하면 오늘 달성률과 이번 주 부족분을 보고, 식단표에서 다음 끼니를 추천받아요.", char: "usagi-salad" },
];
// 소개 화면 아래에 줄지어 선 친구들
const PARADE: CharName[] = ["kurimanju-onigiri", "usagi-soup", "chiikawa-cup-ramen", "hachiware-egg-rice", "shisa-sweet-potato"];

/** 로그인 전 메인: 서비스 목적과 사용 흐름 (과제 Task 1: 서비스 목적을 알리는 메인 페이지) */
function Intro() {
  return (
    <>
      <section className="card pop relative overflow-hidden px-5 pt-6 pb-5">
        <div aria-hidden className="absolute -top-16 -right-10 h-48 w-48 rounded-full bg-emerald-200/50 blur-2xl" />
        <div className="relative space-y-3">
          <p className="inline-flex rounded-full bg-white/70 px-3 py-1 text-xs font-semibold text-brand ring-1 ring-white">KENTECH 학식 · AI 영양 코치</p>
          <h1 className="text-4xl leading-tight text-brand">
            학식 코치
          </h1>
          <p className="text-gray-700">식판을 찍으면 AI가 메뉴를 알아보고, 이번 주 부족한 영양소를 채울 다음 끼니 메뉴를 추천해요.</p>
          <Char name="chiikawa-chef" size={120} priority className="float mx-auto" />
          <Link href="/log/new" className="btn-primary block rounded-2xl p-3.5 text-center font-semibold">
            식판 찍어 보기
          </Link>
          <p className="text-center text-xs text-gray-600">로그인 없이 메뉴 인식과 영양 확인까지 해 볼 수 있어요.</p>
        </div>
      </section>

      <ol className="space-y-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="card pop flex items-center gap-3 p-4 text-sm" style={{ animationDelay: `${(i + 1) * 80}ms` }}>
            <Char name={s.char} size={56} className="shrink-0" />
            <p>
              <span className="mr-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-white">{i + 1}</span>
              <b>{s.title}</b> {s.body}
            </p>
          </li>
        ))}
      </ol>

      <section className="card space-y-2 p-4 text-sm text-gray-700">
        <h2 className="font-semibold text-foreground">이렇게 만들었어요</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            음식 칸 찾기와 메뉴 인식은 우리 팀이 학식·한국 음식 사진으로 직접 학습한 <b>CNN 두 개</b>가 휴대폰 브라우저에서 바로 해요. 사진은 서버로 보내지 않아요.
          </li>
          <li>AI도 틀릴 수 있어서, 예측 확률이 낮은 칸은 &lsquo;확인 필요&rsquo;로 표시하고 직접 고를 수 있어요.</li>
          <li>영양값은 식약처 음식 DB 1인분 기준 추정치예요.</li>
        </ul>
      </section>

      <div aria-hidden className="flex items-end justify-center -space-x-1 pt-2">
        {PARADE.map((c, i) => (
          <Char key={c} name={c} size={i === 2 ? 64 : 52} className="float" />
        ))}
      </div>

      <Link href="/hearing" className="card flex items-center justify-center gap-2 rounded-2xl p-3.5 font-semibold">
        <Char name="kurimanju-tea" size={32} /> 예시 식사로 메뉴 청문회 보기
      </Link>
      <Link href="/login" className="card block rounded-2xl p-3.5 text-center font-semibold">
        로그인하고 기록 저장하기
      </Link>
    </>
  );
}
