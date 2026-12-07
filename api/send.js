/* 명세똑똑 실제 발송 (2026-12-07 유경)
   - 메일: Resend, 문자: 솔라피(SOLAPI). 키는 Vercel 환경변수에만 있고 브라우저로 나가지 않는다.
   - 공개 주소라 아무나 부를 수 있으므로, SEND_ALLOWLIST(쉼표로 구분한 메일·휴대폰 번호)에 있는 받는 사람에게만 보낸다.
     로그인·권한이 붙기 전까지는 이 목록이 유일한 안전장치다. 목록이 비어 있으면 아무에게도 보내지 않는다.
   - 알림톡은 카카오 채널(pfId)과 승인된 템플릿이 있어야 해서, SOLAPI_PFID·SOLAPI_TEMPLATE_ID가 없으면 거절한다. */
import crypto from 'node:crypto';

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
});
export const norm = s => { s = String(s || '').trim(); return s.includes('@') ? s.toLowerCase() : s.replace(/\D/g, ''); };
const allow = env => new Set(String(env.SEND_ALLOWLIST || '').split(/[,\s]+/).map(norm).filter(Boolean));
const cfg = env => ({
  email: !!env.RESEND_API_KEY,
  sms: !!(env.SOLAPI_API_KEY && env.SOLAPI_API_SECRET && env.SOLAPI_SENDER),
  alimtalk: !!(env.SOLAPI_API_KEY && env.SOLAPI_API_SECRET && env.SOLAPI_PFID && env.SOLAPI_TEMPLATE_ID),
  allowlist: allow(env).size
});
let win = { t: 0, n: 0 };
const LIMIT = 30; // 한 서버 인스턴스에서 1분에 30건

export function solapiAuth(key, secret, date = new Date().toISOString(), salt = crypto.randomBytes(16).toString('hex')) {
  const sig = crypto.createHmac('sha256', secret).update(date + salt).digest('hex');
  return `HMAC-SHA256 apiKey=${key}, date=${date}, salt=${salt}, signature=${sig}`;
}

export function makeHandlers(env = process.env, fetchImpl = (...a) => fetch(...a)) {
  return {
    async GET() { return json(200, cfg(env)); },
    async POST(req) {
      let b; try { b = await req.json(); } catch (_) { return json(400, { error: '요청 형식 오류' }); }
      const ch = b && b.ch, to = norm(b && b.to), text = String((b && b.text) || ''), subject = String((b && b.subject) || '').slice(0, 120), html = String((b && b.html) || '');
      if (!['email', 'sms', 'alimtalk'].includes(ch)) return json(400, { error: '보내는 방법이 잘못됐어요' });
      if (!to) return json(400, { error: '받는 사람이 없어요' });
      if (ch === 'email' ? !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) : !/^01\d{8,9}$/.test(to)) return json(400, { error: ch === 'email' ? '메일 주소 형식 오류' : '휴대폰 번호 형식 오류' });
      if (!text || text.length > 2000 || html.length > 200000) return json(400, { error: '내용이 비었거나 너무 길어요' });
      const al = allow(env);
      if (!al.size) return json(403, { error: '받는 사람 허용 목록(SEND_ALLOWLIST)이 비어 있어 보내지 않았어요' });
      if (!al.has(to)) return json(403, { error: '허용 목록에 없는 받는 사람이라 보내지 않았어요(시험 기간 안전장치)' });
      const now = Date.now(); if (now - win.t > 60000) win = { t: now, n: 0 };
      if (++win.n > LIMIT) return json(429, { error: '1분에 30건까지만 보낼 수 있어요. 잠시 뒤 다시 보내 주세요' });
      const c = cfg(env);
      if (ch === 'email') {
        if (!c.email) return json(501, { error: '메일 키(RESEND_API_KEY)가 없어요' });
        const r = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from: env.RESEND_FROM || '명세똑똑 <onboarding@resend.dev>', to: [to], subject: subject || '급여명세서', text, ...(html ? { html } : {}) })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) return json(502, { error: '메일 발송 실패: ' + (d.message || d.name || r.status) });
        return json(200, { ok: true, id: d.id || '' });
      }
      if (ch === 'alimtalk' && !c.alimtalk) return json(501, { error: '알림톡은 카카오 채널과 승인된 템플릿(SOLAPI_PFID·SOLAPI_TEMPLATE_ID)이 있어야 해요. 지금은 문자로 보내 주세요' });
      if (!c.sms) return json(501, { error: '문자 키(SOLAPI_API_KEY·SOLAPI_API_SECRET·SOLAPI_SENDER)가 없어요' });
      const message = { to, from: norm(env.SOLAPI_SENDER), text, ...(subject && ch === 'sms' ? { subject } : {}) };
      if (ch === 'alimtalk') message.kakaoOptions = { pfId: env.SOLAPI_PFID, templateId: env.SOLAPI_TEMPLATE_ID, variables: b.vars && typeof b.vars === 'object' ? b.vars : {} };
      const r = await fetchImpl('https://api.solapi.com/messages/v4/send', {
        method: 'POST', headers: { authorization: solapiAuth(env.SOLAPI_API_KEY, env.SOLAPI_API_SECRET), 'content-type': 'application/json' },
        body: JSON.stringify({ message })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || (d.statusCode && !/^(2000|3000|4000)$/.test(String(d.statusCode)))) return json(502, { error: '문자 발송 실패: ' + (d.errorMessage || d.statusMessage || r.status) });
      return json(200, { ok: true, id: d.messageId || d.groupId || '' });
    }
  };
}
const h = makeHandlers();
const wrap = fn => async req => { try { return await fn(req); } catch (e) { return json(500, { error: '서버 오류: ' + ((e && e.message) || e) }); } };
export const GET = wrap(h.GET), POST = wrap(h.POST);
