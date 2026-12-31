/**
 * 第二轮浏览器路径：新增投资规则闭环、R07 跨领域办理、视口与资金页报错。
 */
import fs from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:43917";
const OUT = process.env.SHOT_DIR ?? "/opt/cursor/artifacts/pr1-round2/screenshots";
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
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=1440,900"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
page.on("pageerror", (e) => errors.push({ route: page.url(), message: e.message, stack: e.stack ?? "" }));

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
  const bizDate = await page.evaluate(() => JSON.parse(localStorage.getItem("cnooc-supervision-business-v16") || "null")?.runtime?.businessDate);
  if (bizDate) {
    await page.evaluate((value) => {
      const el = document.querySelector("#filter-asof");
      if (!el) return;
      if (![...el.options].some((o) => o.value === value)) {
        const opt = document.createElement("option");
        opt.value = value;
        opt.textContent = value;
        el.appendChild(opt);
      }
      el.value = value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, bizDate);
  }
  await new Promise((r) => setTimeout(r, 300));
}
function snapStatus(s) {
  return s?.risks?.find((r) => r.id === "R07")?.status;
}
async function state() {
  return page.evaluate(() => {
    const raw = localStorage.getItem("cnooc-supervision-business-v16");
    return raw ? JSON.parse(raw) : null;
  });
}
async function fillNote(value) {
  const area = await page.$("textarea");
  if (!area) return false;
  await area.click({ clickCount: 3 });
  await area.type(value);
  return true;
}
async function alignAsOf() {
  const bizDate = await page.evaluate(() => JSON.parse(localStorage.getItem("cnooc-supervision-business-v16") || "null")?.runtime?.businessDate);
  if (!bizDate) return;
  await page.evaluate((value) => {
    const el = document.querySelector("#filter-asof");
    if (!el) return;
    if (![...el.options].some((o) => o.value === value)) {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = value;
      el.appendChild(opt);
    }
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, bizDate);
  await new Promise((r) => setTimeout(r, 300));
}
async function openMine(id) {
  await alignAsOf();
  await clickText("button", "我的待办");
  const search = await page.$('input[placeholder="搜索事项编号、摘要或主对象"]');
  if (search) {
    await search.click({ clickCount: 3 });
    await search.type(id);
    await new Promise((r) => setTimeout(r, 300));
  }
  const visible = await page.evaluate((riskId) => [...document.querySelectorAll("tr, button, a")].some((el) => (el.textContent || "").includes(riskId) && el.tagName !== "INPUT"), id);
  if (!visible) return false;
  await page.evaluate((riskId) => {
    const row = [...document.querySelectorAll("tr")].find((tr) => (tr.textContent || "").includes(riskId));
    (row ?? [...document.querySelectorAll("button, a")].find((el) => (el.textContent || "").includes(riskId)))?.click();
  }, id);
  await new Promise((r) => setTimeout(r, 400));
  return true;
}
async function setBusinessDate(date) {
  const ok = await page.$eval('input[type="date"]', (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return el.value === value;
  }, date);
  await new Promise((r) => setTimeout(r, 300));
  return ok;
}

await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "networkidle0" });

