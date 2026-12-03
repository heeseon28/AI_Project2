"use client";

import { Char } from "@/app/_components/Char";
import { startTransition, useActionState, useState } from "react";
import { signIn } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [message, action, pending] = useActionState(signIn, null);
  const [signup, setSignup] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  return (
    <form
      action={action}
      // JS가 뜬 뒤에는 onSubmit으로 보낸다. form action으로 보내면 실패해도 React가 입력을 비운다
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="card pop mt-10 space-y-4 p-5"
    >
      <Char name={signup ? "shisa-bun" : "chiikawa-onigiri"} size={88} priority className="float mx-auto -mt-14" />
      <h1 className="text-center text-3xl text-brand">{signup ? "가입하기" : "로그인"}</h1>
      <p className="text-sm text-gray-500">
        {signup ? "쓸 이메일과 비밀번호를 정하면 바로 시작해요." : "로그인하면 기록을 저장하고 주간 분석과 추천을 볼 수 있어요."}
      </p>
      <input type="hidden" name="mode" value={signup ? "signup" : "signin"} />
      <input type="hidden" name="next" value={next} />

      <label className="block text-sm">
        이메일
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="you@kentech.ac.kr"
          className="mt-1 w-full rounded-lg border p-3 text-base"
        />
      </label>

      <div className="text-sm">
        <label htmlFor="password">비밀번호</label>
        <div className="relative mt-1">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            required
            minLength={6}
            autoComplete={signup ? "new-password" : "current-password"}
            aria-describedby="password-hint"
            className="w-full rounded-lg border p-3 pr-20 text-base"
          />
          <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute inset-y-0 right-0 min-w-16 px-3 text-gray-600">
            <span className="sr-only">비밀번호 </span>
            {showPassword ? "숨기기" : "보기"}
          </button>
        </div>
        <p id="password-hint" className="mt-1 text-xs text-gray-500">
          6자 이상
        </p>
      </div>

      <button disabled={pending} className="w-full rounded-2xl btn-primary p-3 font-semibold text-center text-white disabled:opacity-50">
        {pending ? "확인 중…" : signup ? "가입하고 시작하기" : "로그인"}
      </button>
      <p role="alert" className="text-sm text-red-600">
        {message}
      </p>
      <button type="button" onClick={() => setSignup(!signup)} className="min-h-11 w-full text-sm text-gray-600 underline">
        {signup ? "이미 가입했어요 · 로그인" : "처음이에요 · 가입하기"}
      </button>
    </form>
  );
}
