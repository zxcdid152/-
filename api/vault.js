/* 명세똑똑 서버 보관함 (2026-12-07 유경)
   - 브라우저가 사무소 코드로 암호화한 덩어리(iv, ct)만 받아 Vercel Blob(비공개)에 보관한다.
   - 서버는 코드도, 암호를 푸는 키도 모른다. 이름·금액·연락처를 볼 수 없다.
   - id = SHA-256("msdd-id:" + 사무소 코드)의 16진수 64자. 코드를 모르면 id를 알 수 없다. */
const ID = /^[0-9a-f]{64}$/;
const B64 = /^[A-Za-z0-9+/=]+$/;
const MAX = 3 * 1024 * 1024; // 3MB
const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
});

export function makeHandlers(blob) {
  const path = id => `vault/${id}.json`;
  const idOf = req => { const id = new URL(req.url).searchParams.get('id') || ''; return ID.test(id) ? id : null; };
  return {
    async GET(req) {
      const id = idOf(req); if (!id) return json(400, { error: 'bad id' });
      const r = await blob.get(path(id), { access: 'private' });
      if (!r || r.statusCode !== 200) return json(404, { error: 'not found' });
      const text = await new Response(r.stream).text();
      return json(200, { etag: r.blob.etag, data: JSON.parse(text) });
    },
    async PUT(req) {
      const id = idOf(req); if (!id) return json(400, { error: 'bad id' });
      const raw = await req.text();
      if (raw.length > MAX) return json(413, { error: 'too large' });
      let d; try { d = JSON.parse(raw); } catch (_) { return json(400, { error: 'bad json' }); }
      const keys = Object.keys(d || {}).sort().join(',');
      if (keys !== 'at,ct,iv,v' || d.v !== 1 || typeof d.iv !== 'string' || typeof d.ct !== 'string' || !B64.test(d.iv) || !B64.test(d.ct) || d.iv.length > 32 || typeof d.at !== 'string' || d.at.length > 40)
        return json(400, { error: 'only encrypted payload {v,iv,ct,at} is accepted' });
      const ifMatch = req.headers.get('if-match') || undefined;
      try {
        const r = await blob.put(path(id), JSON.stringify(d), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', ifMatch });
        return json(200, { etag: r.etag, at: d.at });
      } catch (e) {
        if (e && (e.name === 'BlobPreconditionFailedError' || /precondition/i.test(e.message || ''))) return json(409, { error: 'changed on another device' });
        throw e;
      }
    },
    async DELETE(req) {
      const id = idOf(req); if (!id) return json(400, { error: 'bad id' });
      await blob.del(path(id));
      return json(200, { deleted: true });
    }
  };
}

const H = makeHandlers(await import('@vercel/blob'));
const wrap = fn => async req => { try { return await fn(req); } catch (e) { console.error('vault', e && e.name, e && e.message); return json(500, { error: 'server error' }); } };
export const GET = wrap(H.GET);
export const PUT = wrap(H.PUT);
export const DELETE = wrap(H.DELETE);
