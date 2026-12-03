import Link from "next/link";

export default function NotFound() {
  return (
    <section className="space-y-3 pt-12 text-center">
      <h1 className="text-xl font-bold">찾는 화면이 없어요</h1>
      <p className="text-sm text-gray-500">주소가 틀렸거나 지워진 기록일 수 있어요.</p>
      <Link href="/" className="block rounded-xl bg-brand p-3 text-center text-white">
        홈으로
      </Link>
    </section>
  );
}
