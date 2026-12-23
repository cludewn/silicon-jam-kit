import assert from "node:assert/strict";
import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import process from "node:process";
import { chromium } from "playwright";

async function checkPage(page, title) {
  assert.equal(await page.title(), title);
  assert.equal(await page.locator("head title").textContent(), title);
  assert.equal(await page.locator("h1").textContent(), title);
  assert.equal(
    await page
      .locator('head meta[property="og:title"]')
      .getAttribute("content"),
    title,
  );
}

export async function verifySite(output, base, rows) {
  const pages = new Map([[base, "SSG probe"]]);
  for (const [collection, id, title] of rows) {
    pages.set(`${base}${collection}/${id}/`, title);
  }

  // Serve an exact static mount with directory indexes and no SPA rewrites.
  const files = new Map();
  for (const url of pages.keys()) {
    files.set(
      url,
      await readFile(join(output, url.slice(base.length), "index.html")),
    );
  }
  for (const file of await readdir(join(output, "assets"))) {
    files.set(
      base + "assets/" + file,
      await readFile(join(output, "assets", file)),
    );
  }
  const types = {
    ".js": "text/javascript",
    ".css": "text/css",
    "": "text/html; charset=utf-8",
  };
  const server = createServer(({ url }, response) => {
    if (!files.has(url)) return response.writeHead(404).end();
    response
      .writeHead(200, { "Content-Type": types[extname(url)] })
      .end(files.get(url));
  });

  const browser = await chromium.launch();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const errors = [];
    for (const javaScriptEnabled of [false, true]) {
      const page = await browser.newPage({ javaScriptEnabled });
      page.setDefaultTimeout(5000);
      await page.route("**/*", (route) => {
        const url = route.request().url();
        if (url.startsWith(origin + base)) return route.continue();
        errors.push(url);
        return route.abort();
      });
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (["error", "warning"].includes(message.type()))
          errors.push(message.text());
      });
      page.on("response", (response) => {
        if (!response.ok()) errors.push(response.url());
      });
      page.on("requestfailed", (request) => {
        // Chromium blocks modulepreloads by policy when JS is disabled.
        const url = request.url();
        const reason = request.failure()?.errorText;
        if (
          !javaScriptEnabled &&
          reason === "csp" &&
          url.startsWith(origin + base + "assets/") &&
          url.endsWith(".js")
        )
          return;
        errors.push({ url, reason });
      });
      for (const [url, title] of pages) {
        const response = await page.goto(origin + url);
        assert.equal(response.status(), 200);
        await checkPage(page, title);
        const hrefs = await page
          .locator("a")
          .evaluateAll((links) =>
            links.map((link) => link.getAttribute("href")),
          );
        assert.deepEqual(
          hrefs,
          url === base ? [...pages.keys()].slice(1) : [base],
        );
        for (const rel of ["stylesheet", "modulepreload"]) {
          const links = await page.locator(`link[rel="${rel}"]`).all();
          assert.ok(links.length);
          for (const link of links) {
            const href = await link.getAttribute("href");
            assert.ok(
              href.startsWith(base + "assets/") && files.has(href),
              href,
            );
          }
        }
        if (javaScriptEnabled) {
          for (const reload of [false, true]) {
            if (reload) await page.reload();
            await page.getByRole("button", { name: "Clicks: 0" }).click();
            await page.getByRole("button", { name: "Clicks: 1" }).waitFor();
            await checkPage(page, title);
          }
          if (url !== base) {
            await page.getByRole("link", { name: "SSG probe" }).click();
            await page.waitForURL(origin + base);
            await page
              .getByRole("heading", { name: "SSG probe", exact: true })
              .waitFor();
            await checkPage(page, "SSG probe");
            await page.getByRole("link", { name: title, exact: true }).click();
            await page.waitForURL(origin + url);
            await page
              .getByRole("heading", { name: title, exact: true })
              .waitFor();
            await checkPage(page, title);
            assert.equal(
              await page.getByRole("button").textContent(),
              "Clicks: 1",
            );
          }
        }
        assert.deepEqual(errors, []);
        process.stdout.write(
          `Chromium ${browser.version()} JS=${javaScriptEnabled} ${url} OK\n`,
        );
      }
      await page.close();
    }
  } finally {
    server.close();
    await browser.close();
  }
}
