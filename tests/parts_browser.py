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
    click('shapes')
    for x in [0,100]:
        click('cube')
        for field,val in [('width',100),('h',100),('depth',100),('X',x)]:
            page.locator('#shape-form [data-key='+field+']').fill(str(val))
        press('#shape-form [type=submit]')
    assert len(draft()['points'])==16 and len(draft()['edges'])==24, errors
    old=draft()
    before=state()
    select(0)
    select(1)
    cmd('connect')
    assert before==state() and not page.locator('dialog[open]').count(),errors
    cmd('group')
    assert draft()['parts'][0]['group']==draft()['parts'][1]['group']
    offset('move',20)
    assert all(p[0]==q[0]+20 for p,q in zip(draft()['points'],old['points']))
    cmd('ungroup')
    cmd('clear')
    select(1)
    offset('copy',150)
    assert len(draft()['parts'])==3 and len(draft()['points'])==24
    cmd('delete')
    press('[data-part-confirm]')
    assert len(draft()['parts'])==2
    kb.press('Control+z')
    assert len(draft()['parts'])==3
    kb.press('Control+y')
    saved=draft()
    page.reload()
    assert draft()==saved
    print('Touching objects, grouping, offsets, duplicate, deletion and reload OK')
    click('pick')
    before=state()
    cmd('box')
    field=page.locator('.erase-field').bounding_box()
    mouse.move(field['x']+2,field['y']+2)
    mouse.down()
    mouse.move(field['x']+field['width']-3,field['y']+field['height']-3,steps=4)
    mouse.up()
    press('[data-erase]')
    assert page.locator('.part-rows [aria-pressed=true]').count()==2 and state()==before,errors
    cmd('clear')
    select(0)
    cmd('enter')
    click('endpoint')
    def point(x,y,z):
        for i,n in enumerate([x,y,z]):
            f=page.locator('[data-coordinate]').nth(i)
            f.fill(str(n))
            f.press('Enter')
        kb.press('Enter')
    point(0,0,-50)
    assert len(draft()['points'])==17 and len(draft()['edges'])==25,errors
    click('file')
    click('projectNew')
    click('projectEmpty')
    for name in ['甲','乙']:
        cmd('new')
        page.locator('#new-part input').fill(name)
        press('#new-part button')
        click('endpoint')
        point(0,10,0)
        cmd('all')
    assert len(draft()['points'])==2,errors
    select(0)
    select(1)
    before=state()
    cmd('connect')
    assert state()==before
    press('[data-part-confirm]')
    assert len(draft()['points'])==1 and len(draft()['parts'])==1
    kb.press('Control+z')
    assert state()[1]==before[1] and not errors,errors
    print('Box selection, edit scope, coincident endpoints and atomic undo OK')
    with page.expect_download() as exported:
        click('export')
    click('file')
    click('projectNew')
    click('projectEmpty')
    page.locator('#import').set_input_files(exported.value.path())
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).draft.parts?.length===2")
    assert state()[1]==before[1]
    print('Part identity and .zj round trip OK')
    legacy=data()
    legacy['draft']={'name':'旧图','points':[[0,0,0],[100,0,0]],'edges':[[0,1]],'faces':[]}
    raw=json.dumps(legacy,indent=2)
    page.evaluate("v=>localStorage.setItem('roomdraft.v1',v)",raw)
    page.reload()
    page.evaluate("""()=>{const set=Storage.prototype.setItem
        Storage.prototype.setItem=function(k,v){
          if(k.startsWith('roomdraft.v1.beforeParts.')) throw Error('quota')
          return set.call(this,k,v)
        }}""")
    cmd('new')
    press('#new-part button')
    assert state()[1]==raw and '未保存' in page.locator('.saved').inner_text()
    page.on('dialog',lambda d:d.accept())
    page.reload()
    cmd('new')
    press('#new-part button')
    assert draft()['version']==3
    assert page.evaluate("raw=>Object.keys(localStorage).some(k=>k.includes('.beforeParts.')&&localStorage[k]===raw)",raw)
    assert not errors,errors
    print('Legacy bytes preserved on backup refusal and successful upgrade')
