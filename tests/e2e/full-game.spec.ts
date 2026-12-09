// Full pilot game: host, public screen and two teams in separate browser sessions.
import { DatabaseSync } from "node:sqlite";
import { expect, test, devices, type Page } from "@playwright/test";

const PASSWORD = "test-lozinka";
const dbCount = (sql: string, ...args: (string | number)[]) => {
  const d = new DatabaseSync("data-test/kviz.sqlite", { readOnly: true });
  try {
    return Number((d.prepare(sql).get(...args) as { n: number }).n);
  } finally {
    d.close();
  }
};

/** The joker takes two taps on the phone: "Igraj džoker", then the confirmation. */
async function playJoker(p: Page) {
  await p.getByRole("button", { name: /Igraj džoker/ }).click();
  await p.getByRole("button", { name: "Da, igraj džoker" }).click();
}

async function goStep(host: Page, label: string | RegExp) {
  const nav = host.getByRole("navigation", { name: "Tok kviza" });
  // Section groups are collapsible: open them all so every step is reachable.
  const closed = nav.getByRole("button", { name: "Prikaži korake" });
  while ((await closed.count()) > 0) await closed.first().click();
  const target = nav.getByRole("button", { name: label }).first();
  // A section name works like an accordion: on an open section the first click only folds it.
  if ((await target.getAttribute("aria-expanded")) === "true") {
    await target.click();
    await expect(target).toHaveAttribute("aria-expanded", "false");
  }
  await target.click();
  const confirmJump = host.getByRole("button", { name: "Pređi na ovaj korak" });
  if (await confirmJump.isVisible()) await confirmJump.click();
  await expect(nav.locator('[aria-current="step"]')).toHaveAccessibleName(label);
}

