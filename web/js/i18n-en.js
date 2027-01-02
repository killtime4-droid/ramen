/* 영어 화면 사전. 키는 코드 속 한국어 문장 그대로다. 새 문구를 넣으면 여기에도 추가한다. */
window.RAMEN_EN = {
  // 탭 · 머리 · 공통
  "찾기": "Search", "스캔": "Scan", "식단": "Diary", "기준": "Profile", "라면": "Ramen", "내 기준": "My profile",
  "목록": "List", "라이트 모드": "Light mode", "다크 모드": "Dark mode", "API 0원": "No API cost",
  "닫기": "Close", "삭제": "Delete", "취소": "Cancel", "추가": "Add", "저장": "Saved", "선택": "Optional",
  "확인": "Check", "없음": "None", "정보 없음": "No data", "대기": "Pending", "활성": "On", "상시 활성": "Always on", "사용 중": "In use",
  "성공": "OK", "실패": "failed", "{n}건": "{n}",

  // 찾기
  "제품명 · 제조사 · 바코드": "Product · brand · barcode", "국가": "Country", "종류": "Type", "정렬": "Sort",
  "전체 국가": "All countries", "봉지·컵": "Bag & cup", "봉지": "Bag", "컵": "Cup",
  "나트륨 낮은순": "Lowest sodium", "열량 낮은순": "Lowest calories", "이름순": "Name",
  "<b>{n}</b>개": "<b>{n}</b> items", "평균 Na <b>{n}</b>mg": "Avg Na <b>{n}</b>mg", "확인 필요": "Check",
  "알레르기 제외": "Hide allergens", "기준 {n}mg": "Limit {n}mg", "제품": "Product", "열량": "Calories", "나트륨": "Sodium",
  "1일": "Daily", "조건에 맞는 제품 없음": "No matching products", "더 보기 · {n}": "Show more · {n}",
  "AI 분석": "AI", "내 DB": "My DB", "식약처": "MFDS", "수동검증": "Verified", "100g 환산": "Per-100g fixed",
  "목록에 없는 라면입니다.": "This ramen is not in the list.",

  // 검증
  "{label} {v} (정상 {lo}~{hi})": "{label} {v} (normal {lo}–{hi})",
  "나트륨이 낮음(100g당 {n}mg · 스프 제외 값 의심)": "Low sodium ({n}mg/100g · may exclude seasoning)",
  "열량 정보 없음": "No calorie data", "나트륨 정보 없음": "No sodium data",

  // 상세
  "나트륨 정보 없음 · 포장 영양성분표를 찍어 보완하면 분석됩니다.": "No sodium data · scan the nutrition label to complete the analysis.",
  "알레르기 주의: {list} 포함.": "Allergy alert: contains {list}.",
  "새로 저장": "New", "바코드 {code}": "Barcode {code}", "{meal} 기록됨": "Logged · {meal}",
  "100g 기준 값으로 보여 {w}g 1개 기준으로 환산했습니다.": "Values looked per 100g, so they were converted to one {w}g pack.",
  "알레르기 충돌": "Allergy conflict", "오늘 누적 {n}mg": "Today so far {n}mg", "(이 기록 제외)": "(excluding this entry)",
  "오늘 요약": "Summary", "섭취량": "Portion", "열량 구성": "Calorie breakdown", "만성질환": "Chronic conditions",
  "원재료": "Ingredients", "알레르기": "Allergens", "출처": "Source", "조리": "Cooking", "기록": "Log",
  "먹음": "Eaten", "공유": "Share", "참고용 정보 · 질환이 있으면 의료진 안내가 우선입니다.": "For reference only · follow your clinician's advice if you have a condition.",
  "{meal} 기록 · {time}": "Logged {meal} · {time}", "분석 문구를 복사했습니다.": "Analysis copied.", "공유하지 못했습니다.": "Could not share.",
  "탄수화물": "Carbs", "포화지방": "Saturated fat", "당류": "Sugars", "단백질": "Protein", "지방": "Fat",
  "총 지방": "Total fat", "콜레스테롤": "Cholesterol", "트랜스지방": "Trans fat", "내용량": "Net weight", "검출": "Detected",
  "간 건강": "Liver health", "당뇨 · 혈당": "Diabetes · blood sugar", "심혈관": "Cardiovascular",
  "간에 지방이 쌓이는 데 관여합니다.": "Contributes to fat build-up in the liver.",
  "지방이 많으면 간세포의 부담이 커집니다.": "More fat means more strain on liver cells.",
  "남는 열량은 간 지방으로 쌓일 수 있습니다.": "Excess calories can be stored as liver fat.",
  "LDL 콜레스테롤을 올리는 주요 요인입니다.": "A major driver of LDL cholesterol.",
  "혈중 지질 농도를 올립니다.": "Raises blood lipid levels.",
  "식사로 들어온 콜레스테롤입니다.": "Cholesterol from food.",
  "면발은 혈당을 빠르게 올립니다.": "Noodles raise blood sugar quickly.",
  "당류는 인슐린 부담으로 이어집니다.": "Sugars add to insulin load.",
  "남는 열량은 인슐린 저항과 연결됩니다.": "Excess calories are linked to insulin resistance.",
  "나트륨은 혈압과 심장 부담을 올립니다.": "Sodium raises blood pressure and heart strain.",
  "동맥을 좁히는 방향의 지방입니다.": "A type of fat that narrows arteries.",
  "트랜스지방은 있는 것 자체가 불리합니다.": "Any amount of trans fat is unfavorable.",
  "고혈압 기준 나트륨은 1,500mg입니다. 국물을 남기세요.": "The sodium limit for hypertension is 1,500mg. Leave the broth.",
  "포화지방이 많으면 혈관이 더 뻣뻣해질 수 있습니다.": "High saturated fat can stiffen blood vessels.",
  "라면 면발은 혈당지수(GI)가 높습니다. 먹은 뒤 혈당을 확인하세요.": "Ramen noodles have a high glycemic index. Check your blood sugar after eating.",
  "당뇨 기준 당류는 25g입니다.": "The sugar limit for diabetes is 25g.",
  "고지혈증 기준 포화지방은 7g입니다.": "The saturated fat limit for hyperlipidemia is 7g.",
  "콜레스테롤은 하루 300mg을 넘기지 않는 편이 안전합니다.": "Keep cholesterol under 300mg a day.",
  "지방이 많으면 중성지방이 올라갈 수 있습니다.": "High fat can raise triglycerides.",
  "지방이 많은 면은 간에 부담이 됩니다.": "Fatty noodles burden the liver.",
  "열량이 남으면 간에 지방이 쌓이기 쉽습니다.": "Surplus calories readily turn into liver fat.",
  "포화지방은 간세포 손상과 관련이 있습니다.": "Saturated fat is linked to liver cell damage.",
  "컵라면은 표시선까지 물을 넣고 국물은 절반만 드세요. 국물이 적어 짜고, 나트륨이 국물에 많이 남아 있습니다.": "Fill cup noodles to the line and drink only half the broth. The broth is concentrated and holds most of the sodium.",
  "볶음·비빔 컵은 물을 적게 넣고 소스를 남기면 나트륨과 당이 줄어듭니다.": "For dry cup noodles, use less water and leave some sauce to cut sodium and sugar.",
  "국물을 절반 남기면 나트륨을 30~50% 줄일 수 있습니다.": "Leaving half the broth cuts sodium by 30–50%.",
  "볶음·비빔은 국물 대신 소스에 나트륨이 몰려 있습니다. 소스를 남기세요.": "In dry noodles the sodium is in the sauce. Leave some of it.",
  "달걀, 두부, 닭가슴살을 더하면 포만감이 늘고 혈당이 덜 급하게 오릅니다.": "Adding egg, tofu or chicken breast keeps you full and slows the blood-sugar rise.",
  "먹은 뒤 물 300~500mL가 나트륨 배출에 도움이 됩니다.": "Drinking 300–500mL of water afterwards helps flush sodium.",
  "주 1~2회, 야식보다 점심이 혈당 관리에 유리합니다.": "Keep it to 1–2 times a week, and lunch beats a late-night snack for blood sugar.",
  "고혈압은 국물을 거의 남기고, 나트륨 1,500mg을 넘기지 않게 양을 줄이세요.": "With hypertension, leave almost all the broth and keep sodium under 1,500mg.",
  "당뇨는 면을 덜 넣고 채소를 늘린 뒤, 식후 혈당을 확인하세요.": "With diabetes, use fewer noodles, add vegetables, and check blood sugar after eating.",
  "고지혈증은 포화지방 7g을 넘기는 제품과 기름진 스프를 피하세요.": "With hyperlipidemia, avoid products over 7g saturated fat and oily seasoning.",
  "간 질환은 튀긴 유탕면보다 건면이 부담이 적습니다.": "With liver disease, air-dried noodles are easier than fried ones.",
  "고혈압이라 나트륨 100% 기준을 1,500mg으로 계산합니다.": "Hypertension: 100% sodium is set to 1,500mg.",
  "고지혈증이라 포화지방 100% 기준을 7g으로 계산합니다.": "Hyperlipidemia: 100% saturated fat is set to 7g.",
  "당뇨라 당류 100% 기준을 25g으로 계산합니다.": "Diabetes: 100% sugars is set to 25g.",
  "[{name}] 건강 분석": "[{name}] Health analysis", "섭취량 x{p}배 · {spice}": "Portion x{p} · {spice}",
  "열량 {v}kcal ({p}%)": "Calories {v}kcal ({p}%)", "나트륨 {v}mg ({p}%)": "Sodium {v}mg ({p}%)", "포화지방 {v}g ({p}%)": "Saturated fat {v}g ({p}%)",

  // 에이전트
  "오늘 나트륨이 이미 {today}mg으로 기준 {limit}mg을 넘었습니다. 이 라면은 다음 날로 미루는 편이 낫습니다.": "You're already at {today}mg sodium today, over the {limit}mg limit. Better to save this ramen for another day.",
  "국물까지 다 먹어도 오늘 나트륨 {pct}% ({total}/{limit}mg).": "Even finishing the broth keeps today's sodium at {pct}% ({total}/{limit}mg).",
  "국물을 {p}% 이상 남기면 오늘 기준 안 (예상 {after}/{limit}mg).": "Leave at least {p}% of the broth to stay within today's limit (est. {after}/{limit}mg).",
  "국물을 다 남겨도 기준을 넘습니다. 면을 {portion}배로 줄이고 국물을 남기면 기준 안.": "Even skipping the broth goes over. Cut the noodles to x{portion} and skip the broth to stay within the limit.",
  "국물을 다 남겨도 오늘 나트륨 기준을 넘습니다 (여유 {left}mg).": "Even skipping the broth exceeds today's sodium limit ({left}mg left).",
  "소스까지 다 먹어도 오늘 나트륨 {pct}% ({total}/{limit}mg).": "Even using all the sauce keeps today's sodium at {pct}% ({total}/{limit}mg).",
  "소스를 {p}% 이상 남기면 오늘 기준 안 (예상 {after}/{limit}mg).": "Leave at least {p}% of the sauce to stay within today's limit (est. {after}/{limit}mg).",
  "소스를 다 남겨도 기준을 넘습니다. 면을 {portion}배로 줄이고 소스를 남기면 기준 안.": "Even skipping the sauce goes over. Cut the noodles to x{portion} and skip the sauce to stay within the limit.",
  "소스를 다 남겨도 오늘 나트륨 기준을 넘습니다 (여유 {left}mg).": "Even skipping the sauce exceeds today's sodium limit ({left}mg left).",
  "남은 끼니는 싱겁게.": "Keep your remaining meals low-salt.",
  "알레르기 표시 정보가 없습니다. 포장 표시를 확인하세요.": "No allergen info. Check the package label.",
  "내 알레르기({list}) 성분 없음.": "None of your allergens ({list}).",
  "탄수화물 {c}% · 당류 {s}%. 면을 2/3로 줄이고 계란·채소를 먼저 먹으면 혈당 상승이 완만합니다.": "Carbs {c}% · sugars {s}%. Eat 2/3 of the noodles and start with egg or vegetables for a gentler blood-sugar rise.",
  "포화지방 {p}% (기준 {g}g). 국물 위 기름을 걷어내면 줄어듭니다.": "Saturated fat {p}% (limit {g}g). Skim the oil off the broth to reduce it.",
  "열량 {p}% · 지방 {g}g. 반 개만 먹고 채소로 양을 채우세요.": "Calories {p}% · fat {g}g. Eat half and fill up with vegetables.",
  "고혈압 기준 {n}mg으로 계산했습니다. 국물은 가능한 한 남기세요.": "Calculated with the hypertension limit of {n}mg. Leave as much broth as you can.",
  "오늘 열량 {a}kcal로 기준 {b}kcal를 넘습니다.": "Today's calories reach {a}kcal, over the {b}kcal limit.",
  "65세 이상이라 나트륨 기준을 {n}mg으로 낮춰 계산했습니다.": "Age 65+: sodium limit lowered to {n}mg.",
  "{label}으로 먹으면 → {guide}": "With {label} → {guide}", "{label}로 먹으면 → {guide}": "With {label} → {guide}",
  "국물 100%": "Broth 100%", "국물 50%": "Broth 50%", "면만": "Noodles only",
  "소스 100%": "Sauce 100%", "소스 50%": "Sauce 50%", "소스 30%": "Sauce 30%",
  "국물 시뮬레이션": "Broth simulation", "오늘 기준 {n}mg": "Today's limit {n}mg", "권장": "Best", "최소": "Lowest",
  "오늘 남은 끼니 없음 · 야식은 건너뛰고 물을 충분히.": "No meals left today · skip late-night snacks and drink plenty of water.",
  "오늘 남은 끼니 없음 · 여유 {n}mg, 야식은 피하는 편이 좋습니다.": "No meals left today · {n}mg to spare, but better to skip late-night snacks.",
  "다음 끼니 권장: 무염식 (과일·우유·삶은 달걀·생채소) · 남은 {left}끼 모두.": "Next meals: salt-free (fruit, milk, boiled egg, raw vegetables) for all {left} remaining.",
  "국·찌개·김치 빼고 두부·달걀·생채소 위주": "skip soups, stews and kimchi; focus on tofu, eggs and raw vegetables",
  "국물 없는 한식 1인분 (비빔밥·생선구이 등)": "one soup-free meal (e.g. bibimbap, grilled fish)",
  "일반 한식 1인분 가능, 국물은 절반만": "a normal meal is fine, with half the soup",
  "다음 끼니 권장: 나트륨 {n}mg 이하 (남은 {left}끼) · {food}.": "Next meal: under {n}mg sodium ({left} left) · {food}.",
  "오늘 기록 없음 · 나트륨 여유 {n}mg (라면 약 {r}개 분량).": "Nothing logged today · {n}mg sodium available (about {r} ramen).",
  "나트륨 {n}mg · 기준보다 {o}mg 많습니다. 남은 끼니는 국물·장류·김치를 빼고 물을 충분히.": "Sodium {n}mg · {o}mg over the limit. Skip soups, sauces and kimchi for the rest of the day and drink water.",
  "나트륨 여유 {n}mg.": "{n}mg sodium left.",
  "라면 1개는 국물을 남기면 가능합니다.": "One ramen fits if you leave the broth.",
  "라면은 국물을 다 남겨도 빠듯합니다 (평균 {n}mg).": "Ramen is tight even without the broth (avg {n}mg).",
  "열량 {a}kcal · 기준 {b}kcal 초과.": "Calories {a}kcal · over the {b}kcal limit.",
  "대기 {n}건까지 먹으면 나트륨 {p}%.": "Eating the {n} pending item(s) brings sodium to {p}%.",
  "알레르기 성분 섭취: {list}.": "Allergens eaten: {list}.",
  "오늘 기록에 내 알레르기 성분 없음.": "No allergens of yours in today's log.",
  "야식 기록 있음 · 자기 전 짠 음식은 아침 붓기로 이어집니다.": "Late-night entry found · salty food before bed leads to morning puffiness.",
  "{cond} 기준 적용 · 나트륨 {n}mg · 열량 {k}kcal.": "{cond} limits applied · sodium {n}mg · calories {k}kcal.",

  // 식단
  "대기로": "Mark pending", "끼니": "Meals", "오늘": "Today", "달력": "Calendar", "기록 없음": "No entries",
  "이전 달": "Previous month", "다음 달": "Next month",
  "월": "Mon", "화": "Tue", "수": "Wed", "목": "Thu", "금": "Fri", "토": "Sat", "일": "Sun",
  "식사": "Meal", "제목": "Title", "예: 닭가슴살 샐러드": "e.g. Chicken salad", "날짜": "Date", "시간": "Time", "메모": "Notes",
  "열량: 500 kcal, 나트륨: 800 mg": "Calories: 500 kcal, Sodium: 800 mg",
  "이 식단 기록을 지울까요?": "Delete this entry?", "식단 제목을 입력하세요.": "Enter a title.", "식단을 추가했습니다.": "Entry added.",

  // 스캔 · 진단
  "{code} ({n}줄, 2줄 이상 필요)": "{code} ({n} line, needs 2+)", "체크섬 불일치": "checksum mismatch",
  "시도": "Try", "읽힌 숫자": "Digits read",
  "대비 {c}/255 · 선명도 {s} · 반사 {g}% · 바코드 후보 {n}줄": "Contrast {c}/255 · sharpness {s} · glare {g}% · barcode lines {n}",
  "전처리": "Preprocessing", "상태": "Status", "아직 스캔 시도가 없습니다.": "No scan attempts yet.",
  "진단": "Diagnostics", "진단 끄기": "Hide diagnostics",
  "로컬 DB": "Local DB", "온디바이스 OCR": "On-device OCR", "보조 판독": "Assisted read",
  "스캔 중": "Scanning", "사진 판독": "Reading photo", "바코드 없음": "No barcode", "글자 인식": "Reading text",
  "OCR 실패": "OCR failed", "AI 보조": "AI assist", "AI 완료": "AI done", "AI 실패": "AI failed", "AI 캐시": "AI cache",
  "가운데 띠": "center band", "전체 화면": "full frame", "사진": "photo", "판독 안 함": "not read",
  "원본": "Original", "대비 보정": "Contrast", "CLAHE": "CLAHE", "적응 이진화": "Adaptive threshold", "강한 이진화": "Strong threshold",
  "성공 ({v})": "OK ({v})",
  "대비 부족 · 너무 어둡거나 바코드가 화면에 없음": "Low contrast · too dark or no barcode in view",
  "초점 흐림 · 조금 멀리 떨어졌다가 화면을 눌러 초점을 맞추세요": "Out of focus · move back a little and tap to focus",
  "빛 반사 · 봉지를 살짝 기울여 번들거림을 피하세요": "Glare · tilt the pack slightly to avoid reflections",
  "바코드 모양을 못 찾음 · 가까이, 막대가 가로로 놓이게": "No barcode found · move closer with bars horizontal",
  "숫자 일부 오독(체크섬 불일치) · 흔들림·곡면 때문일 수 있음": "Some digits misread (checksum) · motion or a curved surface",
  "한 줄에서만 읽힘 · 조금 더 가만히 대 주세요": "Read on one line only · hold still a bit longer",
  "막대 폭 판독 실패 · 초점이 흐림": "Bar widths unreadable · out of focus",
  "막대 폭 판독 실패 · 곡면이나 기울어짐": "Bar widths unreadable · curved or tilted",
  "카메라 권한이 막혀 있습니다. 브라우저 설정에서 카메라를 허용하거나 사진을 고르세요.": "Camera access is blocked. Allow it in browser settings or pick a photo.",
  "카메라를 찾지 못했습니다. 사진을 고르세요.": "No camera found. Pick a photo instead.",
  "카메라가 꺼졌습니다. 다시 시작하세요.": "The camera stopped. Start it again.",
  "카메라 화면이 아직 준비되지 않았습니다.": "The camera isn't ready yet.",
  "바코드 {code} 판독": "Barcode {code} read",
  "1순위 로컬 DB: 있음 → {name}": "1 Local DB: found → {name}", "1순위 로컬 DB: 미등록": "1 Local DB: not found",
  "오픈푸드DB 미등록": "Not in Open Food Facts", "성분표 촬영 필요": "label photo needed",
  "2순위 오픈푸드DB: 없음 → 3순위 성분표 사진으로": "2 Open Food Facts: not found → 3 label photo",
  "2순위 오픈푸드DB: 찾음 ({basis})": "2 Open Food Facts: found ({basis})",
  "2순위 오픈푸드DB: 제품만 있고 영양성분 없음 → 3순위 성분표 사진으로": "2 Open Food Facts: product without nutrition → 3 label photo",
  "오프라인 · 오픈푸드DB 조회 실패": "Offline · Open Food Facts lookup failed", "오프라인": "offline",
  "2순위 오픈푸드DB: 연결 실패 ({e})": "2 Open Food Facts: connection failed ({e})",
  "이름 없음": "Unnamed", "영양성분 없음": "no nutrition data",
  "사진을 열지 못했습니다. JPG나 PNG로 찍어 주세요.": "Couldn't open the photo. Use JPG or PNG.",
  "오늘 AI 보조 사용량을 다 썼습니다. 숫자를 직접 확인해 저장해 주세요.": "Today's AI assist quota is used up. Check the numbers and save them yourself.",
  "AI 서버가 잠시 바쁩니다. 잠시 뒤 다시 시도해 주세요.": "The AI server is busy. Try again shortly.",
  "이 주소에서는 AI 보조를 쓸 수 없습니다.": "AI assist isn't available from this address.",
  "사진이 너무 큽니다.": "The photo is too large.",
  "AI 보조 서버가 아직 연결되지 않았습니다.": "The AI assist server isn't connected yet.",
  "인터넷에 연결되지 않아 AI 보조를 쓰지 못했습니다.": "No internet connection for AI assist.",
  "AI 보조 실패 ({e})": "AI assist failed ({e})",
  "보조 판독 · 자동 저장 {d} · {b}": "Assisted read · auto-saved {d} · {b}", "1개 전체": "whole pack",
  "4순위 AI 보조: {what} → {name} · 다음부터 API 호출 없음": "4 AI assist: {what} → {name} · no API calls next time",
  "기존 제품과 연결": "linked to existing product", "새 제품 저장": "saved as new product",
  "AI 판독 · 목록 제품과 연결": "AI read · linked to a listed product", "AI 판독 · 내 DB에 저장": "AI read · saved to My DB",
  "사진 바코드": "Photo barcode", "바코드 전처리": "Barcode preprocessing", "AI 캐시: {name} (API 호출 없음)": "AI cache: {name} (no API call)",
  "OCR 전처리": "OCR preprocessing", "{v} 채택": "{v} used", "학습 보정 적용": "Learned fixes applied",
  "숫자 {n}개": "{n} numbers", "보정 {n}": "{n} fixed", "3순위 OCR": "3 OCR", "글자를 읽지 못했습니다.": "Couldn't read the text.",
  "3순위 OCR 실패": "3 OCR failed", "4순위 AI 보조 실패": "4 AI assist failed", "4순위 AI 보조: 서버 미연결 → 확인 화면": "4 AI assist: server not connected → review",
  "숫자를 거의 못 읽음 · 표를 크고 반듯하게 다시 찍거나 직접 입력": "Few numbers read · retake the label large and straight, or enter them yourself",
  "오픈푸드DB": "Open Food Facts", "직접 입력": "Manual entry", "확인 후 저장": "Review & save", "직접 등록": "Manual",
  "학습": "Learned", "저장 · OCR 보정 {n}건 학습": "Saved · learned {n} OCR fix(es)", "저장 · 바코드 연결": "Saved · barcode linked",
  "보조 판독 중": "Reading…", "보조 판독에 보낼 사진이 없습니다.": "No photo to send for assisted read.",
  "학습 보정": "Learned fixes", "{n}회 재시도": "{n} retries", "재시도 {n}회": "{n} retries", "{v} 재시도": "{v} retry",
  "목록에 있는 제품": "Listed products", "제품명": "Product name", "예: 신라면": "e.g. Shin Ramyun", "제조사": "Brand", "예: 농심": "e.g. Nongshim",
  "제조국": "Country", "맵기": "Spiciness", "알레르기 (쉼표로 구분)": "Allergens (comma-separated)", "밀, 대두": "Wheat, Soy",
  "저장 · 분석": "Save & analyze", "다시 찍기": "Retake", "목록 제품과 연결": "Link to listed product",
  "AI 보조로 다시 읽기": "Re-read with AI assist", "OCR 원문": "OCR text",
  "제품명을 입력하세요.": "Enter a product name.", "열량이나 나트륨 중 하나는 있어야 분석할 수 있습니다.": "Calories or sodium is needed to analyze.",
  "저장 전 이름: {name}": "Unsaved name: {name}", "맞는 라면이 없습니다. 영양성분표를 찍어 새로 등록하세요.": "No match. Scan the nutrition label to add it.", "바코드 앞자리로 보면 {b} 제품이에요. 아래에서 고르거나 이름을 써 보세요.": "By its barcode prefix this is a {b} product. Pick it below or type part of the name.", "바코드 앞자리 회사": "Company from barcode prefix", "이름 일부만 써 보세요(예: '하이트', '새우깡'). 그래도 없을 때만 영양성분표를 찍어 저장하세요.": "Try part of the name (e.g. 'Hite', 'Saeukkang'). Scan the nutrition label only if it still isn't found.",
  "바코드 연결": "Barcode linked", "미등록": "Not registered", "영양성분표 OCR": "Nutrition label OCR", "다시 스캔": "Scan again",
  "이름 검색": "Search by name", "성분표 OCR": "Label OCR", "끄기": "Stop", "바코드 스캔": "Scan barcode",
  "HTTPS에서만 카메라 사용 가능": "Camera needs HTTPS", "성분표 사진 · 앨범": "Label photo · album", "바코드": "Barcodes", "OCR 학습": "OCR learning",
  "포장 1개 전체 기준으로 입력": "Enter values for the whole pack",

  // sources.js
  "오픈푸드DB 응답 {s}": "Open Food Facts returned {s}",
  "영양성분이 등록되어 있지 않음": "No nutrition data listed", "1회 제공량 {g}g 기준": "Per {g}g serving",
  "100g당 값을 내용량 {g}g으로 환산": "Per-100g values scaled to {g}g", "기준 무게를 몰라 100g/1회 값 그대로": "Unknown weight · per-100g/serving values as listed",
  "글자 인식 도구를 내려받지 못했습니다. 처음 한 번은 인터넷이 필요합니다.": "Couldn't download the text recognizer. Internet is needed the first time.",
  "글자 읽는 중 {p}%": "Reading text {p}%", "인식 데이터 준비 {p}% (최초 1회)": "Preparing recognition data {p}% (first time only)",
  "포장 1개 전체 기준": "Whole pack", "100g당 값 그대로 (내용량을 못 읽음)": "Per-100g values as is (net weight unread)",

  // 기준
  "성별": "Sex", "연령": "Age", "기저질환": "Condition", "피하는 알레르기": "Allergens to avoid",
  "로컬 데이터": "Local data", "백업": "Backup", "복원": "Restore", "기기 동기화": "Device sync", "병합 · 기록 유지": "Merge · keeps history",
  "내보내기": "Export", "가져오기": "Import", "내 DB {a} · 바코드 {b} · 학습 {c} → JSON 1개": "My DB {a} · barcodes {b} · learned {c} → one JSON file",
  "자동 보조": "Automation", "자동 판독": "Auto", "OCR 수정 패턴 자가 학습": "Self-learning OCR fixes", "식단·알레르기 실시간 브리핑": "Live diet & allergy briefing",
  "국물 나트륨 시뮬레이션": "Broth sodium simulation", "보조 판독 (없는 제품만)": "Assisted read (unknown products only)",
  "오늘 {a}/{b}": "Today {a}/{b}", "AI 결과 누적 캐시": "Saved AI results",
  "지금 기록을 백업 내용으로 바꿀까요?": "Replace current data with this backup?", "백업을 불러왔습니다.": "Backup restored.",
  "라면 앱 백업 파일이 아닙니다.": "Not a ramen app backup file.",
  "OCR 학습 규칙": "OCR learning rules", "라벨": "Label", "끝자리": "Suffix", "소수점": "Decimal",
  "학습된 규칙 없음 · OCR 값을 고쳐 저장하면 쌓입니다": "No rules yet · they build up as you correct OCR values",
  "수정 기록": "Correction history", "못 읽음": "unread", "전체 초기화": "Reset all",
  "규칙 삭제": "Rule deleted", "OCR 학습을 모두 지울까요?": "Delete all OCR learning?", "OCR 학습 초기화": "OCR learning reset",
  "동기화 파일 저장": "Sync file saved", "갱신": "updated", "충돌": "conflicts", "라면 앱 동기화 파일이 아닙니다.": "Not a ramen app sync file.",
  "수동 검증 자료": "Manually verified data", "해외DB": "OFF", "Open Food Facts": "Open Food Facts", "해외 브랜드": "Overseas brand", "원재료 표기가 외국어라 번역하지 못했습니다.": "Ingredients are listed only in the original language.",
  "깔끔한 제품 썸네일로 만들기": "Make a clean product thumbnail",
  "AI 스튜디오 이미지 · 실패하면 기기에서 정사각형 크롭·보정": "AI studio image · falls back to on-device square crop & contrast",
  "기기에서 정사각형 크롭·대비 보정": "On-device square crop & contrast boost",
  "썸네일: AI 스튜디오 이미지 저장": "Thumbnail: AI studio image saved",
  "썸네일: 기기에서 크롭·보정 저장{e}": "Thumbnail: on-device crop saved{e}",
  "제품 썸네일 저장 · AI": "Product thumbnail saved · AI",
  "제품 썸네일 저장 · 기기 보정": "Product thumbnail saved · on-device",
  "라면 목록을 불러오는 중입니다.": "Loading ramen list…", "라면 목록을 불러오지 못했습니다.": "Couldn't load the ramen list.",
  // 상세 이미지 3단계
  "대표 이미지": "Illustration", "비빔": "Bibim", "볶음": "Stir-fried", "짜장": "Black bean",
  "카메라 촬영": "Take photo", "앨범에서 고르기": "Choose from album", "바코드·성분표·포장 사진을 찍으면 자동으로 찾아 줍니다.": "Photograph a barcode, nutrition label or package and it is looked up automatically.",
  "사진 등록/변경": "Add/change photo", "앨범": "Album", "사진 삭제": "Delete photo", "내 사진을 삭제했습니다.": "Your photo was deleted.", "대표 이미지로 등록했습니다.": "Saved as the cover image.",
  "이미 DB에 있는 라면입니다.": "This ramen is already in the database.", "이 사진을 대표 이미지로 등록할까요?": "Use this photo as its cover image?",
  "이 제품은 다시 묻지 않기": "Don't ask again for this product", "예": "Yes", "아니요": "No",
  "저장 공간이 부족합니다. 설정에서 백업 후 정리하세요.": "Storage is full. Back up in Settings, then clean up.",
  "국물": "Soup", "순한맛": "Mild", "매운맛": "Spicy",
  "이용 전 주의 사항": "Before you use", "오늘 하루 보지 않기": "Don't show again today", "주의 사항 다시 보기": "View notice again",
  "본 앱의 영양성분 및 나트륨·만성질환 분석 정보는 참고용이며, 의학적 진단·치료를 대신하지 않습니다.": "Nutrition, sodium and chronic-condition information in this app is for reference only and does not replace medical diagnosis or treatment.",
  "식약처·오픈푸드DB 및 OCR 인식 결과에는 오차가 있을 수 있으니, 섭취 전 실제 제품 포장의 영양정보와 알레르기 표시를 반드시 확인하세요.": "Data from MFDS, Open Food Facts and OCR may contain errors. Always check the nutrition facts and allergen labels on the actual package before eating.",
  "기저질환(고혈압·신장질환·당뇨 등)이나 알레르기가 있다면 전문의·영양사의 안내를 우선하세요.": "If you have an underlying condition (hypertension, kidney disease, diabetes, etc.) or allergies, follow your doctor's or dietitian's advice first.",
  "기록은 이 기기(브라우저)에만 저장됩니다. 브라우저 데이터를 지우면 초기화될 수 있으니 주기적으로 백업·동기화하세요.": "Records are stored only on this device (browser). Clearing browser data may erase them, so back up or sync regularly.",
  "영양 정보 없음": "No nutrition data", "1일 권장량 대비": "Daily reference", "기준 {n}": "Limit {n}", "기준 100%": "100%", "남은 기준 {n}mg": "Left today {n}mg",
  "{d} · {v}{u} · 기준의 {p}%": "{d} · {v}{u} · {p}% of limit", "{d} · 기록 없음": "{d} · no record",
  "섭취 추이": "Intake trend", "7일": "7 days", "30일": "30 days", "일 평균 {n}": "Daily avg {n}", "기준 초과 {n}일": "{n} days over", "기록 {n}일": "{n} days logged",
  "자주 먹는 유형": "Types you eat", "최근 30일": "Last 30 days", "조리 유형": "Cooking style", "봉지 · 컵": "Bag · Cup", "섭취 시간대": "Time of day",
  "평균 {n}": "Avg {n}", "평균 나트륨 분포": "Sodium distribution",
  "평균 {a}mg · 중앙값 {m}mg · 범위 {lo}–{hi}mg · 기준 {r}mg의 {p}%": "Avg {a}mg · median {m}mg · range {lo}–{hi}mg · {p}% of {r}mg limit",
  "봉지": "Bag", "컵": "Cup", "아침": "Breakfast", "점심": "Lunch", "저녁": "Dinner", "간식": "Snack", "야식": "Late night",
  // 창세
  "통합 동기화": "Full sync", "식단 {m} · 내 DB {a} · 사진 {p} · 바코드 {b} · 학습 {c}": "Meals {m} · My DB {a} · Photos {p} · Barcodes {b} · Rules {c}",
  "사진": "Photos", "내보낼 기여 데이터가 없습니다.": "No contribution data to export.", "기여 데이터 저장": "Contribution file saved",
  "이미 내보낸 기여 데이터 {n}건을 다시 내보낼까요?": "Export the {n} already-exported contribution entries again?",
  "기여 데이터": "Contributions", "대기 {n}건": "{n} pending", "신규 라면": "New ramen", "보정값": "Corrections", "기여 데이터 JSON 내보내기": "Export contribution JSON",
  "DB 확장 제안": "DB expansion ideas", "검색": "Search", "바코드": "Barcode", "확인 필요 전체 {n}개": "{n} need checking in total", "보강할 항목 없음": "Nothing to fill in yet",
  "변화 리포트": "Change report", "주간": "Weekly", "월간": "Monthly", "일 평균 나트륨": "Daily avg sodium", "지난주 대비": "vs last week", "지난달 대비": "vs last month",
  "기록": "Logs", "{n}일": "{n} days", "가장 많이 먹은 유형": "Most eaten type", "자주 먹은 라면": "Top ramen", "기록이 쌓이면 표시됩니다": "Shown once you have logs",
  "{n}회": "{n}×",
  // 진화 엔진
  "진화 레벨": "Evolution level", "기초": "Basic", "학습": "Learning", "적응": "Adapting", "숙련": "Skilled", "마스터": "Master",
  "학습된 OCR 규칙": "Learned OCR rules", "자동 보정 성공": "Auto-fix successes", "분석된 식단 기록": "Meals analyzed",
  "신뢰도": "Confidence", "적용": "Applied", "회": "×", "보류": "On hold", "내 패턴 반영": "Based on your pattern",
  "최근 7일 평균 나트륨이 기준치의 {pct}%입니다.": "Your 7-day average sodium is {pct}% of your limit.",
  "지난주보다 {n}% 늘었습니다.": "It is up {n}% from the week before.", "지난주보다 {n}% 줄었습니다.": "It is down {n}% from the week before.",
  "야식 빈도가 높아({pct}%) 국물 50% 이하를 권장합니다.": "Late-night meals are frequent ({pct}%), so keep 50% or less of the broth.",
  "국물 라면 비중이 {pct}%입니다. 국물을 절반만 남겨도 주 약 {n}mg 줄어듭니다.": "Soup ramen is {pct}% of your meals. Leaving half the broth saves about {n}mg a week.",
  "주로 {cat}에 드시는 편입니다 ({pct}%).": "You usually eat around {cat} ({pct}%).",
  "100g 기준 값 혼동 의심 (내용량 {w}g · 열량 {k}kcal)": "Possible per-100g mix-up (pack {w}g · {k}kcal)",
  "내용량을 못 읽어 100g 기준 값일 수 있음": "Pack weight unreadable; values may be per 100g",
  "열량이 탄수화물·단백질·지방 계산값({a}kcal)과 크게 다름": "Calories differ a lot from carbs/protein/fat ({a}kcal)",
  "포화지방이 지방보다 많음": "Saturated fat exceeds total fat", "당류가 탄수화물보다 많음": "Sugars exceed carbohydrates",
  "해외DB · CC BY-SA": "OFF · CC BY-SA", "오픈푸드DB 이미지 · CC BY-SA 라이선스": "Open Food Facts image · CC BY-SA", "내 사진": "My photo",
};

