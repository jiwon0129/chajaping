// 찾아PING 핵심 흐름 테스트 (데모 모드)
import { test, expect } from "@playwright/test";
import { openDemo } from "./helpers.js";

test("첫 화면: 오류 없이 열리고 로고·데모 배너·핀이 보인다", async ({ page }) => {
  const errors = await openDemo(page);
  await expect(page.locator(".brand .wordmark")).toBeVisible();
  const logo = await page.locator(".brand .wordmark").evaluate(img => img.complete && img.naturalWidth > 0);
  expect(logo, "로고 SVG가 로드돼야 함").toBe(true);
  await expect(page.locator("#modeBanner")).toContainText("데모 모드");
  await expect(page.locator(".pin").first()).toBeVisible();
  expect(await page.locator(".pin").count()).toBeGreaterThanOrEqual(7);
  expect(errors, "콘솔/페이지 오류가 없어야 함").toEqual([]);
});

test("등록 버튼(스피드 다이얼)이 열리고 닫힌다", async ({ page }) => {
  await openDemo(page);
  const dial = page.locator("#dialBtn");
  await expect(dial).toHaveAttribute("aria-expanded", "false");
  await dial.click();
  await expect(dial).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#fabSight")).toBeVisible();
  await expect(page.locator("#fabLost")).toBeVisible();
  await page.locator("#dialScrim").click({ position: { x: 20, y: 20 } });
  await expect(dial).toHaveAttribute("aria-expanded", "false");
});

test("분실/목격 필터가 핀 수를 바꾼다", async ({ page }) => {
  await openDemo(page);
  const all = await page.locator(".pin").count();
  await page.click('#typeSeg button[data-v="lost"]');
  await expect.poll(() => page.locator(".pin.sight").count()).toBe(0);
  expect(await page.locator(".pin.lost").count()).toBeGreaterThan(0);
  await page.click('#typeSeg button[data-v="all"]');
  await expect.poll(() => page.locator(".pin").count()).toBe(all);
});

test("목격핑 등록 → AI 매칭 알림 → 매칭 카드 → 채팅까지 이어진다", async ({ page }) => {
  const errors = await openDemo(page);
  await page.click("#dialBtn");
  await page.click("#fabSight");
  await page.setInputFiles("#fileInput", "tests/fixtures/wallet.jpg");
  // 데모 AI 분석이 끝난 뒤(안내 문구가 뜬 뒤) 직접 입력 — 분석 중에는 등록이 막힌다
  await expect(page.locator("#sheetRoot")).toContainText("실제 AI 분석은 꺼져 있어요", { timeout: 10_000 });
  await page.locator('#pc .chip[data-v="지갑"]').click();
  await page.locator('#po .chip[data-v="갈색"]').click();
  await page.locator("#pSubmit").scrollIntoViewIfNeeded();
  await page.click("#pSubmit");

  const island = page.locator("#island");
  await expect(island).toBeVisible({ timeout: 10_000 });
  await island.locator('button[data-a="open"]').click();

  const matches = page.locator("#dMatches");
  await expect(matches).toContainText("AI 유사도");
  await expect(matches.locator('button[data-act="chat"]').first()).toBeVisible();
  await expect(matches).toContainText("이 매칭이 맞나요?");

  await matches.locator('button[data-act="chat"]').first().click();
  await page.fill("#cmpIn", "테스트 메시지예요");
  await page.click("#cmp button");
  await expect(page.locator("#sheetRoot")).toContainText("테스트 메시지예요");
  expect(errors).toEqual([]);
});

test("하단 탭 4개가 모두 열린다", async ({ page }) => {
  await openDemo(page);
  for (const [id, text] of [["s-feed", "찾아요 게시판"], ["s-chat", "채팅"], ["s-me", "마이"], ["s-map", null]]) {
    await page.click(`#tabs button[data-s="${id}"]`);
    await expect(page.locator(`#${id}`)).toHaveClass(/on/);
    if (text) await expect(page.locator(`#${id} h2`)).toContainText(text);
  }
  await page.click('#tabs button[data-s="s-feed"]');
  await expect(page.locator("#feedList")).toContainText("갈색 가죽 반지갑");
});

