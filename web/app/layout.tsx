import type { Metadata, Viewport } from "next";
import { Jua } from "next/font/google";
import { Nav } from "./_components/Nav";
import "./globals.css";

// 제목용 둥근 한글 글꼴 (빌드 때 받아 같은 도메인에서 내준다)
const jua = Jua({ weight: "400", subsets: ["latin"], variable: "--font-jua", display: "swap" });

export const metadata: Metadata = {
  title: { default: "학식 코치", template: "%s · 학식 코치" },
  description: "KENTECH 학식 식판을 찍으면 메뉴와 영양을 알려 주고 다음 끼니를 추천해요.",
  // 링크 미리보기 이미지(opengraph-image.png)의 절대 주소
  metadataBase: new URL("https://ai-project2-henna.vercel.app"),
  openGraph: {
    title: "학식 코치",
    description: "식판 사진 한 장이면 메뉴·영양 인식부터 다음 끼니 추천까지",
    siteName: "학식 코치",
    locale: "ko_KR",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
  applicationName: "학식 코치",
  // 홈 화면에 추가할 때 이름 (안 쓰면 그 화면 제목이 붙는다). capable을 켜면 뒤로 가기 없는 전체 화면이 되어 끈다
  appleWebApp: { title: "학식 코치", capable: false },
};

export const viewport: Viewport = {
  themeColor: "#f4f1fb",
  viewportFit: "cover", // iPhone 홈 인디케이터 영역은 하단 탭이 safe-area-inset-bottom만큼 비운다
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`h-full antialiased ${jua.variable}`}>
      {/* 아래 여백 = 떠 있는 하단 탭 높이 + 홈 인디케이터. 마지막 내용과 footer가 탭에 가리지 않게 */}
      <body className="mx-auto flex min-h-full max-w-md flex-col px-4 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <main className="flex-1 space-y-4">{children}</main>
        {/* PRD M9 안전장치 문구 */}
        <footer className="mt-8 text-xs text-gray-500">영양 수치는 추정치예요. 이 서비스는 의료·영양 상담을 대신하지 않아요.</footer>
        <Nav />
      </body>
    </html>
  );
}
