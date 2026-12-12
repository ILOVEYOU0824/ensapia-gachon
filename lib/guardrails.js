// 공개 데모용 보호 장치
// - IP당 요청 수 제한 (API 키 비용 보호)
// - 같은 문의·같은 모델 결과는 잠깐 캐시 (같은 문의를 여러 번 눌러도 API를 다시 안 부름)
// 서버리스 인스턴스마다 메모리가 따로라서 완벽하진 않지만, 데모 남용은 막을 수 있어요.

const hits = new Map(); // ip -> [timestamps]
const cache = new Map(); // key -> { at, value }

export function rateLimit(ip, { limit = 40, windowMs = 10 * 60 * 1000 } = {}) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    hits.set(ip, list);
    return { ok: false, retryAfterSec: Math.ceil((windowMs - (now - list[0])) / 1000) };
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return { ok: true };
}

export function cacheGet(key, ttlMs = 30 * 60 * 1000) {
  const c = cache.get(key);
  if (!c) return null;
  if (Date.now() - c.at > ttlMs) {
    cache.delete(key);
    return null;
  }
  return c.value;
}

export function cacheSet(key, value) {
  if (cache.size > 500) cache.clear();
  cache.set(key, { at: Date.now(), value });
}
