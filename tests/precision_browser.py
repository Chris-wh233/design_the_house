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
    def offset(action,x):
        cmd(action)
        page.locator('[data-key=deltaX]').fill(str(x))
        press('#part-offset button')
    def select(i):
        page.locator('.part-rows button').nth(i).click()
    page.set_default_timeout(30000)
    click('shapes')
    for x in [0,-420,420]:
        click('cube')
        for k,v in dict(width=330 if x else 500,h=65 if x else 220,depth=250 if x else 850,X=x).items():
            page.locator('#shape-form [data-key='+k+']').fill(str(v))
        press('#shape-form button[type=submit]')
    select(1)
    cmd('fine')
    before=state()
    mouse.move(362,526)
    mouse.down()
    mouse.move(420,544,steps=5)
    mouse.up()
    assert abs(float(page.locator('[data-key=fine0]').input_value()))>1,errors
    page.locator('[data-key=fine0]').fill('-75')
    assert before==state()
    kb.press('Escape')
    page.wait_for_selector('#handle-pad',state='detached')
    assert state()==before
    cmd('fine')
    page.locator('#precision select[name=operation]').select_option('rotate')
    page.locator('[data-key=fine2]').fill('14')
    press('#precision button')
    assert draft()['points'][8][1]!=0,errors
    click('undo')
    assert state()[1]==before[1]
    select(0)
    cmd('lock')
    select(0)
    before=state()
    cmd('delete')
    assert state()==before
    cmd('restore')
    select(1)
    cmd('isolate')
    assert state()==before
    cmd('restore')
    print('Precision & protection OK',errors)
    click('saveModel')
    original=data()['assets'][0]
    press('[data-op=rename]')
    page.locator('#asset-name input').first.fill('小飞船')
    page.locator('#asset-name input').last.fill('航天')
    press('#asset-name button')
    page.locator('#query').fill('航天')
    assert page.locator('#catalog article').count()==1
    click('versions')
    press('#version button')
    page.wait_for_selector('#versions article')
    click('close')
    click('file')
    click('projectNew')
    click('projectEmpty')
    click('file')
    click('versions')
    page.locator('#versions button').nth(1).click()
    press('[data-op=copy]')
    asset=data()['assets'][0]
    assert asset['id']!=original['id']
    click('edit:'+asset['id'])
    click('pick')
    select(2)
    cmd('fine')
    page.locator('#precision select[name=operation]').select_option('stretch')
    page.locator('[data-key=fine0]').fill('130')
    press('#precision button')
    assert draft()['points'][:16]==original['points'][:16]
    assert draft()['points'][16:]!=original['points'][16:]
    assert data()['assets'][0]==asset
    click('store')
    press('[data-op=remove]')
    press('#remove-asset')
    page.reload()
    click('store')
    page.locator('#category').select_option(label='回收站')
    press('[data-op=restore]')
    assert data()['assets'][0]==asset
    click('versions')
    press('#versions button')
    press('#restore-version')
    page.wait_for_function("id=>JSON.parse(localStorage['roomdraft.v1']).assets[0]?.id===id",arg=original['id'])
    assert data()['assets'][0]['points']==original['points']
    print('Spaceship checkpoint, reuse, independent wing, trash and restore OK',errors)
    click('newDraft')
    click('replaceDraft:newDraft')
    click('endpoint')
    mouse.dblclick(470,340)
    click('saveModel')
    assert len(data()['assets'][-1]['points'])==1 and not data()['assets'][-1]['faces']
    assert not errors,errors
    print('Point-only library OK')
    click('close')
    previous=state()[1]
    page.locator('#import').set_input_files(dict(name='invalid.zj',mimeType='application/json',buffer=b'{"assets":[]}'))
    page.wait_for_timeout(300)
    assert state()[1]==previous
    click('store')
    page.evaluate('''()=>{Storage.prototype.setItem=function(){throw new DOMException("quota","QuotaExceededError")}}''')
    press('[data-op=remove]')
    press('#remove-asset')
    assert state()[1]==previous
    click('close')
    click('store')
    assert page.locator('#catalog article').count()==2
    assert not errors,errors
    print('Invalid import and quota rollback OK')
    browser.close()
