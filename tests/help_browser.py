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
    for action in ['file','examples','demo','useDemo']:
        page.locator('[data-go="'+action+'"]').first.click()
    page.reload()

    def click(tool):
        page.locator('[data-go="'+tool+'"]').first.click()

    def data():
        return page.evaluate("JSON.parse(localStorage['roomdraft.v1'])")

    def state():
        return page.evaluate("[writes,localStorage['roomdraft.v1'],document.querySelector('[data-go=undo]').disabled]")

    mouse, kb = page.mouse,page.keyboard
    b = page.locator('#stage').bounding_box()
    x,y=b["x"]+b["width"]/2,b["y"]+b["height"]/2
    def lock(value):
        page.wait_for_function('v=>Boolean(document.pointerLockElement)===v',arg=value,timeout=3500)
    menu=page.locator('.manual-menu')
    search=menu.locator('input')
    detail=page.locator('.manual article')
    def check(group):
        page.locator('[data-go=help]:visible').click()
        assert menu.locator('summary').first.inner_text()==group,errors
        assert search.evaluate('e=>document.activeElement===e')
    def close():
        kb.press('Escape')
        page.locator('.manual').wait_for(state='detached')
    before=state()
    check('户型设计')
    menu.locator('summary').first.click()
    assert not menu.locator('details').first.evaluate('e=>e.open')
    search.fill('坐标')
    menu.get_by_text('精确坐标输入').click()
    assert detail.is_visible() and detail.bounding_box()['x']<menu.bounding_box()['x']
    assert 'Enter' in detail.inner_text()
    mouse.click(120,300)
    assert not detail.is_visible() and menu.is_visible()
    mouse.click(120,300)
    page.locator('.manual').wait_for(state='detached')
    assert before==state()
    page.set_viewport_size(dict(width=390,height=844))
    check('户型设计')
    search.fill('WASD')
    kb.press('Enter')
    assert detail.is_visible() and not menu.is_visible()
    kb.press('Escape')
    assert menu.is_visible() and search.input_value()=='WASD'
    search.fill('<img>')
    assert '未找到' in menu.inner_text()
    close()
    page.set_viewport_size(dict(width=1280,height=820))
    click('space')
    page.locator('dialog [data-go="confirm:space"]').click()
    check("三维浏览")
    close()
    click("store")
    check("作品管理")
    close()
    click('studio')
    check('三维绘制')
    close()
    click('freehand')
    page.locator('canvas').first.click()
    kb.press('Enter')
    click('flight')
    lock(True)
    kb.press('F1')
    lock(False)
    assert menu.is_visible()
    close()
    before=state()
    hud=page.locator('.fp-position')
    original=hud.inner_text()
    check('锚点驾驶')
    search.fill('U')
    menu.get_by_text('前进与回撤',exact=True).click()
    kb.press('w')
    kb.press('Escape')
    close()
    assert hud.inner_text()==original and before==state() and not errors,errors
    kb.press('Enter')
    assert hud.inner_text()!=original
    print('help navigation, filtering, compact view, isolation OK')
    browser.close()
