import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// 로그인이 필요한 화면. 메인과 인식 화면(/log/new)은 로그인 없이 열려야 한다.
const NEEDS_LOGIN = /^\/(dashboard|profile|admin|log\/(?!new(\/|$))[^/]+)(\/|$)/;

// Supabase 세션 쿠키를 갱신하고, 로그인 안 한 사람이 위 화면을 열면 /login?next=원래 주소로 보낸다.
// 각 페이지의 redirect("/login")는 마지막 방어선으로 그대로 둔다.
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list) {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // getClaims도 만료된 토큰은 갱신한다. 비대칭 서명 키면 Auth 서버 왕복 없이 검증하고, 아니면 getUser로 돌아간다
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;

  const { pathname, search } = request.nextUrl;
  // GET만: 서버 액션(POST)은 자기 redirect로 처리한다
  if (!user && request.method === "GET" && NEEDS_LOGIN.test(pathname)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", pathname + search);
    const to = NextResponse.redirect(login);
    response.cookies.getAll().forEach((c) => to.cookies.set(c)); // 만료된 세션 쿠키 정리를 잃지 않게
    return to;
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|models/|.*\\.(?:png|jpg|svg|webp|onnx|json|wasm)$).*)"],
};
