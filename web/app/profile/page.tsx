import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { computeTargets, NUTRIENT_KEYS, NUTRIENT_LABEL, NUTRIENT_UNIT } from "@/lib/nutrition";
import { getSession } from "@/lib/supabase/server";
import { signOut } from "../login/actions";
import { ProfileForm } from "./ProfileForm";
import { Char, Loading } from "@/app/_components/Char";

export const metadata: Metadata = { title: "내 정보" };

export default function ProfilePage() {
  return (
    <Suspense fallback={<Loading />}>
      <Profile />
    </Suspense>
  );
}

async function Profile() {
  const session = await getSession();
  if (!session?.profile) redirect("/login?next=/profile");
  const p = session.profile;
  const t = computeTargets(p);

  return (
    <>
      <div className="flex items-center gap-3">
        <h1 className="flex-1 text-2xl text-brand">내 정보</h1>
        <Char name="shisa-bun" size={56} priority className="float" />
      </div>
      <ProfileForm profile={p} />

      <section className="card p-4 text-sm">
        <h2 className="mb-2 font-semibold">하루 목표 (추정)</h2>
        {t.note && <p className="mb-2 text-gray-500">{t.note}</p>}
        {t.bmr && <p>기초대사량 {Math.round(t.bmr)}kcal (Katch-McArdle)</p>}
        {NUTRIENT_KEYS.map((k) => (
          <p key={k}>
            {NUTRIENT_LABEL[k]} {Math.round(t.daily[k])}
            {NUTRIENT_UNIT[k]}
          </p>
        ))}
      </section>

      <section className="space-y-3 card p-4 text-sm">
        <h2 className="font-semibold">계정</h2>
        <p className="break-all text-gray-500">{session.user.email}로 로그인했어요.</p>
        {p.role === "admin" && (
          <Link href="/admin/menu" className="block rounded-xl border p-3 text-center">
            식단표 관리 (관리자)
          </Link>
        )}
        <form action={signOut}>
          <button className="w-full rounded-xl border p-3 text-center">로그아웃</button>
        </form>
      </section>
    </>
  );
}
