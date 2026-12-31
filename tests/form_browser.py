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
    def press(sel):
        page.locator(sel).first.click()
    def escape():
        kb.press('Escape')
        page.locator('dialog[open]').wait_for(state='detached')
    def draft():
        return data()['draft']
    def amount(value):
        page.locator('#solid-form input[type=number]').fill(str(value))
    def apply():
        press('dialog[open] button[type=submit]')
    view('front')
    view('projection')
    page.locator('[data-key=plane]').select_option('XY')
    cloud=[(340,330),(305,295),(310,245),(350,215),(390,225),(425,175),(495,175),(540,230),(590,225),(630,275),(610,330)]
    for p in cloud+[cloud[0]]:
        mouse.dblclick(*p)
    kb.press('Escape')
    print('cloud',len(draft()['edges']),errors)
    before=state()
    click('region')
    mouse.move(440,260)
    mouse.click(440,260)
    assert state()==before
    click('fill')
    flat=draft()
    assert len(flat['faces'])==1
    before=state()
    click('solid')
    amount(90)
    escape()
    assert state()==before
    click('solid')
    amount(55)
    apply()
    assert draft()['faces'][0]['form']['value']==55
    assert page.locator("[data-go=fill]").count()==0
    click('undo')
    assert draft()==flat
    click('redo')
    print('extrusion ok',errors)
    click('curve')
    for p in [(475,330),(400,440),(475,545)]:
        mouse.dblclick(*p)
    click('solid')
    amount(10)
    apply()
    assert draft()['faces'][-1]['form']['kind']=='tube'
    click('solid')
    amount(18)
    apply()
    assert draft()['faces'][-1]['form']['value']==18
    print('tube ok',errors)
    click('shapes')
    click('cyl')
    page.locator('#shape-form [data-key=h]').fill('50')
    apply()
    page.locator('.part-rows button').last.click()
    click('dimensions')
    page.locator('#shape-form [data-key=width]').fill('450')
    apply()
    saved=draft()
    assert saved['parts'][-1]['recipe']['sizes']==[450,50]
    page.locator('.part-rows button').last.click()
    click('part:delete')
    press('[data-part-confirm]')
    assert draft()['faces']==saved['faces'][:2]
    if not page.locator('[data-go=cube]').count():
        click('shapes')
    click('cube')
    page.locator('#shape-form [data-key=h]').fill('50')
    apply()
    assert draft()['parts'][-1]['recipe']['shape']=='box'
    assert draft()['faces'][:2]==saved['faces'][:2]
    saved=draft()
    page.reload()
    page.locator('[data-go=pick]').first.wait_for()
    assert draft()==saved and not errors,errors
    print('base and reload ok')
    browser.close()
