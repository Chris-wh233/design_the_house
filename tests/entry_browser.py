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
    def commands(*actions):
        for name in actions:
            click(name)

    assert page.locator('body.studio').count() and not data()['walls'], errors
    initial = state()
    commands('plan','studio')
    assert initial == state() and not data()['confirmed']
    click('endpoint')
    mouse.click(470,330)
    kb.press('Enter')
    point = data()['draft']
    assert len(point['points']) == 1, errors
    kb.press('Control+z')
    assert not data()['draft']['points'] and page.locator('body.studio').count()
    kb.press('Control+y')
    page.reload()
    assert data()['draft'] == point and page.locator('body.studio').count()
    before = state()
    commands('file','examples','table','close')
    assert before == state()
    commands('file','examples','table','replaceDraft:table','saveModel')
    project = data()
    assert not project['confirmed'] and not project['walls'] and len(project['assets']) == 1
    edit = 'edit:'+project['assets'][0]['id']
    commands(edit,'replaceDraft:'+edit)
    assert data()['assets'] == project['assets'] and data()['draft']['faces']
    page.reload()
    assert data()['assets'] == project['assets']
    with page.expect_download() as saved:
        click('export')
    commands('plan','file','projectNew','projectEmpty')
    kb.press('Control+z')
    assert page.locator('body.plan').count() and data()['assets']==project['assets']
    kb.press('Control+y')
    assert page.locator('body.studio').count()
    assert not data()['assets'] and not data()['draft']['points']
    page.locator('#import').set_input_files(saved.value.path())
    page.wait_for_function("()=>JSON.parse(localStorage['roomdraft.v1']).assets.length===1")
    assert page.locator('body.studio').count() and data()['assets']==project['assets']
    draft = data()['draft']
    commands('file','examples','demo','useDemo')
    assert data()['walls'] and data()['draft']==draft and data()['assets']==project['assets']
    before = state()
    click('studio')
    assert before == state() and not data()['confirmed']
    commands('store','houseStore','walk')
    kb.press('w')
    kb.press('Escape')
    assert data()['confirmed'] and not errors, errors
    print('Blank creation, history, library, backup, residential preview OK')
