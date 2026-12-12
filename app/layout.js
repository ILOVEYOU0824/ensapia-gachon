import { Noto_Sans_KR, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

// 한글 글꼴은 빌드할 때 받아서 같은 서버에서 제공해요(외부 글꼴 링크 없음).
const notoKr = Noto_Sans_KR({ weight: ['400', '500', '600'], display: 'swap', preload: false, variable: '--font-kr' });
// 유저 ID·문의 번호·시각·건수처럼 기록에서 온 값은 고정폭 글꼴로 보여 줘요.
const plexMono = IBM_Plex_Mono({ weight: ['400', '500'], subsets: ['latin'], display: 'swap', variable: '--font-mono' });

export const metadata = {
  title: '보상 미지급 문의 처리 에이전트',
  description: '아바타 서비스 운영자를 위한 보상 미지급 문의 처리 에이전트 (ENSAPIA AI 해커톤 과제 02)',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko" className={`${notoKr.variable} ${plexMono.variable}`}>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>{children}</body>
    </html>
  );
}
