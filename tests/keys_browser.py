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
    def button(selector):
        page.locator(selector).click()
    def bind(action,key):
        button('[data-bind="'+action+'"]')
        kb.press(key)
    def save():
        button('dialog [data-save]')
        page.wait_for_timeout(150)
    click('confirm:space')
    click('studio')
    click('freehand')
    before=state()[1]
    click('bindings')
    bind('d','w')
    assert '冲突' in page.locator('dialog [role=status]').inner_text()
    bind('d','j')
    button('[data-mode=flight]')
    bind('q','Shift+j')
    button('[data-bind=e]')
    kb.down('g')
    kb.press('n')
    kb.up('g')
    save()
    assert state()[1]==before
    page.reload()
    click('plan')
    height=page.locator('[data-key=height]').first
    height.fill('2900')
    height.press('Enter')
    assert data()['height']==2900
    kb.press('Control+z')
    assert state()[1]==before
    click('space')
    click('walk')
    page.wait_for_timeout(350)
    def frame():
        return page.screenshot(clip=dict(x=x-120,y=y-90,width=240,height=180))
    def hold(key):
        kb.down(key)
        page.wait_for_timeout(600)
        kb.up(key)
        page.wait_for_timeout(200)
    first=frame()
    hold('j')
    assert frame()==first
    hold('d')
    assert frame()!=first and state()[1]==before
    print('Plan edit/undo and independent indoor controls OK')
    click('studio')
    click('freehand')
    mouse.click(x,y)
    kb.press('Enter')
    kb.press('d')
    assert '1 个采样点' in page.locator('[data-stroke]').inner_text(),errors
    kb.press('j')
    assert '2 个采样点' in page.locator('[data-stroke]').inner_text()
    click('flight')
    page.wait_for_function("()=>document.querySelector('[data-pointer]').getAttribute('aria-pressed')==='true'||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        page.keyboard.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    hud=page.locator('.fp-position')
    def roll():
        return float(hud.inner_text().split('滚转 ')[1].split('°')[0])
    initial=roll()
    kb.press('Shift+j')
    assert roll()>initial,hud.inner_text()
    kb.press('Shift+q')
    assert roll()==0,hud.inner_text()
    kb.down('g')
    kb.down('n')
    kb.up('g')
    angle=roll()
    page.wait_for_timeout(400)
    assert angle<0 and angle==roll()
    kb.up('n')
    button('[data-settings]')
    field=page.locator('[data-param=rollAngle]')
    field.focus()
    kb.press('e')
    assert roll()==angle
    field.fill('15')
    field.press('Enter')
    kb.press('Shift+q')
    kb.press('Shift+j')
    assert abs(roll()-15)<0.01,hud.inner_text()
    page.locator('[data-advanced]').click()
    button('[data-bindings]')
    button('[data-reset]')
    save()
    kb.press('Shift+q')
    kb.press('e')
    assert abs(roll()+15)<0.01,hud.inner_text()
    kb.down('q')
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    after=roll()
    page.wait_for_timeout(450)
    kb.up('q')
    assert after==roll()
    kb.press('Escape')
    assert state()[1]==before and not errors,errors
    print('Key capture, conflict, reload, flight roll, reset and blur OK')
    browser.close()
