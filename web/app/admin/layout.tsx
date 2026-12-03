import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "@/lib/supabase/server";
import { Loading } from "@/app/_components/Char";

// 관리자 지정: Supabase SQL Editor에서 update profiles set role = 'admin' where id = '<uuid>';
// 여기서는 화면만 가린다. 쓰기는 server action의 관리자 확인과 RLS(is_admin)가 막는다.
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={<Loading />}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}

async function AdminGate({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login?next=/admin/menu"); // 보통은 proxy.ts가 먼저 보낸다
  if (session.profile?.role === "admin") return children;
  return (
    <>
      <h1 className="text-xl font-bold">관리자 전용</h1>
      <p className="text-sm text-gray-500">식단표 관리는 관리자 계정만 쓸 수 있어요.</p>
      <Link href="/" className="block rounded-2xl btn-primary p-3 font-semibold text-center text-white">
        홈으로
      </Link>
    </>
  );
}
