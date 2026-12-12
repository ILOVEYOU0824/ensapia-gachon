import { defineCloudflareConfig } from '@opennextjs/cloudflare';

// 캐시 저장소(R2)는 쓰지 않아요. 데이터가 전부 메모리에 있는 데모라서요.
export default defineCloudflareConfig({});
