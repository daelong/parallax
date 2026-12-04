import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Parallax | 나만의 세계 만들기",
  description: "상상한 세계를 한 문장으로 입력하고, 그 세계의 첫 사건과 선택지를 만나 보세요.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
