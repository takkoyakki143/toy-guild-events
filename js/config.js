// =====================================================
// ① Supabase 연결 정보 (Supabase 대시보드에서 복사해서 붙여넣기)
//    Project Settings → API Keys / Data API
// =====================================================
window.APP_CONFIG = {
  SUPABASE_URL: "https://lqznlqokvjoqshfhssit.supabase.co/rest/v1/",
  SUPABASE_KEY: "sb_publishable_YuW_odqcStOtd1n1zgu62A__gp47mCR",

  // ② 팀 이미지: images 폴더에 파일을 넣고 파일명을 맞추면 됩니다.
  //    파일이 없으면 기본 오리 그림이 표시됩니다.
  TEAM_IMAGES: {
    "문어구슬": "images/team-1.png",
    "오윤럽": "images/team-2.png",
    "별따개": "images/team-3.png"
  },
  DEFAULT_IMAGE: "images/duck.svg"
};
