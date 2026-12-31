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
    def view(id):
        click('views')
        click('orient:'+id)
    def coords():
        return page.locator('[data-coordinate]').evaluate_all('es=>es.map(e=>+e.value)')
    def put(i,v):
        field=page.locator('[data-coordinate]').nth(i)
        field.fill(str(v))
        field.press('Enter')
    def press(sel):
        page.locator(sel).first.click()
    def escape():
        kb.press('Escape')
        page.locator('dialog[open]').wait_for(state='detached')
    before=state()
    view('front')
    view('projection')
    page.locator('[data-key=plane]').select_option('XY')
    click('measure')
    mouse.click(400,300)
    mouse.move(550,300)
    assert 'mm' in page.locator('.ruler-result').inner_text()
    kb.press('Escape')
    mouse.click(480,360)
    assert coords()[2]==0,errors
    view('previous')
    view('previous')
    assert state()==before and page.locator('[data-key=plane]').input_value()=='XY'
    for i,n in enumerate([-80,10,25]):
        put(i,n)
    press('[data-relative]')
    put(0,-20)
    press('[data-relative]')
    assert coords()==[-100,10,25],coords()
    click('shapes')
    click('cube')
    assert page.locator('#shape-form [data-key=X]').input_value()=='-100'
    page.locator('#shape-form [data-key=width]').fill('250')
    escape()
    assert state()==before,errors
    for x in [-100,320]:
        put(0,x)
        click('cube')
        page.locator('#shape-form [data-key=width]').fill('250')
        press('#shape-form [type=submit]')
        assert coords()==[x,10,25]
    assert len(data()['draft']['faces'])==12,errors
    before=state()
    click('views')
    click('solo')
    page.wait_for_timeout(200)
    assert page.locator('body.view-only').count()
    escape()
    page.wait_for_function("!document.body.classList.contains('view-only')")
    assert state()==before
    print('Views, relative coordinates, shape preview and cancel OK')
    view('projection')
    click('eraseBox')
    rect=page.locator('.erase-field').bounding_box()
    mouse.move(rect['x']+3,rect['y']+3)
    mouse.down()
    mouse.move(rect['x']+rect['width']-3,rect['y']+rect['height']-3,steps=3)
    mouse.up()
    assert '已选 2' in page.locator('.erase-bar output').inner_text()
    escape()
    view('previous')
    assert state()==before
    click('freehand')
    mouse.click(490,355)
    kb.press('Enter')
    kb.press('3')
    kb.press('d')
    kb.press('d')
    click('tube')
    page.locator('#sweep-form [data-key=a]').fill('20')
    assert not page.locator('#sweep-form [role=alert]').inner_text(), errors
    escape()
    assert state()==before
    anchor=coords()
    click('flight')
    page.wait_for_function("()=>!!document.pointerLockElement||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        kb.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    press('[data-advanced]')
    assert page.locator('[data-tab=coil]').is_visible()
    position=page.locator('.fp-position').inner_text()
    press('[data-overview]')
    assert page.locator('body.view-only').count()
    kb.press('w')
    kb.press('Enter')
    page.wait_for_function("!document.body.classList.contains('view-only')")
    assert page.locator('.fp-position').inner_text()==position
    press('[data-exit]')
    assert coords()==anchor and state()==before,errors
    click('tube')
    press('#sweep-form button.primary')
    assert len(data()['draft']['faces'])==13 and state()[0]==before[0]+1,errors
    kb.press('Control+z')
    assert state()[1]==before[1] and not errors,errors
    print('Flight overview, return, tube preview and undo OK')