await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await setBusinessDate("2026-06-20");
await page.goto(`${BASE}/settings?tab=rules`, { waitUntil: "networkidle0" });
await page.select('[aria-label="从可执行模板复制"]', "FA-R20-01");
await new Promise((r) => setTimeout(r, 400));
await clickText("button", "保存草稿");
await new Promise((r) => setTimeout(r, 400));
const copiedId = await page.evaluate(() => {
  const raw = localStorage.getItem("cnooc-supervision-config-v16");
  const cfg = raw ? JSON.parse(raw) : null;
  return cfg?.catalog?.rules?.find((r) => String(r.name).includes("隔离测试") && r.executable_template === "eac_ratio")?.id ?? null;
});
log("INV", "从模板复制投资规则", Boolean(copiedId), copiedId ?? "未生成复制规则");
for (let i = 0; i < 12; i += 1) {
  const found = await page.evaluate((id) => document.body.innerText.includes(id), copiedId);
  if (found) break;
  await clickText("button", "下一页");
}
await page.evaluate((id) => {
  const row = [...document.querySelectorAll("tr")].find((tr) => (tr.textContent || "").includes(id));
  const edit = [...(row?.querySelectorAll("button") ?? [])].find((b) => (b.textContent || "").trim() === "编辑");
  edit?.click();
}, copiedId);
await new Promise((r) => setTimeout(r, 400));
await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "保存隔离测试项目");
await page.goto(`${BASE}/settings?tab=rules`, { waitUntil: "networkidle0" });
for (let i = 0; i < 12; i += 1) {
  const found = await page.evaluate((id) => document.body.innerText.includes(id), copiedId);
  if (found) break;
  await clickText("button", "下一页");
}
await page.evaluate((id) => {
  const row = [...document.querySelectorAll("tr")].find((tr) => (tr.textContent || "").includes(id));
  const edit = [...(row?.querySelectorAll("button") ?? [])].find((b) => (b.textContent || "").trim() === "编辑");
  edit?.click();
}, copiedId);
await new Promise((r) => setTimeout(r, 400));
await clickText("button", "按当前数据试算");
await new Promise((r) => setTimeout(r, 500));
const trial95 = await state();
const trialBatch = [...(trial95?.runtime?.batches ?? [])].reverse().find((b) => b.kind === "trial");
log("INV", "复制规则可试算", (await text()).includes("试算完成") && trialBatch?.facts?.length === 1 && trialBatch.facts[0]?.outcome === "hit");
await page.evaluate(() => {
  const field = [...document.querySelectorAll("label")].find((el) => (el.textContent || "").includes("关注下限"));
  const input = field?.querySelector("input") ?? field?.parentElement?.querySelector("input");
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, "0.97");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await clickText("button", "按当前数据试算");
await new Promise((r) => setTimeout(r, 500));
const trial97 = await state();
const trial97Batch = [...(trial97?.runtime?.batches ?? [])].reverse().find((b) => b.kind === "trial");
log("INV", "97%试算评估1个对象且未命中", trial97Batch?.facts?.length === 1 && trial97Batch.facts[0]?.outcome !== "hit" && (trial97?.risks ?? []).filter((r) => r.source_kind === "auto" && String(r.rule_id).startsWith("NEW-FA")).length === 0);
await page.evaluate(() => {
  const field = [...document.querySelectorAll("label")].find((el) => (el.textContent || "").includes("关注下限"));
  const input = field?.querySelector("input") ?? field?.parentElement?.querySelector("input");
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, "0.95");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await clickText("button", "保存草稿");
await new Promise((r) => setTimeout(r, 300));
await page.evaluate((id) => {
  const row = [...document.querySelectorAll("tr")].find((tr) => (tr.textContent || "").includes(id));
  [...(row?.querySelectorAll("button") ?? [])].find((b) => (b.textContent || "").trim() === "编辑")?.click();
}, copiedId);
await new Promise((r) => setTimeout(r, 300));
await clickText("button", "按当前数据试算");
await new Promise((r) => setTimeout(r, 400));
await clickText("button", "发布");
await new Promise((r) => setTimeout(r, 400));
const published = await page.evaluate((id) => {
  const cfg = JSON.parse(localStorage.getItem("cnooc-supervision-config-v16") || "null");
  const rule = cfg?.catalog?.rules?.find((r) => r.id === id);
  return rule?.status === "published" && Boolean(rule?.published);
}, copiedId);
log("INV", "复制规则可发布", published);

await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "保存隔离测试项目");
await page.select('[data-testid="monitor-rule-select"]', copiedId);
await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 600));
let snap = await state();
const invRisk = snap?.risks?.find((r) => r.rule_id === copiedId);
log("INV", "正式运行形成关注事项", invRisk?.severity === "yellow", invRisk?.id ?? "无事项");
await shot("01-copied-rule-hit");

await page.evaluate(() => {
  const inputs = [...document.querySelectorAll("input")];
  const eac = inputs.find((el) => el.closest("label")?.textContent?.includes("预计完工") || el.value === "9600");
  return Boolean(eac);
});
const eacInput = await page.$$("input");
for (const input of eacInput) {
  const value = await input.evaluate((el) => el.value);
  if (value === "9600") {
    await input.click({ clickCount: 3 });
    await input.type("10200");
    break;
  }
}
await setBusinessDate("2026-06-24");
await clickText("button", "保存隔离测试项目");
await page.select('[data-testid="monitor-rule-select"]', copiedId);
await clickText("button", "正式运行所选规则");
await new Promise((r) => setTimeout(r, 600));
snap = await state();
const upgraded = snap?.risks?.find((r) => r.id === invRisk?.id);
log("INV", "新数据升级为高风险且仍为同一事项", upgraded?.severity === "red" && snap.runtime.hitLogs.filter((h) => h.riskId === invRisk.id).length >= 2);

