import { Noto_Sans_KR } from 'next/font/google';
import './globals.css';

// 한글 글꼴은 빌드할 때 받아서 같은 서버에서 제공해요(외부 글꼴 링크 없음).
const notoKr = Noto_Sans_KR({ weight: ['400', '500', '700'], display: 'swap', preload: false, variable: '--font-kr' });

export const metadata = {
  title: '보상 미지급 문의 처리 에이전트',
  description: '아바타 서비스 운영자를 위한 보상 미지급 문의 처리 에이전트 (ENSAPIA AI 해커톤 과제 02)',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko" className={notoKr.variable}>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>{children}</body>
    </html>
  );
}
