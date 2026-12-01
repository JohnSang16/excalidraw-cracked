// Excalidraw Cracked end-to-end check: node excalidraw-app/tabs/e2e.mjs [url]
import { chromium } from "playwright";
const URL = process.argv[2] || "http://localhost:5183";
const SHOTS = process.env.SHOTS || "/tmp";
const b = await chromium.launch({ channel: "chrome" });
const R = {}, errs = [];
const mk = async (opts = {}, init) => {
  const { showIntro, ...ctxOpts } = opts;
  const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"], ...ctxOpts });
  if (!opts.showIntro) await ctx.addInitScript(() => localStorage.setItem("excalidraw-cracked:intro-seen", "1"));
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/unload|favicon|sentry|Failed to load resource/i.test(m.text()) && errs.push(m.text()));
  return [ctx, p];
};
const ready = (p) => p.waitForSelector(".excalidraw canvas.interactive");
const draw = async (p, k, x, y) => { await p.keyboard.press(k); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 160, y + 100, { steps: 6 }); await p.mouse.up(); await p.keyboard.press("Escape"); };
const working = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("excalidraw") || "[]").length);
const snaps = (p) => p.evaluate(async () => {
  const m = JSON.parse(localStorage.getItem("excalidraw-cracked:meta"));
  const db = await new Promise((r) => { const q = indexedDB.open("excalidraw-cracked-db"); q.onsuccess = () => r(q.result); });
  const o = {};
  for (const t of m.tabs) o[t.title] = await new Promise((r) => { const q = db.transaction("scenes").objectStore("scenes").get(t.id); q.onsuccess = () => r(q.result?.elements?.length ?? null); });
  return o;
});
const settle = (p, ms = 900) => p.waitForTimeout(ms);

