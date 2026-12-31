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
    page.on('console',lambda m: errors.append(m.text[:150]) if m.type=='error' and 'Shader' in m.text else None)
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
    before=state()
    def drag(a,b):
        mouse.move(*a)
        mouse.down()
        mouse.move(*b,steps=4)
        mouse.up()
    def select():
        click('eraseBox')
        box=page.locator('.erase-field').bounding_box()
        drag((box['x']+2,box['y']+2),(box['x']+box['width']-3,box['y']+box['height']-3))
        page.wait_for_function("document.querySelector('.erase-bar output').textContent.includes('已选 2')",timeout=4000)
    select()
    grip=page.locator('[data-grip=se]').bounding_box()
    drag((grip['x']+5,grip['y']+5),(100,180))
    page.wait_for_function("document.querySelector('.erase-bar output').textContent.includes('已选 0')")
    mouse.wheel(0,320)
    kb.press('w')
    kb.press('Escape')
    assert state()==before and not errors,errors
    select()
    page.set_viewport_size(dict(width=1190,height=730))
    page.locator('.erase-layer').wait_for(state='detached')
    assert state()==before
    print('Preview, resize, cancel OK')
    select()
    page.locator('[data-erase]').click()
    assert state()[0]==before[0]+1 and not data()['draft']['points']
    kb.press('Control+z')
    assert state()[1]==before[1]
    kb.press('Control+y')
    assert not data()['draft']['edges']
    kb.press('Control+z')
    select()
    kb.press('Delete')
    assert not data()['draft']['points']
    page.reload()
    assert not data()['draft']['points']
    print('One write, undo, redo, Delete, reload OK')
    page.evaluate("s=>localStorage.setItem('roomdraft.v1',JSON.stringify(s))",sample)
    page.reload()
    click('studio')
    click('confirm:studio')
    select()
    old=state()
    page.evaluate("() => {Storage.prototype.setItem=()=>{throw new Error('full')}}")
    kb.press('Delete')
    assert old==state() and not errors,errors
    select()
    kb.press('Escape')
    click("freehand")
    mouse.click(x,y)
    kb.press("Enter")
    kb.press("d")
    status=page.locator("[data-stroke]").inner_text()
    click("eraseBox")
    assert not page.locator(".erase-layer").count()
    assert page.locator("[data-stroke]").inner_text()==status and "采样点" in status
    assert old==state() and not errors,errors
    print('Storage rollback OK')
    browser.close()
