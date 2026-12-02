"use client";

import { useActionState } from "react";
import { signIn } from "./actions";

export default function LoginPage() {
  const [message, action, pending] = useActionState(signIn, null);
  return (
    <form action={action} className="space-y-3 pt-16">
      <h1 className="text-2xl font-bold">학식 코치</h1>
      <p className="text-sm text-gray-500">이메일과 비밀번호로 로그인해요. 처음이면 가입하기를 누르세요.</p>
      <input name="email" type="email" required autoComplete="email" placeholder="you@kentech.ac.kr" className="w-full rounded-lg border p-2" />
      <input
        name="password"
        type="password"
        required
        minLength={6}
        autoComplete="current-password"
        placeholder="비밀번호 (6자 이상)"
        aria-label="비밀번호"
        className="w-full rounded-lg border p-2"
      />
      <div className="flex gap-2">
        <button name="mode" value="signin" disabled={pending} className="flex-1 rounded-lg bg-black p-2 text-white disabled:opacity-50">
          {pending ? "확인 중…" : "로그인"}
        </button>
        <button name="mode" value="signup" disabled={pending} className="flex-1 rounded-lg border p-2 disabled:opacity-50">
          가입하기
        </button>
      </div>
      {message && <p className="text-sm">{message}</p>}
    </form>
  );
}
