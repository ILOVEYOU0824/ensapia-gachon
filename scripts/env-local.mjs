// .env.local 값을 process.env에 넣어요. (로컬 전용, 배포 환경에는 이 파일이 없음)
// 컴퓨터에 같은 이름의 시스템 환경 변수가 있어도 .env.local에 값을 적었으면 그걸 우선해요.
import { readFileSync, existsSync } from 'node:fs';

export function loadEnvLocal(file = '.env.local') {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
