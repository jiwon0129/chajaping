// 찾아PING E2E 테스트 설정 — `npm test`
// 앱을 데모 모드(로컬 저장, 가짜 AI)로 띄워 검사하므로 운영 데이터에 영향이 없다.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.js",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "test-results/html" }]],
  outputDir: "test-results/artifacts",
  use: {
    baseURL: "http://localhost:4173",
    ...devices["Pixel 7"],
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    geolocation: { latitude: 37.4600, longitude: 126.9520 },
    permissions: ["geolocation"],
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [{ name: "mobile-chromium" }],
  webServer: { command: "node tests/serve.mjs", url: "http://localhost:4173/index.html", reuseExistingServer: !process.env.CI },
});
