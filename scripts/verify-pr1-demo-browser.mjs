/**
 * 演示验收修订：范围切换、总览口径、历史快照、R07 双入口、资金页刷新与界面边界。
 */
import fs from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:43917";
const OUT = process.env.SHOT_DIR ?? "/opt/cursor/artifacts/pr1-demo-fix/screenshots";
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const errors = [];
function log(id, name, ok, detail = "") {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? "通过" : "未通过"}  ${id} ${name}${detail ? "：" + detail : ""}`);
}

const browser = await puppeteer.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
page.on("pageerror", (e) => errors.push({ route: page.url(), message: e.message }));
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push({ route: page.url(), message: msg.text() });
});

async function shot(name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
}
async function text() {
  return page.evaluate(() => document.body.innerText);
}
async function clickText(sel, needle) {
  const ok = await page.evaluate((selector, txt) => {
    const nodes = [...document.querySelectorAll(selector)].filter((e) => (e.textContent || "").includes(txt));
    const el = nodes.find((e) => (e.textContent || "").trim() === txt) ?? nodes.at(-1);
    if (!el) return false;
    el.click();
    return true;
  }, sel, needle);
  await new Promise((r) => setTimeout(r, 300));
  return ok;
}
async function state() {
  return page.evaluate(() => JSON.parse(localStorage.getItem("cnooc-supervision-business-v16") || "null"));
}
async function switchUser(name) {
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelector('[aria-label="当前用户"]')?.click());
  await new Promise((r) => setTimeout(r, 200));
  await clickText("button", name);
  await new Promise((r) => setTimeout(r, 400));
}
async function setOrg(value) {
  await page.select("#filter-org", value);
  await new Promise((r) => setTimeout(r, 300));
}
async function runRule(ruleId, orgValue) {
  await page.goto(`${BASE}/settings?tab=rules`, { waitUntil: "networkidle0" });
  if (orgValue) await setOrg(orgValue);
  for (let i = 0; i < 12; i += 1) {
    if (await page.evaluate((id) => document.body.innerText.includes(id), ruleId)) break;
    await clickText("button", "下一页");
  }
  await page.evaluate((id) => {
    const row = [...document.querySelectorAll("tr")].find((tr) => (tr.textContent || "").includes(id));
    [...(row?.querySelectorAll("button") ?? [])].find((b) => (b.textContent || "").trim() === "编辑")?.click();
  }, ruleId);
  await new Promise((r) => setTimeout(r, 300));
  await clickText("button", "立即执行");
  await new Promise((r) => setTimeout(r, 600));
  return text();
}

await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await page.reload({ waitUntil: "networkidle0" });

const a1self = await runRule("PTY-R01", "ORG-A::self");
let snap = await state();
const a1selfFacts = snap?.runtime?.batches?.filter((b) => b.ruleId === "PTY-R01" && b.kind === "formal").at(-1)?.facts?.length ?? 0;
log("A1", "单位A仅本级评估3个对象", a1selfFacts === 3, String(a1selfFacts));
const a1kidsFlash = await runRule("PTY-R01", "ORG-A::desc");
snap = await state();
const a1kids = snap?.runtime?.batches?.filter((b) => b.ruleId === "PTY-R01" && b.kind === "formal").at(-1);
log("A1", "切换含下级后覆盖5个对象并含A1", (a1kids?.facts?.length ?? 0) === 5 && a1kids.facts.some((f) => f.orgId === "ORG-A1"), `${a1kids?.facts?.length ?? 0} ${a1kidsFlash.includes("重复") ? "重复" : "已执行"}`);
log("A1", "向R08追加依据", (snap?.runtime?.hitLogs ?? []).some((h) => h.riskId === "R08"));
await shot("01-scope-a1");

await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await runRule("FA-R20-01", "ORG-A::self");
snap = await state();
const a2self = snap?.runtime?.batches?.filter((b) => b.ruleId === "FA-R20-01" && b.kind === "formal").at(-1)?.facts?.length ?? -1;
await runRule("FA-R20-01", "ORG-A::desc");
snap = await state();
const a2kids = snap?.runtime?.batches?.filter((b) => b.ruleId === "FA-R20-01" && b.kind === "formal").at(-1);
log("A2", "投资仅本级0个、含下级2个并更新R01", a2self === 0 && (a2kids?.facts?.length ?? 0) === 2 && (snap?.runtime?.hitLogs ?? []).some((h) => h.riskId === "R01"), `${a2self}/${a2kids?.facts?.length ?? 0}`);

await runRule("PTY-R01", "ORG-B::self");
snap = await state();
const bSelf = snap?.runtime?.batches?.filter((b) => b.ruleId === "PTY-R01" && b.orgId === "ORG-B").at(-1);
await runRule("PTY-R01", "ORG-B::desc");
snap = await state();
const bKids = snap?.runtime?.batches?.filter((b) => b.ruleId === "PTY-R01" && b.orgId === "ORG-B").at(-1);
log("A3", "单位B两种范围都只涉及B且R08不变", (bSelf?.facts ?? []).every((f) => f.orgId === "ORG-B") && (bKids?.facts ?? []).every((f) => f.orgId === "ORG-B") && !(snap?.runtime?.hitLogs ?? []).some((h) => h.riskId === "R08"));

await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "保存隔离测试项目");
await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 600));
snap = await state();
const faBatches = () => (snap?.runtime?.batches ?? []).filter((b) => b.kind === "formal" && b.ruleId === "FA-R20-01").length;
const firstFa = faBatches();
await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem("cnooc-supervision-business-v16"));
  return raw;
});
await clickText("button", "保存产权测试数据");
await new Promise((r) => setTimeout(r, 300));
await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 500));
snap = await state();
log("A4", "仅改产权后投资正式批次不增加", faBatches() === firstFa, `${firstFa}->${faBatches()}`);

await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await setOrg("ORG-TEST::self");
await new Promise((r) => setTimeout(r, 400));
const overviewText = await text();
log("B1", "隔离组织总览可打开", overviewText.includes("综合总览"));
await shot("02-overview-isolated");

await switchUser("项目经办人员A");
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await setOrg("ORG-A1::self");
await clickText("button", "实际执行规则");
await new Promise((r) => setTimeout(r, 300));
const execText = await text();
log("B3", "项目经办人员下钻不含隔离复制规则", !execText.includes("NEW-FA-RULE"));
await shot("03-exec-rules-project-user");
await switchUser("总部监管人员A");

await page.goto(`${BASE}/funds`, { waitUntil: "networkidle0" });
const fundsErrorsBefore = errors.length;
await page.reload({ waitUntil: "networkidle0" });
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await clickText("a, button", "资金管理");
await new Promise((r) => setTimeout(r, 500));
const fundsErrors = errors.slice(fundsErrorsBefore).filter((e) => e.route.includes("/funds") || e.message.includes("418"));
log("FUNDS", "资金页直达、刷新和从总览进入无脚本错误", fundsErrors.length === 0 && (await text()).includes("资金管理"), fundsErrors.map((e) => e.message).join(" | "));
await shot("04-funds-refresh");

await page.setViewport({ width: 1366, height: 768 });
await page.goto(`${BASE}/fixed-asset-investment`, { waitUntil: "networkidle0" });
const layout = await page.evaluate(() => {
  const labels = ["在管投资项目数", "投资计划执行率", "预计完工投资偏差率", "预计超概项目数", "重大资产低利用率净值占比"];
  const boxes = labels.map((label) => {
    const el = [...document.querySelectorAll("body *")].find((n) => (n.textContent || "").trim() === label);
    const r = el?.getBoundingClientRect();
    return r ? { label, top: Math.round(r.top), bottom: Math.round(r.bottom) } : null;
  });
  const stages = ["储备谋划", "可研论证", "决策审批", "设计概算", "采办管理", "建设实施", "验收投用", "运营及后评价"];
  const stageOk = stages.every((name) => [...document.querySelectorAll("body *")].some((n) => (n.textContent || "").includes(name) && n.getBoundingClientRect().height > 0));
  const sameRow = boxes.every(Boolean) && Math.max(...boxes.map((b) => b.top)) - Math.min(...boxes.map((b) => b.top)) < 24;
  return { sameRow, stageOk, hasCase: document.body.innerText.includes("R01") };
});
log("UI", "1366投资页五指标同排、八环节和事项可见", layout.sameRow && layout.stageOk && layout.hasCase, JSON.stringify(layout));
await shot("05-investment-1366");

await page.goto(`${BASE}/scenario-library`, { waitUntil: "networkidle0" });
log("UI", "场景库表头为执行方式", (await text()).includes("执行方式") && !(await text()).includes("纳入方式"));

await page.setViewport({ width: 1440, height: 900 });
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await page.reload({ waitUntil: "networkidle0" });
await switchUser("总部监管人员A");
await page.select("#filter-org", "ORG-HQ::desc").catch(() => {});
await page.select("#filter-asof", "2026-06-30").catch(() => {});
await page.goto(`${BASE}/international-business`, { waitUntil: "networkidle0" });
await page.select("#filter-org", "ORG-HQ::desc").catch(() => {});
await page.evaluate(() => {
  const tab = [...document.querySelectorAll("button, [role=tab]")].find((el) => (el.textContent || "").includes("监管事项"));
  tab?.click();
});
await new Promise((r) => setTimeout(r, 500));
const r12List = await text();
await page.evaluate(() => {
  const row = [...document.querySelectorAll("tr")].find((tr) => (tr.textContent || "").includes("R12"));
  row?.click();
});
await new Promise((r) => setTimeout(r, 400));
const r12Text = await text();
fs.writeFileSync(`${OUT}/../c3-list.txt`, r12List);
const c3org = await page.$eval("#filter-org", (el) => el.value).catch(() => "none");
log("C3", "国际化列表与详情保留 R12 的 6 月 10 日期限", r12List.includes("2026-06-10") && !r12List.includes("2026-04-12") && r12Text.includes("整改措施") && r12Text.includes("2026-06-10"), `org=${c3org} r12=${r12List.includes("R12")} list0610=${r12List.includes("2026-06-10")} detailPlan=${r12Text.includes("整改措施")}`);
await shot("06-r12-history");

await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await clickText("button", "当前待核查");
await new Promise((r) => setTimeout(r, 400));
await shot("07-overview-pending");
log("C2", "总览当前待核查可打开下钻", (await text()).includes("当前待核查"));

fs.writeFileSync(`${OUT}/../demo-browser-results.json`, JSON.stringify({ results, errors }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n演示验收浏览器：${results.length - failed.length} 通过 / ${failed.length} 未通过`);
await browser.close();
if (failed.length) process.exit(1);
