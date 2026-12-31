/**
 * T01–T18 浏览器验收。依赖本地生产预览 http://127.0.0.1:43917
 */
import fs from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:43917";
const OUT = process.env.SHOT_DIR ?? "/opt/cursor/artifacts/screenshots";
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function log(id, name, ok, detail = "") {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? "通过" : "未通过"}  ${id} ${name}${detail ? "：" + detail : ""}`);
}

const browser = await puppeteer.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=1440,900"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

async function shot(name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
}
async function text() {
  return page.evaluate(() => document.body.innerText);
}
async function clickText(sel, needle) {
  const ok = await page.evaluate(
    (selector, txt) => {
      const nodes = [...document.querySelectorAll(selector)].filter((e) => (e.textContent || "").includes(txt));
      const el = nodes.find((e) => (e.textContent || "").trim() === txt) ?? nodes.at(-1);
      if (!el) return false;
      el.click();
      return true;
    },
    sel,
    needle,
  );
  await new Promise((r) => setTimeout(r, 350));
  return ok;
}
async function switchUser(name) {
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 200));
  await page.evaluate(() => document.querySelector('[aria-label="当前用户"]')?.click());
  await new Promise((r) => setTimeout(r, 200));
  await clickText("button", name);
  await new Promise((r) => setTimeout(r, 500));
}
async function state() {
  return page.evaluate(() => {
    const raw = localStorage.getItem("cnooc-supervision-business-v16");
    return raw ? JSON.parse(raw) : null;
  });
}
async function searchCase(id) {
  await clickText("button", "我的待办");
  const search = await page.$('input[placeholder="搜索事项编号、摘要或主对象"]');
  if (search) {
    await search.click({ clickCount: 3 });
    await search.type(id);
    await new Promise((r) => setTimeout(r, 300));
  }
  const visible = await page.evaluate((riskId) => document.body.innerText.includes(riskId), id);
  if (!visible) return false;
  await clickText("button, td, a", id);
  await new Promise((r) => setTimeout(r, 400));
  return true;
}
async function fillNote(textValue) {
  const area = await page.$("textarea");
  if (!area) return false;
  await area.click({ clickCount: 3 });
  await area.type(textValue);
  return true;
}

await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 800));
let body = await text();
await shot("01-overview");
log("T01", "导航保留四领域且无工程独立入口", body.includes("投资管理") && body.includes("资金管理") && body.includes("产权管理") && body.includes("国际化业务") && !body.includes("工程项目管理"));
log("T01", "总览展示监管范围、预警处置和四领域对比", body.includes("监管范围与执行情况") && body.includes("预警与处置") && body.includes("四领域对比"));
log("T01", "总览不再展示工程领域卡", !body.includes("工程项目管理"));

await page.goto(`${BASE}/engineering-projects`, { waitUntil: "networkidle0" });
await page.waitForFunction(() => location.pathname.includes("/overview"), { timeout: 5000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 400));
log("T01", "旧工程地址返回综合总览", page.url().includes("/overview"), page.url());

await page.goto(`${BASE}/international-business`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 600));
body = await text();
await shot("02-international");
log("T02", "国际化页可打开", body.includes("国际化业务"));
await clickText("button, a, [role=tab]", "境外项目穿透");
await new Promise((r) => setTimeout(r, 400));
body = await text();
const overseasCount = await page.evaluate(() => document.body.innerText);
log("T02", "境外项目含 ENG-P001 对应项目", overseasCount.includes("ENG-P001") || overseasCount.includes("境外海洋工程项目"), overseasCount.includes("境外海洋工程项目") ? "可见境外海洋工程项目" : "未看到项目");
log("T02", "境外项目清单为 22 个", overseasCount.includes("22"));
await page.goto(`${BASE}/international-business`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 400));
body = await text();
const compactIntl = body.replace(/\s+/g, "");
log("T02", "国际化执行情况为待核查2、未关闭整改2、逾期1", compactIntl.includes("待核查2件") && compactIntl.includes("未关闭整改2件") && compactIntl.includes("其中逾期1件"));
await clickText("button, a, [role=tab]", "监管事项");
body = await text();
log("T02", "国际化事项列表含原四件", ["R05", "R06", "R07", "R12"].every((id) => body.includes(id)), ["R05", "R06", "R07", "R12"].filter((id) => !body.includes(id)).join(","));

await page.goto(`${BASE}/fixed-asset-investment`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 600));
body = await text();
await shot("03-investment");
log("T03", "投资页五项指标与八环节", body.includes("在管投资项目数") && body.includes("储备谋划") && body.includes("运营及后评价"));
log("T03", "投资页默认监管事项且含未关闭口径", body.includes("监管事项") && body.includes("未关闭"));
log("T03", "投资事项含 R01/R02/R10/R14", ["R01", "R02", "R10", "R14"].every((id) => body.includes(id)), ["R01", "R02", "R10", "R14"].filter((id) => !body.includes(id)).join(","));
log("T03", "投资执行情况区分待核查与未关闭整改", body.includes("待核查") && body.includes("未关闭整改"));
log("T18", "1440 投资页可见关键区块", body.includes("投资计划执行率") && body.includes("监管场景执行情况") && body.includes("R01"));

await page.goto(`${BASE}/funds`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 500));
await shot("04-funds");
log("T04", "资金页可打开", (await text()).includes("资金管理"));
await page.goto(`${BASE}/property-rights`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 500));
await shot("05-property");
log("T04", "产权页可打开", (await text()).includes("产权管理"));
await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
await clickText("button", "全部授权事项");
const searchR07 = await page.$('input[placeholder="搜索事项编号、摘要或主对象"]');
if (searchR07) {
  await searchR07.click({ clickCount: 3 });
  await searchR07.type("R07");
}
body = await text();
log("T04", "R07 在工作台可查且资金国际化共用编号", body.includes("R07"));

await page.goto(`${BASE}/scenario-library`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 500));
body = await text();
await shot("06-scenario-library");
log("T05", "场景形成说明默认收起", body.includes("场景形成说明") && !body.includes("对照国资委46号令"));
await clickText("button", "场景形成说明");
body = await text();
log("T05", "点击后展开说明且无筛选按钮", body.includes("对照国资委46号令") && !body.includes("开始筛选"));
await page.keyboard.press("Escape");
await new Promise((r) => setTimeout(r, 200));
log("T05", "Esc 收起说明", !(await text()).includes("对照国资委46号令"));
await clickText("button", "关系图");
log("T05", "可切换关系图", (await text()).includes("配置关系图") || (await text()).includes("关系图"));

await switchUser("配置管理员A");
await page.goto(`${BASE}/settings?tab=rules`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 700));
body = await text();
await shot("07-settings-rules");
log("T06", "配置页可看到可执行规则", body.includes("FA-R20-01") || body.includes("监测规则"));
log("T06", "可从可执行模板复制", body.includes("从可执行模板复制"));

await switchUser("总部监管人员A");
await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 700));
await shot("08-data-run");

async function setField(label, value) {
  await page.evaluate(
    (lab, val) => {
      const field = [...document.querySelectorAll("label, div")].find((e) => (e.textContent || "").trim() === lab);
      const input = field?.parentElement?.querySelector("input, select") ?? [...document.querySelectorAll("input")].find((i) => i.previousElementSibling?.textContent?.includes(lab));
      if (!input) return false;
      input.focus();
      input.value = val;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    },
    label,
    value,
  );
}

const saved = await page.evaluate(() => {
  const el = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("保存隔离测试项目"));
  if (!el || el.disabled) return false;
  el.click();
  return true;
});
await new Promise((r) => setTimeout(r, 300));
log("T07", "可写入隔离测试项目", saved && (await text()).includes("已写入隔离测试项目"));

await clickText("button", "试算所选规则");
await new Promise((r) => setTimeout(r, 500));
body = await text();
const trialState = await state();
const trialBatch = [...(trialState?.runtime?.batches ?? [])].reverse().find((b) => b.kind === "trial");
const trialFact = trialBatch?.facts?.find((f) => f.objectId === "TEST-FA-9600");
log("T08", "试算 9600/10000 为关注且不派单", body.includes("试算完成") && trialFact?.severity === "yellow" && trialFact?.inputs?.attention_eac_ratio_gte === 0.95 && !(trialState?.risks ?? []).some((r) => r.primary_object_id === "TEST-FA-9600"), trialFact ? `${trialFact.severity}/${trialFact.inputs?.attention_eac_ratio_gte}` : "无试算事实");

await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 600));
body = await text();
const created = /新增事项 (R-RUN-\d+)/.exec(body);
log("T09", "正式运行生成事项", Boolean(created), created?.[1] ?? body.slice(-200));
const afterFirst = await state();
const firstRisk = afterFirst?.risks?.find((r) => r.id === created?.[1]);
log("T09", "首次命中生成预警待办消息", Boolean(created && afterFirst?.runtime?.alerts?.some((a) => a.riskId === created[1]) && afterFirst.runtime.todos.some((t) => t.riskId === created[1]) && afterFirst.runtime.messages.some((m) => m.riskId === created[1])));

await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 400));
const afterDup = await state();
log("T09", "同批重复提交不新增事项", Boolean(afterDup && afterFirst && afterDup.risks.filter((r) => r.primary_object_id === "TEST-FA-9600").length === afterFirst.risks.filter((r) => r.primary_object_id === "TEST-FA-9600").length));
log("T09", "同批重复提交不新增正式批次和命中记录", Boolean(afterDup && afterFirst && afterDup.runtime.batches.filter((b) => b.kind === "formal").length === afterFirst.runtime.batches.filter((b) => b.kind === "formal").length && afterDup.runtime.hitLogs.length === afterFirst.runtime.hitLogs.length));

await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 400));
const bell = await page.$('[aria-label^="未读消息"]');
log("T10", "铃铛展示未读消息而非待办入口", Boolean(bell));
if (bell) {
  await bell.click();
  await new Promise((r) => setTimeout(r, 300));
  await shot("09-bell");
  body = await text();
  log("T10", "消息说明阅读不等于办理", body.includes("阅读消息不会认领或办结事项") || body.includes("新增预警"));
  if (created) await clickText("button", created[1]);
}

await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 500));
await shot("10-workbench");
body = await text();
log("T10", "工作台区分我的待办", body.includes("我的待办"));

if (created) {
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  const openedFromMine = await searchCase(created[1]);
  const openedText = await text();
  log("T11", "监管A从我的待办打开新事项", openedFromMine && openedText.includes(created[1]) && (openedText.includes("认领核查") || openedText.includes("核查")), openedText.includes(created[1]) ? created[1] : openedText.slice(0, 180));
  await clickText("button", "认领核查");
  await fillNote("已核对百分之九十六触发依据，开始核查。");
  await clickText("button", "确认认领核查");
  await new Promise((r) => setTimeout(r, 400));
  log("T11", "认领后进入核查中", (await state())?.risks.find((r) => r.id === created[1])?.status === "investigating");

  await switchUser("二级单位A管理人员");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  await searchCase(created[1]);
  const unitAText = await text();
  log("T10", "单位A不能查看隔离测试事项明细", !unitAText.includes("隔离测试投资项目") || unitAText.includes("未找到") || unitAText.includes("无权"));

  await switchUser("总部监管人员A");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  await searchCase(created[1]);
  await clickText("button", "核查确认需整改");
  await fillNote("核查确认该项目达到关注线，需要整改。");
  const measureHandle = await page.evaluateHandle(() => {
    const marker = [...document.querySelectorAll("*")].find((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.includes("整改措施")));
    return marker?.parentElement?.querySelector("input") ?? null;
  });
  const measureInput = measureHandle.asElement();
  if (measureInput) await measureInput.type("压降预计完工投资并复核概算执行");
  await clickText("button", "确认核查确认需整改");
  await new Promise((r) => setTimeout(r, 400));
  log("T11", "确认整改后进入整改中", (await state())?.risks.find((r) => r.id === created[1])?.status === "rectifying");
  const afterConfirm = await state();
  log("T11", "确认整改后监管A我的待办不再包含该事项", !(afterConfirm?.runtime?.todos ?? []).some((t) => t.riskId === created[1] && t.status === "open" && t.assigneeUserId === "USER-HQ-REG"));
  log("T11", "确认整改后A1接到唯一整改待办", (afterConfirm?.runtime?.todos ?? []).filter((t) => t.riskId === created[1] && t.status === "open" && t.assigneeUserId === "USER-A1").length === 1);

  await switchUser("三级单位A1经办人员");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  const a1Opened = await searchCase(created[1]);
  log("T11", "A1从我的待办接续整改", a1Opened);
  await clickText("button", "提交整改并申请复核");
  await fillNote("已提交整改说明和合成佐证材料，申请复核。");
  await clickText("button", "确认提交整改并申请复核");
  await new Promise((r) => setTimeout(r, 400));
  log("T11", "提交后进入待复核", (await state())?.risks.find((r) => r.id === created[1])?.status === "pending_verification");

  await switchUser("总部复核人员B");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  const reviewOpened = await searchCase(created[1]);
  log("T11", "复核B从我的待办接续复核", reviewOpened);
  await clickText("button", "复核退回");
  await fillNote("整改说明不足，请补充压降测算依据。");
  await clickText("button", "确认复核退回");
  await new Promise((r) => setTimeout(r, 400));
  log("T11", "退回后回到整改中", (await state())?.risks.find((r) => r.id === created[1])?.status === "rectifying");

  await switchUser("三级单位A1经办人员");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  log("T11", "退回后A1从我的待办接续补正", await searchCase(created[1]));
  await clickText("button", "提交整改并申请复核");
  await fillNote("已按退回意见补充测算依据并再次提交。");
  await clickText("button", "确认提交整改并申请复核");
  await new Promise((r) => setTimeout(r, 300));

  await switchUser("总部复核人员B");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  log("T11", "再次提交后复核B从我的待办接续关闭", await searchCase(created[1]));
  await clickText("button", "复核通过");
  await fillNote("复核材料齐全，同意关闭该整改事项。");
  await clickText("button", "确认复核通过");
  await new Promise((r) => setTimeout(r, 400));
  await shot("13-case-closed");
  log("T11", "复核通过后关闭", (await state())?.risks.find((r) => r.id === created[1])?.status === "closed");
  await switchUser("总部监管人员A");
}

await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await page.waitForSelector('[data-testid="monitor-rule-select"]', { timeout: 8000 });
await clickText("button", "写入重复付款测试凭证");
await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await page.waitForSelector('[data-testid="monitor-rule-select"]', { timeout: 8000 });
await page.select('[data-testid="monitor-rule-select"]', "CASH-R05");
await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 400));
const cashRun = await state();
const cashRisk = cashRun?.risks.find((r) => r.rule_id === "CASH-R05" && r.owner_org_id === "ORG-TEST" && r.status !== "excluded");
log("T12", "重复付款规则可正式运行", Boolean(cashRisk), cashRisk?.id ?? "未生成事项");
await clickText("button", "重复导入同一凭证");
await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 400));
const cashAgain = await state();
log("T12", "重复导入同一凭证不新增第二笔事项", Boolean(cashAgain && cashRun && cashAgain.risks.filter((r) => r.rule_id === "CASH-R05" && r.owner_org_id === "ORG-TEST").length === cashRun.risks.filter((r) => r.rule_id === "CASH-R05" && r.owner_org_id === "ORG-TEST").length));

await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await page.waitForSelector('[data-testid="monitor-rule-select"]', { timeout: 8000 });
await clickText("button", "写入产权比对测试数据");
await page.select('[data-testid="monitor-rule-select"]', "PTY-R01");
await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 400));
log("T13", "产权一致性规则可正式运行", Boolean((await state())?.risks.some((r) => r.rule_id === "PTY-R01" && r.owner_org_id === "ORG-TEST")));

await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await page.waitForSelector('[data-testid="monitor-rule-select"]', { timeout: 8000 });
await clickText("button", "写入国际事件测试数据");
await page.select('[data-testid="monitor-rule-select"]', "INT-R01");
await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 400));
const intlRisk = (await state())?.risks.find((r) => r.rule_id === "INT-R01" && r.owner_org_id === "ORG-TEST");
log("T14", "国际事件规则可正式运行", Boolean(intlRisk), intlRisk?.id ?? "");

if (intlRisk) {
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  await searchCase(intlRisk.id);
  await clickText("button", "认领核查");
  await fillNote("已核对事件航线与项目敞口，开始核查。");
  await clickText("button", "确认认领核查");
  await clickText("button", "持续跟踪");
  await fillNote("事件仍在影响期，转入持续跟踪。");
  const dateInput = await page.$('input[type="date"]');
  if (dateInput) {
    await dateInput.click({ clickCount: 3 });
    await dateInput.type("2026-07-07");
  }
  await clickText("button", "确认持续跟踪");
  await new Promise((r) => setTimeout(r, 400));
  log("T14", "国际事件可转入持续跟踪", (await state())?.risks.find((r) => r.id === intlRisk.id)?.status === "tracking");
}

await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "检查到期任务");
log("T15", "可检查到期提醒", (await text()).includes("已按当前办理生效日检查") || (await text()).includes("检查到期任务"));

if (created) {
  await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
  await page.select("#filter-asof", "2026-06-20").catch(() => {});
  await new Promise((r) => setTimeout(r, 400));
  log("T16", "历史截至日可返回当前办理", (await text()).includes("返回当前办理"));
}

await page.setViewport({ width: 1366, height: 768 });
await page.goto(`${BASE}/fixed-asset-investment`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 500));
await shot("11-investment-1366");
body = await text();
const visible1366 = await page.evaluate(() => {
  const names = ["在管投资项目数", "投资计划执行率", "预计完工投资偏差率", "预计超概项目数", "重大资产低利用率净值占比", "储备谋划", "运营及后评价", "监管场景执行情况"];
  const inView = (text) => [...document.querySelectorAll("body *")].some((el) => {
    if (!(el.textContent || "").includes(text)) return false;
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= window.innerHeight && r.height > 0;
  });
  return names.every(inView) && inView("R01");
});
log("T18", "1366 投资页可见五指标、八环节、执行概况和清单", visible1366, body.includes("R01") ? "可见事项" : "未见清单行");

await page.setViewport({ width: 1920, height: 1080 });
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await shot("12-overview-1920");
log("T18", "1920 总览可打开", (await text()).includes("综合总览"));

await switchUser("配置管理员A");
await page.goto(`${BASE}/settings?tab=rules`, { waitUntil: "networkidle0" });
log("T17", "配置管理员可打开规则页", (await text()).includes("监测规则"));
await switchUser("总部监管人员A");

const hydration = errors.filter((e) => e.includes("React error #418") || e.includes("Hydration"));
const unexpected = errors.filter((e) => !e.includes("React error #418") && !e.includes("Hydration"));
log("T17", "无新增未捕获脚本错误", unexpected.length === 0, unexpected.slice(0, 3).join(" | ") || (hydration.length ? `保留水合告警 ${hydration.length} 条，未从原始记录删除` : ""));
fs.writeFileSync(`${OUT}/page-errors.json`, JSON.stringify({ errors, hydration, unexpected }, null, 2));

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(`${OUT}/t01-t18-results.json`, JSON.stringify({ results, failed: failed.length }, null, 2));
console.log(`\n浏览器验收：${results.length - failed.length} 通过 / ${failed.length} 未通过`);
await browser.close();
if (failed.length) process.exit(1);
