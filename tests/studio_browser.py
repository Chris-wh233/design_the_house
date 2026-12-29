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
    ctx = browser.new_context(viewport={'width': 1280, 'height': 820})
    ctx.route('**/*', serve)
    page = ctx.new_page()
    page.set_default_timeout(6000)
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

    def draft():
        return data()['draft']

    old = data()
    old['confirmed'] = True
    old['draft'].update(points=[[-300,0,0],[300,0,0],[0,-300,0],[0,300,0]],
                        edges=[[0,1],[2,3]])
    old['assets'] = [dict(old['draft'], id='legacy')]
    page.locator('#import').set_input_files(dict(name='legacy.zj', mimeType='application/json',
                                                  buffer=json.dumps(old).encode()))
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).assets.length===1")
    click('studio')
    click('endpoint')
    canvas = page.locator('canvas')
    b = canvas.bounding_box()
    x, y = b['x'] + b['width']/2, b['y'] + b['height']/2
    mouse, kb = page.mouse, page.keyboard
    ring = page.locator('.snap-ring')
    before = state()
    mouse.move(x,y)
    assert ring.inner_text().startswith('交点')
    kb.down('Alt')
    assert ring.is_hidden()
    kb.up('Alt')
    for off in [90,-90,0]:
        mouse.click(x+off,y)
    assert state() == before
    kb.press('Enter')
    assert len(draft()['points']) == 5 and len(draft()['edges']) == 4
    assert state()[0] == before[0]+1
    split = draft()
    kb.press('Control+z')
    assert draft() == old['draft']
    kb.press('Control+y')
    assert draft() == split
    click('endpoint')
    mouse.dblclick(x,y)
    assert draft() == split
    before = state()
    mouse.click(x,y)
    kb.press('1')
    kb.press('d')
    assert state() == before
    kb.press('Enter')
    assert len(draft()['points']) == 6
    mouse.move(x,y)
    assert '/' in ring.inner_text()
    kb.press('Tab')
    assert '2/' in ring.inner_text()
    mouse.click(x,y)
    kb.press('Enter')
    assert len(draft()['points']) == 6
    mouse.dblclick(x+160,y+113)
    assert len(draft()['points']) == 7 and state()[0] == before[0]+2
    click('pick')
    mouse.click(x+160,y+113)
    field = page.locator('[data-key=p0]')
    field.fill('345')
    field.press('Enter')
    assert draft()['points'][-1][0] == 345
    edited = data()
    click('remove')
    assert len(draft()['points']) == 6
    kb.press('Control+z')
    assert data() == edited
    page.reload()
    assert data() == edited and data()['assets'] == old['assets']
    click('studio')
    click('line3')
    mouse.click(x,y)
    kb.press('Enter')
    mouse.dblclick(x-160,y-110)
    assert len(draft()['edges']) == 5
    click('curve')
    for dx,dy in [(0,0),(100,-60),(165,5)]:
        mouse.click(x+dx,y+dy)
        kb.press('Enter')
    assert len(draft()['edges']) == 17
    # Import an old, nonplanar bilinear patch through the real file input.
    patch = dict(old['draft'], points=[[-300,0,0],[300,0,0],[300,120,300],[-300,0,300]],
                 edges=[[0,1],[1,2],[2,3],[3,0]],
                 faces=[dict(ids=[0,1,2,3], method=2, color='#cc9966')])
    page.locator('#import').set_input_files(dict(name='patch.zj', mimeType='application/json',
        buffer=json.dumps(dict(old, draft=patch)).encode()))
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).draft.faces.length===1")
    click('studio')
    click('endpoint')
    for i in range(3):
        field = page.locator('[data-coordinate="'+str(i)+'"]')
        field.fill('0')
        field.press('Enter')
    assert draft() == patch
    kb.press('Enter')
    face = draft()['faces'][0]
    assert face == dict(patch['faces'][0], ids=[0,4,1,2,3], corners=[0,1,2,3])
    kb.press('Control+z')
    assert draft() == patch
    kb.press('Control+y')
    click('saveModel')
    assert data()['assets'][-1]['faces'][0] == face
    page.reload()
    assert draft()['faces'][0] == data()['assets'][-1]['faces'][0] == face
    click('space')
    click('walk')
    for key in 'wasd':
        shot = canvas.screenshot()
        kb.down(key)
        page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))')
        kb.up(key)
        assert canvas.screenshot() != shot, key
    assert not errors, errors
    print('Bilinear patch, warehouse and WASD OK')
    print('WebGL studio, old .zj, snap, split, edit, undo/redo, reload, brushes OK')
    ctx.close()
    for failure in ['read','backup']:
        ctx = browser.new_context()
        ctx.route('**/*',serve)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script("""
        localStorage.setItem('roomdraft.v1','  {broken fixture  ')
        const set=Storage.prototype.setItem
        Storage.prototype.setItem=function(k,v){
          if(k.includes('.recovery.'))throw new Error('quota')
          set.call(this,k,v)
        }
        """ + ("Storage.prototype.getItem=()=>{throw Error('denied')}" if failure=='read' else ''))
        page.goto(url)
        click('studio')
        click('confirm:studio')
        assert page.evaluate("localStorage['roomdraft.v1']") == '  {broken fixture  '
        assert not errors, errors
        ctx.close()
    print('Original bytes preserved on read and recovery failures')
    browser.close()