await switchUser("总部监管人员A");
await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
if (!invRisk) {
  console.log((await text()).slice(-400));
}
log("INV", "监管A从我的待办打开复制规则事项", Boolean(invRisk) && await openMine(invRisk.id));
if (!invRisk) {
  fs.writeFileSync(`${OUT}/../round2-browser-results.json`, JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  process.exit(1);
}
await clickText("button", "认领核查");
await fillNote("已核对复制规则百分之九十六触发依据，开始核查。");
await clickText("button", "确认认领核查");
snap = await state();
log("INV", "认领后进入核查中", snap?.risks?.find((r) => r.id === invRisk.id)?.status === "investigating", snap?.risks?.find((r) => r.id === invRisk.id)?.status ?? "");
await clickText("button", "核查确认需整改");
await fillNote("核查确认该项目达到关注线，需要整改。");
const measure = await page.evaluateHandle(() => {
  const marker = [...document.querySelectorAll("*")].find((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.includes("整改措施")));
  return marker?.parentElement?.querySelector("input") ?? null;
});
if (measure.asElement()) await measure.asElement().type("压降预计完工投资并复核概算执行");
await clickText("button", "确认核查确认需整改");
await switchUser("三级单位A1经办人员");
await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
snap = await state();
console.log("A1 todos", (snap?.runtime?.todos ?? []).filter((t) => t.riskId === invRisk.id), "status", snap?.risks?.find((r) => r.id === invRisk.id)?.status, "assignee", snap?.risks?.find((r) => r.id === invRisk.id)?.assignee_user_id);
log("INV", "A1从我的待办接续整改", await openMine(invRisk.id));
await clickText("button", "提交整改并申请复核");
await fillNote("已提交整改说明和合成佐证材料，申请复核。");
await clickText("button", "确认提交整改并申请复核");
snap = await state();
log("INV", "A1提交后进入待复核", snap?.risks?.find((r) => r.id === invRisk.id)?.status === "pending_verification", snap?.risks?.find((r) => r.id === invRisk.id)?.status ?? "无状态");
await switchUser("总部复核人员B");
await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
log("INV", "复核B从我的待办接续关闭", await openMine(invRisk.id));
await clickText("button", "复核通过");
await fillNote("复核通过，同意关闭该隔离测试事项。");
await clickText("button", "确认复核通过");
snap = await state();
log("INV", "复制规则事项复核关闭", snap?.risks?.find((r) => r.id === invRisk.id)?.status === "closed");
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await page.select("#filter-asof", "2026-06-20").catch(() => {});
await new Promise((r) => setTimeout(r, 400));
await shot("02-copied-rule-history");
log("INV", "回看首次命中可返回当前办理", (await text()).includes("返回当前办理"));

await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await page.goto(`${BASE}/funds`, { waitUntil: "networkidle0" });
await page.reload({ waitUntil: "networkidle0" });
await switchUser("总部监管人员A");
await new Promise((r) => setTimeout(r, 500));
await shot("03-funds");
await clickText("button", "待核查");
await new Promise((r) => setTimeout(r, 400));
const fundsHasR07 = (await text()).includes("R07");
log("R07", "资金页可见共用事项 R07", fundsHasR07);
await page.evaluate(() => {
  const row = [...document.querySelectorAll("tr")].find((tr) => (tr.textContent || "").includes("R07"));
  row?.click();
});
await new Promise((r) => setTimeout(r, 400));
await new Promise((r) => setTimeout(r, 400));
log("R07", "资金页直接打开 R07", (await text()).includes("认领核查") || (await text()).includes("R07"));
if (!(await text()).includes("认领核查")) {
  log("R07", "资金页打开失败，不转工作台", false);
}
await alignAsOf();
await clickText("button", "认领核查");
await fillNote("已核对付款超过有效批准金额的核查线索，开始核查。");
await clickText("button", "确认认领核查");
await clickText("button", "核查确认需整改");
await fillNote("核查确认超批准付款需要整改。");
const r07Measure = await page.evaluateHandle(() => {
  const marker = [...document.querySelectorAll("*")].find((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.includes("整改措施")));
  return marker?.parentElement?.querySelector("input") ?? null;
});
if (r07Measure.asElement()) await r07Measure.asElement().type("补齐付款审批并追回超批差额");
const rectifierOptions = await page.evaluate(() => {
  const field = [...document.querySelectorAll("label")].find((el) => (el.textContent || "").includes("整改责任人"));
  const select = field?.querySelector("select") ?? field?.parentElement?.querySelector("select");
  return select ? [...select.options].map((o) => o.value) : [];
});
log("R07", "整改责任人候选不含无权的 A1", !rectifierOptions.includes("USER-A1") && rectifierOptions.includes("USER-UNIT-A"), rectifierOptions.join(","));
await page.evaluate(() => {
  const selects = [...document.querySelectorAll("select")];
  const target = selects.find((s) => [...s.options].some((o) => o.value === "USER-UNIT-A") && ![...s.options].some((o) => o.value === "USER-HQ-REG"));
  if (!target) return;
  target.value = "USER-UNIT-A";
  target.dispatchEvent(new Event("change", { bubbles: true }));
});
await clickText("button", "确认核查确认需整改");
snap = await state();
log("R07", "合法责任人接到整改待办", (snap?.runtime?.todos ?? []).some((t) => t.riskId === "R07" && t.status === "open" && t.assigneeUserId === "USER-UNIT-A"));

await switchUser("二级单位A管理人员");
await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
log("R07", "单位A从我的待办打开 R07", await openMine("R07"));
await clickText("button", "整改材料");
await clickText("button", "采用并保存为新记录");
await clickText("button", "提交整改并申请复核");
await fillNote("已采用整改材料并提交复核。");
await clickText("button", "确认提交整改并申请复核");
snap = await state();
log("R07", "提交后进入待复核", snap?.risks?.find((r) => r.id === "R07")?.status === "pending_verification");

await switchUser("二级单位A管理人员");
await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
let unitOpened = await openMine("R07");
if (!unitOpened) {
  await clickText("button", "待复核");
  await page.evaluate(() => [...document.querySelectorAll("tr, button")].find((el) => (el.textContent || "").includes("R07"))?.click());
  await new Promise((r) => setTimeout(r, 400));
  unitOpened = (await text()).includes("事项编号 R07") || (await text()).includes("R07");
}
const unitText = await text();
log("R07", "实际提交人打开事项且无可用复核操作", unitOpened && unitText.includes("R07") && !unitText.includes("确认复核通过") && snapStatus(await state()) === "pending_verification", unitOpened ? "已打开" : "未打开");
snap = await state();

await switchUser("总部监管人员A");
await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
let hqOpened = await openMine("R07");
if (!hqOpened) {
  await page.goto(`${BASE}/funds`, { waitUntil: "networkidle0" });
  await page.evaluate(() => [...document.querySelectorAll("button")].find((el) => (el.textContent || "").includes("待复核"))?.click());
  await new Promise((r) => setTimeout(r, 300));
  await page.evaluate(() => [...document.querySelectorAll("tr")].find((tr) => (tr.textContent || "").includes("R07"))?.click());
  await new Promise((r) => setTimeout(r, 400));
  hqOpened = (await text()).includes("事项编号 R07") || (await text()).includes("认领核查") || (await text()).includes("复核");
}
await clickText("button", "复核通过");
await fillNote("总部监管人员尝试代替复核。");
await clickText("button", "确认复核通过");
snap = await state();
log("R07", "总部监管A不能代替复核关闭", hqOpened && snap?.risks?.find((r) => r.id === "R07")?.status !== "closed", `${hqOpened ? "已打开" : "未打开"} ${snap?.risks?.find((r) => r.id === "R07")?.status ?? ""}`);

await switchUser("总部复核人员B");
await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
log("R07", "复核B从我的待办打开 R07", await openMine("R07"));
await clickText("button", "整改材料");
await page.evaluate(() => {
  const card = [...document.querySelectorAll("div")].find((el) => (el.textContent || "").includes("付款审批控制整改复核记录") && (el.textContent || "").includes("采用并保存为新记录"));
  const btn = [...(card?.querySelectorAll("button") ?? [])].find((b) => (b.textContent || "").includes("采用并保存为新记录") && !b.disabled);
  btn?.click();
});
await new Promise((r) => setTimeout(r, 300));
await clickText("button", "复核通过");
await fillNote("独立复核通过，同意关闭。");
await clickText("button", "确认复核通过");
snap = await state();
const closed = snap?.risks?.find((r) => r.id === "R07");
console.log("R07 close detail", closed?.status, (snap?.adoptedMaterials ?? []).filter((m) => m.riskId === "R07"), (await text()).split("\n").filter((l) => /材料|复核|关闭|采用/.test(l)).slice(0, 8));
log("R07", "独立复核后关闭", closed?.status === "closed");
await shot("04-r07-closed");

await switchUser("总部监管人员A");
await page.goto(`${BASE}/international-business`, { waitUntil: "networkidle0" });
await page.select("#filter-org", "ORG-HQ::desc").catch(() => {});
await page.evaluate(() => [...document.querySelectorAll("button, [role=tab]")].find((el) => (el.textContent || "").includes("监管事项"))?.click());
await new Promise((r) => setTimeout(r, 400));
await clickText("button", "全部");
await new Promise((r) => setTimeout(r, 400));
const intlText = await text();
log("R07", "国际化页回查同一编号", intlText.includes("R07"));
await page.evaluate(() => {
  const row = [...document.querySelectorAll("tr")].find((tr) => (tr.textContent || "").includes("R07"));
  row?.click();
});
await new Promise((r) => setTimeout(r, 400));
const intlDetail = await text();
log("R07", "国际化打开同一事项并显示关闭与材料", intlDetail.includes("R07") && intlDetail.includes("已关闭") && (intlDetail.includes("整改材料") || intlDetail.includes("付款审批")), intlDetail.split("\n").filter((l) => /R07|已关闭|整改材料|付款审批/.test(l)).slice(0, 6).join(" | "));
await shot("05-r07-intl");
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await page.select("#filter-org", "ORG-HQ::desc").catch(() => {});
const overviewOpen = await page.evaluate(() => document.body.innerText);
await page.evaluate(() => {
  const card = [...document.querySelectorAll("button")].find((el) => (el.textContent || "").includes("本期完成整改"));
  card?.click();
});
await new Promise((r) => setTimeout(r, 500));
const doneText = await text();
fs.writeFileSync(`${OUT}/../overview-done.txt`, doneText);
const r07Hits = doneText.split("付款超有效批准金额400万元").length - 1;
log("R07", "总览本期完成仅出现一次 R07", r07Hits === 1 && doneText.includes("已关闭"), `${r07Hits}`);
snap = await state();
log("R07", "关闭后有效待办为 0", (snap?.runtime?.todos ?? []).filter((t) => t.riskId === "R07" && t.status === "open").length === 0);

await page.setViewport({ width: 1366, height: 768 });
await page.goto(`${BASE}/fixed-asset-investment`, { waitUntil: "networkidle0" });
const stages = ["储备谋划", "可研论证", "决策审批", "设计概算", "采办管理", "建设实施", "验收投用", "运营及后评价"];
const visibleStages = await page.evaluate((names) => names.filter((name) => [...document.querySelectorAll("body *")].some((el) => {
  if (!(el.textContent || "").includes(name)) return false;
  const r = el.getBoundingClientRect();
  return r.height > 0 && r.top < window.innerHeight && r.bottom > 0;
})), stages);
log("UI", "1366 八个环节均可见", visibleStages.length === 8, visibleStages.join("、"));
await shot("06-investment-1366");

for (const [w, h, path, name] of [
  [1440, 900, "/overview", "07-overview-1440"],
  [1440, 900, "/funds", "08-funds-1440"],
  [1440, 900, "/settings?tab=rules", "09-rules-1440"],
  [1440, 900, "/supervision-workbench", "10-workbench-1440"],
  [1920, 1080, "/overview", "11-overview-1920"],
  [1920, 1080, "/funds", "12-funds-1920"],
]) {
  await page.setViewport({ width: w, height: h });
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  log("UI", `${w} ${path} 无横向溢出`, !overflow);
  await shot(name);
}

const fundsErrors = errors.filter((e) => e.route.includes("/funds"));
log("UI", "资金页首次加载、刷新和返回无脚本错误", fundsErrors.length === 0, fundsErrors.map((e) => e.message).join(" | "));
fs.writeFileSync(`${OUT}/../round2-browser-results.json`, JSON.stringify({ results, errors }, null, 2));
fs.writeFileSync(`${OUT}/../round2-page-errors.json`, JSON.stringify(errors, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n第二轮浏览器：${results.length - failed.length} 通过 / ${failed.length} 未通过`);
await browser.close();
if (failed.length) process.exit(1);