/* 접기/펴기 · 기기 지역 (gen12) */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "모두 접기": "Collapse all",
  "모두 펼치기": "Expand all",
  "영양 성분": "Nutrition",
  "원재료 · 알레르기": "Ingredients & allergens",
  "알레르기 없음": "No allergens",
  "주의 {n}": "Caution {n}",
  "위험 {n}": "High risk {n}",
  "모두 양호": "All good",
  "학습 상태": "Learning status",
  "학습 규칙 {n}개": "{n} learned rules",
  "기여 대기 {n}건": "{n} queued",
  "주의 사항": "Notice",
  "참고용 정보 · 의학적 진단 대체 불가": "For reference only · not medical advice",
  "기준 지역": "Region",
  "기본값": "Default",
  "직접 선택": "Set manually",
  "기기에서 자동 감지": "Detected from device",
  "1일 나트륨 기준 {n}mg": "Daily sodium reference {n}mg",
  "기기 지역으로 다시 맞추기": "Reset to device region",
  "기준 지역을 바꿨습니다.": "Region updated.",
  "기기 지역으로 다시 맞췄습니다.": "Reset to device region.",
});
/* 새 껍데기: 탭·랭킹·메뉴 (ui1) */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "랭킹": "Ranking",
  "전체": "All",
  "내 국가": "My country",
  "저나트륨": "Low sodium",
  "저열량": "Low calories",
  "자주 먹은": "Most eaten",
  "메뉴": "Menu",
  "빠른 실행": "Quick actions",
  "언어": "Language",
  "화면": "Display",
  "설정": "Settings",
  "평균 나트륨": "Avg. sodium",
  "최근 7일 · 하루 평균": "Last 7 days · daily avg.",
  "먹은 기록이 쌓이면 표시됩니다": "Shows up as you log meals",
  "내가 먹은 횟수 기준": "Based on how often you ate it",
  "정보가 확실한 제품만 · 60g 이상": "Verified data only · 60g and up",
});
/* 사진 흐름 (photo1) */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "이미지 분석 중...": "Analyzing image...",
  "사진 줄이는 중": "Resizing photo",
  "사진에서 정보를 찾지 못했습니다": "Couldn't find product info in the photo",
  "다시 촬영": "Retake",
  "DB에서 찾기": "Find in DB",
  "앨범/파일 선택": "Choose album / file",
  "기기 설정에 따라 카메라·갤러리 선택창이 열립니다": "Your device may offer camera or gallery options.",
  "사진을 줄이지 못했습니다. 다시 찍어 주세요.": "Couldn't resize the photo. Please try again.",
  "사진을 분석하지 못했습니다.": "Couldn't analyze the photo.",
  "바코드와 영양성분을 찾지 못했습니다. 표가 크고 반듯하게 보이도록 다시 찍어 주세요.": "No barcode or nutrition facts found. Retake with the table large and straight.",
});
window.RAMEN_EN["글자 인식이 너무 오래 걸립니다. 네트워크를 확인하거나 직접 입력해 주세요."] = "Text recognition is taking too long. Check your network or enter manually.";

