// 사용법 안내(첫 접속 코치마크)·상황별 팁 테스트 (데모 모드)
import { test, expect } from "@playwright/test";
import { openDemo } from "./helpers.js";

const card = page => page.locator(".tour-card");

test("첫 접속: 안내가 뜨고 끝까지 넘기면 다시 안 뜬다, 닉네임은 그 뒤에 묻는다", async ({ page }) => {
  const errors = await openDemo(page, { tour: true });
  await expect(card(page)).toContainText("환영", { timeout: 8000 });
  await page.click('[data-t="next"]');                         // 사용법 보기
  await expect(card(page)).toContainText("내 주변 핑");
  await expect(card(page)).toContainText("1 / 7");
  await page.click('[data-t="next"]');
  await expect(card(page)).toContainText("필터");
  await page.click('[data-t="next"]');
  await expect(card(page)).toContainText("핑 올리기");
  await expect(page.locator("#dialBtn")).toHaveAttribute("aria-expanded", "true");
  await page.click('[data-t="next"]');
  await expect(card(page)).toContainText("AI 매칭 알림");
  await expect(page.locator("#dialBtn")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".tour-demo")).toContainText("예시");
  await page.click('[data-t="next"]');
  await expect(page.locator(".tour-demo")).toHaveCount(0);
  await expect(card(page)).toContainText("이동 경로");
  await expect(page.locator(".tour-route-tag")).toHaveCount(3);
  await page.click('[data-t="prev"]');                         // 이전도 동작
  await expect(card(page)).toContainText("AI 매칭 알림");
  await expect(page.locator(".tour-route-tag")).toHaveCount(0);
  await page.click('[data-t="next"]');
  await expect(card(page)).toContainText("이동 경로");
  await page.click('[data-t="next"]');
  await expect(card(page)).toContainText("랭킹");
  await expect(page.locator(".tour-route-tag")).toHaveCount(0);
  await page.click('[data-t="next"]');
  await expect(card(page)).toContainText("다시 볼 수 있어요");
  await page.click('[data-t="next"]');                         // 시작하기
  await expect(page.locator(".tour")).toHaveCount(0);
  await expect(page.locator("#s-map")).toHaveClass(/on/);
  await expect(page.locator("#nk")).toBeVisible();             // 닉네임은 안내가 끝난 뒤
  await page.fill("#nk", "테스트곰"); await page.click("#nkOk");
  // 예시 데이터가 저장되지 않았는지
  const saved = await page.evaluate(() => localStorage.getItem("cp_demo") || "");
  expect(saved).not.toContain("갈색 반지갑");
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(page.locator(".tour")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("건너뛰기·X로 닫아도 다시 안 뜨고, 마이 탭에서 다시 볼 수 있다", async ({ page }) => {
  await openDemo(page, { tour: true });
  await expect(card(page)).toContainText("환영", { timeout: 8000 });
  await page.click('[data-t="skip"]');
  await expect(page.locator(".tour")).toHaveCount(0);
  await page.fill("#nk", "테스트곰"); await page.click("#nkOk");
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(page.locator(".tour")).toHaveCount(0);
  await page.click('#tabs button[data-s="s-me"]');
  await page.click("#tourReplay");
  await expect(card(page)).toContainText("환영");
  await page.click('[data-t="next"]');
  await page.click('[data-t="close"]');
  await expect(page.locator(".tour")).toHaveCount(0);
});

test("상황별 팁: 분실핑 사례금 칸을 처음 보면 한 번만 안내한다", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cp_tour_done", "1")); // 첫 안내는 이미 본 사용자
  await openDemo(page, { tour: true });
  await page.fill("#nk", "테스트곰"); await page.click("#nkOk");
  await page.click("#dialBtn"); await page.click("#fabLost");
  await page.locator("#pReward").scrollIntoViewIfNeeded();
  await expect(card(page)).toContainText("사례금", { timeout: 5000 });
  await page.click('[data-t="next"]');
  await expect(page.locator(".tour")).toHaveCount(0);
  await page.locator("#pTitle").scrollIntoViewIfNeeded();
  await page.locator("#pReward").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  await expect(page.locator(".tour")).toHaveCount(0);
});