test("작은 화면(360px)에서도 헤더·등록 버튼이 잘리지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openDemo(page);
  for (const sel of [".brand", "#bellBtn", "#dialBtn", "#tabs"]) {
    const box = await page.locator(sel).boundingBox();
    expect(box, sel).not.toBeNull();
    expect(box.x, `${sel} 왼쪽`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${sel} 오른쪽`).toBeLessThanOrEqual(360);
  }
});

test("분실핑 '찾았어요' → 도와준 목격핑 고르기 → 둘 다 지도에서 정리 → 되돌리기", async ({ page }) => {
  await openDemo(page);
  // 목격핑을 올려 예시 분실핑(갈색 지갑)과 매칭시킨다
  await page.click("#dialBtn"); await page.click("#fabSight");
  await page.setInputFiles("#fileInput", "tests/fixtures/wallet.jpg");
  await expect(page.locator("#sheetRoot")).toContainText("실제 AI 분석은 꺼져 있어요", { timeout: 10_000 });
  await page.locator('#pc .chip[data-v="지갑"]').click(); await page.locator('#po .chip[data-v="갈색"]').click();
  await page.fill("#pTitle", "벤치 위 갈색 지갑");
  await page.click("#pSubmit");
  await expect(page.locator("#island")).toBeVisible({ timeout: 10_000 });
  const pinsBefore = await page.locator(".pin").count();

  // 데모에서는 예시 분실핑 주인을 나로 바꿔 '찾았어요'를 누를 수 있게 한다
  await page.evaluate(() => {
    const k = "cp_demo"; const db = JSON.parse(localStorage.getItem(k)); const lost = db.pings.find(p => p.type === "lost" && p.category === "지갑");
    lost.owner_id = db.me; localStorage.setItem(k, JSON.stringify(db));
  });
  await page.reload();
  await page.click('#tabs button[data-s="s-feed"]');
  await page.locator("#feedList").getByText("갈색 가죽 반지갑").click();
  await page.locator("#dDone").click();
  await expect(page.locator("#sheetRoot")).toContainText("어떻게 찾았나요?");
  await page.locator("[data-found]").first().click();
  await expect(page.locator(".toast")).toContainText("찾은 걸로 표시했어요");
  await page.click('#tabs button[data-s="s-map"]');
  await expect.poll(() => page.locator(".pin").count()).toBe(pinsBefore - 2); // 분실핑 + 도와준 목격핑

  await page.click('#tabs button[data-s="s-me"]');
  await page.locator("#myList .row", { hasText: "갈색 가죽 반지갑" }).click();
  await page.locator("#dReopen").click();
  await expect(page.locator(".toast")).toContainText("다시 열었어요");
  await page.click('#tabs button[data-s="s-map"]');
  await expect.poll(() => page.locator(".pin").count()).toBe(pinsBefore);
});

test("목격핑 '주인에게 전달했어요' 후 알림의 되돌리기로 복구", async ({ page }) => {
  await openDemo(page);
  await page.click("#dialBtn"); await page.click("#fabSight");
  await page.setInputFiles("#fileInput", "tests/fixtures/wallet.jpg");
  await expect(page.locator("#sheetRoot")).toContainText("실제 AI 분석은 꺼져 있어요", { timeout: 10_000 });
  await page.locator('#pc .chip[data-v="우산"]').click(); await page.locator('#po .chip[data-v="빨강"]').click();
  await page.fill("#pTitle", "빨간 우산 테스트");
  await page.click("#pSubmit");
  await page.waitForTimeout(1500);
  const before = await page.locator(".pin").count();
  await page.click('#tabs button[data-s="s-me"]');
  await page.locator("#myList .row", { hasText: "빨간 우산 테스트" }).click();
  await expect(page.locator("#dDone")).toContainText("주인에게 전달했어요");
  await page.locator("#dDone").click();
  await page.click('#tabs button[data-s="s-map"]');
  await expect.poll(() => page.locator(".pin").count()).toBe(before - 1);
  await page.locator(".toast button", { hasText: "되돌리기" }).click();
  await expect.poll(() => page.locator(".pin").count()).toBe(before);
});

test("아래 카드를 넘기면 그 핑이 강조되고 지도가 그쪽으로 이동한다", async ({ page }) => {
  await openDemo(page);
  const cards = page.locator("#cards .mini[data-id]");
  expect(await cards.count()).toBeGreaterThan(1);
  const mapPane = page.locator(".leaflet-map-pane");
  const before = await mapPane.getAttribute("style");
  const secondId = await cards.nth(1).getAttribute("data-id");
  await cards.nth(1).scrollIntoViewIfNeeded();
  await page.locator("#cards").evaluate((el, i) => { const c = el.querySelectorAll(".mini[data-id]")[i]; el.scrollTo({ left: c.offsetLeft - (el.clientWidth - c.offsetWidth) / 2 }); }, 1);
  await expect(page.locator(`.pin.sel[data-pin="${secondId}"]`)).toHaveCount(1, { timeout: 5000 });
  await expect.poll(() => mapPane.getAttribute("style")).not.toBe(before);
  // 지도가 움직인 뒤에도 카드 순서가 그대로여야 한다(넘기던 카드가 튀지 않게)
  await page.waitForTimeout(800);
  expect(await cards.nth(1).getAttribute("data-id")).toBe(secondId);
});

test("분실핑 등록 화면에 '찾는 범위'가 있고 기본은 동네(1km), 상세에 표시된다", async ({ page }) => {
  await openDemo(page);
  await page.click("#dialBtn"); await page.click("#fabLost");
  await expect(page.locator("#pr .chip.on")).toContainText("동네");
  await page.setInputFiles("#fileInput", "tests/fixtures/wallet.jpg");
  await expect(page.locator("#sheetRoot")).toContainText("실제 AI 분석은 꺼져 있어요", { timeout: 10_000 });
  await page.locator('#pc .chip[data-v="열쇠"]').click(); await page.locator('#po .chip[data-v="은색"]').click();
  await page.locator('#pr .chip[data-v="3000"]').click();
  await page.fill("#pTitle", "곰돌이 키링 열쇠");
  await page.click("#pSubmit");
  await page.waitForTimeout(1200);
  await page.click('#tabs button[data-s="s-me"]');
  await page.locator("#myList .row", { hasText: "곰돌이 키링 열쇠" }).click();
  await expect(page.locator("#sheetRoot")).toContainText("찾는 범위");
  await expect(page.locator("#sheetRoot")).toContainText("넓게 · 3km");
});

test("찾는 범위를 바꾸면 작은 지도의 원과 '걸어서 약 N분' 안내가 바뀐다", async ({ page }) => {
  const errors = await openDemo(page);
  await page.click("#dialBtn"); await page.click("#fabLost");
  const mapBox = page.locator("#pRangeMap");
  await expect(mapBox.locator("path.leaflet-interactive")).toHaveCount(1, { timeout: 5000 });
  await expect(page.locator("#prWalk")).toContainText("1km · 걸어서 약 15분");
  // 원이 작은 지도 안에 들어와 보이는지 (지도가 원에 맞춰짐)
  const fits = () => mapBox.evaluate(box => { const b = box.getBoundingClientRect(), c = box.querySelector("path.leaflet-interactive").getBoundingClientRect();
    return c.width > 40 && c.left >= b.left - 2 && c.right <= b.right + 2 && c.top >= b.top - 2 && c.bottom <= b.bottom + 2; });
  await expect.poll(fits).toBe(true);
  await page.locator('#pr .chip[data-v="300"]').click();
  await expect(page.locator("#prWalk")).toContainText("300m · 걸어서 약 5분");
  await expect(mapBox.locator("path.leaflet-interactive")).toHaveCount(1);
  await expect.poll(fits).toBe(true);
  expect(errors).toEqual([]);
});

test("분실핑 상세에 찾는 범위 지도가 보이고, 분실 카드로 넘기면 큰 지도에 범위 원이 그려진다", async ({ page }) => {
  await openDemo(page);
  await page.click('#tabs button[data-s="s-feed"]');
  await page.locator("#feedList").getByText("갈색 가죽 반지갑").click();
  await expect(page.locator("#dRangeMap path.leaflet-interactive")).toHaveCount(1, { timeout: 5000 });
  await expect(page.locator("#sheetRoot")).toContainText("기본 범위");
  await page.locator("#veil .close").click();
  await page.click('#tabs button[data-s="s-map"]');
  const idx = await page.locator("#cards .mini[data-id]").evaluateAll(els => els.findIndex((e, i) => i > 0 && e.querySelector(".tag.lost, .lost")));
  test.skip(idx < 1, "두 번째 이후에 분실 카드가 없음");
  await page.locator("#cards").evaluate((el, i) => { const c = el.querySelectorAll(".mini[data-id]")[i]; el.scrollTo({ left: c.offsetLeft - (el.clientWidth - c.offsetWidth) / 2 }); }, idx);
  await expect(page.locator("#map path.leaflet-interactive")).toHaveCount(1, { timeout: 5000 });
});
