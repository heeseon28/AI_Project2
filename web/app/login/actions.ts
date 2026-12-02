"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient, supabaseConfigured } from "@/lib/supabase/server";

// 이메일+비밀번호. 매직링크는 Supabase 기본 메일 서버가 팀원에게만, 시간당 2통만 보내서 친구들이 로그인할 수 없었다.
// Supabase Authentication → Providers → Email의 "Confirm email"을 꺼야 가입 즉시 로그인된다(메일을 안 보냄).
export async function signIn(_prev: string | null, form: FormData): Promise<string> {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!supabaseConfigured) return "로그인 기능은 아직 준비 중이에요 (DB 연결 전).";
  if (!email.includes("@")) return "이메일을 확인해 주세요.";
  if (password.length < 6) return "비밀번호는 6자 이상이에요.";
  const supabase = await createClient();

  if (form.get("mode") === "signup") {
    const origin = (await headers()).get("origin");
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: `${origin}/auth/callback` },
    });
    if (error?.code === "user_already_exists" || error?.code === "email_exists") return "이미 가입한 이메일이에요. 로그인을 눌러 주세요.";
    if (error) return `가입 실패: ${error.message}`;
    if (!data.session) return "가입 확인 메일이 필요한 설정이에요. 관리자에게 알려 주세요.";
  } else {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error?.code === "invalid_credentials") return "이메일이나 비밀번호가 틀렸어요. 처음이면 '가입하기'를 눌러 주세요.";
    if (error) return `로그인 실패: ${error.message}`;
  }
  redirect("/");
}
