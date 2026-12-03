import { Char } from "@/app/_components/Char";
import Link from "next/link";

export default function NotFound() {
  return (
    <section className="card pop mt-10 space-y-3 p-6 text-center">
      <Char name="chiikawa-cup-ramen" size={96} priority className="float mx-auto" />
      <h1 className="text-2xl text-brand">찾는 화면이 없어요</h1>
      <p className="text-sm text-gray-500">주소가 틀렸거나 지워진 기록일 수 있어요.</p>
      <Link href="/" className="block rounded-2xl btn-primary p-3 font-semibold text-center text-white">
        홈으로
      </Link>
    </section>
  );
}
