# 라면 건강 분석

라면의 나트륨·열량을 내 기준(성별·나이·기저질환)으로 계산하는 휴대폰/PC 웹앱(PWA)입니다. 서버 없이 브라우저 안에서 돌아가고, 기록은 그 기기에만 저장됩니다. 건강 정보는 참고용이며 의학적 진단을 대신하지 않습니다.

## 핵심 기능
- 찾기 · 상세 · 스캔(바코드/촬영/앨범) · 식단 · 기준 탭, 라이트(기본)/다크, KO/EN
- 오늘 요약, 국물 시뮬레이션, 순수 SVG 그래프(도넛·게이지·추이), 섹션 접기/펴기
- 첫 실행 시 기기 지역(언어·시간대)으로 언어·기본 국가·나트륨 기준 자동 설정(직접 바꾸면 항상 우선)
- OCR 자가 학습·진화 엔진, 통합 동기화(병합), 시작 시 주의 사항 안내
- 종합 점수(0~100, 1개 총량 기준), 원재료·첨가물 경고, 같은 계열 대체 추천, 내 별점·메모, 항목별 초기화

## 무료 폴백 구조
`이 기기 DB(data/ramen.json) → Open Food Facts → 기기 안 OCR(Tesseract.js) + 자가 학습 → (선택) 서버리스 AI 보조`
마지막 단계는 `worker/`의 Cloudflare Worker 에만 키를 두며, 연결하지 않아도 앱은 앞 단계만으로 동작합니다. **API 키는 클라이언트 코드에 없습니다.**

## 로컬 실행
```
python -m http.server 8765 --directory web
```
브라우저에서 http://localhost:8765/ (카메라는 localhost 또는 HTTPS 에서만 동작)

## GitHub Pages 배포
1. 저장소를 만들고 이 폴더를 `main` 에 push 합니다(`.github/workflows/pages.yml` 포함).
2. 저장소 **Settings → Pages → Source: GitHub Actions** 를 고릅니다.
3. 몇 분 뒤 `https://아이디.github.io/저장소이름/` 에서 열립니다. 모든 경로가 상대 경로라 하위 주소에서도 동작합니다.
4. (선택) Worker 를 쓰면 `worker/wrangler.toml` 의 `ALLOWED_ORIGINS` 에 본인 Pages 주소를 넣고, `web/js/config.js` 의 `aiEndpoint` 를 채웁니다.

### 새 버전 올릴 때
`web/version.json`, `web/js/app.js` 의 `APP_VERSION`, `web/sw.js` 의 `CACHE` 를 같은 새 값으로 올립니다. HTML·JS·CSS 는 서비스 워커가 네트워크 우선(오프라인이면 저장본)으로 받고, 앱이 `version.json` 으로 새 버전을 알아채면 묵은 캐시를 버리고 새로 받습니다.

## 폴더
- `web/` 앱 본체(배포 대상) · `worker/` 서버리스 AI 프록시 · `mobile/` 데이터 수집·병합 Python 도구

## 데이터 출처 · 라이선스
- **Open Food Facts** — 데이터베이스 [ODbL](https://opendatacommons.org/licenses/odbl/1-0/), 개별 내용 [DbCL](https://opendatacommons.org/licenses/dbcl/1-0/), 제품 이미지 [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/). 파생 DB 를 공개할 때는 같은 조건(ODbL 동일조건변경허락)과 출처 표시를 지켜 주세요.
- **식품의약품안전처** 공공데이터(식품영양성분 등) — 공공누리/공공데이터 이용 조건에 따라 출처를 표시합니다.
- 글자 인식 Tesseract.js(Apache-2.0)는 첫 사용 때 jsDelivr 에서 내려받습니다.

## DB 영양성분 검증 · 자동 업데이트

- `node mobile/verify_nutrition.js` — 전 제품을 1개(봉지/컵) 기준으로 통일하고 이상치를 점검해 `verified`/`issues` 를 붙이고 `web/data/db-version.json` 을 만든다(`--dry` 는 미리보기). 확정할 수 없는 값은 채우지 않고 `verified:false` 로 남긴다.
- 앱의 `autoupdate.js` 는 `db-version.json` 으로 새 버전을 감지해 바뀐 제품만 병합(IndexedDB)하고, 확인 필요 제품을 Open Food Facts에서 조금씩 다시 확인한다. 내 DB·바코드 연결·OCR 학습·식단·사진은 건드리지 않는다. 우측 메뉴와 '기준' 탭에서 켜고 끄고 주기를 고르고 수동 실행할 수 있다.
- 새 데이터를 올릴 때: `ramen.json` 수정 → `node mobile/verify_nutrition.js` → 커밋·push (GitHub Pages 배포 후 앱이 알아서 감지).
