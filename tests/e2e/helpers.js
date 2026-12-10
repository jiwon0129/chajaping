// 공통: 외부 요청을 모두 막고(운영 서버 보호), 데모 설정·로컬 Leaflet을 주입한다.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const leafletDir = dirname(require.resolve("leaflet/dist/leaflet.js"));
const demoConfig = readFileSync(new URL("../fixtures/demo-config.js", import.meta.url), "utf8");
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8ffff3f0005fe02fea7d6a9d40000000049454e44ae426082", "hex");

export async function openDemo(page, { nick = "테스트곰", tour = false } = {}) {
  const errors = [];
  // 사용법 안내(코치마크)는 다른 테스트의 클릭을 가리므로 기본으로 끈다. 안내 자체를 시험할 때만 tour: true
  if (!tour) await page.addInitScript(() => { try { localStorage.setItem("cp_tour_off", "1"); } catch {} });
  page.on("pageerror", e => errors.push(String(e)));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });

  await page.route("**/*", async route => {
    const url = route.request().url();
    if (url.startsWith("http://localhost")) {
      if (url.includes("/config.js")) return route.fulfill({ body: demoConfig, contentType: "text/javascript" });
      return route.continue();
    }
    if (url.includes("unpkg.com/leaflet")) {
      const f = url.endsWith(".js") ? "leaflet.js" : "leaflet.css";
      return route.fulfill({ path: join(leafletDir, f), contentType: f.endsWith(".js") ? "text/javascript" : "text/css" });
    }
    if (/tile|\.png(\?|$)/.test(url)) return route.fulfill({ body: PNG, contentType: "image/png" });
    if (url.includes("pretendard")) return route.fulfill({ body: "", contentType: "text/css" });
    // 그 밖의 외부 요청(Supabase, Gemini, 카카오, esm.sh 등)은 전부 차단
    return route.abort();
  });

  await page.goto("/index.html");
  if (tour) return errors;
  const nk = page.locator("#nk");
  if (await nk.isVisible({ timeout: 3000 }).catch(() => false)) {
    await nk.fill(nick);
    await page.click("#nkOk");
  }
  return errors;
}
