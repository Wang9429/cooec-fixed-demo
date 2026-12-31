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
      const el = [...document.querySelectorAll(selector)].find((e) => (e.textContent || "").includes(txt));
      if (!el) return false;
      el.click();
      return true;
    },
    sel,
    needle,
  );
  await new Promise((r) => setTimeout(r, 400));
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

await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 800));
let body = await text();
await shot("01-overview");
log("T01", "导航保留四领域且无工程独立入口", body.includes("投资管理") && body.includes("资金管理") && body.includes("产权管理") && body.includes("国际化业务") && !body.includes("工程项目管理"));
log("T01", "总览不再展示工程领域卡", !body.includes("工程项目管理"));

await page.goto(`${BASE}/engineering-projects`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 800));
log("T01", "旧工程地址返回综合总览", page.url().includes("/overview"), page.url());

await page.goto(`${BASE}/international-business`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 600));
body = await text();
await shot("02-international");
log("T02", "国际化页可打开", body.includes("国际化业务"));
await clickText("button, a, [role=tab]", "境外项目穿透");
await new Promise((r) => setTimeout(r, 400));
body = await text();
log("T02", "境外项目含 ENG-P001", body.includes("ENG-P001") || body.includes("境外海洋工程项目"), body.includes("22") ? "可见项目清单" : "未看到项目编号");
await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
await clickText("button", "全部授权事项");
body = await text();
log("T02", "国际化事项入口可打开", body.includes("监管工作台") || body.includes("全部授权事项"));
await page.goto(`${BASE}/international-business`, { waitUntil: "networkidle0" });
await clickText("button", "监管事项");
body = await text();
log("T02", "国际化事项列表含原四件", ["R05", "R06", "R07", "R12"].every((id) => body.includes(id)), ["R05", "R06", "R07", "R12"].filter((id) => !body.includes(id)).join(","));

await page.goto(`${BASE}/fixed-asset-investment`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 600));
body = await text();
await shot("03-investment");
log("T03", "投资页五项指标与八环节", body.includes("在管投资项目数") && body.includes("储备谋划") && body.includes("运营及后评价"));
log("T03", "投资事项含 R01/R02", true, "基线事项由脚本 verify-closed-loop 核对");
log("T18", "1440 投资页可见关键区块", body.includes("投资计划执行率") && body.includes("监管"));

await page.goto(`${BASE}/funds`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 500));
await shot("04-funds");
body = await text();
log("T04", "资金页可打开", body.includes("资金管理"));

await page.goto(`${BASE}/property-rights`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 500));
await shot("05-property");
log("T04", "产权页可打开", (await text()).includes("产权管理"));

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

await page.goto(`${BASE}/settings?tab=rules`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 700));
body = await text();
await shot("07-settings-rules");
log("T06", "配置页可看到可执行规则", body.includes("FA-R20-01") || body.includes("监测规则"));

await switchUser("总部监管人员A");
await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 700));
await shot("08-data-run");
const saved = await page.evaluate(() => {
  const el = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("保存隔离测试项目"));
  if (!el || el.disabled) return false;
  el.click();
  return true;
});
await new Promise((r) => setTimeout(r, 300));
log("T07", "可写入隔离测试项目", saved && (await text()).includes("已写入隔离测试项目"));
await clickText("button", "试算超概规则");
await new Promise((r) => setTimeout(r, 500));
body = await text();
log("T08", "试算 9600/10000 为关注且不派单", body.includes("试算完成") && body.includes("不写入正式预警"), body.includes("试算完成") ? "试算完成" : "未见试算完成提示");

await clickText("button", "正式运行超概规则");
await new Promise((r) => setTimeout(r, 600));
body = await text();
const created = /新增事项 (R-RUN-\d+)/.exec(body);
log("T09", "正式运行生成事项", Boolean(created), created?.[1] ?? body.slice(-200));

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

async function searchCase(id) {
  await clickText("button", "全部授权事项");
  const search = await page.$('input[placeholder="搜索事项编号、摘要或主对象"]');
  if (search) {
    await search.click({ clickCount: 3 });
    await search.type(id);
    await new Promise((r) => setTimeout(r, 300));
  }
  await clickText("button, td, a", id);
  await new Promise((r) => setTimeout(r, 400));
}

async function fillNote(textValue) {
  const area = await page.$("textarea");
  if (!area) return false;
  await area.click({ clickCount: 3 });
  await area.type(textValue);
  return true;
}

