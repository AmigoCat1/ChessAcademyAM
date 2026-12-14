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
    x,y=box["x"]+3,box["y"]+3
    page.mouse.move(x,y)
    page.mouse.down()
    assert set(page.locator('.board .legal').evaluate_all("cells => cells.map(c => c.dataset.square)"))=={'e3','e4'}
    held=e2.locator(".piece").bounding_box()
    assert abs(held["x"]+held["width"]/2-x)<1 and abs(held["y"]+held["height"]/2-y)<1
    page.mouse.move(target["x"]+target["width"]/2,target["y"]+target["height"]/2,steps=8)
    assert page.locator('.moving-piece .piece').count()==1
    page.mouse.up()
    page.wait_for_selector('[data-square=e4] .piece')
    assert e2.locator('.piece').count()==0
    assert page.locator('.board .legal').count()==0
    page.locator('[data-action=import]').first.click()
    page.locator('#import-text').fill('1. f3 e5 2. g4 Qh4# 0-1')
    page.locator('[data-action=import-submit]').click()
    page.locator('[data-action=review-all]').first.click()
    page.wait_for_selector('[data-graph]',timeout=90000)
    page.locator('[data-path="0,0,0"]').first.click()
    page.wait_for_selector('.mate-note')
    assert 'мат за 1 ход' in page.locator('.mate-note').inner_text().lower()
    page.locator('[data-action=alternative]').click()
    assert page.locator('.board .sq:disabled').first.evaluate("e => getComputedStyle(e).opacity")=='1'
    page.locator('[data-action=alternative]').click()
    assert page.request.get(page.locator('link[rel=icon]').evaluate('e=>e.href')).ok
    page.locator('[data-mate-nav=next]').click()
    page.wait_for_selector('[data-square=h4] .piece')
    assert page.locator('.mate-note').inner_text()=='Мат на доске'
    assert page.locator('[aria-current=step]').inner_text().endswith('Qh4#')
    page.locator('[data-mate-nav=prev]').click()
    page.locator('.mate-steps [data-mate-step="2"]').click()
    page.locator('[data-action=mate-back]').click()
    page.wait_for_selector('[data-square=d8] .piece')
    for model in ['lichess','academy','chesscom']:
        page.locator('nav [data-page=settings]').click()
        page.get_by_text('Расширенные настройки анализа', exact=True).click()
        page.select_option('#review-model',model)
        page.locator('nav [data-page=review]').click()
        assert page.locator('[data-square=g4] .piece').count()==1
    page.get_by_text('Сравнить модели',exact=True).click()
    assert page.locator('details[open] table').count()>=1
    assert not errors,errors
    print('Chromium: pointer drag e2–e4, review, mate in one, three models, comparison OK')
