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
    click('views')
    click('orient:front')
    click('views')
    click('orient:projection')
    click('curve')
    for p in [(300,420),(460,220),(620,420)]:
        mouse.dblclick(*p)
    original=draft()
    click('pick')
    mouse.click(460,320)
    cmd('enter')
    mouse.click(460,320)
    page.locator('[data-key=control0]').wait_for()
    def drag(x,y,dx,dy,cancel=False):
        mouse.move(x,y)
        assert page.locator('#stage canvas').first.evaluate('e=>e.style.cursor')=='grab',errors
        old=state()
        mouse.down()
        mouse.move(x+dx,y+dy,steps=5)
        assert state()==old,errors
        if cancel:
            kb.press('Escape')
        mouse.up()
        if cancel:
            assert state()==old
        else:
            assert state()[0]==old[0]+1,errors
    drag(460,220,50,30,True)
    drag(460,220,40,60)
    after=draft()
    assert after['curves'][0]['control']!=original['curves'][0]['control']
    assert after['points']==original['points']
    drag(300,420,-20,35)
    assert draft()['points'][0]!=original['points'][0]
    assert draft()['points'][1]==original['points'][1]
    click('undo')
    assert draft()==after
    click('undo')
    assert draft()==original
    click('redo')
    assert draft()==after
    assert not errors,errors
    print('Control and endpoint drag, Esc, preview isolation and history OK')
    browser.close()
