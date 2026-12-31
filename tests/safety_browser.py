"""Run after npm run build with Python Playwright and Chromium. No live profile."""
import json
import subprocess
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
    for action in ['file','examples','demo','useDemo']:
        page.locator('[data-go="'+action+'"]').first.click()
    page.reload()

    def click(tool):
        page.locator('[data-go="'+tool+'"]').first.click()

    def data():
        return page.evaluate("JSON.parse(localStorage['roomdraft.v1'])")

    def state():
        return page.evaluate("[writes,localStorage['roomdraft.v1'],document.querySelector('[data-go=undo]').disabled]")

    def draft():
        return data()['draft']

    page.set_default_timeout(45000)
    other=ctx.new_page()
    other.goto(url)
    def change(pg,k,v):
        f=pg.locator('[data-key='+k+']').first
        f.fill(str(v))
        f.press('Enter')
    change(page,'height',3100)
    change(other,'thick',220)
    assert data()['height']==3100 and data()['thick']==160
    assert '另存' in other.locator('.saved').inner_text()
    with other.expect_download() as copy:
        other.locator('[data-go=export]').click()
    assert json.loads(copy.value.path().read_text())['thick']==220
    other.close()
    print('Concurrent edit and independent export OK')
    d=data()
    d['walls'] += [dict(id='wa'+str(i),a=[50+i*12,100],b=[50+i*12,225],holes=[]) for i in range(790)]
    page.locator('#import').set_input_files(dict(name='limit.zj',mimeType='application/json',buffer=json.dumps(d).encode()))
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).walls.length===800")
    before=state()
    click('wall')
    page.mouse.click(200,300)
    page.mouse.click(350,300)
    assert '800' in page.locator('#toast').inner_text() and state()==before
    click('box')
    page.mouse.move(270,330)
    page.mouse.down()
    page.mouse.move(440,490)
    page.mouse.up()
    assert state()==before
    d['walls'].append(dict(id='extra',a=[0,4000],b=[1000,4000],holes=[]))
    raw=json.dumps(d)
    page.evaluate("raw=>localStorage.setItem('roomdraft.v1',raw)",raw)
    page.reload()
    assert '800' in page.locator('.saved').inner_text() and state()[1]==raw
    click('erase')
    xy=page.locator('#stage svg path[d*="A"]').first.evaluate('''p=>{
      const z=p.getPointAtLength(0),c=new DOMPoint(z.y/2,0).matrixTransform(p.getScreenCTM())
      return [c.x,c.y]
    }''')
    # Remove an exterior wall away from its door.
    page.mouse.click(xy[0],xy[1]-55)
    assert len(data()['walls'])==800
    print('Wall limit, atomic box and 801-wall recovery OK')
    click('file')
    click('examples')
    click('demo')
    click('useDemo')
    click('confirm:space')
    click('studio')
    click('freehand')
    page.mouse.click(440,390)
    page.keyboard.press('Enter')
    before=state()
    click('flight')
    page.wait_for_function("()=>document.querySelector('[data-pointer]').getAttribute('aria-pressed')==='true'||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        page.keyboard.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    page.locator('[data-advanced]').click()
    page.locator('[data-tab=coil]').click()
    page.locator('[data-coil-add]').click()
    page.keyboard.press('Escape')
    click('line3')
    click('freehand')
    assert '193 个采样点' in page.locator('[data-stroke]').inner_text()
    click('plan')
    page.locator('dialog [data-go=close]').last.click()
    assert state()==before
    click('line3')
    click('export')
    with page.expect_download() as backup:
        click('finishStroke')
    assert len(json.loads(backup.value.path().read_text())['draft']['curves'][0]['samples'])==193
    assert state()[0]==before[0]+1
    print('Stroke pause, return and single commit OK')
    click('plan')
    # Repeated valid furniture assets reproduce an over-quota project.
    fixture=subprocess.check_output(['node','--input-type=module','-e',"""
    import {sample,blank} from './geometry.js'
    import {helix,sweep} from './studio/sweep.js'
    import {Vector3} from 'three'
    const path=[new Vector3(),...helix(new Vector3(),new Vector3(0,1,0),{radius:40,turns:12,pitch:20})]
    const mesh=sweep(path,Array.from({length:16},(_,i)=>[3*Math.cos(i*Math.PI/8),3*Math.sin(i*Math.PI/8)]))
    const d=sample()
    d.draft={...blank(),faces:[{ids:[],color:'#aabbcc',sweep:mesh}]}
    for(let i=0;i<10;i++)d.assets.push({...d.draft,id:'a'+i})
    d.name='容量测试'
    console.log(JSON.stringify(d))
    """],cwd=root.parent)
    assert len(fixture)>12000000
    page.locator('#import').set_input_files(dict(name='large.zj',mimeType='application/json',buffer=fixture))
    page.locator('.filename').get_by_text('容量测试').wait_for()
    with page.expect_download() as large:
        click('export')
    click('file')
    click("projectNew")
    click("projectEmpty")
    page.locator('#import').set_input_files(large.value.path())
    page.locator('.filename').get_by_text('容量测试').wait_for()
    with page.expect_download() as again:
        click('export')
    assert large.value.path().read_bytes()==again.value.path().read_bytes()
    assert not errors,errors
    print('Large project round trip OK',large.value.path().stat().st_size)
    browser.close()
