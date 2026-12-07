# 명세똑똑 (TAXMON · 변재준, 양유경)

급여대장(xlsx · csv · pdf)을 올리면 표준 항목으로 정리하고 틀린 곳을 찾은 뒤, 직원별 급여명세서를 카톡·문자·메일로 보내는 과정을 시연하는 데모입니다.
가상 데이터 전용이며 실제로 발송하지 않습니다.

- `index.html` 한 파일로 동작합니다(외부 라이브러리: SheetJS, pdf.js, html2canvas, jsPDF — cdnjs, 글씨체 Pretendard — jsDelivr).
- 흐름: 로그인(공용 시연 계정) → 급여대장 올리기 → 확인(안 맞는 곳은 세무사·노무사에게 확인 요청) → 보내기(바로/예약) → 보낸 이력 → 월별 관리. 오른쪽 위 챗봇.
- 월별 관리·보낸 이력·사업장 설정은 접속한 브라우저에만 저장됩니다.
- Vercel: 빌드 설정 없이 정적 사이트로 배포됩니다.

배포 주소: https://myungse-ddokddok.vercel.app

2026-12-01 최종본: 재준 수정본(https://github.com/Byun-JaeJoon/myungse-ddokddok-jaejun)을 이 저장소에 덮어씀. 바뀐 내용은 팀 공유 md 참고.

## 2026-12-07 서버 보관함 (기기 연결)
- ☰ 메뉴 → "기기 연결"에서 사무소 코드를 만들면 PC·폰이 월별 관리·사업장 설정·항목 학습을 이어 씁니다.
- 브라우저가 사무소 코드로 암호화(AES-GCM)한 덩어리만 `/api/vault`(Vercel Blob 비공개 `myungse-vault`)에 올라갑니다. 서버는 이름·금액을 볼 수 없습니다.
- 기기에만 남는 것: 직원 연락처 명부, 보낸 이력·명세서 사본, 올린 대장 원본, 세무사 확인 요청, 사무소 코드.
- 서버 함수 때문에 `package.json`(@vercel/blob)과 `api/vault.js`가 생겼습니다. 화면은 지금처럼 `index.html` 한 파일입니다.

## 2026-12-07 스캔 PDF 읽기(OCR)
- 글자가 없는 PDF 쪽만 브라우저 안에서 Tesseract.js 5.1.1(한국어)로 읽는다. 파일은 서버로 나가지 않는다(인식 도구·한국어 자료만 jsdelivr에서 받음).
- 기울기 보정 → 표 줄 지우기 → 글자 인식 → 글자 위치로 표 다시 만들기. 칸마다 인식 신뢰도를 보관한다.
- 스캔본에서 읽은 직원은 모두 "글자 인식 확인 필요"(OCR_CHECK, 발송 막음). 인식이 흐린 칸은 "PDF n쪽 n번째 줄 n번째 칸, 인식 n%"로 보여 준다.

## 2026-12-07 실제 발송 (/api/send)
- 메일 Resend(RESEND_API_KEY, 선택 RESEND_FROM), 문자 솔라피(SOLAPI_API_KEY·SOLAPI_API_SECRET·SOLAPI_SENDER), 알림톡은 SOLAPI_PFID·SOLAPI_TEMPLATE_ID가 있어야 함.
- 안전장치: SEND_ALLOWLIST(쉼표로 구분한 메일·휴대폰 번호)에 있는 받는 사람에게만 보낸다. 비어 있으면 아무에게도 안 보낸다. 서버 인스턴스당 1분 30건.
- 화면: 발송 단계의 "실제로 보내기" 스위치를 켠 동안만 진짜로 보낸다. 기본은 시연 발송.
- RESEND_FROM이 없으면 onboarding@resend.dev로 보내는데, 이 주소는 Resend 계정 주인 메일로만 배달된다. 직원에게 보내려면 Resend에서 도메인 인증 후 RESEND_FROM을 넣는다.
