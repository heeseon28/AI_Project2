import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProposeEval } from "./ProposeEval";

export const metadata: Metadata = { title: "자동 칸 평가 (개발용)" };

// 개발 서버(npm run dev)에서만 열린다. 배포 사이트에는 없다.
export default function ProposeEvalPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ProposeEval />;
}
