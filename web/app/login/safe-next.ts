/** 로그인 뒤 돌아갈 주소. 이 사이트 안의 경로만 허용하고, 아니면 홈으로 보낸다(open redirect 방지). */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  let url: URL;
  try {
    url = new URL(value, "http://same.origin");
  } catch {
    return "/";
  }
  // "//evil.com", "/\evil.com", "/<탭>/evil.com", "/.//evil.com"처럼 브라우저가 다른 사이트로 읽는 값을 걸러낸다
  if (url.origin !== "http://same.origin" || url.pathname.startsWith("//")) return "/";
  return url.pathname + url.search + url.hash;
}
