/* 명세똑똑 실제 발송 (2026-12-07 유경)
   - 메일: Resend, 문자: 솔라피(SOLAPI). 키는 Vercel 환경변수에만 있고 브라우저로 나가지 않는다.
   - 공개 주소라 아무나 부를 수 있으므로, SEND_ALLOWLIST(쉼표로 구분한 메일·휴대폰 번호)에 있는 받는 사람에게만 보낸다.
     로그인·권한이 붙기 전까지는 이 목록이 유일한 안전장치다. 목록이 비어 있으면 아무에게도 보내지 않는다.
   - 알림톡은 카카오 채널(pfId)과 승인된 템플릿이 있어야 해서, SOLAPI_PFID·SOLAPI_TEMPLATE_ID가 없으면 거절한다.
   - [2026-12-10 알림톡] 알림톡 본문은 카카오가 승인한 템플릿 글 그대로여야 한다. 그래서 본문(text)은 보내지 않고 변수만 보낸다.
     템플릿을 솔라피에서 읽어 와(10분 보관) 승인 상태를 확인하고, 템플릿에 있는 변수만 골라 넘긴다(화면이 더 보내도 괜찮음).
     카톡을 못 받는 사람은 솔라피가 같은 글을 SOLAPI_SENDER 번호의 문자로 대신 보낸다(대체 발송, 문자 요금). */
import crypto from 'node:crypto';
import * as blobLib from '@vercel/blob';
import { fetch as uFetch, ProxyAgent } from 'undici';
import nodemailer from 'nodemailer';
/* [2026-12-10 유경 v2] 메일은 SMTP(예: Gmail 앱 비밀번호)가 설정돼 있으면 SMTP로 보낸다. 없으면 예전처럼 Resend.
   SMTP_HOST·SMTP_USER·SMTP_PASS(필수), SMTP_PORT(기본 465), SMTP_SECURE(기본: 465면 true), SMTP_FROM(선택, 예: "명세똑똑 <me@gmail.com>")
   Vercel 함수는 25번 포트로 못 나가므로 465(SSL) 또는 587(STARTTLS)을 쓴다. */
