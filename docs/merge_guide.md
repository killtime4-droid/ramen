# 식약처 데이터 오프라인 병합 가이드 (내 PC 전용)

## 원칙
- **API 키는 내 PC에만 둔다.** 환경 변수로 읽고, `web/`·`mobile/` 코드나 커밋에 적지 않는다.
- **앱의 실시간 외부 조회는 Open Food Facts 뿐이다.** 식약처 자료는 PC에서 `web/data/ramen.json` 에 반영해 올린다.
- 내려받은 원본(CSV/XLSX/JSON)은 `mfds/` 에 둔다. 화이트리스트 `.gitignore` 라 커밋되지 않는다.
- 영양성분 자료와 원재료 자료는 보통 따로 제공된다(원재료는 품목제조보고 계열). 받기 전에 항목을 확인한다.

## 주의: `merge_mfds_ramen.py` 는 "빈 칸 채우기"가 아니다
`source` 가 `off`·`mfds` 인 기존 항목을 버리고 `mobile/off_items.json`·`mobile/mfds_items.json` 으로 **다시 만든다.**
지금 `ramen.json` 의 대부분이 `off` 항목이라, 그대로 돌리면 보정한 값과 제품 이름이 바뀔 수 있다.
누락 보강만 할 때는 아래 규칙대로 채운다. 이 스크립트를 쓴다면 복사본에서 돌려 `git diff` 로 먼저 확인한다.

## 같은 제품 찾기 (위에서부터)
1. 바코드가 같다(`items[].barcode` 또는 최상위 `barcodes[코드] = 제품이름`).
2. 바코드가 없으면: 제조사 같음 + 이름 핵심어 같음 + `form`(봉지/컵) 같음 + 중량 차이 10% 이내.
3. 후보가 둘 이상이거나 애매하면 합치지 않고 따로 적어 두었다가 직접 확인한다.

바코드가 중복되면 항목은 하나만 두고 나머지 코드는 `barcodes` 에 연결한다. 이미 있는 연결은 덮어쓰지 않는다.

## 채우는 규칙
- **비어 있는 값(`null`, `""`)만 채운다.** 0 은 값이 있는 것이다. 기존 값·`userEdited` 항목은 바꾸지 않는다.
- 영양값은 **1개(`weight` g) 기준**이다. 100g 당 값은 `값 × weight / 100` 으로 환산한다. `weight` 를 모르면 채우지 않는다.
- 단위: `kcal`, `na`·`chol` 은 mg, `carbo`·`sugar`·`fat`·`sat_fat`·`trans`·`pro`·`fiber` 는 g.
- 원재료는 `ingredients` 문자열 그대로 넣는다. 첨가물 경고는 앱이 이 글자에서 찾는다.
  `allergy` 는 포장·공식 표기에 있는 것만 넣는다(추측 금지).
- 확인할 수 없는 값은 비워 둔다.

## 사용자 별점·메모·식단 지키기
- 이 기록은 휴대폰 안에만 있고 **제품 이름(`name`)으로 연결**된다. 병합 파일에 넣지 않는다.
- 그러므로 **기존 `name` 은 바꾸지 말고, 기존 항목을 지우지 않는다.**
- 꼭 바꿔야 하면 최상위 `renames["옛 이름"] = "새 이름"` 을 남긴다(앱이 따라간다).

## 반영 순서
1. `node mobile/verify_nutrition.js --dry` 로 이상치를 미리 본다.
2. `node mobile/verify_nutrition.js` 를 돌린다(`db-version.json`·`verify-report.json` 갱신).
3. `git diff --stat` 으로 확인하고 `web/sw.js` 의 `CACHE` 를 올린다.
4. 커밋·push.
