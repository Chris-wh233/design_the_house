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
    b = page.locator('#stage').bounding_box()
    x,y=b["x"]+b["width"]/2,b["y"]+b["height"]/2
    def lock(value):
        page.wait_for_function('v=>Boolean(document.pointerLockElement)===v',arg=value,timeout=3500)
    sample=data()
    sample['draft']['points']=[[200,250,-1000],[400,250,-2000]]
    page.evaluate("s=>localStorage.setItem('roomdraft.v1',JSON.stringify(s))",sample)
    page.reload()
    click('studio')
    click('confirm:studio')
    click('freehand')
    for i,n in enumerate([0,250,0]):
        f=page.locator('[data-coordinate]').nth(i)
        f.fill(str(n))
        f.press('Enter')
    kb.press('Enter')
    before=state()
    click('flight')
    hud=page.locator('.fp-position')
    lock(True)
    print('locked',hud.inner_text())
    original=hud.inner_text()
    mouse.move(300,300)
    mouse.move(500,350)
    page.locator('.fp-offset').wait_for(state='visible',timeout=4000)
    assert hud.inner_text()==original and state()==before,errors
    kb.down('r')
    kb.up('r')
    assert page.locator('.fp-offset').is_visible()
    kb.press('Space')
    assert not page.locator('.fp-offset').is_visible()
    kb.press('Control')
    lock(False)
    print('look, rear, recenter and unlock OK')
    kb.press('l')
    for key in ['yaw','pitch']:
        page.locator('[data-exact='+key+']').fill('0')
    page.locator('[data-cmd=orient]').click()
    page.locator('[data-tab=precision]').click()
    import math
    tx=640+410*.2/math.tan(math.radians(37.5))
    mouse.move(tx,410)
    page.locator('.fp-hover').wait_for(state='visible',timeout=4000)
    kb.press('Tab')
    mouse.click(tx,410)
    assert page.locator('.fp-selected').is_visible()
    kb.press('f')
    assert '锁定 选中点' in page.locator('.fp-predict').inner_text(),errors
    assert '2039.61' in page.locator('.fp-predict').inner_text()
    kb.press('f')
    mouse.click(520,400)
    assert not page.locator('.fp-selected').is_visible()
    kb.press('a')
    mouse.dblclick(640+410*math.tan(math.radians(1))/math.tan(math.radians(37.5)),410)
    page.wait_for_function("document.querySelector('.fp-position').innerText.includes('11.31°')", timeout=4000)
    assert page.locator('.fp-selected').is_visible() and '11.31°' in hud.inner_text(),hud.inner_text()
    assert state()==before
    print('selection, F and aim OK')
    kb.press('Control')
    lock(True)
    mouse.move(850,410)
    kb.press('Enter')
    assert '1.96' in hud.inner_text(),hud.inner_text()
    kb.press('Escape')
    lock(False)
    assert hud.is_visible()
    kb.press('Escape')
    assert not hud.count() and state()==before and not errors, errors
    print('movement and Escape OK')
    click('flight')
    lock(True)
    kb.press('Control+z')
    lock(True)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    lock(False)
    kb.press('Escape')
    page.evaluate("() => { Element.prototype.requestPointerLock=()=>Promise.reject(new Error('denied')) }")
    click('flight')
    page.wait_for_function("()=>document.querySelector('#toast').textContent.includes('无法锁定')")
    lock(False)
    assert hud.is_visible() and state()==before
    kb.press('Control+Enter')
    assert not hud.count() and len(data()['draft']['curves'])==1 and not errors,errors
    print('Ctrl chords, blur, denied permission and keyboard fallback OK')
    browser.close()
