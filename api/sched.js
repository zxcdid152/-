/* 예약 메일 보내기 (2026-12-10 유경 v2)
   - Vercel 스케줄(vercel.json, 15분마다)과, 명세똑똑 화면이 열려 있을 때 예약 시각이 지나면 화면이 이 주소를 부른다.
   - 시각이 지난 예약만 SMTP(Gmail)로 보내고 보관함에서 지운다. 여러 번 불려도 같은 메일을 두 번 보내지 않는다(잠금).
   - GET ?ids=a,b : 예약 상태(wait/sent/failed/canceled)만 돌려준다. 내용은 돌려주지 않는다. */
import * as blobLib from '@vercel/blob';
import { makeMailer, makeQueue, queueOn, smtpSend, smtpErr } from './send.js';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
export function makeSched(env = process.env, queue = makeQueue(blobLib), mailer = makeMailer) {
  let tp = null; const transport = () => tp || (tp = mailer(env));
  const run = async () => {
    if (!queueOn(env)) return json(200, { ok: true, sent: 0, note: 'SMTP·보관함 설정 없음' });
    const res = await queue.due(async job => { try { return await smtpSend(transport(), env, job); } catch (e) { return { ok: false, error: smtpErr(e) }; } });
    return json(200, { ok: true, sent: res.filter(x => x.ok).length, failed: res.filter(x => !x.ok).length });
  };
  return {
    async GET(req) {
      const u = new URL(req.url), ids = (u.searchParams.get('ids') || '').split(',').map(s => s.trim()).filter(s => /^q[0-9a-f]{18}$/.test(s)).slice(0, 100);
      if (ids.length) { if (!queueOn(env)) return json(200, { ok: true, status: {} }); return json(200, { ok: true, status: await queue.status(ids) }); }
      return run();   // Vercel 스케줄은 GET으로 부름
    },
    async POST() { return run(); }
  };
}
const h = makeSched();
const wrap = fn => async req => { try { return await fn(req); } catch (e) { return json(500, { error: '서버 오류: ' + ((e && e.message) || e) }); } };
export const GET = wrap(h.GET), POST = wrap(h.POST);
