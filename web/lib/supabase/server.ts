import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Profile } from "@/lib/types";

/** Supabase 환경변수가 없어도(초기 배포) 사이트는 열려야 한다. */
export const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(list) {
          try {
            list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // 서버 컴포넌트에서는 쿠키를 못 쓴다. 세션 갱신은 proxy.ts가 맡는다.
          }
        },
      },
    },
  );
}

/** 로그인 사용자만. 프로필 조회를 다른 쿼리와 나란히 돌릴 때 쓴다. 로그인 안 했으면 null. */
export async function getUser() {
  if (!supabaseConfigured) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { supabase, user } : null;
}

/** 로그인 사용자와 프로필. 로그인 안 했으면 null. */
export async function getSession() {
  const auth = await getUser();
  if (!auth) return null;
  const { data: profile } = await auth.supabase.from("profiles").select("*").eq("id", auth.user.id).single<Profile>();
  return { ...auth, profile };
}