/* 앞면 사진 → 로컬 DB 후보 (match1) */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "이 제품이 맞나요?": "Is this the product?",
  "일치 {n}%": "{n}% match",
  "이 중에 없어요": "None of these",
  "직접 검색하기": "Search manually",
  "인식된 텍스트": "Recognized text",
  "인식된 글자가 없습니다.": "No text was recognized.",
  "비슷한 후보": "Similar products",
  "학습한 글자": "learned text",
  "DB에서 이름 찾는 중": "Matching names in DB",
  "후보 찾음": "Candidates found",
  "계속 찾는 중": "Searching further",
  "글자 오인식을 배웠습니다. 다음엔 바로 찾아요.": "Learned that misreading. Next time it will match right away.",
  "2순위 로컬 DB 이름 검색": "Local DB name search",
});
/* match2 */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "읽힌 텍스트": "Text read",
  "바코드 번호": "Barcode",
  "제품명을 DB에서 확신할 수 없습니다. 읽힌 글자를 확인하고 직접 검색해 주세요.": "Could not match the product name with confidence. Check the text read and search manually.",
  "바코드 미감지": "No barcode detected",
  "바코드 찾는 중": "Looking for barcode",
  "바코드 영역 탐색": "Barcode region scan",
  "전체 영역": "Whole",
  "아래 영역": "Bottom",
  "중앙 영역": "Center",
  "아래 1/3 영역": "Bottom third",
  "확대 조각": "Enlarged tiles",
  "위 영역": "Top",
  "90° 전체 영역": "90° whole",
  "90° 아래 영역": "90° bottom",
  "90° 중앙 영역": "90° center",
  "90° 아래 1/3 영역": "90° bottom third",
  "90° 위 영역": "90° top",
});

