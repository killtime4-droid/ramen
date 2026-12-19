# 라면 건강 분석 (휴대폰용)

라면 영양성분으로 오늘 나트륨·열량 부담을 계산하는 휴대폰 웹앱입니다.
서버 없이 휴대폰 브라우저 안에서 모두 돌아가고, 식단 기록은 그 휴대폰에만 저장됩니다.

- 목록에서 라면을 고르면 성별·나이·기저질환 기준으로 분석
- 바코드를 비추면 **이 휴대폰 DB → Open Food Facts(무료, 키 없음)** 순서로 찾아 분석
- 그래도 없으면 **영양성분표 사진을 휴대폰 안에서 글자 인식(Tesseract.js, 무료)** → 숫자를 확인·수정해 저장 → 이 휴대폰 DB에 계속 누적
- 그래도 열량·나트륨을 못 읽은 제품만 **AI 서버리스 보조(Cloudflare Worker → Gemini)** 로 한 번 판독하고, 결과는 휴대폰 DB에 영구 저장해 다시 부르지 않음 (앱에는 API 키가 없음)
- 식단 기록, 달력, 백업 파일 받기·불러오기

건강 정보는 참고용입니다. 질환이 있으면 의료진의 안내를 따르세요.

---

## GitHub Pages 로 올리기 (설치 없이 웹에서)

1. github.com 에 로그인하고 오른쪽 위 **+ → New repository** 를 누릅니다.
2. Repository name 에 `ramen` 을 적고 **Public** 을 고른 뒤 **Create repository** 를 누릅니다.
3. 새 저장소 화면의 **uploading an existing file** 링크를 누릅니다.
4. 이 `web` 폴더 **안의 내용 전부**(index.html, app.css, js, data, icons 등)를 끌어다 놓습니다.
   `web` 폴더 자체가 아니라 그 안의 파일과 폴더를 놓아야 합니다.
   `.nojekyll` 은 숨김 파일이라 안 보일 수 있는데, 없어도 동작합니다.
5. 아래 **Commit changes** 를 누릅니다.
6. 저장소의 **Settings → Pages** 에서 Source 를 **Deploy from a branch**, Branch 를 **main / (root)** 로 두고 **Save** 를 누릅니다.
7. 1~2분 뒤 같은 화면 위쪽에 `https://아이디.github.io/ramen/` 주소가 나옵니다.

## 휴대폰에 설치

- **아이폰:** 사파리로 주소를 열고 공유 버튼 → **홈 화면에 추가**
- **안드로이드:** 크롬으로 주소를 열고 메뉴(⋮) → **홈 화면에 추가** 또는 **앱 설치**

처음 바코드 스캔을 누르면 카메라 권한을 물어봅니다. **허용**을 누르세요.

## AI 서버리스 보조 연결 (선택)

앱에는 API 키 입력란이 없습니다. 키는 Cloudflare Worker 의 시크릿에만 둡니다.

1. `worker` 폴더에서 `npx wrangler deploy` 로 배포하고, `npx wrangler secret put GEMINI_API_KEY` 로 키를 넣습니다.
2. 나온 주소 뒤에 `/api/analyze-ramen` 을 붙여 `js/config.js` 의 `aiEndpoint` 에 적고 다시 올립니다.
3. 연결 전에는 AI 단계가 '미연결'로 표시되고, 앱은 로컬 DB → Open Food Facts → OCR 만으로 동작합니다.

## 언어 · 제품 이미지

- 화면 언어는 처음 열 때 휴대폰 언어로 정해지고(한국어면 KO, 그 밖은 EN), 위쪽 KO/EN 버튼으로 바꾸면 기억합니다. 문구는 `js/i18n-en.js`(영어 사전)에 있습니다.
- 제품 상세 위의 사진은 Open Food Facts 앞면 이미지입니다. DB에 붙이려면 PC에서 `python mobile/build_ramen_db.py --images` 를 실행합니다(바코드별로 한 번만 조회, `mobile/off_cache/images.json` 에 저장).
- 목록에 없는 라면을 찍어 저장할 때 **깔끔한 제품 썸네일로 만들기** 를 켜 두면, Worker `/api/generate-product-image` 로 스튜디오형 썸네일을 받고, 연결이 없거나 실패하면 휴대폰 안에서 정사각형 크롭·대비 보정으로 만듭니다. 썸네일은 그 휴대폰의 IndexedDB(`ramen-images`)에만 저장됩니다.

## 새 버전 올릴 때

`version.json` 의 version 과 `js/app.js` 의 `APP_VERSION` 을 같은 새 값으로 바꾸고, `sw.js` 의 CACHE 이름도 올립니다. 휴대폰은 다음에 열 때 묵은 파일을 버리고 새로 받습니다.
## 글자 인식 데이터

처음 영양성분표를 읽을 때 글자 인식 도구와 한국어 데이터(수 MB)를 jsDelivr 에서 한 번 내려받습니다. 그다음부터는 휴대폰에 저장된 것을 쓰고, 사진은 휴대폰 밖으로 나가지 않습니다.

## 라면 목록 고치기

PC 의 `ramen.db` 를 고친 뒤 아래 명령으로 `data/ramen.json` 을 다시 만들고, 그 파일만 저장소에 다시 올리면 됩니다.

```
venv\Scripts\python.exe mobile\build_web.py
```

PC 에서 연결해 둔 바코드도 이때 함께 들어갑니다. 식단 기록은 내보내지 않습니다.
