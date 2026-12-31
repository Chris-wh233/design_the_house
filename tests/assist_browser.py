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
    x,y = b['x']+b['width']/2,b['y']+b['height']/2

    def check_ruler():
        before = state()
        click('measure')
        mouse.click(x-100,y)
        mouse.move(x+100,y)
        card = page.locator('.ruler-result')
        assert card.is_visible(), errors
        mouse.click(x+100,y)
        fixed = card.inner_text()
        mouse.move(x,y+50)
        assert card.inner_text()==fixed and 'mm' in fixed
        card.locator('summary').click()
        assert 'ΔX' in card.inner_text()
        kb.press('Escape')
        assert not card.count() and before==state(), errors
        print('Ruler OK',fixed)

    def edit(k,v):
        f = page.locator('[data-key="'+k+'"]')
        f.fill(str(v))
        f.press('Enter')

    check_ruler()
    click('confirm:space')
    click('studio')
    check_ruler()
    page.set_viewport_size(dict(width=390,height=844))
    assert page.locator('#top').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    page.set_viewport_size(dict(width=1280,height=820))
    click('file')
    click('examples')
    click('table')
    click('saveModel')
    asset = data()['assets'][-1]
    click('place:'+asset['id'])
    before = state()
    edit('scale',500)
    mouse.move(x,y)
    badge = page.locator('.placement-info')
    assert '超出层高' in badge.inner_text() and '宽 4000' in badge.inner_text(), badge.inner_text()
    edit('scale',1000)
    assert '可能碰墙' in badge.inner_text(), badge.inner_text()
    edit('scale',150)
    assert '宽 1200' in badge.inner_text() and state()==before
    mouse.click(x,y)
    edit('y',100)
    click('turn')
    original = data()['items'][-1]
    assert original['angle']==45 and original['pos'][1]==100
    before = state()
    click('duplicate')
    mouse.move(x+40,y)
    kb.press('Escape')
    assert state()==before
    mouse.click(x,y-10)
    assert page.locator('[data-go=duplicate]').count(),errors
    click('duplicate')
    mouse.click(x+60,y)
    copy = data()['items'][-1]
    assert copy['id']!=original['id'] and copy['asset']==asset['id']
    assert copy['pos'][1]==100 and copy['angle']==45 and copy['scale']==1.5
    assert state()[0]==before[0]+1 and data()['items'][-2]==original
    kb.press('Control+z')
    assert state()[1]==before[1]
    kb.press('Control+y')
    page.reload()
    assert data()['items'][-1]==copy and not errors, errors
    print('Dimensions, height warning, duplicate, cancel, undo, redo and reload OK')
    browser.close()