/* match3 */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "진행": "running", "완료": "done", "건너뜀": "skipped",
  "로컬 DB에 없음": "not in local DB",
  "바코드 먼저 찾는 중": "Looking for a barcode first",
  "바코드 없음 → 글자 인식": "No barcode → reading text",
});

/* db1: DB 자동 업데이트 · 영양성분 검증 */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "DB 자동 업데이트": "Database auto-update", "자동 업데이트": "Auto-update", "업데이트 주기": "Update frequency",
  "앱 실행 시": "On app launch", "하루 1회": "Once a day", "일주일 1회": "Once a week", "와이파이·수동만": "Wi-Fi / manual only",
  "지금 바로 업데이트 확인": "Check for updates now",
  "새 버전 확인 중…": "Checking for a new version…", "변경된 제품만 내려받는 중…": "Downloading changed products only…", "영양성분 다시 확인 중…": "Re-checking nutrition values…",
  "신규 {a}건 · 수정 {u}건 반영": "{a} new · {u} updated", "신규 {a}건 · 수정 {u}건": "{a} new · {u} updated",
  "최신 상태입니다": "Up to date", "연결이 어려워 건너뜀 · 나중에 다시 시도": "Connection unavailable — skipped, will retry later",
  "아직 확인하지 않았습니다.": "Not checked yet.", "아직 안 함": "never", "방금 전": "just now",
  "{n}분 전": "{n} min ago", "{n}시간 전": "{n} h ago", "{n}일 전": "{n} d ago",
  "현재 DB v{v}": "DB v{v}", "마지막 확인: {t}": "Last check: {t}", "자동 ON": "Auto ON", "자동 OFF": "Auto OFF",
  "100g 기준 값 (1개 무게를 몰라 환산 못함)": "Per-100g values (pack weight unknown)",
  "열량이 낮음 (200kcal 미만)": "Low energy (<200 kcal)", "열량이 높음 (800kcal 초과)": "High energy (>800 kcal)",
  "나트륨이 낮음 (100mg 미만)": "Low sodium (<100 mg)", "나트륨이 높음 (3,500mg 초과)": "High sodium (>3,500 mg)",
  "탄·단·지로 계산한 열량과 25% 이상 차이": "Energy differs by 25%+ from carbs/protein/fat",
  "포화지방이 지방보다 큼": "Saturated fat exceeds total fat", "당류가 탄수화물보다 큼": "Sugars exceed carbohydrates",
  "무게 대비 열량이 비정상": "Energy per gram looks off", "내용량 확인 필요": "Check the pack weight",
});
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "값 수정·제보 (저장하면 확인 완료)": "Edit values / report (saving marks it verified)",
  "수록 제품 · 점검 통과": "Curated · passed checks", "해외DB 값 · 점검 통과": "Overseas DB · passed checks",
  "오픈푸드DB 재확인 · 점검 통과": "Re-checked on Open Food Facts · passed checks", "내가 확인한 값": "Confirmed by you", "검증됨": "Verified",
});Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "데이터 관리": "Data management", "지우기": "Clear", "초기화": "Reset", "계속": "Continue", "모두 초기화": "Reset everything",
  "식단 기록 지우기": "Clear meal log", "내 등록 DB / 사진 지우기": "Clear my DB / photos", "바코드 연결 초기화": "Reset barcode links",
  "OCR 학습 규칙 초기화": "Reset OCR learning rules", "전체 로컬 데이터 초기화": "Reset all local data",
  "내 DB {a} · 사진 {p}": "My DB {a} · photos {p}", "내장 DB는 유지 · 2단계 확인": "Built-in DB kept · 2-step confirm",
  "되돌릴 수 없습니다.": "This cannot be undone.",
  "식단 기록 {n}건을 모두 지웁니다.": "All {n} meal records will be deleted.",
  "직접 등록한 라면 {a}개와 내 사진 {p}장을 지웁니다. 기본 내장 DB는 그대로 유지됩니다.": "Your {a} registered ramen and {p} photos will be deleted. The built-in DB is kept.",
  "직접 연결한 바코드 {n}건을 지웁니다. 기본 바코드 목록은 그대로 유지됩니다.": "Your {n} barcode links will be deleted. The built-in barcode list is kept.",
  "학습된 OCR 규칙 {n}개와 앞면 사진 별칭을 지우고 진화 레벨을 다시 계산합니다.": "{n} learned OCR rules and front-photo aliases will be deleted, and the evolution level recalculated.",
  "식단·내 DB·사진·바코드 연결·OCR 학습·자동 업데이트 캐시·앱 설정을 모두 지우고 처음 상태로 되돌립니다.": "Meals, my DB, photos, barcode links, OCR learning, auto-update cache and app settings will be erased and restored to the initial state.",
  "정말 모두 지울까요?": "Really erase everything?",
  "마지막 확인입니다. 이 기기의 모든 라면 앱 데이터가 사라집니다.": "Final check. All Ramen app data on this device will be gone.",
  "식단 기록을 지웠습니다.": "Meal log cleared.", "내 등록 DB와 사진을 지웠습니다.": "My DB and photos cleared.",
  "바코드 연결을 초기화했습니다.": "Barcode links reset.", "OCR 학습을 초기화했습니다.": "OCR learning reset.",
  "모든 로컬 데이터를 초기화했습니다. 잠시 후 처음 상태로 다시 시작합니다.": "All local data reset. Restarting from the initial state shortly.",
  "처리하지 못했습니다. 다시 시도해 주세요.": "Could not complete. Please try again.",
});
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "현재 x{n} 적용됨": "x{n} applied", "1개로 되돌리기": "Back to 1 pack",
});
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "제품명 · 제조사 검색": "Search product / brand", "실시간 바코드 스캔": "Live barcode scan", "영양표만 가까이 찍기": "Photo of nutrition table only",
  "나트륨 {n}은 비정상 값이라 비워 두었습니다.": "Sodium {n} looks abnormal, so it was left blank.",
});
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "종합 점수": "Overall score", "우수": "Great", "보통": "Fair", "피함": "Avoid",
  "점수 높은순": "Top score", "내 별점순": "My rating", "재구매만": "Would rebuy",
  "종합 점수: 나트륨 정보가 없어 계산할 수 없습니다.": "Score unavailable: no sodium data.",
  "x{p} · 나트륨 {n}mg 기준": "x{p} · based on {n}mg sodium", "일부 값 없음": "some values missing",
  "같은 계열 대체 라면": "Better options, same type", "같은 계열에서 더 나은 제품을 찾지 못했습니다.": "No better product of the same type found.",
  "{n}mg 나트륨": "{n}mg sodium", "{n}점": "{n} pts",
  "내 평가": "My review", "재구매": "Rebuy", "기록 없음": "None yet", "별점": "Star rating", "한 줄 맛 메모": "One-line taste note",
  "다시 사 먹을래요": "I would buy it again", "평가 저장": "Save review",
  "별점·메모·재구매 중 하나는 입력하세요.": "Add a rating, note or rebuy check.", "평가를 저장했습니다.": "Review saved.",
  "이 제품의 내 평가를 지울까요?": "Delete your review of this product?", "평가를 지웠습니다.": "Review deleted.",
  "내 별점": "My ratings", "상세 화면에서 별점을 남기면 모입니다": "Rate a product on its detail page to see it here", "내 별점·재구매 기준": "By my rating and rebuy",
  "내 별점·메모 지우기": "Clear my ratings & notes", "내 별점·메모 {n}건을 지웁니다.": "{n} ratings/notes will be deleted.", "내 별점·메모를 지웠습니다.": "Ratings and notes cleared.",
  "식단·내 DB·사진·바코드 연결·OCR 학습·별점·메모·자동 업데이트 캐시·앱 설정을 모두 지우고 처음 상태로 되돌립니다.": "Meals, my DB, photos, barcode links, OCR learning, ratings and notes, auto-update cache and app settings will be erased and restored to the initial state.",
  "검출된 주의 성분 없음": "No watch ingredients detected",
  "원재료 글자와 표기 알레르기에서 자동 검출 · 포장 표시를 꼭 확인하세요": "Auto-detected from ingredients and labelled allergens · always check the package",
  "원재료 정보가 없어 자동 검출이 제한됩니다": "No ingredient data, so detection is limited",
  "팜유": "Palm oil", "향미증진제": "Flavor enhancer", "산화방지제": "Antioxidant",
});
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "1개 총량 기준": "Per whole pack", "1인분 기준": "Per serving", "1인분 {g}": "1 serving {g}", "용량이 작은 제품일수록 점수가 높게 나올 수 있습니다.": "Smaller packs tend to score higher.",
  "원재료 정보 미등록 · 포장지 확인": "Ingredients not registered · check the package", "원재료 미등록": "ingredients not registered",
});
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
 "최근 {n}일": "Last {n} days",
 "식단을 기록하면 나트륨·칼로리 패턴이 자동 분석됩니다": "Log meals to see your sodium and calorie patterns automatically",
 "라면으로만 하루 나트륨 기준을 {p}% 넘었어요.": "Ramen alone is {p}% over your daily sodium limit.",
 "라면 나트륨은 하루 기준의 {p}%예요.": "Ramen sodium is {p}% of your daily limit.",
 "{n}점 (직전 대비 {d})": "{n} pts ({d} vs previous)",
 "국물을 50% 남기면 이 기간 나트륨 약 {n}mg을 줄일 수 있어요.": "Leaving half the broth would cut about {n}mg sodium in this period.",
 "{a} 대신 {b} 어때요? (종합 점수 +{n})": "Try {b} instead of {a} (score +{n})",
 "라면 먹는 날은 다른 끼니를 싱겁게 맞춰 보세요.": "On ramen days, keep your other meals low in salt.",
 "지금 패턴은 안정적이에요. 계속 기록해 보세요.": "Your pattern looks steady. Keep logging.",
 "하루 평균 나트륨": "Daily avg sodium",
 "하루 평균 열량": "Daily avg calories",
 "평균 종합 점수": "Average score",
 "{d}일 · {n}끼": "{d} days · {n} meals",
 "기록한 날의 라면만 계산합니다.": "Counts only ramen on days you logged.",
 "식단 리포트": "Diet report",
 "비교 담기": "Add to compare",
 "비교에서 빼기": "Remove from compare",
 "비교 {n}/2": "Compare {n}/2",
 "비교 비우기": "Clear compare",
 "라면 비교": "Compare ramen",
 "1개 중량": "Pack weight",
 "알레르기·첨가물": "Allergens & additives",
 "1개 총량 기준 · 파란색은 나트륨이 더 적거나 점수가 더 높은 쪽": "Per whole pack · teal marks lower sodium or higher score",
 "백업 권장": "Back up",
 "브라우저 데이터를 지우면 기록이 사라집니다.": "Clearing browser data erases your records.",
 "지금 백업": "Back up now",
 "손상된 저장 데이터를 발견해 안전한 기본값으로 시작했습니다.": "Damaged saved data was found, so the app started with safe defaults."
});
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, { "오프라인 · 저장된 데이터로 동작 중": "Offline · using saved data" });
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "백업에서 불러올 수 있는 항목이 없습니다. 지금 기록은 그대로입니다.": "Nothing in this backup could be restored. Your records are unchanged.",
  "일부만 복원했습니다 · 건너뛴 값 {n}개, 없는 항목은 그대로 두었습니다.": "Partially restored · {n} values skipped, missing sections were left as they are.",
  "건너뜀": "skipped", "검색어·필터 지우고 다시 찾기": "Clear search and filters", "성분 직접 등록": "Register nutrition manually", "식단에 직접 추가": "Add to diary manually",
});
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "새 버전이 있습니다 · 새로고침": "New version available · Refresh", "내 별점 4+": "My rating 4+", "내 기피성분 제외": "Hide my avoided",
  "기준 탭에서 기피 성분을 먼저 선택하세요.": "Pick ingredients to avoid in the Profile tab first.",
  "최근 먹은 라면 · 탭하면 오늘에 추가": "Recently eaten · tap to add to today", "오늘 식단에 추가: {n}": "Added to today: {n}",
});
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
 "시스템 상태": "System status",
 "확인 중": "Checking",
 "캐시만 재정비": "Refresh cache only",
 "식단·별점·메모는 건드리지 않습니다. 브라우저 데이터를 지우면 두 저장본이 함께 사라지니 백업 파일을 남겨 두세요.": "Meals, ratings and notes are not touched. Clearing browser data erases both copies, so keep a backup file.",
 "캐시를 새로 받았습니다. 다시 엽니다.": "Cache refreshed. Reopening.",
 "새 파일을 받지 못했습니다. 연결을 확인해 주세요. 기존 캐시는 그대로입니다.": "Could not download. Check your connection. The existing cache is unchanged.",
 "앱 버전": "App version",
 "내장 DB": "Built-in DB",
 "DB 업데이트": "DB updated",
 "이중 저장 일치": "Copies match",
 "서비스 워커 캐시": "Service worker cache",
 "최근 7일 오류": "Errors (7 days)",
 "정상": "OK",
 "사용 안 함": "Not in use",
 "저장본에서 내 기록을 복구했습니다.": "Your records were restored from the saved copy."
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "나트륨 {n}mg": "sodium {n}mg",
  "열량 {n}kcal": "calories {n}kcal",
  "1회 제공량 값이 100g 값과 같음": "per-serving value equals the per-100g value",
  "총 무게를 몰라 환산하지 못함": "total weight unknown, not converted",
  "확인 필요 · {w} · 포장의 영양정보와 비교해 주세요": "Check needed · {w} · compare with the package label",
  "글자가 짧거나 흐려 확신이 낮습니다. 맞는 제품이 없으면 제품명이 보이게 다시 촬영하거나 직접 검색해 주세요.": "Low confidence: the text was short or blurry. If none match, retake the photo with the product name visible or search manually.",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "해외판(수출용) 값이 검색되었습니다. 국내에서 파는 제품이라면 아래 국내판을 선택해 주세요.": "An overseas (export) edition was found. If you bought it in Korea, pick the domestic edition below.",
  "해외판 기준 · 국내 제품과 다를 수 있음": "Overseas edition values · may differ from the domestic product",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "분류": "Category", "모두": "All", "과자": "Snacks", "죽": "Porridge", "캔": "Canned", "주류": "Alcohol",
  "과자·스낵": "Snacks", "죽·간편식": "Porridge & ready meals", "캔(음료·통조림)": "Cans (drinks & canned food)",
  "1/2봉지": "½ bag", "1봉지": "1 bag", "1회 제공량": "1 serving", "1/2개": "½ pack", "1개": "1 pack", "1/2캔": "½ can", "1캔": "1 can", "1/2병": "½ bottle", "1병": "1 bottle",
  "그대로": "As is", "기름·국물 빼기": "Drain oil/liquid", "기름·국물을 뺀 값은 추정입니다.": "Values after draining are estimates.",
  "도수(%)": "ABV (%)", "용량(ml)": "Volume (ml)", "순수 알코올": "Pure alcohol", "추정 열량": "Estimated calories",
  "순수 알코올(g) = 용량 × 도수 × 0.789 · 열량은 알코올 1g당 7kcal로 추정": "Pure alcohol (g) = volume × ABV × 0.789 · calories estimated at 7 kcal per g of alcohol",
  "종합 점수: 도수(%)와 용량(ml)을 입력하면 계산합니다.": "Score: enter ABV (%) and volume (ml) to calculate.",
  "종합 점수: 영양 정보가 없어 계산할 수 없습니다.": "Score: cannot be calculated without nutrition data.",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "자동 추천 · 바꿀 수 있어요": "Auto-suggested · tap to change", "기록하기": "Log it",
  "카페인": "Caffeine",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "제품 비교": "Compare products", "주류만 기록됨": "alcohol only", "총 알코올": "Total alcohol",
  "주류는 나트륨·점수에 넣지 않고 따로 집계합니다.": "Alcohol is tallied separately, not mixed into sodium or score.",
  "기록한 식품만으로 하루 나트륨 기준을 {p}% 넘었어요.": "Recorded foods alone exceeded the daily sodium limit by {p}%.",
  "기록한 식품의 나트륨은 하루 기준의 {p}%예요.": "Sodium from recorded foods is {p}% of the daily limit.",
  "기록한 날의 식품만 계산합니다.": "Only foods on recorded days are counted.",
  "서로 다른 분류라 공통 항목만 비교합니다. 점수는 분류별 기준이라 직접 비교하기 어려울 수 있어요.": "Different categories, so only common items are compared. Scores use per-category rules and may not be directly comparable.",
  "외부 캐시(OFF)": "External cache (OFF)", "{n}건 · 상한 {m}": "{n} items · cap {m}",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "식단스캔": "FoodScan", "식단스캔 · 식품 건강 분석": "FoodScan · Food Health",
  "전체 형태": "All types", "형태": "Type", "스낵": "Snacks", "빵·디저트": "Bakery & desserts", "파우치": "Pouch", "음료": "Drinks", "통조림": "Canned food",
  "저당": "Low sugar", "저당·저염": "Low sugar/salt", "저도수": "Low ABV",
  "당류 낮은순": "Sugar: low to high", "도수 낮은순": "ABV: low to high", "용량 작은순": "Volume: small to large",
  "평균 당류 <b>{n}</b>g": "Avg sugar <b>{n}</b>g", "평균 열량 <b>{n}</b>kcal": "Avg calories <b>{n}</b>kcal", "평균 나트륨 <b>{n}</b>mg": "Avg sodium <b>{n}</b>mg",
  "평균 도수 <b>{n}</b>%": "Avg ABV <b>{n}</b>%", "등록 <b>{n}</b>건": "<b>{n}</b> registered",
  "도수": "ABV", "용량": "Volume",
  "오픈푸드DB에서 [{c}] 불러오기": "Load [{c}] from Open Food Facts", "오픈푸드DB에서 [{c}] 더 불러오기": "Load more [{c}] from Open Food Facts",
  "불러오는 중…": "Loading…", "{n}개를 불러와 기기에 저장했습니다.": "Loaded {n} items and saved them on this device.",
  "이 국가의 제품이 아직 오픈푸드DB에 많지 않습니다. 사진·바코드로 직접 등록해 보세요.": "Few products for this country in Open Food Facts yet. Try adding some by photo or barcode.",
  "오픈푸드DB에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.": "Could not reach Open Food Facts. Please try again shortly.",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "오픈푸드DB · {c} · {p}쪽": "Open Food Facts · {c} · page {p}", "더 불러오기": "Load more", "새로고침": "Refresh",
  "잠시 뒤에 다시 눌러 주세요.": "Please wait a moment and try again.",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "오픈푸드DB 서버가 바쁩니다. 잠시 뒤 다시 눌러 주세요.": "Open Food Facts is busy. Please try again shortly.",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "모든 푸드": "All foods", "면·라면류": "Noodles & ramen", "스낵·과자": "Snacks", "빵·베이커리": "Bread & bakery", "음료·커피": "Drinks & coffee",
  "유제품": "Dairy", "간편식·죽": "Ready meals & porridge", "통조림·가공육": "Canned & processed meat", "소스·양념": "Sauces & seasoning", "기타 식품": "Other foods",
  "일반 식품": "General food", "간편식·도시락·죽": "Ready meals, lunch boxes & porridge", "1/2회": "½ serving", "음식(1인분)": "Dishes (1 serving)", "1/2인분": "½ serving", "1인분": "1 serving", "1.5인분": "1½ servings", "음식": "Dish", "포장 상품": "Packaged",
  "오픈푸드DB · {c} · {n}개 보관": "Open Food Facts · {c} · {n} saved", "‘{q}’ 더 찾기": "More for ‘{q}’", "‘{q}’ 오픈푸드DB에서 찾기": "Find ‘{q}’ on Open Food Facts",
  "오픈푸드DB에서도 찾지 못했습니다. 사진·바코드로 직접 등록해 보세요.": "Not on Open Food Facts either. Try registering it with a photo or barcode.",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "오프라인 모드 · 기기 저장 DB 사용 중": "Offline mode · using the DB saved on this device",
  "데이터 백업(내보내기)": "Back up my data (export)", "데이터 복원(불러오기)": "Restore my data (import)",
  "백업 파일을 저장했습니다. 식단 {m} · 내 DB {a} · 별점·메모 {r}": "Backup saved. Meals {m} · My DB {a} · Ratings & notes {r}",
  "백업 파일을 지금 기록에 합칠까요?\n식단 {m} · 내 DB {a} · 별점·메모 {r}\n같은 항목은 중복 없이 합치고, 겹치면 더 최근 것만 갱신합니다. 지금 기록은 지우지 않습니다.": "Merge this backup into your current data?\nMeals {m} · My DB {a} · Ratings & notes {r}\nDuplicates are merged; if both exist, only the newer one is updated. Nothing you have now is deleted.",
  "기준 설정(성별·나이·건강 상태)도 백업 값으로 바꿀까요? 취소하면 지금 설정을 유지합니다.": "Also replace your profile settings (sex, age, health condition) with the backup's? Cancel keeps your current settings.",
  "식단스캔 백업·동기화 파일이 아닙니다.": "This is not a FoodScan backup or sync file.",
  "최근 본": "Recently viewed", "자주 먹는": "Often eaten", "오늘 식단에 추가": "Add to today's meals",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "세계 푸드 DB 자동 업데이트": "World food DB auto-update", "지금 최신화": "Update now", "세계 푸드 최신 정보를 확인하는 중…": "Checking for the latest world food data…",
  "캐시된 총 제품": "Cached products", "{n}건 (내장·내 DB {a} + 세계 푸드 {w})": "{n} (built-in & my DB {a} + world food {w})", "국가별": "By country",
  "마지막 자동 업데이트: {t}": "Last auto-update: {t}", "누적 신규 {a}건 · 수정 {u}건": "Total new {a} · updated {u}", "아직 없음": "Not yet", "방금": "Just now",
  "오프라인입니다. 저장된 데이터로 동작합니다.": "You are offline. Using saved data.", "이미 확인하는 중입니다.": "Already checking.",
  "신규 {a}건 · 수정 {u}건 · 변경 없음 {s}건": "{a} new · {u} updated · {s} unchanged",
  "데이터 기준 국가": "Data country", "최종 수정일": "Last modified", "정보 완성도": "Data completeness", "높음": "High", "일부 누락": "Partly missing",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "나트륨순": "Sodium", "열량순": "Calories", "당류순": "Sugar", "점수순": "Score", "도수순": "ABV", "용량순": "Volume",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "영속 DB 자동 진화 현황": "Self-evolving DB status", "총 보유 푸드": "Total foods", "자동 수급 상태": "Auto-supply status", "지금 한 사이클 실행": "Run one cycle now",
  "오프라인 일시정지": "Paused (offline)", "{c} · {g} 보충 중": "Filling {c} · {g}", "신규·수정본 확인 중": "Checking new & updated items", "서버가 바빠 잠시 쉬는 중": "Server busy · resting a moment", "대기 중": "Idle",
  "보충 {f}건 · 신규 {a}건 · 수정 {u}건": "Filled {f} · new {a} · updated {u}", "세계 푸드 자동 진화": "World food auto-evolve",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "응답 형식 오류": "Bad response format", "시간 초과": "Timed out", "연결 실패": "Connection failed", "마지막 실패": "Last failure", "최근 수집 로그": "Recent fetch log",
  "세계 푸드 수집 로그": "World food fetch log", "내용량 정보가 없어 100g당 값 그대로": "No package size listed; values are per 100 g",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "{c} 푸드 데이터를 불러오는 중…": "Loading {c} food data…", "{c} 데이터를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.": "Could not load {c} data. Please check your connection.", "국가 데이터 팩": "Country data pack",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "영양 정보는 참고용이며 실제 섭취 전 제품 포장지를 확인하세요": "Nutrition info is for reference only. Please check the product package before eating.", "국가별 보유": "Items by country", "건": " items",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "읽힌 바코드": "Scanned barcode", "찾은 곳": "Found in", "조회 중…": "Looking up…", "조회 실패": "Lookup failed", "없음": "None",
  "로컬 DB": "Local DB", "실시간 Open Food Facts": "Live Open Food Facts", "실시간 Open Food Facts (저장본)": "Open Food Facts (saved copy)",
  "영양성분 기준 비교": "Compare nutrition basis", "원본 100g": "Original 100g", "총내용량 {g}g": "Whole package {g}g", "1회 {g}g": "Per serving {g}g", "앱 환산 {g}g": "App basis {g}g",
  "포장지의 '100g당' 또는 '1회 제공량' 표시와 맞는 줄을 비교해 보세요.": "Compare with the 'per 100g' or 'per serving' column on the package.",
  "이미지 보정 중": "Enhancing image", "글자 인식 중": "Recognizing text", "글자 인식 중 {p}%": "Recognizing text {p}%", "제품/영양성분 매칭 중": "Matching product / nutrition", "완료": "Done",
  "글자 인식 엔진을 시작하지 못했습니다": "Could not start the text recognition engine", "시간 초과 (8초)": "Timed out (8 s)", "연결 실패 (인터넷 확인)": "Connection failed (check internet)",
  "오픈푸드DB 조회 실패": "Open Food Facts lookup failed", "미등록": "Not registered",
  "숫자를 거의 못 읽음 · 아래 읽힌 원문을 보고 숫자만 고쳐 저장하거나, 표를 크고 반듯하게 다시 찍어 주세요": "Few numbers were read · check the raw text below and fix the numbers, or retake a larger, straighter photo of the table",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "1회 제공량 정보가 없어 100g당 값 그대로 (총내용량 {g}g)": "No serving size listed; values are per 100 g (package {g} g)",
});

Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, { "앱 표시": "shown in app" });
/* v6.0 영양표 자르기 · 자동 검산 · 포장지 대조 */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "내 기기 검증 완료": "Verified on this device",
  "내 기기 검증 완료 · 외부 데이터가 덮어쓰지 않음": "Verified on this device · external data never overwrites it",
  "내 기기 검증 완료로 저장했습니다": "Saved as verified on this device",
  "내 기기 검증 완료 · OCR 보정 {n}건 학습": "Verified on this device · learned {n} OCR fixes",
  "수치 오차 의심": "Values look off",
  "수치 오차 의심 (포장지 확인 필요)": "Values look off (check the package)",
  "수치 오차 의심 · 포장지와 같다면 저장을 한 번 더 누르세요": "Values look off · if they match the package, tap save again",
  "검산 통과 · 이론 열량 {a}kcal (차이 {d}%)": "Check passed · calculated {a} kcal ({d}% apart)",
  "표기 열량 {k}kcal ↔ 이론 열량 {a}kcal ({d}% 차이)": "Label {k} kcal ↔ calculated {a} kcal ({d}% apart)",
  "당류 {a}g이 탄수화물 {b}g보다 많음": "Sugars {a} g exceed carbs {b} g",
  "포화지방 {a}g이 지방 {b}g보다 많음": "Saturated fat {a} g exceeds fat {b} g",
  "트랜스지방 {a}g이 지방 {b}g보다 많음": "Trans fat {a} g exceeds fat {b} g",
  "탄수화물·단백질·지방의 합이 내용량 {w}g보다 많음": "Carbs, protein and fat add up to more than the {w} g contents",
  "열량이 내용량에 비해 불가능하게 큼": "Calories are impossibly high for the contents",
  "나트륨이 내용량에 비해 불가능하게 큼": "Sodium is impossibly high for the contents",
  "포장지 사진으로 보정": "Correct with package photo",
  "숫자 직접 수정": "Edit numbers",
  "100g 기준": "Per 100 g",
  "총내용량(1봉·1캔) {g}g": "Whole pack {g} g",
  "총내용량(1봉·1캔) {g}g 기준": "Whole pack {g} g",
  "포장지": "Package", "차이": "Difference", "일치": "Match", "내장 DB": "Built-in DB",
  "포장지 ↔ {db} 대조": "Package ↔ {db}",
  "{n}개 다름": "{n} differ",
  "저장하면 포장지 값이 이 바코드의 최우선 값이 됩니다.": "Once saved, the package values take priority for this barcode.",
  "영양성분표에 네모를 맞춰 주세요": "Fit the box to the nutrition table",
  "표만 잘라 읽으면 훨씬 정확합니다. 제품명이나 바코드 사진이면 전체 인식을 누르세요.": "Reading just the table is far more accurate. For a product name or barcode photo, use the whole image.",
  "찍은 사진": "Your photo", "자를 영역 · 끌어서 옮기기": "Crop area · drag to move",
  "이 영역 인식": "Read this area", "전체 인식": "Read whole image",
  "영양표 인식": "Table reading", "잘라 낸 영양성분표": "Cropped nutrition table",
  "고대비": "High contrast", "한글 전용": "Korean only",
  "숫자를 거의 못 읽음 · 네모를 표에 더 바짝 맞추거나 밝은 곳에서 다시 찍어 주세요": "Few numbers read · fit the box tighter to the table or retake in better light",
});
/* v6.1 Vision AI */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "AI 이미지 인식": "AI image recognition",
  "같은 이름의 국내 제품이에요. 맞는 것을 고르면 이 바코드가 연결됩니다.": "Domestic products with the same name. Pick the right one and this barcode will be linked.",
  "마지막 AI 호출: 아직 없음": "Last AI call: none yet",
  "마지막 AI 호출 {at}: 성공 · {s}초 · {m}": "Last AI call {at}: success · {s}s · {m}",
  "마지막 AI 호출 {at}: 실패 · {s}초": "Last AI call {at}: failed · {s}s",
  "이름으로 바로 찾기": "Search by name now",
  "기다리지 않고 이름으로 찾기": "Skip waiting and search by name",
  "아래에 제품 이름 일부를 써서 찾아 주세요.": "Type part of the product name below.",
  "① 앞면의 제품 이름을 크게 찍기 → ② 목록에 없으면 영양성분표 찍기. 고르면 이 바코드가 그 제품에 연결됩니다.": "① Shoot the product name on the front, large → ② if it is not listed, shoot the nutrition table. The product you pick is linked to this barcode.",
  "앞면 찍어 제품 찾기": "Shoot the front to find it",
  "글자를 읽지 못했어요. 제품 이름 일부를 써서 찾거나 바코드를 찍어 주세요.": "Could not read the text. Type part of the product name, or scan the barcode.",
  "AI 이미지 인식 API 키(Gemini 또는 Groq)": "AI image recognition API key (Gemini or Groq)",
  "무료 키 만들기 (Groq)": "Get a free key (Groq)",
  "저장됨": "Saved", "오늘 {n}회 사용": "used {n} times today",
  "키가 없으면 바코드·글자 인식만 사용합니다.": "Without a key, only barcode and text recognition are used.",
  "새 키로 바꾸기": "Replace with a new key", "API 키 붙여넣기": "Paste your API key",
  "키 저장": "Save key", "키 삭제": "Delete key",
  "키는 이 브라우저에만 저장되고 백업·동기화에 들어가지 않습니다. 켜 두면 고른 사진이 구글 Gemini 또는 Groq(키에 따라)로 전송되며, 무료 등급에서는 그 회사의 서비스 개선에 쓰일 수 있으니 얼굴·개인정보가 있는 사진은 피하세요. 결제가 연결된 키는 요금이 나올 수 있습니다.": "The key stays in this browser and is left out of backups and sync. While it is set, photos you pick are sent to Google Gemini; on the free tier Google may use them to improve its products, so avoid photos with faces or personal details. A key with billing enabled may incur charges.",
  "무료 키 만들기 (Google AI Studio)": "Create a free key (Google AI Studio)",
  "API 키 형식이 아닙니다. 다시 붙여 넣어 주세요.": "That does not look like an API key. Please paste it again.",
  "키를 이 기기에 저장했습니다. 확인하는 중…": "Key saved on this device. Checking…",
  "AI 연결 확인 · 이제 사진을 AI가 먼저 봅니다": "AI connected · AI now looks at your photos first",
  "이 키가 거절되었습니다. 키를 확인해 주세요.": "This key was rejected. Please check it.",
  "키는 저장했지만 연결은 확인하지 못했습니다.": "Key saved, but the connection could not be checked.",
  "이 기기에서 키를 지웠습니다.": "Key removed from this device.",
  "AI 키가 없어 기본 인식(바코드·글자)으로 진행합니다. ≡ 메뉴에서 등록할 수 있어요.": "No AI key, so using basic recognition (barcode and text). You can add one in the ≡ menu.",
  "인터넷이 없어 기본 인식(바코드·글자)으로 바꿨습니다.": "Offline, so switched to basic recognition (barcode and text).",
  "AI 무료 한도를 넘어 기본 인식(바코드·글자)으로 바꿨습니다.": "AI free limit reached, so switched to basic recognition (barcode and text).",
  "AI API 키가 거절되어 기본 인식으로 바꿨습니다. ≡ 메뉴에서 키를 확인해 주세요.": "The AI API key was rejected, so switched to basic recognition. Check the key in the ≡ menu.",
  "AI 응답이 늦어 기본 인식(바코드·글자)으로 바꿨습니다.": "AI took too long, so switched to basic recognition (barcode and text).",
  "AI 서버가 바빠 기본 인식(바코드·글자)으로 바꿨습니다.": "The AI server is busy, so switched to basic recognition (barcode and text).",
  "AI가 이 사진에 답하지 않아 기본 인식(바코드·글자)으로 바꿨습니다.": "AI declined this photo, so switched to basic recognition (barcode and text).",
  "AI 답을 읽지 못해 기본 인식(바코드·글자)으로 바꿨습니다.": "Could not read the AI reply, so switched to basic recognition (barcode and text).",
  "AI가 사진에서 식품을 찾지 못했습니다. 기본 인식을 쓰거나 다시 찍어 주세요.": "AI found no food in the photo. Use basic recognition or retake it.",
  "AI가 사진을 보는 중": "AI is looking at the photo", "실제 DB와 대조하는 중": "Checking against real databases", "실제 DB에서 찾음": "Found in a real database", "AI 결과 확인": "Review the AI result",
  "나라별 데이터": "Country data", "신뢰도": "Confidence", "신뢰도 높음": "Confidence: high", "신뢰도 보통": "Confidence: medium", "신뢰도 낮음": "Confidence: low", "이름 없음": "No name",
  "AI 인식": "AI recognition", "AI로 인식": "Recognize with AI", "AI 추정치": "AI estimate",
  "AI 추정치 (실제 조리법·양에 따라 다를 수 있음)": "AI estimate (may differ with the actual recipe and amount)",
  "AI 추정치를 내가 수정한 값 (실제 조리법·양에 따라 다를 수 있음)": "AI estimate edited by you (may differ with the actual recipe and amount)",
  "AI가 영양표에서 읽은 값 · 포장지와 맞는지 확인": "Read by AI from the nutrition table · check it against the package",
  "AI가 알아본 제품 · {db} 값으로 표시": "Recognized by AI · showing {db} values",
  "{db}에서 찾은 실제 제품입니다. 고르면 AI 추정 대신 DB 값을 보여 줍니다.": "Real products found in {db}. Pick one to see its database values instead of an AI estimate.",
  "내가 전에 저장한 값입니다. 고르면 저장한 값으로 열립니다.": "Values you saved earlier. Pick one to open them.",
  "AI 신뢰도가 낮습니다. 이름과 숫자를 꼭 확인해 주세요.": "AI confidence is low. Please check the name and numbers.",
  "사진 속 음식 전체 기준": "For all the food in the photo", "100g당 값을 내용량으로 환산": "Per 100 g, converted to the package size", "1회 제공량 기준": "Per serving",
  "저장하고 식단에 기록": "Save and log meal", "AI 추정치로 저장했습니다": "Saved as an AI estimate",
});
/* v6.2 식약처 계층 · 기준 전환 */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "식약처 공식 DB": "MFDS official DB", "식품의약품안전처 식품영양성분 DB": "MFDS (Korea) Food Nutrition Database",
  "식약처 공식 DB {n}건을 불러왔습니다.": "Loaded {n} items from the MFDS official DB.", "데이터 없음": "No data yet", "저장본": "saved copy", "다운로드": "downloaded",
  "총내용량(1봉·1캔) {g}": "Whole pack {g}", "1회 {g}": "Serving {g}", "앱 표시량 {g}": "Shown in app {g}", "100{u} 기준": "Per 100{u}", "총내용량 미제공": "Pack size not listed",
  "식약처 100g당 값": "MFDS value per 100g",
});
/* v6.4 식약처 전체 자료 검색 */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, {
  "식약처 전체 자료에서 찾는 중… (첫 검색만 약 3MB)": "Searching all MFDS data… (about 3 MB, first time only)", "식약처 전체 자료에서 찾는 중…": "Searching all MFDS data…",
  "식약처 전체 자료를 받지 못했습니다.": "Couldn't load the full MFDS data.", "식약처 전체 자료 {n}건 중 {m}건 불러옴": "Loaded {m} of {n} from all MFDS data",
  "다시 시도": "Retry", "식약처 전체 자료에 더 없음": "Nothing more in the full MFDS data", "식약처 전체 자료에서 찾기": "Search all MFDS data",
});
/* v6.6 수입·판매 업체 */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, { "수입·판매 {b}": "Imported/sold by {b}" });
/* v6.7 검색 정확도순 · 식약처 원본 오류 경고 */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, { "정확도순": "Best match", "100g당 값이 지나치게 낮음(1개·1회 값일 수 있음)": "Per-100g value looks too low (may be per piece or serving)" });
/* v6.8 단위 오류 자동 보정 */
Object.assign(window.RAMEN_EN = window.RAMEN_EN || {}, { "열량을 kJ로 적은 값 → kcal로 환산": "Energy was entered in kJ → converted to kcal", "열량 단위 이중 환산 → 바로잡음": "Energy was converted twice → corrected", "나트륨 단위(g·mg) 오류 → 바로잡음": "Sodium unit (g/mg) error → corrected" });
Object.assign(window.RAMEN_EN, { "식약처 공식 값({d}) · {w}g 기준: 열량 {k}kcal · 나트륨 {n}mg": "MFDS official ({d}) · per {w} g: {k} kcal · sodium {n} mg", "내장 DB 값과 식약처 공식 값이 다름 (포장지 확인 필요)": "Built-in value differs from MFDS official value (check the package)" });
/* v6.9 비슷한 이름 검색 */
Object.assign(window.RAMEN_EN, { "'{q}' · 똑같은 이름이 없어 비슷한 이름으로 찾았습니다.": "'{q}' · No exact match, so showing similar names." });
/* v7.1 앞면 큰 글씨 판독 */
Object.assign(window.RAMEN_EN, { "큰 글씨": "Large text", "큰 글씨 반전": "Large text (inverted)", "큰 글씨 색 분리": "Large text (color split)" });
Object.assign(window.RAMEN_EN, { "큰 글씨 90°": "Large text 90°", "큰 글씨 반전 90°": "Large text (inverted) 90°", "큰 글씨 270°": "Large text 270°", "큰 글씨 반전 270°": "Large text (inverted) 270°" });
Object.assign(window.RAMEN_EN, { "큰 글씨 밝기 반전": "Large text (brightness inverted)", "큰 글씨 밝기 반전 90°": "Large text (brightness inverted) 90°", "큰 글씨 밝기 반전 270°": "Large text (brightness inverted) 270°", "큰 글씨 색 분리 90°": "Large text (color split) 90°", "큰 글씨 색 분리 270°": "Large text (color split) 270°" });
Object.assign(window.RAMEN_EN, { "사진 기억": "Photo memory" });
Object.assign(window.RAMEN_EN, { "사진이 너무 작습니다({w}×{h}). 글자를 읽으려면 카메라로 원본 크기로 찍어 주세요.": "Photo is too small ({w}×{h}). Take it with the camera at full size so the text can be read." });
Object.assign(window.RAMEN_EN, { "틀린 사진 기억을 지웠습니다.": "Removed the wrong photo memory." });
Object.assign(window.RAMEN_EN, { "큰 글씨 색 덩어리": "Large text (color clusters)", "큰 글씨 색 덩어리 7": "Large text (7 color clusters)", "큰 글씨 기울기 보정": "Large text (deskewed)" });
Object.assign(window.RAMEN_EN, { "먹는샘물": "Bottled water", "열량·당류·지방 0": "0 kcal · 0 sugar · 0 fat", "나트륨은 L당 수 mg(표시 기준상 0)": "sodium a few mg per L (shown as 0 by labeling rules)", "무기물 함량은 라벨 참고": "see the label for mineral content", "먹는샘물 표시 기준": "Bottled-water label rule", "식약처 전체 자료 후보": "MFDS full-data candidates", "오픈푸드DB 이름으로 찾은 후보": "Candidates from the Open Food Facts name" });
Object.assign(window.RAMEN_EN, { "오늘 목표": "Today's goals", "목표 설정": "Set goals", "목표 저장": "Save goals", "내 기준으로 자동 계산": "Calculate from my profile", "목표 체중": "Goal weight",
  "{n}{u} 남음": "{n}{u} left", "{n}{u} 초과": "{n}{u} over", "{n}건은 값 없음": "{n} without data",
  "내 기준 권장 열량을 탄수화물 55% · 단백질 20% · 지방 25%로 나눈 값입니다.": "Your recommended calories split into 55% carbs · 20% protein · 25% fat.", "직접 정한 목표입니다.": "Goals you set yourself.",
  "체중": "Weight", "오늘 체중 (kg)": "Today's weight (kg)", "체중 기록": "Log", "체중 수정": "Update", "체중 변화 그래프": "Weight trend chart",
  "목표 체중에 도달했어요": "You reached your goal weight", "목표까지 {n} kg": "{n} kg to goal",
  "두 번 이상 기록하면 그래프가 보입니다.": "Log at least twice to see the chart.", "체중을 기록하면 변화가 그래프로 보입니다.": "Log your weight to see the trend.",
  "체중은 20~300kg 사이로 입력해 주세요.": "Enter a weight between 20 and 300 kg.", "목표 값을 숫자로 입력해 주세요.": "Enter the goals as numbers.",
  "목표를 저장했습니다.": "Goals saved.", "체중을 기록했습니다.": "Weight logged.", "이 체중 기록을 지울까요?": "Delete this weight entry?" });
