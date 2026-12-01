# 명세똑똑 (TAXMON · 변재준, 양유경)

급여대장(xlsx · csv · pdf)을 올리면 표준 항목으로 정리하고 틀린 곳을 찾은 뒤, 직원별 급여명세서를 카톡·문자·메일로 보내는 과정을 시연하는 데모입니다.
가상 데이터 전용이며 실제로 발송하지 않습니다.

- `index.html` 한 파일로 동작합니다(외부 라이브러리: SheetJS, pdf.js, html2canvas, jsPDF — cdnjs, 글씨체 Pretendard — jsDelivr).
- 흐름: 로그인(공용 시연 계정) → 급여대장 올리기 → 확인(안 맞는 곳은 세무사·노무사에게 확인 요청) → 보내기(바로/예약) → 보낸 이력 → 월별 관리. 오른쪽 위 챗봇.
- 월별 관리·보낸 이력·사업장 설정은 접속한 브라우저에만 저장됩니다.
- Vercel: 빌드 설정 없이 정적 사이트로 배포됩니다.

배포 주소: https://myungse-ddokddok.vercel.app

2026-12-01 최종본: 재준 수정본(https://github.com/Byun-JaeJoon/myungse-ddokddok-jaejun)을 이 저장소에 덮어씀. 바뀐 내용은 팀 공유 md 참고.
