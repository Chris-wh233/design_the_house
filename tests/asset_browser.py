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
    click('confirm:space')
    click('studio')
    for a in ['file','examples','table','saveModel']:
        click(a)
    asset=data()['assets'][0]
    click('place:'+asset['id'])
    mouse.move(x,y)
    mouse.click(x,y)
    placements=data()['items']
    assert placements
    click('store')
    click('manage')
    with page.expect_download() as file:
        page.locator('[data-op=export]').click()
    page.locator('[data-op=remove]').click()
    page.locator('#remove-asset').click()
    assert data()['assets'][0]['trashed'] and data()['items']==placements
    page.locator('#category').select_option(label='回收站')
    page.locator('[data-op=remove]').click()
    assert not page.locator('#remove-asset').count()
    with page.expect_file_chooser() as chooser:
        click('takeAsset')
    chooser.value.set_files(file.value.path())
    page.locator('[data-op=copy]').click()
    assert len(data()['assets'])==2 and data()['items']==placements
    assert data()['assets'][1]['points']==asset['points']
    page.reload()
    assert data()['items']==placements and not errors,errors
    print('Reference protection and single .zj export/import OK')
    browser.close()