test("pilot izdanje od početka do kraja", async ({ browser }) => {
  // ---------- Host ----------
  const hostCtx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const host = await hostCtx.newPage();
  host.on("dialog", (d) => void d.accept());
  await host.goto("/host");
  await host.getByLabel("Lozinka voditelja").fill(PASSWORD);
  await host.getByRole("button", { name: "Prijavi se" }).click();
  // The pilot is "90. kviz"; other editions may be imported in data-test as well.
  const editionRow = host.locator("li", { hasText: "Kviz na slovo · 90. kviz" }).filter({ has: host.getByRole("button", { name: "Uvezi ponovo" }) });
  await expect(editionRow).toBeVisible();
  await expect(host.getByText(/mart 2020/)).toHaveCount(0); // quiz dates are never shown

  // Re-import through the UI must not create duplicates.
  const before = {
    q: dbCount("SELECT COUNT(*) n FROM questions"),
    m: dbCount("SELECT COUNT(*) n FROM media"),
    e: dbCount("SELECT COUNT(*) n FROM editions"),
  };
  await editionRow.getByRole("button", { name: "Uvezi ponovo" }).click();
  await expect(host.getByRole("status")).toContainText("Ponovo uvezeno", { timeout: 30_000 }); // a full re-import takes a few seconds
  expect(dbCount("SELECT COUNT(*) n FROM questions")).toBe(before.q);
  expect(dbCount("SELECT COUNT(*) n FROM media")).toBe(before.m);
  expect(dbCount("SELECT COUNT(*) n FROM editions")).toBe(before.e);
  expect(dbCount("SELECT COUNT(*) n FROM questions WHERE edition_id=(SELECT id FROM editions WHERE number='90')")).toBe(84); // 82 questions + 2 example slides

  await host.locator("li", { has: host.getByRole("heading", { name: "90. kviz" }) }).getByRole("button", { name: "Otvori sobu" }).click();
  await host.waitForURL(/\/host\/soba\/[A-Z]{4}/);
  const code = /soba\/([A-Z]{4})/.exec(host.url())![1]!;

  // ---------- Public screen ----------
  const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const tv = await tvCtx.newPage();
  await tv.goto(`/tv/${code}`);
  await tv.getByRole("button", { name: /Uključi ekran/ }).click();
  await expect(tv.getByText("Skenirajte kod")).toBeVisible();

  // ---------- Two teams, separate sessions ----------
  const phone = devices["Pixel 7"];
  const aCtx = await browser.newContext({ ...phone });
  const bCtx = await browser.newContext({ ...phone });
  const a = await aCtx.newPage();
  const b = await bCtx.newPage();
  for (const [p, name] of [[a, "Kala"], [b, "Bagra"]] as const) {
    await p.goto(`/p/${code}`);
    await p.getByLabel("Naziv ekipe").fill(name);
    await p.getByRole("button", { name: "Uđi u sobu" }).click();
    await expect(p.getByText("Spremni ste!")).toBeVisible();
  }
  await expect(tv.getByRole("list", { name: "Ekipe u sobi" }).getByRole("listitem")).toHaveText(["Kala", "Bagra"]);

  // Players cannot read host data or unrevealed media.
  expect((await a.request.get("/api/editions/1")).status()).toBe(401);
  expect((await a.request.get(`/api/rooms/${code}/media/1`)).status()).toBe(403);

  // Default flow: every section's questions first, all answers at the end.
  const flowText = (await host.getByRole("navigation", { name: "Tok kviza" }).textContent()) ?? "";
  expect(flowText.indexOf("Rešenja")).toBeGreaterThan(flowText.indexOf("SPORT"));
  // This scenario walks the per-section flow.
  await host.getByRole("button", { name: "Pravila" }).click();
  await host.getByLabel("Kada idu rešenja").selectOption("section");
  // Short countdown to see the automatic move to the next question, and the "+15 s" extension.
  const secs = host.getByLabel("Vreme po pitanju u sekundama (0 = isključeno)");
  await secs.fill("5");
  await secs.blur();
  await expect(host.getByLabel("Po isteku vremena automatski prikaži sledeće pitanje")).toBeChecked();
  await host.getByRole("button", { name: "Bodovanje" }).click();
  await goStep(host, "Oblast: OPŠTE ZNANJE");
  await goStep(host, /^1\. KAKO KOLOKVIJALNO/);
  await host.getByRole("button", { name: "Produži vreme 15 sekundi" }).click();
  await expect(a.getByLabel(/Preostalo vreme (1\d|20) sekundi/)).toBeVisible();
  await host.getByRole("button", { name: "Zaustavi vreme" }).click();
  await expect(a.getByLabel(/Preostalo vreme/)).toHaveCount(0);
  await goStep(host, /^1\. KAKO KOLOKVIJALNO/);
  await expect(host.getByRole("navigation", { name: "Tok kviza" }).locator('[aria-current="step"]')).toHaveAccessibleName(/^2\./, { timeout: 10_000 });
  await expect(tv.getByText(/KAKO KOLOKVIJALNO ZOVEMO/)).toHaveCount(0);
  // Back to the normal pace, without auto-advance, for the rest of the scenario.
  await host.getByRole("button", { name: "Pravila" }).click();
  await secs.fill("30");
  await secs.blur();
  const autoAdv = host.getByLabel("Po isteku vremena automatski prikaži sledeće pitanje");
  await autoAdv.click();
  await expect(autoAdv).not.toBeChecked();
  await host.getByRole("button", { name: "Bodovanje" }).click();

  // ---------- First half: Opšte znanje, question 1 ----------
  await goStep(host, /^1\. KAKO KOLOKVIJALNO/);
  await expect(tv.getByText(/KAKO KOLOKVIJALNO ZOVEMO/)).toBeVisible();
  await expect(a.getByText(/KAKO KOLOKVIJALNO ZOVEMO/)).toBeVisible();
  await tv.screenshot({ path: "test-results/tv-question.png" });
  // Answer is not on the phone before it is revealed.
  await expect(a.locator("body")).not.toContainText("PLEMENITI GASOVI");

  const aQ1 = a.getByRole("region", { name: "Pitanje 1" });
  const bQ1 = b.getByRole("region", { name: "Pitanje 1" });
  const aInput = aQ1.getByPlaceholder("Vaš odgovor");
  await aInput.fill("Inertni gasovi");
  await aQ1.getByRole("button", { name: "Pošalji" }).click();
  await expect(aQ1.getByText(/Primljeno u/)).toBeVisible();
  await aInput.fill("Plemeniti gasovi");
  await aQ1.getByRole("button", { name: "Izmeni" }).click();
  await expect(aQ1.getByText(/izmena 1/)).toBeVisible();
  // Same answer again: no new row, no new revision.
  await aQ1.getByRole("button", { name: "Izmeni" }).click();
  await expect(aQ1.getByText(/izmena 1/)).toBeVisible();

  await bQ1.getByPlaceholder("Vaš odgovor").fill("Inertni");
  await bQ1.getByRole("button", { name: "Pošalji" }).click();
  await expect(bQ1.getByText(/Primljeno u/)).toBeVisible();
  expect(dbCount("SELECT COUNT(*) n FROM answers WHERE room_id=(SELECT id FROM rooms WHERE code=?)", code)).toBe(2);

  // Team A refreshes: same room, same team, saved answer is back.
  await a.reload();
  await expect(a.getByText("Kala").first()).toBeVisible();
  await expect(a.getByPlaceholder("Vaš odgovor").first()).toHaveValue("Plemeniti gasovi");

  // ---------- Question with video (Q10) ----------
  await goStep(host, /^10\. KAKO SE ZOVE NAGRAĐIVANI/);
  // Every question starts its own 30 s countdown (on TV and phones).
  await expect(host.getByRole("button", { name: "Zaustavi vreme" })).toBeVisible();
  await expect(a.getByLabel(/Preostalo vreme (2\d|30) sekundi/)).toBeVisible();
  await host.getByRole("button", { name: "Pusti na TV-u" }).click();
  const video = tv.locator("video");
  await expect(video).toHaveCount(1);
  const src = await video.getAttribute("src");
  expect((await tv.request.get(src!, { headers: { Range: "bytes=0-99" } })).status()).toBe(206);
  await host.getByRole("button", { name: "Zaustavi na TV-u", exact: true }).click();
  await expect(video).toHaveCount(0);

  // Page keys scroll the host page; they must never move the game.
  await host.keyboard.press("PageUp");
  await expect(host.getByRole("navigation", { name: "Tok kviza" }).locator('[aria-current="step"]')).toHaveAccessibleName(/^10\. KAKO SE ZOVE NAGRAĐIVANI/);
  // Stepping back far: the host is told where the game was and can return in one click.
  await goStep(host, /^1\. KAKO KOLOKVIJALNO/);
  await expect(host.getByRole("status").filter({ hasText: "Vratili ste se unazad" })).toContainText("10. KAKO SE ZOVE NAGRAĐIVANI");
  await host.getByRole("button", { name: "Vrati se tamo" }).click();
  await expect(host.getByRole("navigation", { name: "Tok kviza" }).locator('[aria-current="step"]')).toHaveAccessibleName(/^10\. KAKO SE ZOVE NAGRAĐIVANI/);

  // ---------- Lock, automatic suggestion, reveal ----------
  await goStep(host, "Zaključaj predaju: OPŠTE ZNANJE");
  await expect(tv.getByText("Predaja je zaključana")).toBeVisible();
  await expect(a.getByText(/Predaja za ovu oblast je zaključana/)).toBeVisible();
  await expect(a.getByPlaceholder("Bez odgovora").first()).toBeDisabled();
  expect(dbCount("SELECT COUNT(*) n FROM scores WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND source='auto' AND base=1", code)).toBe(1); // Kala, exact match

  await goStep(host, "Rešenje 1: PLEMENITI GASOVI");
  await expect(tv.getByText("Pogodili:")).toBeVisible();
  await expect(tv.getByText("PLEMENITI GASOVI")).toBeVisible();
  await expect(a.getByText("PLEMENITI GASOVI")).toBeVisible();

  // Manual decision for Bagra ("Inertni" — host gives half a point, then corrects to 0.5 → 0 → 0.5).
  // The card under "Dalje" (current question); the same card is also in the "Bodovanje" tab.
  const score = host.locator("article", { hasText: "KAKO KOLOKVIJALNO" }).first().locator("li", { hasText: "Bagra" });
  // A wrong answer is scored 0 automatically when the section locks.
  await expect(score.getByRole("button", { name: "0", exact: true })).toHaveAttribute("aria-pressed", "true");
  await score.getByRole("button", { name: "0,5", exact: true }).click();
  await expect(score.getByRole("button", { name: "0,5", exact: true })).toHaveAttribute("aria-pressed", "true");
  await score.getByRole("button", { name: "0", exact: true }).click();
  await expect(score.getByRole("button", { name: "0", exact: true })).toHaveAttribute("aria-pressed", "true");
  await score.getByRole("button", { name: "0,5", exact: true }).click();
  await expect(score.getByRole("button", { name: "0,5", exact: true })).toHaveAttribute("aria-pressed", "true");

  // ---------- Rebus (image attached from the next slide) ----------
  await goStep(host, "Oblast: MOZGALICE");
  // Bagra plays its only joker already in the first half (no points there, so the totals stay the same).
  await expect(b.getByText(/Imate jedan džoker za celu partiju/)).toBeVisible();
  await playJoker(b);
  await expect(b.getByText(/Džoker je na ovoj oblasti/)).toBeVisible();
  // A played joker is final for the team: no way to take it back from the phone.
  await expect(b.getByRole("button", { name: "Povuci" })).toHaveCount(0);
  // The "indirekt" example stays available on the phone after the host moves on.
  await goStep(host, /^Slajd: INDIREKT PRIMER/);
  await goStep(host, /^2\. REBUS/);
  await a.getByText("Kako se rešava indirekt? (primer)").click();
  await expect(a.getByText(/KNJIŽEVNICA PERL/).first()).toBeVisible();
  const rebusImgs = tv.locator("figure img");
  await expect(rebusImgs.first()).toBeVisible();
  await tv.waitForTimeout(500);
  await tv.screenshot({ path: "test-results/tv-rebus.png" });
  const firstImg = await rebusImgs.first().getAttribute("src");
  // Players away from the TV see the same picture on the phone, and can open it full screen.
  const phoneImg = a.locator('section[data-q] figure img').first();
  await expect(phoneImg).toBeVisible();
  expect((await a.request.get((await phoneImg.getAttribute("src"))!)).status()).toBe(200);
  await a.getByRole("button", { name: "Uvećaj sliku" }).first().click();
  await expect(a.getByRole("dialog", { name: "Uvećana slika" })).toBeVisible();
  await a.screenshot({ path: "test-results/phone-rebus-zoom.png" });
  await a.getByRole("button", { name: "Zatvori" }).click();
  expect((await tv.request.get(firstImg!)).status()).toBe(200);

  await goStep(host, /Tabela posle: Prvo poluvreme/);
  await expect(tv.getByText("Tabela na poluvremenu")).toBeVisible();
  // Joker status per team: Bagra played it on Mozgalice, Kala has not used it yet.
  await expect(tv.getByRole("listitem").filter({ hasText: "Bagra" })).toContainText("MOZGALICE");
  await expect(tv.getByRole("listitem").filter({ hasText: "Kala" })).not.toContainText("MOZGALICE");
  await expect(a.getByText("Tabela na poluvremenu")).toBeVisible();

  // ---------- Second half: joker + bonus on Oblast večeri ----------
  await goStep(host, "Oblast: OBLAST VEČERI");
  await playJoker(a);
  await expect(a.getByText(/Džoker je na ovoj oblasti/)).toBeVisible();
  // One joker per game: Bagra used it in the first half, so it is refused in the second.
  await expect(b.getByRole("button", { name: /Igraj džoker/ })).toHaveCount(0);
  await expect(b.getByText(/Džoker ste već iskoristili u ovoj partiji \(MOZGALICE\)/)).toBeVisible();
  await goStep(host, /^4\. 1937, 1954/);
  await expect(a.locator("body")).not.toContainText("A STAR IS BORN");
  await tv.waitForTimeout(500);
  await tv.screenshot({ path: "test-results/tv-emoji.png" });
  await a.screenshot({ path: "test-results/phone-question.png" });
  await a.getByPlaceholder("Vaš odgovor").first().fill("A Star Is Born");
  await a.getByPlaceholder("Odgovor na bonus").first().fill("Barbra Strajsend");
  await a.getByRole("button", { name: "Pošalji" }).first().click();
  await expect(a.getByText(/Primljeno u/).first()).toBeVisible();

  // A second joker in the same game is refused.
  await goStep(host, "Oblast: SPORT");
  await expect(a.getByRole("button", { name: /Igraj džoker/ })).toHaveCount(0);
  await expect(a.getByText(/Džoker ste već iskoristili u ovoj partiji/)).toBeVisible();

  await goStep(host, "Zaključaj predaju: OBLAST VEČERI");
  await goStep(host, /^Rešenje 4: A STAR IS BORN/);
  await expect(a.getByText("A STAR IS BORN (ZVEZDA JE ROĐENA)")).toBeVisible();
  await expect(a.getByText(/Vaši bodovi: 1/)).toBeVisible();

  // ---------- Final table ----------
  await goStep(host, "Konačna tabela");
  await expect(tv.getByText("Konačna tabela")).toBeVisible();
  // Kala: 1 (OZ) + 1×2 + 0.5 bonus (joker, bonus not doubled) = 3.5. Bagra: 0.5.
  // The total is the last cell of each standings row.
  const total = (name: string) => tv.getByRole("listitem").filter({ hasText: name }).locator(":scope > span").last();
  await expect(total("Kala")).toHaveText("3,5");
  await expect(total("Bagra")).toHaveText("0,5");
  await expect(tv.getByText("Pobednik je")).toBeVisible();
  await expect(a.getByText("Pobedili ste!")).toBeVisible();
  // The final table locks sections the host skipped (Mozgalice was never locked explicitly).
  await expect(a.getByRole("button", { name: "Pošalji" })).toHaveCount(0);

  // Separate storage: base, bonus and joker are distinct rows/columns.
  expect(dbCount("SELECT COUNT(*) n FROM jokers WHERE room_id=(SELECT id FROM rooms WHERE code=?)", code)).toBe(2);
  expect(dbCount("SELECT COUNT(*) n FROM scores WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND bonus = 0.5", code)).toBe(1);
  expect(dbCount("SELECT COUNT(*) n FROM answers WHERE room_id=(SELECT id FROM rooms WHERE code=?)", code)).toBe(3);

  await host.screenshot({ path: "test-results/host-final.png" });
  await tv.screenshot({ path: "test-results/tv-final.png" });
  await a.screenshot({ path: "test-results/phone-final.png" });

  // ---------- New game in the same room: nothing from the finished game is left ----------
  const roomSql = "room_id=(SELECT id FROM rooms WHERE code=?)";
  await host.getByRole("button", { name: "Resetuj kviz" }).click();
  const confirmDialog = host.getByRole("dialog", { name: "Resetovati kviz?" });
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole("button", { name: "Resetuj kviz" }).click();
  await expect(confirmDialog).toBeHidden();
  await expect(host.getByRole("navigation", { name: "Tok kviza" }).locator('[aria-current="step"]')).toHaveAccessibleName(/Ulazak ekipa/);
  for (const t of ["answers", "scores", "jokers"]) expect(dbCount(`SELECT COUNT(*) n FROM ${t} WHERE ${roomSql}`, code)).toBe(0);
  await expect(a.getByText("Spremni ste!")).toBeVisible();
  await expect(tv.getByText("Skenirajte kod")).toBeVisible();

  // ---------- Closing the room ends it for everybody ----------
  await host.getByRole("button", { name: "Tabela i produžeci" }).click();
  await host.getByRole("button", { name: "Zatvori sobu" }).click();
  await host.getByRole("dialog", { name: /Zatvoriti sobu/ }).getByRole("button", { name: "Zatvori sobu" }).click();
  await host.waitForURL(/\/host$/);
  await expect(a.getByText("Soba je zatvorena. Hvala na igri!")).toBeVisible();
  await expect(tv.getByText("Soba je zatvorena.")).toBeVisible();
});