Object.assign(window.RAMEN_EN, { "QR 코드": "QR code", "제품 홈페이지 주소입니다. 영양정보는 포장 글자나 바코드로 찾습니다.": "This is the product's website. Nutrition is found from the package text or barcode.", "QR 안에 든 글입니다.": "Text inside the QR code.", "열기": "Open",
  "바코드·QR을 가운데 띠에 맞추세요": "Line up the barcode or QR in the middle band",
  "잘 찍는 법": "How to take a good photo", "정확도가 올라갑니다": "for better accuracy",
  "제품 이름": "Product name", "앞면 이름이 화면 가운데에 크게 오게 찍기": "Fill the center of the frame with the name on the front",
  "영양정보 표": "Nutrition table", "표 전체가 들어오고 숫자가 읽힐 만큼 가까이": "Get the whole table in, close enough to read the numbers",
  "바코드 · QR": "Barcode · QR", "가로로 놓고 한 뼘 거리에서 화면 가운데에": "Hold it level, about a hand's width away, in the center",
  "빛과 흔들림": "Light and shake", "반사·그림자를 피하고, 잠깐 멈춘 뒤 찍기": "Avoid glare and shadows, and hold still before shooting",
  "사진 품질": "Photo quality",
  "사진이 어둡습니다. 밝은 곳에서 다시 찍으면 더 정확합니다.": "The photo is dark. Retaking it in better light improves accuracy.",
  "사진이 너무 밝습니다. 빛을 조금 피해서 찍으면 더 정확합니다.": "The photo is too bright. Moving out of direct light improves accuracy.",
  "빛 반사가 있습니다. 비스듬히 기울여 반사를 피하면 더 정확합니다.": "There is glare. Tilting the package to avoid it improves accuracy.",
  "사진이 흐리거나 흔들렸습니다. 잠깐 멈추고 초점이 맞은 뒤 찍으면 더 정확합니다.": "The photo is blurry. Hold still until it focuses for better accuracy.",
  "성공 (QR)": "Success (QR)" });
