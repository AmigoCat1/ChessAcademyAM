"""Playwright regression for chapter notes, sorting and both sides of the same position."""
import sys
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=sys.argv[2], args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
    page = browser.new_page()
    page.goto(sys.argv[1] + "/?page=academy")
    search = page.locator("#study-search")
    search.fill("Schippler")
    row = page.locator(".study-list li").first
    row.locator('[data-mark=note]').click()
    page.get_by_role("textbox", name="Моя заметка").fill("После ...d5 проверить Bxd5")
    page.get_by_role("button", name="Сохранить заметку").click()
    expect(row.locator('[data-mark=note]')).to_have_attribute("aria-pressed", "true")
    page.reload()
    search.fill("Schippler")
    row.locator('[data-mark=note]').click()
    field = page.get_by_role("textbox", name="Моя заметка")
    expect(field).to_have_value("После ...d5 проверить Bxd5")
    field.fill("Обновлённая заметка")
    page.get_by_role("button", name="Сохранить заметку").click()
    search.fill("")
    page.locator("#study-sort").select_option("english")
    assert page.locator("[data-lesson] span").evaluate_all(
        """els => {const names=els.map(e=>e.textContent.slice(1,-1));
        const cmp=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});
        return names.every((name,i)=>!i||cmp.compare(names[i-1],name)<=0)}"""
    )
    search.fill("Schippler")
    for side, label, turn, san in [("b","чёрными","b","d5"),("w","белыми","w","Bxd5")]:
        row.locator(f'.study-sides a[href$="side={side}"]').click()
        expect(page.locator("#turn")).to_contain_text(label)
        expect(page.locator("#hint")).to_be_enabled()
        page.locator("#hint").click()
        expect(page.locator("#feedback")).to_contain_text(san)
        page.go_back()
        search.fill("Schippler")
    browser.close()
