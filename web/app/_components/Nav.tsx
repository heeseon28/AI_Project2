"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { Suspense } from "react";

// 아이콘은 24x24 선 그림 (의존성 없이 인라인 SVG)
const TABS = [
  { href: "/", label: "홈", icon: "M3 11l9-8 9 8M5 9.5V21h5v-6h4v6h5V9.5" },
  {
    href: "/log/new",
    label: "기록",
    icon: "M3 8h4l2-3h6l2 3h4v12H3zM12 17a4 4 0 100-8 4 4 0 000 8z",
  },
  {
    href: "/dashboard",
    label: "분석",
    icon: "M4 21V11M10 21V4M16 21v-7M22 21H2",
  },
  {
    href: "/profile",
    label: "내 정보",
    icon: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  },
];

/** 하단 탭. 현재 화면의 탭을 굵게 표시하고 aria-current를 단다. */
export function Nav() {
  return (
    <nav
      aria-label="주 메뉴"
      className="card fixed inset-x-3 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-20 mx-auto max-w-md rounded-full"
    >
      {/* /log/[id]처럼 주소를 미리 모르는 화면에서는 현재 탭을 요청 때 알 수 있어서 Suspense가 필요하다 */}
      <Suspense fallback={<Tabs current={undefined} />}>
        <CurrentTabs />
      </Suspense>
    </nav>
  );
}

function CurrentTabs() {
  return <Tabs current={useSelectedLayoutSegment() ?? ""} />;
}

function Tabs({ current }: { current: string | undefined }) {
  return (
    <ul className="flex px-1">
      {TABS.map((t) => {
        const active = t.href.split("/")[1] === current; // 첫 경로 조각으로 비교: /log/3도 기록 탭
        return (
          <li key={t.href} className="flex-1">
            <Link
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${active ? "font-semibold text-brand" : "text-gray-500"}`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className={`box-content h-6 w-6 rounded-full px-4 py-0.5 ${active ? "bg-brand-soft" : ""}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={active ? 2.2 : 1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={t.icon} />
              </svg>
              {t.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
