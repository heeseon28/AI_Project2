"use server";

import type { AuthError } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { createClient, supabaseConfigured } from "@/lib/supabase/server";
import { safeNext } from "./safe-next";

const TOO_MANY = "시도가 너무 많아요. 잠시 뒤 다시 해 주세요.";
// Supabase 영문 에러를 그대로 보여 주지 않는다. 키는 Supabase Auth 에러 코드
const AUTH_ERROR: Record<string, string> = {
  invalid_credentials: "이메일이나 비밀번호가 틀렸어요. 처음이면 아래 '처음이에요 · 가입하기'를 눌러 주세요.",
  user_already_exists: "이미 가입한 이메일이에요. 아래 '이미 가입했어요 · 로그인'을 눌러 주세요.",
  email_exists: "이미 가입한 이메일이에요. 아래 '이미 가입했어요 · 로그인'을 눌러 주세요.",
  email_not_confirmed: "이메일 확인이 안 된 계정이에요. 관리자에게 알려 주세요.",
  weak_password: "비밀번호가 너무 쉬워요. 더 길게 정해 주세요.",
  email_address_invalid: "쓸 수 없는 이메일이에요. 다른 이메일로 해 주세요.",
  signup_disabled: "지금은 가입을 받지 않아요. 관리자에게 알려 주세요.",
  user_banned: "쓸 수 없는 계정이에요. 관리자에게 알려 주세요.",
  over_request_rate_limit: TOO_MANY,
  over_email_send_rate_limit: TOO_MANY,
};

// 이메일+비밀번호. 매직링크는 Supabase 기본 메일 서버가 팀원에게만, 시간당 2통만 보내서 친구들이 로그인할 수 없었다.
// Supabase Authentication → Providers → Email의 "Confirm email"을 꺼야 가입 즉시 로그인된다(메일을 안 보냄).
export async function signIn(_prev: string | null, form: FormData): Promise<string> {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!supabaseConfigured) return "로그인 기능은 아직 준비 중이에요 (DB 연결 전).";
  if (!email.includes("@")) return "이메일을 확인해 주세요.";
  if (password.length < 6) return "비밀번호는 6자 이상이에요.";
  const supabase = await createClient();
  const signup = form.get("mode") === "signup";

  let error: AuthError | null;
  if (signup) {
    const origin = (await headers()).get("origin");
    const res = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${origin}/auth/callback` } });
    error = res.error;
    if (!error && !res.data.session) return "가입 확인 메일이 필요한 설정이에요. 관리자에게 알려 주세요.";
  } else {
    ({ error } = await supabase.auth.signInWithPassword({ email, password }));
  }
  if (error) {
    console.error("auth", error.code, error.message);
    return AUTH_ERROR[error.code ?? ""] ?? "잠깐 문제가 생겼어요. 다시 해 주세요.";
  }

  const next = safeNext(form.get("next"));
  // 막 가입했으면 기본 기준부터 고르게 한다. replace라서 뒤로 가기가 로그인 화면으로 돌아오지 않는다
  redirect(signup && next === "/" ? "/profile" : next, RedirectType.replace);
}

export async function signOut() {
  // local: 이 기기만 로그아웃한다 (기본값 global은 다른 기기까지 끊는다)
  if (supabaseConfigured) await (await createClient()).auth.signOut({ scope: "local" });
  redirect("/");
}
