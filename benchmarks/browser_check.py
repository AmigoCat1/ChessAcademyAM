"""Run against a dedicated local server: python benchmarks/browser_check.py URL CHROMIUM."""
import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as tool:
    browser=tool.chromium.launch(executable_path=sys.argv[2],args=["--no-sandbox","--disable-gpu","--disable-dev-shm-usage"])
    page=browser.new_page()
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(sys.argv[1])
    e2=page.locator('[data-square=e2]')
    e4=page.locator('[data-square=e4]')
    page.wait_for_selector('[data-square=e2] svg')
    box=e2.bounding_box()
    target=e4.bounding_box()
    page.mouse.move(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
    page.mouse.down()
    page.mouse.move(target["x"]+target["width"]/2,target["y"]+target["height"]/2,steps=8)
    assert page.locator('.moving-piece .piece').count()==1
    page.mouse.up()
    page.wait_for_selector('[data-square=e4] .piece')
    assert e2.locator('.piece').count()==0
    page.locator('[data-action=import]').first.click()
    page.locator('#import-text').fill('1. f3 e5 2. g4 Qh4# 0-1')
    page.locator('[data-action=import-submit]').click()
    page.locator('[data-action=review-all]').first.click()
    page.wait_for_selector('[data-graph]',timeout=90000)
    page.locator('[data-path="0,0,0"]').first.click()
    page.wait_for_selector('.mate-note')
    assert 'мат за 1 ход' in page.locator('.mate-note').inner_text().lower()
    page.get_by_text('Ходы к мату',exact=True).click()
    page.locator('[data-mate-step="2"]').click()
    page.wait_for_selector('[data-square=h4] .piece')
    assert page.locator('.mate-note').inner_text()=='Мат на доске'
    page.locator('[data-action=mate-back]').click()
    page.wait_for_selector('[data-square=d8] .piece')
    for model in ['lichess','academy','chesscom']:
        page.select_option('#review-model',model)
        assert page.locator('[data-square=g4] .piece').count()==1
    page.get_by_text('Сравнить модели',exact=True).click()
    assert page.locator('details[open] table').count()>=1
    assert not errors,errors
    print('Chromium: pointer drag e2–e4, review, mate in one, three models, comparison OK')
