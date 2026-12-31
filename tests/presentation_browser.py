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
    import subprocess
    import struct
    page.set_default_timeout(35000)
    def press(sel):
        page.locator(sel).first.click()
    def edit(k,val):
        el=page.locator('[data-key='+k+']').first
        el.fill(str(val))
        el.press('Enter')
    def place(id):
        click('library')
        click('place:'+id)
        mouse.move(490,445)
        mouse.click(490,445)
    def surface(k):
        click('surface')
        page.locator('#surface select').select_option(k)
        press('#surface button')
    def shot():
        old=state()
        with page.expect_download() as file:
            click('photo')
        raw=file.value.path().read_bytes()
        assert raw.startswith(b'\x89PNG') and len(raw)>3000
        assert state()==old
        return raw
    def glb():
        with page.expect_download() as file:
            click('sceneGlb')
        raw=file.value.path().read_bytes()
        assert raw[:4]==b'glTF'
        n=struct.unpack_from('<I',raw,12)[0]
        obj=json.loads(raw[20:20+n])
        assert len(obj['meshes'])>=3
        lights=obj['extensions']['KHR_lights_punctual']['lights']
        assert 0<lights[0]['intensity']<1 and lights[0]['range']==3
        return len(raw)
    click('space')
    assert page.locator('[data-go=lights]').count() and 'freeScene' not in data(),errors
    click('studio')
    legacy=subprocess.check_output(['node','tests/bedroom.mjs'],cwd=root.parent)
    page.locator('#import').set_input_files(dict(name='old.zj',mimeType='application/json',buffer=legacy))
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).name==='旧卧室'")
    old=data()
    click('space')
    click('freeScene')
    place('lamp')
    surface('lamp')
    click('clear')
    place('ship')
    edit('y',850)
    edit('x',510)
    surface('metal')
    click('clear')
    click('fit')
    click('saveView')
    click('compare')
    first=shot()
    click('selectItem:1')
    edit('x',-620)
    surface('plastic')
    click('clear')
    click('lights')
    page.locator('#lights select[name=preset]').select_option('warm')
    page.locator('#lights [name=shadows]').check()
    press('#lights button')
    second=shot()
    assert first!=second
    click('compare')
    assert data()['freeScene']['items'][1]['pos'][0]==510 and data()['items']==old['items']
    click('recall:0')
    click('walk')
    kb.down('w')
    kb.down('Space')
    page.wait_for_timeout(300)
    kb.up('Space')
    kb.up('w')
    kb.press('Escape')
    print('Free scene, flight, A/B and PNG OK',len(first),len(second),'GLB',glb(),errors)
    click('homeScene')
    click('selectItem:2')
    surface('wood')
    click('wallFit')
    assert data()['items'][2]['pos']!=old['items'][2]['pos']
    click('clear')
    place('lamp')
    edit('x',3020)
    edit('z',470)
    edit('y',560)
    surface('lamp')
    assert '物间约' in page.locator('.placement-info').inner_text()
    click('clear')
    click('lights')
    page.locator('#lights [name=floor]').select_option('tile')
    press('#lights button')
    click('cut')
    click('saveView')
    click('walk')
    kb.down('d')
    page.wait_for_timeout(250)
    kb.up('d')
    click('saveView')
    kb.press('Escape')
    click('recall:1')
    assert page.locator('.cross').count()==1
    click('recall:0')
    assert data()['assets']==old['assets']
    print('Bedroom, wall alignment, lighting & walk OK',len(shot()),glb(),errors)
    click('freeScene')
    saved=data()
    page.reload()
    click('selectItem:1')
    click('ground')
    assert data()['freeScene']['items'][1]['pos'][1]==0
    click('undo')
    assert data()==saved
    with page.expect_download() as file:
        click('export')
    assert json.loads(file.value.path().read_bytes())==saved
    click('file')
    click('projectNew')
    click('projectEmpty')
    page.locator('#import').set_input_files(file.value.path())
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).name==='旧卧室'")
    assert data()==saved
    assert not errors,errors
    print('Reload, editing, undo, .zj OK')
    browser.close()
