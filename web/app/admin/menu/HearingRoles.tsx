"use client";

import { useFormStatus } from "react-dom";
import { setHearingRole } from "./actions";

const ROLES = { staple: "밥", main: "주찬·한 그릇", side: "반찬", soup: "국·찌개", drink: "음료", unknown: "모름(비교 안 함)" };
const RELATIONS = { replace: "대신함", accompany: "곁들임", unknown: "모름" };
export type RoleRow = { id: number; name: string; hearing_role: keyof typeof ROLES; hearing_relation: keyof typeof RELATIONS };

/** 메뉴 청문회 역할 검수. 같은 역할끼리만 "열량이 높은 편/낮은 편"을 비교한다 */
export function HearingRoles({ menus }: { menus: RoleRow[] }) {
  return (
    <details className="card rounded-3xl p-4">
      <summary className="cursor-pointer font-semibold">
        청문회 역할 <span className="text-xs font-normal text-gray-500">모름 {menus.filter((m) => m.hearing_role === "unknown").length}개</span>
      </summary>
      <ul className="mt-3 divide-y divide-gray-100">
        {menus.map((m) => (
          <li key={m.id}>
            <form action={setHearingRole} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <input type="hidden" name="id" value={m.id} />
              <span className="min-w-24 flex-1">{m.name}</span>
              <select name="hearing_role" defaultValue={m.hearing_role} aria-label={`${m.name} 역할`} className="min-h-11 rounded-xl border border-gray-200 px-2">
                {Object.entries(ROLES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select name="hearing_relation" defaultValue={m.hearing_relation} aria-label={`${m.name} 관계`} className="min-h-11 rounded-xl border border-gray-200 px-2">
                {Object.entries(RELATIONS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <SaveButton />
            </form>
          </li>
        ))}
      </ul>
    </details>
  );
}

// 저장 결과를 돌려주지 않는 액션이라 누른 뒤 진행 중인지만 보여 준다 (끝나면 목록이 새로 그려진다)
function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} className="min-h-11 rounded-full bg-brand-soft px-3 font-semibold text-brand disabled:opacity-60">
      {pending ? "저장 중…" : "저장"}
    </button>
  );
}
