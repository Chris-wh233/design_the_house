"""Run after npm run build with Python Playwright and Chromium. No live profile."""
import json
import shutil
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'dist'
url = 'https://studio.invalid/'
key = 'roomdraft.v1'


def serve(route):
    u = urlparse(route.request.url)
    path = (root / (u.path.lstrip('/') or 'index.html')).resolve()
    if u.hostname == 'studio.invalid' and path.is_relative_to(root) and path.is_file():
        route.fulfill(path=path)
    else:
        route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
        '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = browser.new_context(device_scale_factor=0.5,viewport={'width': 1280, 'height': 820})
    ctx.route('**/*', serve)
    page = ctx.new_page()
    page.set_default_timeout(30000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""window.writes=0
        const set=Storage.prototype.setItem
        Storage.prototype.setItem=function(...args){
            window.writes++
            return set.apply(this,args)
        }""")
    page.goto(url)

    def click(tool):
        page.locator('[data-go="'+tool+'"]').first.click()

    def data():
        return page.evaluate("JSON.parse(localStorage['roomdraft.v1'])")

    def state():
        return page.evaluate("[writes,localStorage['roomdraft.v1'],document.querySelector('[data-go=undo]').disabled]")

    mouse, kb = page.mouse,page.keyboard
    def draft():
        return data()['draft']
    def press(sel):
        page.locator(sel).first.click()
    def cmd(action):
        click('part:'+action)
    def select(i):
        page.locator('.part-rows button').nth(i).click()
    m={'name': '未命名作品', 'points': [[0, 0, 0], [300, 30, 0], [300, 30, 200], [0, 0, 200], [0, 100, 0], [300, 130, 0], [300, 130, 200], [0, 100, 200], [0, 100, 0], [300, 130, 0], [300, 130, 200], [0, 100, 200]], 'edges': [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4]], 'faces': [{'ids': [0, 1, 2, 3], 'color': '#abcdef', 'method': 0}, {'ids': [4, 5, 6, 7], 'color': '#abcdef', 'method': 0}], 'parts': [{'id': 'b1ktyazykf', 'name': 'A'}, {'id': 'nw8055lm3b', 'name': 'B'}], 'version': 3, 'curves': [{'id': 'c0', 'type': 'quadraticBezier', 'start': 8, 'end': 0, 'control': [30, 50, 20]}, {'id': 'c1', 'type': 'quadraticBezier', 'start': 9, 'end': 1, 'control': [270, 80, 20]}, {'id': 'c2', 'type': 'quadraticBezier', 'start': 10, 'end': 2, 'control': [270, 80, 180]}, {'id': 'c3', 'type': 'quadraticBezier', 'start': 11, 'end': 3, 'control': [30, 50, 180]}], 'owners': ['b1ktyazykf', 'b1ktyazykf', 'b1ktyazykf', 'b1ktyazykf', 'nw8055lm3b', 'nw8055lm3b', 'nw8055lm3b', 'nw8055lm3b', 'b1ktyazykf', 'b1ktyazykf', 'b1ktyazykf', 'b1ktyazykf']}
    page.evaluate("m=>{let d=JSON.parse(localStorage['roomdraft.v1']);d.draft=m;localStorage['roomdraft.v1']=JSON.stringify(d)}",m)
    page.reload()
    click('pick')
    select(0)
    select(1)
    cmd('connect')
    press('[data-part-confirm]')
    print(page.locator('.saved').inner_text(),page.locator('#toast').inner_text(),len(draft()['points']),errors)
    assert len(draft()['points'])==8
    kb.press('Control+z')
    assert len(draft()['points'])==12
    other=ctx.new_page()
    other.goto(url)
    other.locator('[data-go=pick]').first.click()
    for i in range(2):
        other.locator('.part-rows button').nth(i).click()
    def connect():
        other.locator('[data-go="part:connect"]').click()
        other.locator('[data-part-confirm]').click()
    def count():
        return other.evaluate("JSON.parse(localStorage['roomdraft.v1']).draft.points.length")
    connect()
    assert count()==12 and '另一个页面' in other.locator('#toast').inner_text()
    page.close()
    other.wait_for_function("document.querySelector('.saved').innerText.includes('已保存')")
    other.evaluate("() => { window.originalWrite=Storage.prototype.setItem; Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')} }")
    connect()
    assert count()==12 and '空间不足' in other.locator('#toast').inner_text()
    other.evaluate("() => { Storage.prototype.setItem=window.originalWrite }")
    connect()
    assert count()==8
    other.keyboard.press('Control+z')
    assert count()==12
    other.keyboard.press('Control+y')
    other.reload()
    assert count()==8
    print('Lock release, quota rollback, retry, undo/redo and reload OK')
    browser.close()