Object.assign(window.RAMEN_EN, { "오픈푸드DB 주류": "Open Food Facts (alcohol)", "주류 라벨 기준": "Alcohol label values", "주류 도수 추정": "Alcohol ABV estimated", "포장 사진": "package photo", "도수는 종류별 평균값(추정)입니다. 라벨의 도수·용량으로 고쳐 주세요.": "ABV is a typical value for this type (estimate). Correct ABV and volume from the label.", "용량은 흔한 크기(추정)입니다. 라벨과 다르면 용량을 고쳐 주세요.": "Volume is a common size (estimate). If it differs from the label, correct the volume.",
  "도수는 최근 기사·판매 표기 기준입니다. 라벨과 다르면 위 도수·용량을 고쳐 주세요.": "ABV is from recent news or store listings. If it differs from the label, edit ABV and volume above.",
  "도수는 라벨 대표값입니다. 라벨과 다르면 위 도수·용량을 고쳐 주세요.": "ABV is a typical label value. If it differs from the label, edit ABV and volume above.",
  "오픈푸드DB에 등록된 도수·용량입니다.": "ABV and volume as listed on Open Food Facts.",
  "벨기에": "Belgium", "네덜란드": "Netherlands", "이탈리아": "Italy", "스페인": "Spain", "멕시코": "Mexico", "아일랜드": "Ireland", "칠레": "Chile", "호주": "Australia",
  "체코": "Czechia", "뉴질랜드": "New Zealand", "캐나다": "Canada", "아르헨티나": "Argentina", "포르투갈": "Portugal",
  "스위스": "Switzerland", "리투아니아": "Lithuania", "폴란드": "Poland", "노르웨이": "Norway", "크로아티아": "Croatia", "루마니아": "Romania", "러시아": "Russia",
  "오스트리아": "Austria", "브라질": "Brazil", "불가리아": "Bulgaria", "핀란드": "Finland", "스웨덴": "Sweden", "덴마크": "Denmark", "헝가리": "Hungary", "그리스": "Greece",
  "룩셈부르크": "Luxembourg", "슬로바키아": "Slovakia", "슬로베니아": "Slovenia", "세르비아": "Serbia", "남아프리카공화국": "South Africa", "우크라이나": "Ukraine",
  "라트비아": "Latvia", "에스토니아": "Estonia", "필리핀": "Philippines", "인도": "India" });
