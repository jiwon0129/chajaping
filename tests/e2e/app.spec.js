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
