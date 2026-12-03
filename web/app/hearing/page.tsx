import type { Metadata } from "next";
import { Char } from "@/app/_components/Char";
import { Courtroom } from "./Courtroom";

export const metadata: Metadata = { title: "메뉴 청문회 예시" };

/** 로그인 없이 보는 예시 식사 청문회 (저장하지 않음) */
export default function HearingDemoPage() {
  return (
    <>
      <div className="flex items-center gap-3">
        <Char name="kurimanju-tea" size={64} priority />
        <div>
          <h1 className="text-xl font-bold">메뉴 청문회</h1>
          <p className="text-sm text-gray-500">먹은 메뉴와 못 고른 메뉴가 증인으로 나와 내 선택을 따져요.</p>
        </div>
      </div>
      <Courtroom demo initial={null} />
    </>
  );
}