Object.assign(window.RAMEN_EN, { "순수 알코올 {g}g · 하루 기준 20g의 {pct}%.": "Pure alcohol {g}g · {pct}% of the 20g daily guide.", "나눠 마시거나 물을 함께 드세요.": "Split it up or drink water alongside." });
Object.assign(window.RAMEN_EN, { "알코올 열량": "Calories from alcohol", "총 열량은 알코올 열량에 탄수화물 열량(종류별 대략값)을 더한 추정값입니다.": "Total calories are an estimate: alcohol calories plus typical carbohydrate calories for this type." });
Object.assign(window.RAMEN_EN, { "국·찌개": "Soups & stews", "밥·김밥": "Rice & gimbap", "고기·반찬": "Mains & sides", "면 요리": "Noodles", "분식·간식": "Snacks",
  "최근 먹은 음식": "Recently eaten", "빛 반사가 많아요({p}%). 형광등 바로 아래를 피해 봉지를 살짝 기울이거나 창가에서 다시 찍어 보세요. ": "Lots of glare ({p}%). Avoid shooting right under a ceiling light — tilt the bag slightly or retake near a window. ", "큰 글씨 반사 지움": "Large text, glare removed", "포장 글자를 거의 읽지 못했어요. 과자·캔디처럼 반짝이는 포장은 뒷면 바코드를 찍으면 가장 정확해요. 아니면 제품명을 검색해 주세요.": "Couldn't read the package text. For shiny wrappers like snacks and candy, the barcode on the back is the most accurate. Or search for the product name.", "주간 나트륨 코칭": "Weekly sodium coaching", "최근 7일 나트륨": "Sodium, last 7 days", "최근 7일 중 2일 이상 기록하면 주간 코칭을 보여 줍니다. (지금 {n}일)": "Log at least 2 of the last 7 days to see weekly coaching. (Now {n} days)", "이번 주는 매일 나트륨 기준 안이었어요. 잘하고 있어요!": "Every day this week stayed within your sodium limit. Great job!", "최근 7일 중 {n}일이 나트륨 기준을 넘었어요.": "{n} of the last 7 days went over your sodium limit.", "기준 넘은 날": "Days over limit", "{o}일 / 기록 {d}일": "{o} / {d} logged days", "나트륨을 많이 준 것 (이번 주 합계)": "Top sodium sources (this week's total)", "바꿔 먹기": "Swap", "1회 나트륨 {a} → {b}mg · 이번 주처럼 {n}번이면 약 {s}mg 줄어요": "Sodium per serving {a} → {b} mg · {n} times like this week saves about {s} mg", "국물 있는 음식을 {n}번 먹었어요. 국물을 반만 남기면 약 {s}mg 줄어요.": "You had soupy food {n} times. Leaving half the broth saves about {s} mg.", "나트륨의 {p}%가 {m}에 몰려 있어요. {m}을 싱겁게 하면 효과가 커요.": "{p}% of your sodium comes at {m}. Making {m} less salty helps most.", "다음 주 목표: 하루 평균 {g}mg 이하 (지금 {a}mg에서 10% 줄이기)": "Next week's goal: under {g} mg a day on average (10% less than {a} mg now)", "다음 주 목표: 지금처럼 하루 {g}mg 기준 안 지키기": "Next week's goal: keep staying under {g} mg a day", "기록한 '먹음' 끼니만 계산합니다. 주류는 빼고 계산합니다.": "Only meals marked as eaten are counted. Alcohol is excluded.", "평균 {a}mg · 기준 넘은 날 {o}일": "Avg {a} mg · {o} days over", "포장 없는 요리(음식)예요 · 메뉴에서 고르기": "Not packaged — a cooked dish? Pick from the menu", "포장 없는 요리(음식) 고르기": "Pick a cooked dish", "포장 푸드가 아니라 직접 만든·식당 요리일 때": "for home-made or restaurant food, not packaged products", "이 사진과 비슷한 요리": "Like this photo", "포장 없는 음식이면 메뉴에서 고르기": "No package? Pick the dish from the menu", "식약처 음식 자료(추정)": "MFDS dish data (estimate)", "흔한 조리법 대략값(추정)": "Typical recipe (estimate)", "흔한 조리법 기준 대략값": "Typical-recipe estimate",
  "식약처 음식 자료 중간값": "Median of MFDS dish data", "1인분 무게는 흔한 양(추정)": "serving size is a typical portion (estimate)",
  "고른 사진은 기억해 두었다가 다음에 비슷한 사진이면 후보로 보여 줍니다.": "The photo you pick is remembered and shown as a candidate for similar photos next time." });
Object.assign(window.RAMEN_EN, { "이 음식까지 먹으면 오늘 나트륨 {pct}% ({total}/{limit}mg).": "With this dish, today's sodium is {pct}% ({total}/{limit}mg).",
  "국·찌개는 나트륨이 국물에 많이 있습니다. 건더기 위주로 먹고 국물을 남기면 줄어듭니다.": "In soups and stews most of the sodium is in the broth. Eat the solids and leave some broth.",
  "반만 먹으면 오늘 {pct}% ({total}/{limit}mg).": "Eating half brings today to {pct}% ({total}/{limit}mg).", "이미 DB에 있는 식품입니다.": "This food is already in the database." });
Object.assign(window.RAMEN_EN, { "사진과 비슷한 색": "Similar colors", "사진 색으로 추린 후보입니다. 맞는 음식이 없으면 아래 칸에서 고르세요.": "Picked by the photo's colors. If it isn't here, choose from the tabs." });

