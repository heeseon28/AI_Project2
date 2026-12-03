import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./LoginForm";
import { Loading } from "@/app/_components/Char";

export const metadata: Metadata = { title: "로그인" };

// ?next=는 로그인이 필요한 화면에서 proxy.ts가 붙인다. 로그인 뒤 그 화면으로 돌아간다.
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<Loading />}>
      <Login searchParams={searchParams} />
    </Suspense>
  );
}

async function Login({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { next } = await searchParams;
  return <LoginForm next={typeof next === "string" ? next : "/"} />;
}
