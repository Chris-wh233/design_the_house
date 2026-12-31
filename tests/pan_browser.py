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
    for i,n in enumerate([0,250,0]):
        f=page.locator('[data-coordinate]').nth(i)
        f.fill(str(n))
        f.press('Enter')
    dot=page.locator('.spatial-anchor')
    def coords():
        return page.locator('[data-coordinate]').evaluate_all('els=>els.map(e=>e.value)')
    def drag(dx,dy):
        mouse.move(x,y)
        mouse.down()
        mouse.move(x+dx,y+dy,steps=4)
        mouse.up()
        page.wait_for_timeout(200)
    before=state()
    page.wait_for_function("document.querySelector('.spatial-anchor').getBoundingClientRect().x>150")
    a=dot.bounding_box()
    values=coords()
    drag(80,35)
    b=dot.bounding_box()
    assert b['x']>a['x']+60 and b['y']>a['y']+25,(a,b)
    assert coords()==values and state()==before
    click('freehand')
    kb.press('Enter')
    drag(70,0)
    assert coords()!=values and state()==before and not errors,errors
    print('Pan and freehand isolation OK')
    browser.close()
