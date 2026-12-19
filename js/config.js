/* 배포 설정. API 키는 절대 여기에 넣지 않는다(키는 Cloudflare Worker 시크릿에만 있다).
   aiEndpoint: Worker 주소. 예) "https://ramen-ai.<내계정>.workers.dev/api/analyze-ramen"
   비워 두면 AI 서버리스 보조 단계는 '미연결'로 표시되고 건너뛴다. */
window.RAMEN_CONFIG = {
  aiEndpoint: "",
  aiDailyLimit: 20,   // 이 휴대폰에서 하루에 AI 를 부를 수 있는 최대 횟수(서버 한도와 별도)
  thumbEndpoint: "",  // 비우면 aiEndpoint 의 /api/analyze-ramen 을 /api/generate-product-image 로 바꿔 쓴다. 둘 다 없으면 기기 안 Canvas 썸네일
};
