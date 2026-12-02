"use client";

// 기본 오류 화면은 영어라서 바꾼다. 자세한 내용은 서버 로그에 남는다.
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <section className="space-y-3 pt-12 text-center">
      <h1 className="text-xl font-bold">문제가 생겼어요</h1>
      <p className="text-sm text-gray-500">잠시 뒤 다시 해 주세요. 계속되면 팀에 알려 주세요.</p>
      <button onClick={() => retry()} className="w-full rounded-xl bg-black p-3 text-center text-white">
        다시 시도
      </button>
    </section>
  );
}
