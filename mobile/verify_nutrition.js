/* 영양성분 전수 검증·보정 스크립트 (의존성 없음: node mobile/verify_nutrition.js [--dry])
   - web/data/ramen.json 을 읽어 모든 제품을 [1개(봉지/컵) 총 제공량 기준]으로 통일하고 이상치를 표시한다.
   - 가짜 수치는 채우지 않는다: 확정할 수 없는 항목은 verified:false + issues 로 남긴다.
   - 사용자가 직접 고친 제품(userEdited)은 건드리지 않는다.
   출력: ramen.json(갱신) · web/data/db-version.json · web/data/verify-report.json */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "web", "data", "ramen.json");
const DRY = process.argv.includes("--dry");
const db = JSON.parse(fs.readFileSync(DATA, "utf8").replace(/^\uFEFF/, ""));
const items = db.items;

const NUTS = ["kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber"];
const round = (key, v) => (v == null ? v : key === "kcal" || key === "na" || key === "chol" ? Math.round(v) : Math.round(v * 10) / 10);
const ENT = { "&gt;": ">", "&lt;": "<", "&amp;": "&", "&quot;": '"', "&#39;": "'", "&apos;": "'" };
const decode = (s) => (typeof s === "string" ? s.replace(/&(?:gt|lt|amp|quot|apos|#39);/g, (m) => ENT[m]) : s);

const stat = {
  total: items.length, skippedUserEdited: 0, entityFixed: 0, unitFixed: 0, kjFixed: 0, per100Converted: 0, per100Remaining: 0,
  alreadyPack: 0, issueItems: 0, verifiedTrue: 0, verifiedFalse: 0, byIssue: {}, byVsrc: {},
};
const bump = (k) => { stat.byIssue[k] = (stat.byIssue[k] || 0) + 1; };
const names = new Set(items.map((i) => i.name));
const log = [];
const renames = Object.assign({}, db.renames || {});
const WET = /우동|생면|냉면|숙면|쌀국수|면사리|볶음|야끼|udon|fresh|chilled|soba|wok|yakisoba|焼そば|cooked|ready/i;

// 이름 속 내용량 (예: "... - 85 g - Mamee", "Indomie 70g"). "(100g당)" 표기는 제외한다.
function weightFromName(name) {
  const s = String(name).replace(/\(\s*100\s*g당\s*\)/g, " ");
  const found = [...s.matchAll(/(?<![\d.,])(\d{2,3}(?:[.,]\d)?)\s?g\b(?!\s*당)/gi)].map((m) => Number(m[1].replace(",", ".")));
  const ok = found.filter((w) => w >= 25 && w <= 400 && w !== 100);
  return ok.length ? ok[ok.length - 1] : null;
}

for (const item of items) {
  if (item.userEdited) { stat.skippedUserEdited += 1; continue; }
  const issues = [];

  // 0) HTML 엔티티가 이름에 남은 경우
  for (const f of ["name", "brand", "note"]) {
    const d = decode(item[f]);
    if (d !== item[f]) { if (f === "name") renames[item.name] = d; item[f] = d; stat.entityFixed += 1; }
  }

  // 1) 단위 오류: 나트륨 g↔mg, 열량 kJ↔kcal
  if (item.na != null && item.na > 0 && item.na < 20) { item.na = round("na", item.na * 1000); stat.unitFixed += 1; log.push(`na g→mg: ${item.name}`); }
  if (item.kcal != null && item.kcal > 1500 && item.carbo != null && item.fat != null && item.pro != null) {
    const est = 4 * item.carbo + 4 * item.pro + 9 * item.fat;
    if (est > 0 && Math.abs(item.kcal / 4.184 - est) / est < 0.25) { item.kcal = Math.round(item.kcal / 4.184); stat.kjFixed += 1; log.push(`kJ→kcal: ${item.name}`); }
  }

  // 2) 100g 기준 → 1개 총 중량 기준 (이름에서 내용량을 알 수 있을 때만)
  const per100 = /포장 무게 모름/.test(item.note || "") || /\(\s*100\s*g당\s*\)/.test(item.name);
  if (per100) {
    const w = weightFromName(item.name);
    if (w) {
      const scale = w / 100;
      const next = {};
      for (const k of NUTS) next[k] = item[k] == null ? item[k] : round(k, item[k] * scale);
      const dens = next.kcal == null ? null : next.kcal / w;
      if (dens == null || (dens >= 2 && dens <= 5.6)) {
        let nm = String(item.name).replace(/\(\s*100\s*g당\s*\)/, `(${w}g)`);
        if (!/\(\s*[\d.]+\s*g\s*\)\s*$/.test(nm)) nm = `${nm} (${w}g)`;
        if (nm !== item.name && names.has(nm)) nm = `${nm.replace(/\)\s*$/, "")} · ${item.barcode ? String(item.barcode).slice(-4) : "x"})`;
        names.delete(item.name); names.add(nm);
        if (nm !== item.name) renames[item.name] = nm;
        Object.assign(item, next);
        item.name = nm;
        item.weight = w;
        item.note = String(item.note || "").replace(/100g 기준\(포장 무게 모름\)/, `100g당 값을 ${w}g으로 환산(이름의 내용량)`);
        stat.per100Converted += 1;
        log.push(`100g→${w}g: ${nm}`);
      }
    }
  }
  // 2b) 앱이 실행 중에 하던 휴리스틱 환산(건면 100g당 값이 1개 무게에 그대로 들어온 경우)을 데이터에 미리 반영한다.
  if (!item.basis && !/\(\s*100\s*g당\s*\)/.test(item.name) && item.source === "off" && !WET.test(item.name) && item.weight >= 110 && item.kcal >= 300 && item.kcal <= 550 && item.kcal / item.weight < 3.2 && !/환산/.test(item.note || "")) {
    const scale = item.weight / 100;
    for (const k of NUTS) if (item[k] != null) item[k] = round(k, item[k] * scale);
    item.note = `${item.note || ""} · 100g당 값을 ${item.weight}g으로 환산(자동 점검)`.replace(/^ · /, "");
    stat.per100Converted += 1; stat.heuristicConverted = (stat.heuristicConverted || 0) + 1;
    log.push(`heuristic 100g→${item.weight}g: ${item.name}`);
  }
  const stillPer100 = /포장 무게 모름/.test(item.note || "") || /\(\s*100\s*g당\s*\)/.test(item.name);
  if (stillPer100) { item.basis = "100g"; stat.per100Remaining += 1; issues.push("basis100"); }
  else { delete item.basis; stat.alreadyPack += 1; }

  // 3) 이상치 점검 (사용자 기준 + 내부 일관성)
  const { kcal, na, carbo, fat, pro, weight } = item;
  if (kcal == null) issues.push("no_kcal");
  else {
    if (kcal < 200 && !(weight && weight < 50)) issues.push("kcal_low");   // 50g 미만 소용량은 200kcal 미만이 정상
    if (kcal > 800) issues.push("kcal_high");
  }
  if (na == null) issues.push("no_na");
  else {
    if (na < 100) issues.push("na_low");
    if (na > 3500) issues.push("na_high");
  }
  if (kcal != null && carbo != null && fat != null && pro != null && kcal > 0) {
    const est = 4 * carbo + 4 * pro + 9 * fat;
    if (Math.abs(est - kcal) / kcal > 0.25) issues.push("macro_mismatch");
  }
  if (item.sat_fat != null && fat != null && item.sat_fat > fat + 0.5) issues.push("sat_gt_fat");
  if (item.sugar != null && carbo != null && item.sugar > carbo + 0.5) issues.push("sugar_gt_carbo");
  if (!item.basis && kcal != null && weight) {
    const d = kcal / weight;
    if (d < 2 || d > 5.6) issues.push("density");
  }
  if (!weight || weight < 20 || weight > 400) issues.push("weight");

  issues.forEach(bump);
  if (issues.length) stat.issueItems += 1;

  // 4) verified: 점검을 모두 통과해야 true. 출처는 vsrc 로 남긴다(curated=수록 제품, off-check=OFF 값이 일관성 점검 통과).
  const vsrc = item.source === "off" ? "off-check" : "curated";
  item.verified = issues.length === 0;
  item.vsrc = item.verified ? vsrc : "";
  if (issues.length) item.issues = issues; else delete item.issues;
  if (!item.verified) delete item.vsrc;
  stat.byVsrc[item.verified ? vsrc : "unverified"] = (stat.byVsrc[item.verified ? vsrc : "unverified"] || 0) + 1;
  if (item.verified) stat.verifiedTrue += 1; else stat.verifiedFalse += 1;
}

// 바코드 연결표: 이름이 바뀐 제품은 따라가게 한다.
const renamed = new Map();
const keyOf = (i) => i.barcode;
const bc = db.barcodes || {};
const byBarcode = new Map(items.filter((i) => i.barcode).map((i) => [keyOf(i), i.name]));
for (const [code, nm] of Object.entries(bc)) {
  if (byBarcode.has(code) && byBarcode.get(code) !== nm && !items.some((i) => i.name === nm)) { bc[code] = byBarcode.get(code); renamed.set(code, nm); }
}

const date = new Date().toISOString().slice(0, 10);
const ver = `${date.slice(0, 7).replace("-", ".")}.${Number(date.slice(8))}`;
db.dbVersion = ver;
db.renames = renames;
db.verifiedAt = date;

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const meta = {
  version: ver, date, count: items.length, verified: stat.verifiedTrue, unverified: stat.verifiedFalse,
  hash: hash(JSON.stringify(items.map((i) => [i.name, ...NUTS.map((k) => i[k]), i.weight, i.verified]))),
  changes: [{ version: ver, date, added: 0, updated: stat.per100Converted + stat.unitFixed + stat.kjFixed + stat.entityFixed, note: "영양성분 전수 검증·보정" }],
  source: "ramen.json",
};
const report = Object.assign({ date, version: ver, renamedBarcodes: renamed.size }, stat, { sampleLog: log.slice(0, 60) });

if (!DRY) {
  fs.writeFileSync(DATA, JSON.stringify(db), "utf8");
  fs.writeFileSync(path.join(ROOT, "web", "data", "db-version.json"), JSON.stringify(meta, null, 1), "utf8");
  fs.writeFileSync(path.join(ROOT, "web", "data", "verify-report.json"), JSON.stringify(report, null, 1), "utf8");
}
console.log(JSON.stringify(report, null, 1));