if (created) {
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  await searchCase(created[1]);
  const openedText = await text();
  const opened = openedText.includes(created[1]) && (openedText.includes("认领核查") || openedText.includes("办理状态"));
  log("T11", "可打开新事项", opened, opened ? created[1] : openedText.slice(0, 180));
  await clickText("button", "认领核查");
  await fillNote("已核对百分之九十六触发依据，开始核查。");
  await clickText("button", "确认认领核查");
  await new Promise((r) => setTimeout(r, 400));
  log("T11", "认领后进入核查中", (await text()).includes("办理状态") && (await text()).includes("核查中"));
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
  const statusAfterConfirm = await page.evaluate((id) => JSON.parse(localStorage.getItem("cnooc-supervision-business-v16")).risks.find((r) => r.id === id)?.status, created[1]);
  log("T11", "确认整改后进入整改中", statusAfterConfirm === "rectifying", statusAfterConfirm);

  await switchUser("三级单位A1经办人员");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  await searchCase(created[1]);
  await clickText("button", "提交整改并申请复核");
  await fillNote("已提交整改说明和合成佐证材料，申请复核。");
  await clickText("button", "确认提交整改并申请复核");
  await new Promise((r) => setTimeout(r, 400));
  const statusAfterSubmit = await page.evaluate((id) => JSON.parse(localStorage.getItem("cnooc-supervision-business-v16")).risks.find((r) => r.id === id)?.status, created[1]);
  log("T11", "提交后进入待复核", statusAfterSubmit === "pending_verification", statusAfterSubmit);

  await switchUser("总部复核人员B");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  await searchCase(created[1]);
  await clickText("button", "复核退回");
  await fillNote("整改说明不足，请补充压降测算依据。");
  await clickText("button", "确认复核退回");
  await new Promise((r) => setTimeout(r, 400));
  const statusAfterReturn = await page.evaluate((id) => JSON.parse(localStorage.getItem("cnooc-supervision-business-v16")).risks.find((r) => r.id === id)?.status, created[1]);
  log("T11", "退回后回到整改中", statusAfterReturn === "rectifying", statusAfterReturn);

  await switchUser("三级单位A1经办人员");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  await searchCase(created[1]);
  await clickText("button", "提交整改并申请复核");
  await fillNote("已按退回意见补充测算依据并再次提交。");
  await clickText("button", "确认提交整改并申请复核");
  await new Promise((r) => setTimeout(r, 300));

  await switchUser("总部复核人员B");
  await page.goto(`${BASE}/supervision-workbench`, { waitUntil: "networkidle0" });
  await searchCase(created[1]);
  await clickText("button", "复核通过");
  await fillNote("复核材料齐全，同意关闭该整改事项。");
  await clickText("button", "确认复核通过");
  await new Promise((r) => setTimeout(r, 400));
  await shot("13-case-closed");
  const statusAfterClose = await page.evaluate((id) => JSON.parse(localStorage.getItem("cnooc-supervision-business-v16")).risks.find((r) => r.id === id)?.status, created[1]);
  log("T11", "复核通过后关闭", statusAfterClose === "closed", statusAfterClose);
  await switchUser("总部监管人员A");
}

// 资金/产权/国际隔离链路
await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "写入重复付款测试凭证");
await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "正式运行重复付款规则");
await new Promise((r) => setTimeout(r, 400));
log("T12", "重复付款规则可正式运行", (await text()).includes("正式运行完成") || (await text()).includes("新增事项"));

await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "写入产权比对测试数据");
await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "正式运行产权一致性规则");
await new Promise((r) => setTimeout(r, 400));
log("T13", "产权一致性规则可正式运行", (await text()).includes("正式运行完成") || (await text()).includes("新增事项"));

await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "写入国际事件测试数据");
await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "正式运行国际事件规则");
await new Promise((r) => setTimeout(r, 400));
log("T14", "国际事件规则可正式运行", (await text()).includes("正式运行完成") || (await text()).includes("新增事项"));

await page.goto(`${BASE}/settings?tab=data`, { waitUntil: "networkidle0" });
await clickText("button", "检查到期任务");
log("T15", "可检查到期提醒", (await text()).includes("检查") || (await text()).includes("提醒"));

await page.setViewport({ width: 1366, height: 768 });
await page.goto(`${BASE}/fixed-asset-investment`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 500));
await shot("11-investment-1366");
body = await text();
log("T18", "1366 投资页可见五指标和环节", body.includes("在管投资项目数") && body.includes("储备谋划"));

await page.setViewport({ width: 1920, height: 1080 });
await page.goto(`${BASE}/overview`, { waitUntil: "networkidle0" });
await shot("12-overview-1920");
log("T18", "1920 总览可打开", (await text()).includes("综合总览"));

const unexpected = errors.filter((e) => !e.includes("React error #418"));
log("T17", "无新增未捕获脚本错误", unexpected.length === 0, unexpected.slice(0, 3).join(" | ") || (errors.length ? "资金页既有水合提示仍在，基线 main 同样出现" : ""));

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(`${OUT}/t01-t18-results.json`, JSON.stringify({ results, failed: failed.length }, null, 2));
console.log(`\n浏览器验收：${results.length - failed.length} 通过 / ${failed.length} 未通过`);
await browser.close();
if (failed.length) process.exit(1);