const smtpOn = env => !!(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
const smtpPort = env => parseInt(env.SMTP_PORT || '465', 10) || 465;
export const makeMailer = env => nodemailer.createTransport({
  host: env.SMTP_HOST, port: smtpPort(env), secure: env.SMTP_SECURE ? /^(1|true|yes)$/i.test(env.SMTP_SECURE) : smtpPort(env) === 465,
  auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000
});
const smtpFrom = env => env.SMTP_FROM || `명세똑똑 <${env.SMTP_USER}>`;
function smtpErr(e) { const c = (e && (e.code || e.responseCode)) || '', m = String((e && e.message) || e);
  if (c === 'EAUTH' || /535|534|Invalid login|Username and Password/i.test(m)) return '메일 계정 인증 실패: SMTP 아이디와 앱 비밀번호를 확인해 주세요';
  if (/ETIMEDOUT|ECONNECTION|ECONNREFUSED|ESOCKET|ENOTFOUND/.test(String(c) + m)) return '메일 서버에 닿지 못했어요(SMTP 주소·포트 확인)';
  if (c === 'EENVELOPE' || /550|553|recipient/i.test(m)) return '받는 메일 주소를 메일 서버가 거절했어요';
  return '메일 발송 실패: ' + m.slice(0, 160); }
/* 솔라피 문자는 고정 IP에서만 보낼 수 있다. Vercel 무료 요금제는 IP가 바뀌므로, SMS_PROXY_URL(고정 IP 프록시, 예: Fixie)이 있으면 솔라피 요청만 그 프록시로 내보낸다 */
let agent = null;
/* 알림톡 템플릿: 변수 이름은 "#{이름}" 꼴로 맞춘다 */
export const varKey = v => { v = String(v || '').trim(); return /^#\{.*\}$/.test(v) ? v : `#{${v.replace(/^#?\{?|\}?$/g, '')}}`; };
export const tplVars = t => { const set = new Set(((t && t.variables) || []).map(x => varKey(x && x.name !== undefined ? x.name : x)));
  for (const m of String((t && t.content) || '').matchAll(/#\{[^}]+\}/g)) set.add(m[0]); return [...set]; };
export function pickVars(t, given) { const g = {}; for (const [k, v] of Object.entries(given && typeof given === 'object' ? given : {})) g[varKey(k)] = String(v ?? '');
  const need = tplVars(t), vars = {}, missing = []; for (const k of need) (k in g && g[k] !== '') ? vars[k] = g[k] : missing.push(k); return { vars, missing }; }
const proxyUrl = env => env.SMS_PROXY_URL || env.FIXIE_URL || "";
const viaProxy = env => proxyUrl(env) ? (u, o) => uFetch(u, { ...o, dispatcher: agent || (agent = new ProxyAgent(proxyUrl(env))) }) : null;

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
});
export const norm = s => { s = String(s || '').trim(); return s.includes('@') ? s.toLowerCase() : s.replace(/\D/g, ''); };
const allow = env => new Set(String(env.SEND_ALLOWLIST || '').split(/[,\s]+/).map(norm).filter(Boolean));
const cfg = env => ({
  email: !!env.RESEND_API_KEY || smtpOn(env),
  emailVia: smtpOn(env) ? 'smtp' : env.RESEND_API_KEY ? 'resend' : '',
  sms: !!(env.SOLAPI_API_KEY && env.SOLAPI_API_SECRET && env.SOLAPI_SENDER),
  alimtalk: !!(env.SOLAPI_API_KEY && env.SOLAPI_API_SECRET && env.SOLAPI_PFID && env.SOLAPI_TEMPLATE_ID),
  allowlist: allow(env).size,
  code: !!env.SEND_CODE,              // 대회 코드가 있으면, 코드를 넣은 사람은 허용 목록 밖에도 보낼 수 있음
  emailDomain: !!env.RESEND_FROM || smtpOn(env),     // Resend는 RESEND_FROM이 없으면 가입 메일로만 배달됨. SMTP는 아무 주소로나 보냄
  dailyMax: dailyMax(env),
  /* 예약 메일: SMTP(Gmail)가 있으면 서버 보관함(Blob)에 넣어 두었다가 예약 시각에 /api/sched 가 SMTP로 보냄. 없으면 Resend 예약 */
  schedEmail: (smtpOn(env) && !!env.BLOB_READ_WRITE_TOKEN) || !!env.RESEND_API_KEY,
  schedVia: smtpOn(env) && env.BLOB_READ_WRITE_TOKEN ? 'smtp-queue' : env.RESEND_API_KEY ? 'resend' : '',
  schedSms: !!(env.SOLAPI_API_KEY && env.SOLAPI_API_SECRET && env.SOLAPI_SENDER)
});
const dailyMax = env => Math.max(1, parseInt(env.SEND_DAILY_MAX || '300', 10) || 300);
/* 문자 길이: 장문 문자(LMS)는 2,000바이트(한글 2바이트)까지 */
export const bytes = s => { let n = 0; for (const ch of String(s)) n += ch.charCodeAt(0) < 128 ? 1 : 2; return n; };
export function cutBytes(s, max) { if (bytes(s) <= max) return s; const tail = '\n…(이하 생략)'; let out = '', n = bytes(tail); for (const ch of String(s)) { const b = ch.charCodeAt(0) < 128 ? 1 : 2; if (n + b > max) break; out += ch; n += b; } return out + tail; }
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
/* 하루 발송 수: Vercel Blob(비공개)에 날짜별 숫자 하나. 동시에 많이 보내면 몇 건 어긋날 수 있지만 상한 역할은 함 */
export function makeCounter(blob) {
  return async function bump(env) {
    if (!blob || !env.BLOB_READ_WRITE_TOKEN) return { ok: true, n: 0 };
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), path = `send-count/${day}.json`;
    let n = 0;
    try { const r = await blob.get(path, { access: 'private' }); if (r && r.statusCode === 200) n = (JSON.parse(await new Response(r.stream).text()).n) || 0; } catch (_) { }
    if (n >= dailyMax(env)) return { ok: false, n };
    await blob.put(path, JSON.stringify({ n: n + 1 }), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
    return { ok: true, n: n + 1 };
  };
}
/* 대회 코드 틀린 횟수: 짧은 코드(예: 4자리)도 맞혀 보기 어렵게, 하루 기준 기기(IP)마다 서로 다른 코드 5개, 전체 100개를 틀리면 그날은 코드 발송을 잠근다.
   한 번 보내기에 직원 여러 명 요청이 나가므로, 같은 틀린 코드는 한 번만 센다 */
export const FAIL_IP = 5, FAIL_ALL = 100;
export function makeFails(blob) {
  const day = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const path = k => `code-fail/${day()}/${k}.json`;
  const read = async (env, k) => { if (!blob || !env.BLOB_READ_WRITE_TOKEN) return [];
    try { const r = await blob.get(path(k), { access: 'private' }); if (r && r.statusCode === 200) return (JSON.parse(await new Response(r.stream).text()).h) || []; } catch (_) { } return []; };
  const add = async (env, k, h) => { if (!blob || !env.BLOB_READ_WRITE_TOKEN) return; const L = await read(env, k); if (L.includes(h)) return;
    await blob.put(path(k), JSON.stringify({ h: [...L, h] }), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' }); };
  return { read, add };
}
const memFail = new Map(); // Blob이 없을 때(로컬 시험)도 같은 규칙
const ipKey = req => crypto.createHash('sha256').update(String((req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown')).split(',')[0].trim()).digest('hex').slice(0, 16);
let win = { t: 0, n: 0 };
const LIMIT = 30; // 한 서버 인스턴스에서 1분에 30건

export function solapiAuth(key, secret, date = new Date().toISOString(), salt = crypto.randomBytes(16).toString('hex')) {
  const sig = crypto.createHmac('sha256', secret).update(date + salt).digest('hex');
  return `HMAC-SHA256 apiKey=${key}, date=${date}, salt=${salt}, signature=${sig}`;
}

/* [2026-12-10 v2] 예약 메일 보관함: sched/<시각ms>_<id>.json 에 보낼 내용을 넣어 두고, 보내면 바로 지운다(명세서 내용을 오래 두지 않음).
   결과는 sched-done/<id>.json 에 상태만 남긴다(내용 없음). 같은 예약을 두 번 보내지 않도록 sched-lock/<id> 를 먼저 만든다. */
export function makeQueue(blob) {
  const rd = async p => { try { const r = await blob.get(p, { access: 'private' }); if (r && r.statusCode === 200) return JSON.parse(await new Response(r.stream).text()); } catch (_) { } return null; };
  const wr = (p, o, over = true) => blob.put(p, JSON.stringify(o), { access: 'private', addRandomSuffix: false, allowOverwrite: over, contentType: 'application/json' });
  const list = async () => { const out = []; let cursor; do { const r = await blob.list({ prefix: 'sched/', cursor, limit: 1000 }); out.push(...(r.blobs || [])); cursor = r.hasMore ? r.cursor : undefined; } while (cursor); return out; };
  const parse = b => { const m = /^sched\/(\d+)_([\w-]+)\.json$/.exec(b.pathname || ''); return m ? { t: +m[1], id: m[2], pathname: b.pathname } : null; };
  return {
    async add(job) { const id = 'q' + crypto.randomBytes(9).toString('hex'); await wr(`sched/${Date.parse(job.at)}_${id}.json`, { ...job, id }, false); return id; },
    async cancel(id) { const it = (await list()).map(parse).find(x => x && x.id === id);
      if (!it) { const d = await rd(`sched-done/${id}.json`); return d ? { ok: false, error: d.status === 'sent' ? '이미 보낸 메일이라 취소할 수 없어요' : '이미 처리된 예약이에요' } : { ok: false, error: '예약을 찾지 못했어요' }; }
      try { await wr(`sched-lock/${id}`, { by: 'cancel' }, false); } catch (_) { return { ok: false, error: '지금 보내는 중이라 취소할 수 없어요' }; }
      await blob.del(it.pathname); await wr(`sched-done/${id}.json`, { status: 'canceled', at: new Date().toISOString() }); return { ok: true }; },
    async status(ids) { const out = {}; const L = (await list()).map(parse).filter(Boolean);
      for (const id of ids) { const d = await rd(`sched-done/${id}.json`); out[id] = d ? d : L.some(x => x.id === id) ? { status: 'wait' } : { status: 'unknown' }; } return out; },
    async due(send, now = Date.now(), max = 40) { const L = (await list()).map(parse).filter(x => x && x.t <= now).sort((a, b) => a.t - b.t).slice(0, max); const res = [];
      for (const it of L) {
        try { await wr(`sched-lock/${it.id}`, { at: new Date().toISOString() }, false); } catch (_) { continue; } // 다른 실행이 이미 잡음
        const job = await rd(it.pathname); if (!job) continue;
        let r; try { r = await send(job); } catch (e) { r = { ok: false, error: String((e && e.message) || e).slice(0, 160) }; }
        await wr(`sched-done/${it.id}.json`, { status: r.ok ? 'sent' : 'failed', error: r.ok ? '' : r.error, at: new Date().toISOString() });
        await blob.del(it.pathname); res.push({ id: it.id, ok: r.ok });
      }
      return res; }
  };
}
export const queueOn = env => smtpOn(env) && !!env.BLOB_READ_WRITE_TOKEN;
export async function smtpSend(transport, env, job) {
  const info = await transport.sendMail({ from: smtpFrom(env), to: job.to, subject: job.subject || '급여명세서', text: job.text, ...(job.html ? { html: job.html } : {}),
    ...(job.pdf ? { attachments: [{ filename: job.filename || '급여명세서.pdf', content: Buffer.from(job.pdf, 'base64'), contentType: 'application/pdf' }] } : {}) });
  if (info && info.rejected && info.rejected.length) return { ok: false, error: '받는 메일 주소를 메일 서버가 거절했어요' };
  return { ok: true, id: (info && info.messageId) || '' };
}
export { smtpErr };
export function makeHandlers(env = process.env, fetchImpl = (...a) => fetch(...a), bump = makeCounter(blobLib), smsFetch = null, fails = makeFails(blobLib), mailer = makeMailer, queue = makeQueue(blobLib)) {
  let tp = null; const transport = () => tp || (tp = mailer(env));
  const sFetch = (...a) => (smsFetch || viaProxy(env) || fetchImpl)(...a);
  let tpl = null; // { t: 읽은 시각, d: 템플릿 }
  async function template() {
    if (tpl && Date.now() - tpl.t < 600000) return tpl.d;
    const r = await sFetch('https://api.solapi.com/kakao/v2/templates/' + encodeURIComponent(env.SOLAPI_TEMPLATE_ID), { headers: { authorization: solapiAuth(env.SOLAPI_API_KEY, env.SOLAPI_API_SECRET) } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(String(d.errorMessage || d.errorCode || r.status).slice(0, 160));
    if (d.status === 'APPROVED') tpl = { t: Date.now(), d }; // 승인 전 상태는 보관하지 않음(승인되면 바로 반영)
    return d;
  }
  return {
    async GET(req) {
      const c = cfg(env);
      if (!req || new URL(req.url).searchParams.get('check') !== '1') return json(200, c);
      /* 점검: 키가 실제로 통하는지, 발신번호가 등록됐는지, 잔액이 있는지(값은 보여 주지 않고 상태만) */
      const out = { ...c, smsProxy: !!proxyUrl(env) };
      if (c.sms) {
        const H = () => ({ authorization: solapiAuth(env.SOLAPI_API_KEY, env.SOLAPI_API_SECRET) });
        try { const r = await sFetch('https://api.solapi.com/cash/v1/balance', { headers: H() }); const d = await r.json().catch(() => ({}));
          out.smsKey = r.ok ? 'ok' : ('fail ' + r.status + ' ' + (d.errorCode || '') + ' ' + String(d.errorMessage || '').slice(0, 160)); if (r.ok) out.smsBalance = (Number(d.balance) || 0) + (Number(d.point) || 0); } catch (e) { out.smsKey = 'fail ' + e.message; }
        try { const r = await sFetch('https://api.solapi.com/senderid/v1/numbers', { headers: H() }); const t = await r.text();
          out.smsSender = !r.ok ? 'fail ' + r.status + ' ' + t.slice(0, 200).replace(/\d{6,}/g, '…') : r.ok ? (t.replace(/\D/g, ' ').split(/\s+/).includes(norm(env.SOLAPI_SENDER)) || t.includes(norm(env.SOLAPI_SENDER)) ? 'registered' : 'not found') : 'fail ' + r.status; } catch (e) { out.smsSender = 'fail ' + e.message; }
      }
      if (c.alimtalk) {
        try { const t = await template(); out.alimtalkTemplate = t.status || 'unknown'; out.alimtalkVars = tplVars(t); } catch (e) { out.alimtalkTemplate = 'fail ' + e.message; }
      }
      if (c.emailVia === 'smtp') {
        try { await transport().verify(); out.smtp = 'ok'; } catch (e) { out.smtp = 'fail ' + smtpErr(e); }
      } else if (c.email) {
        try { const r = await fetchImpl('https://api.resend.com/domains', { headers: { authorization: `Bearer ${env.RESEND_API_KEY}` } }); const d = await r.json().catch(() => ({}));
          out.emailKey = r.ok ? 'ok' : (r.status === 401 || r.status === 403) && /restricted|sending/i.test(JSON.stringify(d)) ? 'ok (보내기 전용 키)' : 'fail ' + r.status;
          if (r.ok) out.emailDomains = (d.data || []).map(x => x.name + ':' + x.status); } catch (e) { out.emailKey = 'fail ' + e.message; }
      }
      return json(200, out);
    },
    async POST(req) {
      let b; try { b = await req.json(); } catch (_) { return json(400, { error: '요청 형식 오류' }); }
      /* [2026-12-10 v2] 예약 취소: 예약 때 받은 id로 Resend·솔라피에 취소 요청 */
      if (b && b.cancel) {
        const id = String(b.id || '').trim(), cch = b.ch;
        if (!/^[\w-]{6,80}$/.test(id)) return json(400, { error: '예약 번호가 없어요' });
        const now0 = Date.now(); if (now0 - win.t > 60000) win = { t: now0, n: 0 }; if (++win.n > LIMIT) return json(429, { error: '잠시 뒤 다시 해 주세요' });
        if (cch === 'email' && /^q[0-9a-f]{18}$/.test(id)) { const r = await queue.cancel(id); return r.ok ? json(200, { ok: true }) : json(409, { error: r.error }); }
        if (cch === 'email') {
          if (!env.RESEND_API_KEY) return json(501, { error: '메일 예약 설정이 없어요' });
          const r = await fetchImpl(`https://api.resend.com/emails/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}` } });
          const d = await r.json().catch(() => ({}));
          return r.ok ? json(200, { ok: true }) : json(502, { error: '예약 취소 실패: ' + String(d.message || r.status).slice(0, 120) });
        }
        if (!cfg(env).sms) return json(501, { error: '문자 설정이 없어요' });
        const r = await sFetch(`https://api.solapi.com/messages/v4/groups/${encodeURIComponent(id)}/schedule`, { method: 'DELETE', headers: { authorization: solapiAuth(env.SOLAPI_API_KEY, env.SOLAPI_API_SECRET) } });
        const d = await r.json().catch(() => ({}));
        return r.ok ? json(200, { ok: true }) : json(502, { error: '예약 취소 실패: ' + String(d.errorMessage || r.status).slice(0, 120) });
      }
      /* [2026-12-10 v2] 예약 발송: at(ISO 시각)이 있으면 그 시각에 보내도록 Resend(scheduled_at)·솔라피(scheduledDate)에 맡긴다.
         서버가 따로 기다리지 않으므로 브라우저를 닫아도 예약 시각에 나간다. */
      let at = '';
      if (b && b.at) { const t = Date.parse(b.at);
        if (!Number.isFinite(t)) return json(400, { error: '예약 시각 형식이 잘못됐어요' });
        if (t < Date.now() + 60000) return json(400, { error: '예약 시각은 지금부터 1분 뒤 이후로 정해 주세요' });
        if (t > Date.now() + (b.ch === 'email' ? 30 : 180) * 864e5) return json(400, { error: b.ch === 'email' ? '메일 예약은 30일 안쪽으로만 할 수 있어요' : '문자 예약은 6개월 안쪽으로만 할 수 있어요' });
        at = new Date(t).toISOString(); }
      const ch = b && b.ch, to = norm(b && b.to), text = String((b && b.text) || ''), subject = String((b && b.subject) || '').slice(0, 120), html = String((b && b.html) || '');
      if (!['email', 'sms', 'alimtalk'].includes(ch)) return json(400, { error: '보내는 방법이 잘못됐어요' });
      if (!to) return json(400, { error: '받는 사람이 없어요' });
      if (ch === 'email' ? !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) : !/^01\d{8,9}$/.test(to)) return json(400, { error: ch === 'email' ? '메일 주소 형식 오류' : '휴대폰 번호 형식 오류' });
      if (!text || text.length > 4000 || html.length > 200000) return json(400, { error: '내용이 비었거나 너무 길어요' });
      /* 첨부: 문자는 명세서 그림(JPG, 솔라피 MMS 한도 200KB), 메일은 명세서 PDF(2MB까지) */
      const b64 = v => String(v || '').replace(/^data:[^,]*,/, '').replace(/\s/g, '');
      const image = ch === 'sms' ? b64(b && b.image) : '', pdf = ch === 'email' ? b64(b && b.pdf) : '';
      if (image && (Buffer.from(image, 'base64').length > 200 * 1024 || Buffer.from(image.slice(0, 8), 'base64')[0] !== 0xFF)) return json(400, { error: '명세서 그림이 200KB를 넘거나 JPG가 아니에요' });
      if (pdf && (Buffer.from(pdf, 'base64').length > 2 * 1024 * 1024 || !Buffer.from(pdf.slice(0, 8), 'base64').toString('latin1').startsWith('%PDF'))) return json(400, { error: '명세서 PDF가 2MB를 넘거나 PDF가 아니에요' });
      const al = allow(env), given = String((b && b.code) || '').trim();
      let coded = false;
      if (env.SEND_CODE && given && !al.has(to)) {
        const ip = 'ip-' + ipKey(req), useMem = !env.BLOB_READ_WRITE_TOKEN, h = crypto.createHash('sha256').update(given).digest('hex').slice(0, 12);
        const list = async k => useMem ? (memFail.get(k) || []) : fails.read(env, k);
        const put = async (k, v) => { if (useMem) { const L = memFail.get(k) || []; if (!L.includes(v)) memFail.set(k, [...L, v]); } else await fails.add(env, k, v); };
        if ((await list('all')).length >= FAIL_ALL) return json(429, { error: '오늘 대회 코드를 틀린 시도가 너무 많아 코드 발송을 잠갔어요. 운영진에게 알려 주세요' });
        const mine = await list(ip);
        if (mine.length >= FAIL_IP) return json(429, { error: `대회 코드를 ${FAIL_IP}번 틀려서 오늘은 이 기기에서 코드로 보낼 수 없어요. 운영진에게 알려 주세요` });
        coded = same(given, env.SEND_CODE);
        if (!coded) {
          if (!mine.includes(h)) { await put(ip, h); await put('all', ip + h); }
          const left = FAIL_IP - (await list(ip)).length;
          return json(403, { error: `대회 코드가 맞지 않아요${left > 0 ? ` (오늘 이 기기에서 ${left}번 더 해 볼 수 있어요)` : ''}` });
        }
      }
      if (!al.has(to) && !coded) return json(403, { error: env.SEND_CODE ? ((b && b.code) ? '대회 코드가 맞지 않아요' : '대회 코드를 넣어야 보낼 수 있어요') : '허용 목록에 없는 받는 사람이라 보내지 않았어요(시험 기간 안전장치)' });
      const now = Date.now(); if (now - win.t > 60000) win = { t: now, n: 0 };
      if (++win.n > LIMIT) return json(429, { error: '1분에 30건까지만 보낼 수 있어요. 잠시 뒤 다시 보내 주세요' });
      const c = cfg(env);
      if (ch === 'email' && !c.email) return json(501, { error: '메일 설정(SMTP_HOST·SMTP_USER·SMTP_PASS 또는 RESEND_API_KEY)이 없어요' });
      if (ch !== 'email' && !c.sms) return json(501, { error: '문자 키(SOLAPI_API_KEY·SOLAPI_API_SECRET·SOLAPI_SENDER)가 없어요' });
      if (ch === 'alimtalk' && !c.alimtalk) return json(501, { error: '알림톡은 카카오 채널과 승인된 템플릿(SOLAPI_PFID·SOLAPI_TEMPLATE_ID)이 있어야 해요. 지금은 문자로 보내 주세요' });
      if (!al.has(to)) { const k = await bump(env); if (!k.ok) return json(429, { error: `오늘 보낼 수 있는 ${dailyMax(env)}건을 다 썼어요. 내일 다시 보내 주세요` }); }
      if (ch === 'email' && at && queueOn(env)) {
        const filename = String((b && b.filename) || '급여명세서.pdf').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
        const id = await queue.add({ at, to, subject: subject || '급여명세서', text, html, pdf, filename, created: new Date().toISOString() });
        return json(200, { ok: true, id, via: 'smtp-queue', scheduled: at });
      }
      if (ch === 'email' && at && !env.RESEND_API_KEY) return json(501, { error: '예약 메일을 넣어 둘 서버 보관함(BLOB_READ_WRITE_TOKEN)과 메일 설정(SMTP)이 필요해요' });
      if (ch === 'email' && c.emailVia === 'smtp' && !at) {
        const filename = String((b && b.filename) || '급여명세서.pdf').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
        try {
          const info = await transport().sendMail({ from: smtpFrom(env), to, subject: subject || '급여명세서', text, ...(html ? { html } : {}),
            ...(pdf ? { attachments: [{ filename, content: Buffer.from(pdf, 'base64'), contentType: 'application/pdf' }] } : {}) });
          if (info && info.rejected && info.rejected.length) return json(502, { error: '받는 메일 주소를 메일 서버가 거절했어요' });
          return json(200, { ok: true, id: (info && info.messageId) || '', via: 'smtp' });
        } catch (e) { return json(502, { error: smtpErr(e) }); }
      }
      if (ch === 'email') {
        if (!c.email) return json(501, { error: '메일 설정(SMTP_HOST·SMTP_USER·SMTP_PASS 또는 RESEND_API_KEY)이 없어요' });
        const att = pdf ? { attachments: [{ filename: String((b && b.filename) || '급여명세서.pdf').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80), content: pdf }] } : {};
        const go = a => fetchImpl('https://api.resend.com/emails', {
          method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from: env.RESEND_FROM || '명세똑똑 <onboarding@resend.dev>', to: [to], subject: subject || '급여명세서', text, ...(html ? { html } : {}), ...a,
            ...(at ? { scheduled_at: at } : {}) })
        });
        let r = await go(att), d = await r.json().catch(() => ({})), attNote = '';
        /* 예약 메일에 첨부가 안 된다는 응답이면 첨부 없이 다시 예약(본문에 명세서가 들어 있음) */
        if (!r.ok && at && pdf && /attach/i.test(String(d.message || ''))) { r = await go({}); d = await r.json().catch(() => ({})); attNote = '예약 메일은 PDF 첨부 없이 본문으로 보내요'; }
        if (!r.ok) { const m = String(d.message || d.name || r.status);
          return json(502, { error: /testing emails|own email|verify a domain/i.test(m) ? '메일 발송 실패: 메일 도메인 인증 전이라 등록된 메일로만 보낼 수 있어요. 문자로 보내 주세요' : '메일 발송 실패: ' + m }); }
        return json(200, { ok: true, id: d.id || '', via: 'resend', ...(at ? { scheduled: at } : {}), ...(attNote ? { note: attNote } : {}) });
      }
      const message = { to, from: norm(env.SOLAPI_SENDER), text: cutBytes(text, 1990), ...(subject && ch === 'sms' ? { subject: cutBytes(subject, 40) } : {}) };
      let mmsNote = '';
      if (image) {
        try {
          const u = await sFetch('https://api.solapi.com/storage/v1/files', {
            method: 'POST', headers: { authorization: solapiAuth(env.SOLAPI_API_KEY, env.SOLAPI_API_SECRET), 'content-type': 'application/json' },
            body: JSON.stringify({ file: image, type: 'MMS', name: 'payslip.jpg' })
          });
          const ud = await u.json().catch(() => ({}));
          if (u.ok && ud.fileId) Object.assign(message, { type: 'MMS', imageId: ud.fileId, subject: cutBytes(subject || '급여명세서', 40) });
          else mmsNote = '그림을 올리지 못해 글자로만 보냈어요(' + String(ud.errorMessage || u.status).slice(0, 80) + ')';
        } catch (e) { mmsNote = '그림을 올리지 못해 글자로만 보냈어요'; }
      }
      if (ch === 'alimtalk') {
        let t; try { t = await template(); } catch (e) { return json(502, { error: '카카오톡 템플릿을 읽지 못했어요: ' + e.message }); }
        if (t.status !== 'APPROVED') return json(501, { error: `카카오톡 템플릿이 아직 승인되지 않았어요(상태: ${t.status || '알 수 없음'}). 승인 뒤에 보내 주세요` });
        const { vars, missing } = pickVars(t, b.vars);
        if (missing.length) return json(400, { error: '카카오톡 템플릿에 넣을 값이 없어요: ' + missing.join(', ') });
        delete message.text; // 본문은 템플릿 + 변수로 솔라피가 만든다(직접 넣으면 템플릿과 달라 실패)
        message.kakaoOptions = { pfId: env.SOLAPI_PFID, templateId: env.SOLAPI_TEMPLATE_ID, variables: vars, disableSms: /^(1|true|yes)$/i.test(env.ALIMTALK_NO_SMS || '') };
      }
      if (at) {
        /* 솔라피 예약: send-many/detail 에 scheduledDate. 결과의 groupId로 취소할 수 있음 */
        const r = await sFetch('https://api.solapi.com/messages/v4/send-many/detail', {
          method: 'POST', headers: { authorization: solapiAuth(env.SOLAPI_API_KEY, env.SOLAPI_API_SECRET), 'content-type': 'application/json' },
          body: JSON.stringify({ messages: [message], scheduledDate: at })
        });
        const d = await r.json().catch(() => ({})), fl = (d && d.failedMessageList) || [];
        if (!r.ok || fl.length) { const m = String((fl[0] && (fl[0].statusMessage || fl[0].statusCode)) || d.errorMessage || d.statusMessage || r.status);
          return json(502, { error: /허용 IP|IP/.test(m) && !proxyUrl(env) ? '문자 예약 실패: 솔라피는 고정 IP에서만 문자를 보낼 수 있어요' : '문자 예약 실패: ' + m }); }
        const gid = (d.groupInfo && (d.groupInfo.groupId || d.groupInfo._id)) || d.groupId || '';
        return json(200, { ok: true, id: gid, scheduled: at, mms: message.type === 'MMS', ...(mmsNote ? { note: mmsNote } : {}) });
      }
      const r = await sFetch('https://api.solapi.com/messages/v4/send', {
        method: 'POST', headers: { authorization: solapiAuth(env.SOLAPI_API_KEY, env.SOLAPI_API_SECRET), 'content-type': 'application/json' },
        body: JSON.stringify({ message })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || (d.statusCode && !/^(2000|3000|4000)$/.test(String(d.statusCode)))) { const m = String(d.errorMessage || d.statusMessage || r.status);
        return json(502, { error: /허용 IP|IP/.test(m) && !proxyUrl(env) ? '문자 발송 실패: 솔라피는 고정 IP에서만 문자를 보낼 수 있어요. 운영진이 고정 IP 프록시(SMS_PROXY_URL)를 설정해야 해요' : (ch === 'alimtalk' ? '카카오톡 발송 실패: ' : '문자 발송 실패: ') + m }); }
      return json(200, { ok: true, id: d.messageId || d.groupId || '', mms: message.type === 'MMS', ...(mmsNote ? { note: mmsNote } : {}) });
    }
  };
}
const h = makeHandlers();
const wrap = fn => async req => { try { return await fn(req); } catch (e) { return json(500, { error: '서버 오류: ' + ((e && e.message) || e) }); } };
export const GET = wrap(h.GET), POST = wrap(h.POST);