// 1. migration from the earlier build
{
  const [ctx, p] = await mk({}, () => {
    if (localStorage.getItem("seeded")) return;
    localStorage.setItem("seeded", "1");
    const el = (id, x) => ({ id, type: "rectangle", x, y: 100, width: 100, height: 60, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false, index: "a" + x });
    localStorage.setItem("ex2:meta", JSON.stringify({ groups: [{ id: "g1", name: "old group", color: "#8ab4f8", collapsed: false }], tabs: [{ id: "t1", groupId: null, title: "Old A" }, { id: "t2", groupId: "g1", title: "Old B" }], active: "t1" }));
    const r = indexedDB.open("excalidraw-two", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("scenes");
    r.onsuccess = () => { const s = r.result.transaction("scenes", "readwrite").objectStore("scenes"); s.put({ elements: [el("a", 1), el("b", 2)], appState: {}, files: {} }, "t1"); s.put({ elements: [el("c", 3)], appState: {}, files: {} }, "t2"); };
  });
  await p.goto(URL); await ready(p); await settle(p, 1500);
  await p.reload(); await ready(p); await settle(p, 1500);
  R.migratedTabs = await p.locator(".ec-tab").allInnerTexts().then((a) => a.map((s) => s.split("\n")[0]));
  R.migratedGroup = await p.locator(".ec-group__name").allInnerTexts();
  R.migratedActiveElements = await working(p);
  await ctx.close();
}

// 0. first-run intro popup, shown once
{
  const [c, q] = await mk({ showIntro: true });
  await q.goto(URL); await ready(q); await settle(q);
  R.introTitle = await q.locator(".ec-intro").innerText().then((x) => x.split("\n")[0]).catch(() => "none");
  await q.screenshot({ path: `${SHOTS}/f0-intro.png` });
  await q.click(".ec-intro >> text=Got it"); await q.reload(); await ready(q); await settle(q);
  R.introAfterDismiss = await q.locator(".ec-intro").count();
  await c.close();
}
const [ctx, p] = await mk();
await p.goto(URL); await ready(p); await settle(p);
// 2. layout: compact styles panel while sidebar open, full when closed, no phone UI
await draw(p, "r", 350, 250); await draw(p, "o", 650, 300); await settle(p);
await p.mouse.click(350, 300); await settle(p, 300);
R.compactWhenOpen = (await p.locator(".compact-shape-actions, [class*=compact-]").count()) > 0;
await p.screenshot({ path: `${SHOTS}/f1-open.png` });
await p.click('button[aria-label="Toggle canvases sidebar"]'); await settle(p, 700); await p.mouse.click(350, 300); await settle(p, 300);
R.compactWhenClosed = (await p.locator(".compact-shape-actions, [class*=compact-]").count()) > 0;
R.sidebarClosed = await p.locator(".ec-sidebar--closed").count();
await p.screenshot({ path: `${SHOTS}/f2-closed.png` });
await p.click('button[aria-label="Toggle canvases sidebar"]'); await settle(p, 700);
// 3. tabs keep separate scenes
await p.click(".ec-sidebar__add"); await settle(p);
R.newCanvasEmpty = await working(p);
await draw(p, "d", 400, 300); await settle(p);
await p.locator(".ec-tab", { hasText: "Canvas 1" }).click(); await settle(p);
R.backOnCanvas1 = await working(p);
await p.locator(".ec-tab", { hasText: "Canvas 2" }).click(); await settle(p);
R.backOnCanvas2 = await working(p);
// 4. group via right click
await p.locator(".ec-tab", { hasText: "Canvas 2" }).click({ button: "right" }); await p.click(".ec-menu >> text=Add to new group");
await p.locator(".ec-menu__name").fill("school"); await p.locator(".ec-color").nth(5).click(); await p.locator(".ec-menu__name").press("Enter");
await p.screenshot({ path: `${SHOTS}/f3-group.png` });
await p.reload(); await ready(p); await settle(p, 1200);
R.afterReload = { tabs: await p.locator(".ec-tab").count(), group: await p.locator(".ec-group__name").allInnerTexts(), activeElements: await working(p), snaps: await snaps(p) };
// 5. select all + Delete -> Excalidraw's clear-canvas dialog
await p.locator(".ec-tab", { hasText: "Canvas 1" }).click(); await settle(p);
await p.mouse.click(1000, 650); await p.keyboard.press("Meta+a"); await p.keyboard.press("Delete"); await settle(p, 400);
R.selectAllDelete = (await p.locator(".confirm-dialog").innerText().catch(() => "none")).split("\n")[0];
await p.screenshot({ path: `${SHOTS}/f4-clear.png` });
await p.click(".confirm-dialog >> text=Cancel"); await settle(p, 300);
R.keptAfterCancel = await working(p);
// 6. delete tab dialog is Excalidraw's ConfirmDialog
await p.locator(".ec-tab", { hasText: "Canvas 2" }).locator(".ec-tab__close").click(); await settle(p, 300);
R.deleteTabDialog = (await p.locator(".confirm-dialog").innerText().catch(() => "none")).split("\n")[0];
await p.click(".confirm-dialog >> text=Cancel");
// 7. palette: real icons + our items
await p.mouse.click(1000, 650); await p.keyboard.press("Meta+/"); await settle(p, 500);
R.paletteIconsWithSvg = await p.evaluate(() => [...document.querySelectorAll(".command-palette-dialog .command-item")].filter((e) => e.querySelector("svg")).length + "/" + document.querySelectorAll(".command-palette-dialog .command-item").length);
await p.screenshot({ path: `${SHOTS}/f5-palette.png` });
await p.keyboard.type("pdf"); await settle(p, 200); R.paletteHasPdf = await p.locator(".command-palette-dialog >> text=Export as PDF").count();
await p.keyboard.press("Escape");
// 8. menu
await p.click('[data-testid="main-menu-trigger"]'); await settle(p, 300);
R.menu = (await p.locator(".dropdown-menu-item").allInnerTexts()).map((s) => s.split("\n")[0]);
await p.screenshot({ path: `${SHOTS}/f6-menu.png` });
// 9. PDF + backup
const [pdf] = await Promise.all([p.waitForEvent("download"), p.click("text=Export as PDF")]); R.pdf = pdf.suggestedFilename();
await p.click('[data-testid="main-menu-trigger"]');
const [bk] = await Promise.all([p.waitForEvent("download"), p.click("text=Export all canvases")]); const bkPath = `${SHOTS}/backup.json`; await bk.saveAs(bkPath);
// 10. Share dialog -> serverless shareable link, opened in a fresh browser lands in a new canvas
await p.locator(".collab-button").first().click(); await settle(p, 400);
R.shareDialogHasCollab = await p.locator("text=Start session").count();
await p.click("text=Export to Link"); await settle(p, 1500);
const link = await p.locator(".ShareableLinkDialog input").first().inputValue().catch(() => "none");
R.shareLinkOk = link.includes("#share=");
await p.screenshot({ path: `${SHOTS}/f7-share.png` });
await p.keyboard.press("Escape");
if (R.shareLinkOk) {
  const [c2, q] = await mk(); await q.goto(link); await ready(q); await settle(q, 1500);
  R.sharedOpened = { tabs: await q.locator(".ec-tab").allInnerTexts().then((a) => a.map((x) => x.split("\n")[0])), elements: await working(q), hashCleared: !(await q.evaluate(() => location.hash)) };
  await c2.close();
}
// 11. restore from backup after wiping
await p.evaluate(() => { localStorage.clear(); indexedDB.deleteDatabase("excalidraw-cracked-db"); });
await p.reload(); await ready(p); await settle(p);
await p.click('[data-testid="main-menu-trigger"]');
const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.click("text=Import backup")]);
await chooser.setFiles(bkPath); await settle(p, 500);
R.restoreDialog = (await p.locator(".confirm-dialog").innerText().catch(() => "none")).split("\n")[0];
await p.click(".confirm-dialog >> text=Confirm"); await settle(p, 1500);
R.restored = { tabs: await p.locator(".ec-tab").count(), group: await p.locator(".ec-group__name").allInnerTexts(), activeElements: await working(p) };
// 12. dark theme reaches the sidebar
await p.keyboard.press("Alt+Shift+d"); await settle(p, 500);
R.darkSidebar = await p.locator(".ec-sidebar--dark").count();
await p.screenshot({ path: `${SHOTS}/f9-dark.png` });
await ctx.close();
// 13. narrower window keeps desktop layout
{ const [c, q] = await mk({ viewport: { width: 1000, height: 760 } }); await q.goto(URL); await ready(q); await settle(q);
  R.phoneUIat1000 = await q.locator(".App-bottom-bar").count(); await q.screenshot({ path: `${SHOTS}/f10-1000.png` }); await c.close(); }
await b.close();
console.log(JSON.stringify(R, null, 1));
console.log("errors", JSON.stringify(errs));
