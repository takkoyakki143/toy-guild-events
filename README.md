# toy-guild-events

장난감 길드 이벤트 베팅 · 방송 중계 사이트 (빌드 없는 정적 사이트 + Supabase)

- `/admin` 관리자 페이지 (로그인 필요)
- `/live` 방송 화면 (로그인 없음, 공개 집계만 표시)

## 폴더 구조
```
toy-guild-events/
├─ index.html          첫 화면 (링크)
├─ admin.html          관리자
├─ live.html           방송
├─ vercel.json         /admin, /live 주소 설정
├─ css/admin.css, css/live.css
├─ js/config.js        ★ Supabase 주소/키, 팀 이미지 설정
├─ js/common.js, js/admin.js, js/live.js
├─ images/duck.svg     기본 이미지 (팀 이미지 없을 때)
└─ supabase/schema.sql ★ Supabase SQL Editor에서 실행
```

## 팀 이미지 넣기
`images/team-1.png`(문어구슬), `team-2.png`(오윤럽), `team-3.png`(별따개) 파일을 넣으면 자동 표시됩니다.
파일명을 바꾸려면 `js/config.js`의 `TEAM_IMAGES`를 수정하세요.

## 다음 이벤트에 재사용
`schema.sql`의 12번(초기 데이터)과 `reset_event` 함수 안의 팀 이름, `event_settings`의 이벤트명을 바꾼 뒤 SQL을 다시 실행하면 됩니다.
(다시 실행하면 기존 데이터는 모두 삭제됩니다. CSV를 먼저 받아두세요.)
