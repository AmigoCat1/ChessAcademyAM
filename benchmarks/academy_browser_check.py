"""Playwright regression for chapter notes, sorting and both sides of the same position."""
import sys
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=sys.argv[2], args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
    page = browser.new_page()
    page.goto(sys.argv[1] + "/?page=academy")
    search = page.locator("#study-search")
    page.evaluate("""() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key,value) {
          if (this === localStorage) throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
          return set.call(this,key,value);
        }
    }""")
    search.fill("Schippler")
    row = page.locator(".study-list li").first
    row.locator('[data-mark=learned]').click()
    expect(row.locator('[data-mark=learned]')).to_have_attribute("aria-pressed", "true")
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
    for side, san in [("b","d5"),("w","Bxd5")]:
        row.locator(f'.study-sides a[href$="side={side}"]').click()
        expect(page.locator(".rail")).to_be_visible()
        expect(page.locator(".study-line")).to_be_visible()
        expect(page.locator(".study-line button.choice").first).to_have_text(san)
        page.get_by_role("button", name="К разделу").click()
        expect(search).to_have_value("Schippler")
        expect(page.locator("#study-sort")).to_have_value("english")
    page.goto(sys.argv[1] + "/repertoire.html?chapter=study-7fa052ec2cb5&side=w")
    expect(page.locator(".study-line button.choice").first).to_have_text("Bxd5")
    browser.close()
