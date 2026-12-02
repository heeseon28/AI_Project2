"use client";

import { startTransition, useActionState } from "react";
import type { Profile } from "@/lib/types";
import { saveProfile } from "./actions";

const BASES = [
  ["male", "성인 남성"],
  ["female", "성인 여성"],
] as const;

const GOALS = [
  ["maintain", "균형 유지"],
  ["muscle", "근육 증가"],
  ["fat_loss", "체지방 관리"],
  ["exam", "시험 기간 컨디션"],
] as const;

const FIELD = "mt-1 w-full rounded-lg border p-3 text-base"; // 16px 미만이면 iPhone이 입력할 때 화면을 확대한다

export function ProfileForm({ profile: p }: { profile: Profile }) {
  const [result, action, pending] = useActionState(saveProfile, null);
  return (
    <form
      action={action}
      // JS가 뜬 뒤에는 onSubmit으로 보낸다. form action으로 보내면 실패해도 React가 입력을 되돌린다
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="space-y-4 text-sm"
    >
      <div className="rounded-2xl border p-4">
        <fieldset className="space-y-2">
          <legend className="mb-2 font-semibold">기본 기준</legend>
          <p className="text-gray-500">고른 기준의 일반 성인 섭취 기준으로 하루 목표를 정해요. 체성분은 넣지 않아도 돼요.</p>
          <div className="grid grid-cols-2 gap-2">
            {BASES.map(([v, l]) => (
              <label key={v} className="flex min-h-11 items-center gap-2 rounded-xl border p-3 text-base has-checked:border-black has-checked:font-semibold">
                <input type="radio" name="sex" value={v} defaultChecked={p.sex === v} required />
                {l}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <details open={p.weight_kg != null || p.body_fat_pct != null} className="space-y-3 rounded-2xl border p-4">
        <summary className="cursor-pointer py-3 font-semibold">개인 목표 (선택)</summary>
        <p className="text-gray-500">체중과 체지방률을 둘 다 넣으면 내 몸에 맞춘 목표로 바뀌어요. 둘 다 비우면 기본 기준을 써요.</p>
        <label className="block">
          체중 (kg)
          <input name="weight_kg" type="number" inputMode="decimal" step="0.1" min="30" max="200" defaultValue={p.weight_kg ?? ""} className={FIELD} />
        </label>
        <label className="block">
          체지방률 (%)
          <input name="body_fat_pct" type="number" inputMode="decimal" step="0.1" min="3" max="60" defaultValue={p.body_fat_pct ?? ""} className={FIELD} />
        </label>
        <label className="block">
          활동량
          <select name="activity_level" defaultValue={String(p.activity_level)} className={FIELD}>
            <option value="1.2">거의 안 움직임</option>
            <option value="1.375">주 1~3회 운동</option>
            <option value="1.55">주 3~5회 운동</option>
            <option value="1.725">거의 매일 운동</option>
          </select>
        </label>
        <label className="block">
          목표
          <select name="goal_mode" defaultValue={p.goal_mode} className={FIELD}>
            {GOALS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-gray-500">체성분은 건강 정보예요. 본인만 볼 수 있고 다른 학생과 비교하지 않아요.</p>
      </details>

      <button disabled={pending} className="w-full rounded-xl bg-black p-3 text-center text-white disabled:opacity-50">
        {pending ? "저장 중…" : "저장"}
      </button>
      <p role="status" className={result?.ok ? "text-emerald-700" : "text-red-600"}>
        {result?.text}
      </p>
    </form>
  );
}
