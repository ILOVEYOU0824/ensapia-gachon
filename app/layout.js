import './globals.css';

export const metadata = {
  title: '보상 미지급 문의 처리 에이전트',
  description: '아바타 서비스 운영자를 위한 보상 미지급 문의 처리 에이전트 (ENSAPIA AI 해커톤 과제 02)',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>{children}</body>
    </html>
  );
}
