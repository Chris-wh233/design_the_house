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
    sample["draft"].update(points=[[-100,250,-40],[100,250,-40],[0,250,-75]],edges=[[0,1]])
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
    kb.press('Control')
    lock(False)
    kb.press('l')
    for key in ['yaw','pitch']:
        page.locator('[data-exact='+key+']').fill('0')
    page.locator('[data-cmd=orient]').click()
    page.locator('[data-tab=precision]').click()
    kb.press('3')
    kb.press('Enter')
    print(hud.inner_text())
    assert 'Z -100.00' in hud.inner_text()
    info=page.locator('[data-cross-info]')
    assert info.is_visible()
    assert page.locator('.fp-aim.crossed').count()
    assert state()==before
    kb.press('u')
    page.locator('[data-tab=assist]').click()
    check=page.locator('[data-pause-cross]')
    assert not check.is_checked()
    check.check()
    page.locator('[data-tab=assist]').click()
    kb.press('Enter')
    print(hud.inner_text(),info.inner_text())
    assert 'Z -40.00' in hud.inner_text()
    assert page.locator('.fp-aim.coincident').count()
    assert '已暂停' in info.inner_text()
    info.wait_for(state='hidden',timeout=4000)
    kb.press('Enter')
    assert 'Z -75.00' in hud.inner_text()
    assert state()==before and not errors,errors
    kb.press('Control+Enter')
    assert state()[0]==before[0]+1
    assert data()['draft']['edges']==[[0,1]]
    kb.press('Control+z')
    assert state()[1]==before[1]
    print('crossings OK')
    browser.close()
