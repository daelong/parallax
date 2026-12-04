import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Parallax | 대체 역사 시뮬레이터",
  description: "1993년 CERN의 결정을 바꾸고, 웹의 다른 역사를 직접 진행해 보세요.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
