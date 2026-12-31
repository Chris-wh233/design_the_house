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
        if tool in ('newDraft','table') or tool.startswith('edit:'):
            accept=page.locator('dialog[open] [data-go="replaceDraft:'+tool+'"]')
            if accept.count():accept.click()

    def data():
        return page.evaluate("JSON.parse(localStorage['roomdraft.v1'])")

    def state():
        return page.evaluate("[writes,localStorage['roomdraft.v1'],document.querySelector('[data-go=undo]').disabled]")

    def draft():
        return data()['draft']

    def check_glb(download):
        subprocess.run(['node',str(root.parent/'tests/check-glb.mjs'),str(download.path())],
                       input=json.dumps(draft()), text=True, check=True)

    old = data()
    f=page.locator('[data-key=height]').first
    f.fill('');f.press('Enter')
    assert data()['height']==2800 and f.input_value()=='2800'
    xy=page.evaluate("""()=>{let p=document.querySelector('#stage svg path[d*="A"]'),z=p.getPointAtLength(0),c=new DOMPoint(z.y/2,0).matrixTransform(p.getScreenCTM());return [c.x,c.y]}""")
    page.mouse.click(*xy)
    for k in ['flip','reverse']:
        get=lambda:data()['walls'][1]['holes'][1][k]
        v=get();click(k);assert get()!=v;click(k);assert get()==v
    assert data()==old
    page.reload()
    click('confirm:space')
    click('studio')
    canvas = page.locator('canvas')
    b = canvas.bounding_box()
    x, y = b['x'] + b['width']/2, b['y'] + b['height']/2
    mouse, kb = page.mouse, page.keyboard

    def locate(dx, dy):
        mouse.click(x+dx, y+dy)
        kb.press('Enter')

    before_shapes=state()
    empty_shape=draft()
    rail = page.locator('#tools')
    height = rail.bounding_box()['height']
    assert not page.locator('[data-go=cube]').count()
    click('shapes')
    assert rail.bounding_box()['height']==height
    assert rail.locator('.shape-label').all_inner_texts()==['立体','二维面']
    rail.hover()
    mouse.wheel(0,-800)
    page.wait_for_function("document.querySelector('#tools').scrollTop===0")
    mouse.wheel(0,800)
    page.wait_for_function("document.querySelector('#tools').scrollTop>0")
    click('shapes')
    assert rail.bounding_box()['height']==height and state()==before_shapes
    click('shapes')
    for key,count in [('quad',1),('triangle',1),('circle',1),('sphere',96),('cube',6),('cyl',26)]:
        click(key)
        form=page.locator('#shape-form')
        submit=form.locator('[type=submit]')
        if key=='quad':
            assert '二维面' in page.locator('dialog h2').inner_text()
            field=form.locator('[data-key=fourth]')
            field.fill('1500')
            submit.click()
            assert form.is_visible() and form.locator('[role=alert]').inner_text() and state()==before_shapes
            field.fill('350')
            form.locator('select').select_option('XY')
        submit.click()
        assert len(draft()['faces'])==count and not page.locator('.mesh-note.warning').count(),key
        if key=='quad':
            assert all(p[2]==0 for p in draft()['points'])
        kb.press('Control+z')
        assert draft()==empty_shape and not errors,errors
    click('shapes')
    print('Shape drawer, wheel, validation, flat faces, solids and undo OK')
    click('freehand')
    status = page.locator('[data-stroke]')
    def coords():
        return page.locator('[data-coordinate]').evaluate_all('es=>es.map(e=>+e.value)')
    def drag(dx,dy,sx,sy,button='left'):
        mouse.move(x+dx,y+dy)
        mouse.down(button=button)
        mouse.move(x+dx+sx,y+dy+sy,steps=4)
        mouse.up(button=button)
    before = state()
    # A pure camera-depth step has almost zero screen displacement.
    import math
    kb.press('3')
    locate(0,0)
    origin=coords()
    kb.press('w')
    depth=coords()
    drag(15,25,65,-40,'right')
    mouse.wheel(0,180)
    page.wait_for_timeout(250)
    assert coords()==depth
    kb.press('u')
    trimmed=coords()
    assert trimmed!=depth and state()==before
    kb.press('d')
    kb.press('Enter')
    rewound=draft()['curves'][0]
    pts=rewound['samples']
    assert len(pts)==3 and state()[0]==before[0]+1
    assert abs(math.dist(pts[0],pts[1])-(100-rewound['pixelLengths'][1]))<1e-6
    assert abs(math.dist(pts[1],pts[2])-100)<1e-6
    committed=state()
    kb.press('u')
    assert state()==committed
    kb.press('Control+z')
    assert draft()==old['draft']
    kb.press('Control+y')
    assert draft()['curves'][0]==rewound
    kb.press('Control+z')
    before=state()
    locate(0,0)
    origin=coords()
    drag(-100,0,240,0)
    end=coords()
    kb.down('u')
    page.wait_for_timeout(530)
    kb.up('u')
    stopped=coords()
    assert stopped!=end and stopped!=origin
    page.wait_for_timeout(280)
    assert stopped==coords() and '已暂停' in status.inner_text()
    kb.down('u')
    page.wait_for_timeout(370)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    paused=coords()
    page.wait_for_timeout(250)
    kb.up('u')
    assert paused==coords() and state()==before
    kb.press('Escape')
    kb.press('1')
    locate(0,0)
    origin=coords()
    kb.press('w')
    kb.press('u')
    assert coords()==origin and '1 个采样点' in status.inner_text()
    kb.press('u')
    assert coords()==origin and state()==before
    kb.press('Escape')
    kb.press('2')
    print('U depth, orbit/zoom, branch, hold/release, blur, origin, undo isolation OK')
    locate(-90,0)
    drag(100,80,48,-32)
    assert '已暂停' in status.inner_text()
    last = coords()
    kb.press('w')
    assert last != coords()
    tip=coords()
    page.wait_for_timeout(300)
    assert tip==coords() and '已暂停' in status.inner_text()
    canvas.focus()
    assert canvas.evaluate('''el => ['ArrowLeft','ArrowRight'].every(key =>
        !el.dispatchEvent(new KeyboardEvent('keydown',{key,altKey:true,bubbles:true,cancelable:true})))''')
    image = canvas.screenshot()
    kb.down('Shift')
    drag(40,50,80,45)
    kb.up('Shift')
    page.wait_for_timeout(250)
    assert canvas.screenshot()!=image and state()==before
    assert tip==coords()
    drag(-180,30,32,24)
    tip=coords()
    assert state()==before
    mouse.click(x+180,y+50)
    assert '临时连接' in status.inner_text() and coords()!=tip
    kb.press('Escape')
    assert tip==coords() and '已暂停' in status.inner_text()
    kb.press('Space')
    mouse.click(x+150,y+60)
    assert state()==before
    kb.press('Enter')
    saved_free=draft()
    free=saved_free['curves'][0]
    assert free['type']=='freehand' and len(saved_free['points'])==2
    assert state()[0]==before[0]+1
    assert len(free['samples'])==12 and len(free['pixelLengths'])==12,free
    assert free['pinned']==[10,11]
    import math
    lengths=[math.dist(a,b) for a,b in zip(free['samples'],free['samples'][1:])]
    assert abs(lengths[4]-10)<1e-6 and abs(lengths[9]-10)<1e-6
    assert abs(lengths[0]/free['pixelLengths'][1]-math.hypot(12,8))<.01
    assert abs(lengths[5]/free['pixelLengths'][6]-10)<.01
    kb.press('Control+z')
    assert draft()==old['draft']
    kb.press('Control+y')
    assert draft()==saved_free
    page.reload()
    assert draft()==saved_free
    click('studio')
    click('newDraft')
    click('freehand')
    page.locator('[data-key=smooth]').select_option('0')
    before=state()
    mouse.dblclick(x-100,y+40)
    kb.press('d')
    mouse.click(x+60,y-60)
    kb.press('Escape')
    kb.press('Escape')
    assert state()==before and '等待起点' in status.inner_text()
    locate(-100,0)
    drag(0,30,40,-40)
    mouse.dblclick(x+80,y+20)
    assert state()[0]==before[0]+1 and draft()['curves'][0]['smoothing']==0
    assert len(draft()['curves'][0]['pinned'])==2
    print('Freehand drag, keyboard, orbit, no jump, pause, temporary link, undo, reload OK')
    click('newDraft')

    click('freehand')
    locate(-100,50)
    drag(0,0,160,0)
    drag(0,0,0,-120)
    drag(0,0,-160,0)
    mouse.dblclick(x-98,y+51)
    assert len(draft()['points'])==1
    click('fill')
    assert draft()['faces'][0]['sides']==[draft()['curves'][0]['id']]
    with page.expect_download(timeout=15000) as glb:
        click('glb')
    check_glb(glb.value)
    click('saveModel')
    free_asset=data()['assets'][-1]
    click('place:'+free_asset['id'])
    scale = page.locator('[data-key=scale]')
    before_scale = state()
    scale.fill('150')
    scale.press('Enter')
    assert state()==before_scale
    mouse.move(x,y)
    mouse.click(x,y)
    assert data()['items'][-1]['asset']==free_asset['id']
    assert data()['items'][-1]['scale']==1.5
    scale.fill('75')
    scale.press('Enter')
    assert data()['items'][-1]['scale']==.75 and data()['assets'][-1]==free_asset
    kb.press('Control+z')
    assert data()['items'][-1]['scale']==1.5
    kb.press('Control+y')
    assert data()['items'][-1]['scale']==.75
    with page.expect_download() as saved:
        click('export')
    free_project=data()
    page.reload()
    assert data()==free_project
    click('studio')
    click('newDraft')
    page.locator('#import').set_input_files(saved.value.path())
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).draft.curves?.[0]?.type==='freehand'")
    assert data()==free_project
    print('Closed freehand, fill, GLB, warehouse, placement, .zj round trip OK')
    click('studio')
    click('newDraft')
    locate(-130, 0)
    kb.press('x')
    locate(70, 40)
    kb.press('y')
    locate(40, -90)
    kb.press('z')
    locate(95, 60)
    pts = draft()['points']
    assert len(pts) == 4
    for i in range(3):
        assert all(pts[i][j] == pts[i+1][j] for j in range(3) if i != j)
    kb.press('Escape')
    click('newDraft')
    click('arc')
    before = state()
    locate(-130, 0)
    locate(0, 0)
    locate(130, 0)
    assert state() == before, 'collinear arc wrote data'
    locate(100, -105)
    assert draft()['curves'][0]['type'] == 'arc'
    assert len(draft()['points']) == 2 and state()[0] == before[0]+1
    click('newDraft')
    click('curve')
    before = state()
    locate(-130, 0)
    locate(0, -160)
    assert state() == before
    mouse.dblclick(x+130,y)
    assert len(draft()['points']) == 2 and draft()['version'] == 2
    assert state()[0] == before[0]+1
    click('line3')
    locate(-130, 0)
    locate(130, 0)
    kb.press('Escape')
    click('fill')
    assert len(draft()['faces']) == 1
    click('pick')
    click('part:toggle:base')
    click('part:enter')
    mouse.click(x, y-80)
    field = page.locator('[data-key=control1]')
    prior = draft()
    field.fill(str(float(field.input_value()) + 20.25))
    field.press('Enter')
    assert draft()['points'] == prior['points'] and draft()['curves'] != prior['curves']
    kb.press('Control+z')
    assert draft() == prior
    kb.press('Control+y')
    assert draft()['curves'] != prior['curves']
    kb.press('Control+z')
    click('endpoint')
    click('fit')
    # Use the source midpoint after undo has refitted the camera.
    curve = prior['curves'][0]
    for i in range(3):
        pos = (prior['points'][0][i]+2*curve['control'][i]+prior['points'][1][i])/4
        field = page.locator('[data-coordinate="'+str(i)+'"]')
        field.fill(str(pos))
        field.press('Enter')
    assert draft() == prior
    kb.press('Enter')
    split = draft()
    assert len(split['curves']) == 2 and len(split['faces'][0]['ids']) == 3
    kb.press('Control+z')
    assert draft() == prior
    kb.press('Control+y')
    assert draft() == split
    with page.expect_download(timeout=15000) as dl:
        click('glb')
    check_glb(dl.value)
    click('saveModel')
    assert data()['assets'][-1]['curves'] == split['curves']
    asset_id = data()['assets'][-1]['id']
    click('place:'+asset_id)
    mouse.move(x,y)
    mouse.click(x,y)
    assert data()['items'][-1]['asset'] == asset_id
    with page.expect_download() as backup:
        click('export')
    stored = data()
    assert json.loads(backup.value.path().read_bytes()) == stored
    page.reload()
    assert data() == stored
    click('studio')
    click('newDraft')
    page.locator('#import').set_input_files(backup.value.path())
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).draft.curves?.length===2")
    assert data() == stored
    click('store')
    click('edit:'+asset_id)
    assert data()['items']==stored['items'] and data()['assets']==stored['assets']
    click('plan')
    assert not errors, errors
    print('Axis chain, arc rejection/retry, Bezier edit, fill/split, GLB, placement, v2 .zj OK')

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
    probe = page.locator('.point-probe')
    assert probe.is_hidden()
    click('inspect')
    mouse.move(x,y)
    assert probe.is_visible() and probe.locator('strong').all_text_contents()==['—']*3
    mouse.click(x,y)
    assert probe.locator('strong').all_text_contents()==['0.00']*3
    kb.press('d')
    assert any(float(n)!=0 for n in probe.locator('strong').all_text_contents())
    mouse.move(x+180,y+160)
    assert probe.is_hidden() and state()==before
    click('inspect')
    mouse.move(x,y)
    assert probe.is_hidden()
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
    click('part:toggle:base')
    click('part:enter')
    mouse.click(x+160,y+113)
    field = page.locator('[data-key=p0]')
    field.fill('345.25')
    field.press('Enter')
    assert draft()['points'][-1][0] == 345.25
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
    assert len(draft()['edges']) == 5 and draft()['curves'][0]['type'] == 'quadraticBezier'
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
    with page.expect_download(timeout=15000) as patch_download:
        click('glb')
    check_glb(patch_download.value)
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
    # Exercise the public project/plan controls in an isolated profile.
    click('help')
    assert '导出 GLB' in page.locator('.manual-list').inner_text()
    kb.press('Escape')
    click('file')
    click('new')
    page.locator('dialog [data-key=width]').fill('7200')
    page.locator('dialog [data-key=depth]').fill('4600')
    click('rect')
    assert len(data()['walls'])==4 and len(data()['rooms'])==1
    click('confirm:space')
    assert canvas.evaluate("el=>!!el.getContext('webgl2')")
    assert data()['confirmed'] and data()['assets'][0]==old['assets'][0]
    click('library')
    copy_id=data()['assets'][-1]['id']
    prior_assets=data()['assets']
    click('edit:'+copy_id)
    page.locator('[data-key=name]').fill('独立副本')
    page.locator('[data-key=name]').press('Enter')
    assert draft()['name']=='独立副本' and data()['assets']==prior_assets
    print('Rectangular plan, empty 3D room and independent asset copy OK')

    # 1,000 short paths plus one long path. Observe the actual canvas handler
    # synchronously; report scheduling and software WebGL separately.
    big = dict(old, name='stress', confirmed=True)
    pts, curves = [], []
    for i in range(1000):
        x0,y0=(i%40)*100-1950,(i//40)*100-1200
        pts.extend([[x0,y0,0],[x0+70,y0,0]])
        curves.append(dict(type='quadraticBezier',id='b'+str(i),start=2*i,end=2*i+1,control=[x0+35,y0+90,30]))
    path=[[i/19999*4000-2000,math.sin(i*.004)*500,math.sin(i*.01)*150] for i in range(20000)]
    pts.extend([path[0],path[-1]])
    curves.append(dict(type='freehand',id='path',start=2000,end=2001,samples=path,pinned=[],smoothing=.3,pixelLengths=[1]*20000))
    big['draft']=dict(name='pressure',version=2,points=pts,curves=curves,faces=[],edges=[])
    page.set_default_timeout(30000)
    page.locator('#import').set_input_files(dict(name='stress.zj',mimeType='application/json',buffer=json.dumps(big).encode()))
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).name==='stress'")
    click('studio')
    assert page.locator('[data-go=glb]').is_disabled()
    assert page.locator('[data-go=saveModel]').is_enabled()  # 点线作品可独立入库
    before=state()
    perf=canvas.evaluate("""async el=>{
      const bounds=el.getBoundingClientRect(),times=[],frames=[]
      const controls=document.querySelector('#tools').firstChild
      const gl=el.getContext('webgl2')
      const original=gl.createBuffer
      let buffers=0
      gl.createBuffer=function(){buffers++;return original.call(this)}
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
      await frame();await frame()
      const initial=buffers
      for(let i=-10;i<100;i++){
        const event=new PointerEvent('pointermove',{clientX:bounds.left+bounds.width*(.25+(i*37%100)/200),clientY:bounds.top+bounds.height*(.25+(i*17%100)/200)})
        const start=performance.now()
        el.dispatchEvent(event)
        if(i>=0)times.push(performance.now()-start)
      }
      let last=await frame()
      for(let i=0;i<12;i++){
        el.dispatchEvent(new PointerEvent("pointermove",{clientX:bounds.left+bounds.width*(.4+i/100),clientY:bounds.top+bounds.height*.5}))
        const now=await frame();frames.push(now-last);last=now
      }
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      const renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'
      gl.createBuffer=original
      times.sort((a,b)=>a-b)
      return {renderer,medianMs:times[49],p95Ms:times[94],meanFrameMs:frames.reduce((a,b)=>a+b)/frames.length,stableTools:controls===document.querySelector('#tools').firstChild,newBuffers:buffers-initial}
    }""")
    print('Browser stress',perf)
    assert perf['stableTools'] and perf['newBuffers']==0
    mouse.move(x,y)
    mouse.click(x,y)
    kb.press('d')
    assert state()==before
    click('freehand')
    locate(0,0)
    click('flight')
    page.wait_for_function("()=>document.querySelector('[data-pointer]').getAttribute('aria-pressed')==='true'||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        page.keyboard.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    fp_start=page.locator('.fp-position').inner_text()
    kb.down('Enter')
    kb.down('a')
    fp_time=page.evaluate('''async ()=>{
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
      const start=await frame()
      for(let i=0;i<11;i++)await frame()
      return ((await frame())-start)/12
    }''')
    kb.up('a')
    kb.up('Enter')
    assert page.locator('.fp-position').inner_text()!=fp_start
    assert page.locator('.fp-near strong').inner_text().endswith(' mm')
    kb.press('Escape')
    assert state()==before
    print('First-person mixed stress, mean frame ms',fp_time)
    page.reload()
    assert data()['draft']==big['draft']
    assert not errors,errors
    ctx.close()
    # Fresh isolated profile for first-person keyboard and map controls.
    ctx = browser.new_context(viewport={'width':1280, 'height':820})
    ctx.route('**/*',serve)
    page=ctx.new_page()
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script('''window.writes=0
        const set=Storage.prototype.setItem
        Storage.prototype.setItem=function(...args){
            window.writes++
            return set.apply(this,args)
        }''')
    page.goto(url)
    mouse,kb=page.mouse,page.keyboard
    b=page.locator('canvas').bounding_box()
    x,y=b['x']+b['width']/2,b['y']+b['height']/2
    assert not page.locator('[data-go=flight]').count()
    click('endpoint')
    locate(0,0)
    click('freehand')
    flight_button=page.locator('[data-go=flight]')
    assert flight_button.is_disabled()
    locate(0,0)
    before_fp=state()
    click('flight')
    page.wait_for_function("()=>document.querySelector('[data-pointer]').getAttribute('aria-pressed')==='true'||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        page.keyboard.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    hud=page.locator('.fp-position')
    distance=page.locator('.fp-near strong')
    assert hud.is_visible() and distance.inner_text()=='0.00 mm',errors
    mouse.move(500,400)
    mouse.down()
    mouse.move(690,500)
    mouse.up()
    mouse.dblclick(650,450)
    mouse.wheel(0,300)
    assert distance.inner_text()=='0.00 mm'
    kb.press('Enter')
    assert distance.inner_text()=='10.00 mm' and '视野外' in page.locator('.fp-near').inner_text(), errors
    page.locator('[data-settings]').click()
    angle=page.locator('[data-param=angle]')
    angle.fill('90')
    angle.press('Enter')
    kb.press('d')
    kb.press('d')
    assert page.locator('.fp-marker').is_visible(),errors
    kb.press('a')
    kb.press('Enter')
    assert distance.inner_text()=='14.14 mm',hud.inner_text()
    kb.press('w')
    heading=hud.inner_text().split('俯仰')[-1]
    kb.press('u')
    assert distance.inner_text()=='10.00 mm' and heading==hud.inner_text().split('俯仰')[-1]
    for axis in 'xzy':
        kb.press(axis)
        assert page.locator('.fp-axes [aria-pressed=true]').inner_text()==axis.upper()
    mini=page.locator('.fp-map')
    size=mini.bounding_box()['width']
    page.locator('[data-resize="40"]').click()
    assert mini.bounding_box()['width']>size
    mini.click()
    scale_text=page.locator('.fp-map output').inner_text()
    for _ in range(5):
        mouse.wheel(0,180)
    page.wait_for_function("v=>document.querySelector('.fp-map output').innerText!==v",arg=scale_text)
    kb.press('Enter')
    assert distance.inner_text()=='14.14 mm'
    kb.press('Control+z')
    assert state()==before_fp
    kb.press('Escape')
    assert not hud.count() and state()==before_fp and '3 个采样点' in page.locator('[data-stroke]').inner_text()
    click('flight')
    page.wait_for_function("()=>document.querySelector('[data-pointer]').getAttribute('aria-pressed')==='true'||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        page.keyboard.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    kb.press('1')
    kb.down('Enter')
    page.wait_for_timeout(420)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    last=hud.inner_text()
    page.wait_for_timeout(150)
    assert hud.inner_text()==last
    kb.up('Enter')
    kb.press('Control+Enter')
    assert not hud.count() and state()[0]==before_fp[0]+1 and not errors,errors
    assert len(draft()['curves'][0]['samples'])>3
    kb.press('Control+z')
    assert state()[1]==before_fp[1]
    kb.press('Control+y')
    committed=draft()
    page.reload()
    assert draft()==committed
    print('First person steering, rewind, markers, map, focus and persistence OK')
    click('studio')
    # Precision, local path recovery, display controls and target braking.
    click('file')
    click('examples')
    click('table')
    click('freehand')
    for i,n in enumerate([480,940,930]):
        f=page.locator('[data-coordinate]').nth(i)
        f.fill(str(n))
        f.press('Enter')
    kb.press('Enter')
    snap=state()
    click('flight')
    page.wait_for_function("()=>document.querySelector('[data-pointer]').getAttribute('aria-pressed')==='true'||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        page.keyboard.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    forecast=page.locator('.fp-predict')
    stats=page.locator('.fp-stats')
    assert '前方 表面' in forecast.inner_text(), forecast.inner_text()
    kb.press('f')
    assert '锁定 表面' in forecast.inner_text(),forecast.inner_text()
    kb.press('f')
    for label in ['半透明','线框','正常']:
        kb.press('m')
        assert label in page.locator('[data-cmd=display]').inner_text()
    def go(expr):
        kb.press('l')
        field=page.locator('[data-length]')
        field.fill(expr)
        field.press('Enter')
    go('5/0')
    assert '累计 0 ' in stats.inner_text()
    kb.press('Escape')
    go('1200/4')
    assert '累计 300 ' in stats.inner_text(), stats.inner_text()
    kb.press('k')
    assert '检查点 1' in stats.inner_text()
    page.locator('[data-exact=yaw]').fill('90')
    pitch=page.locator('[data-exact=pitch]')
    pitch.fill('0')
    pitch.press('Enter')
    assert '90.00° / 0.00°' in hud.inner_text(),hud.inner_text()
    go('25*2')
    assert '本段 50 ' in stats.inner_text()
    kb.press('Shift+u')
    assert '可恢复 50 mm' in stats.inner_text() and '累计 300 ' in stats.inner_text()
    kb.press('i')
    assert '可恢复' in stats.inner_text()
    kb.press('Shift+u')
    kb.press('Shift+h')
    kb.press('Shift+k')
    assert '检查点 0' in stats.inner_text()
    page.locator('[data-tab=target]').click()
    page.locator('[data-kind]').select_option('xyz')
    for axis,n in zip('XYZ',[100,250,-100]):
        page.locator('[data-exact='+axis+']').fill(str(n))
    page.locator('[data-cmd=lock]').click()
    assert '锁定 指定坐标' in forecast.inner_text()
    go('2000')
    assert 'X 100.00' in hud.inner_text() and 'Z -100.00' in hud.inner_text()
    assert '可恢复' not in stats.inner_text()
    page.locator('[data-tab=target]').click()
    page.locator('[data-kind]').select_option('start')
    page.locator('[data-cmd=lock]').click()
    go('5000')
    assert '直距 0 ' in stats.inner_text() and state()==snap
    kb.press('Control+Enter')
    curve=draft()['curves'][-1]
    assert curve['start']==curve['end'] and state()[0]==snap[0]+1
    kb.press('Control+z')
    assert state()[1]==snap[1] and not errors,errors
    print('Flight prediction, lock, precision, local recovery, statistics and closed path OK')
    ctx.close()
    # Fresh isolated profile for first-person keyboard and map controls.
    ctx = browser.new_context(viewport={'width':1280, 'height':820})
    ctx.route('**/*',serve)
    page=ctx.new_page()
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script('''window.writes=0
        const set=Storage.prototype.setItem
        Storage.prototype.setItem=function(...args){
            window.writes++
            return set.apply(this,args)
        }''')
    page.goto(url)
    mouse,kb=page.mouse,page.keyboard
    click('freehand')
    for i,n in enumerate([100,300,200]):
        field=page.locator('[data-coordinate]').nth(i)
        field.fill(str(n))
        field.press('Enter')
    kb.press('Enter')
    base=state()
    click('flight')
    page.wait_for_function("()=>document.querySelector('[data-pointer]').getAttribute('aria-pressed')==='true'||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        page.keyboard.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    page.locator('[data-advanced]').click()
    page.locator('[data-tab=assist]').click()
    for attr,value in [('grid','三面'),('mirror','0'),('direction','X')]:
        page.locator('[data-'+attr+']').select_option(value)
    page.locator('[data-gradient]').check()
    field=page.locator('[data-param=fov]')
    field.fill('90')
    field.press('Enter')
    kb.press('Enter')
    kb.press('b')
    kb.down('r')
    kb.press('Enter')
    assert '回头观察' in page.locator('.fp-position').inner_text()
    kb.up('r')
    field=page.locator('[data-radius]')
    field.fill('50')
    field.press('Enter')
    kb.press('Enter')
    kb.press('u')
    kb.press('i')
    assert state()==base
    kb.press('Control+Enter')
    a,b=draft()['curves'][-2:]
    assert 1 in a['pinned'] and len(a['samples'])>4,a
    assert a['samples'][1]==[110,300,200],a
    for p,q in zip(a['samples'],b['samples']):
        assert q==[-p[0],p[1],p[2]]
    assert state()[0]==base[0]+1
    kb.press('Control+z')
    assert state()[1]==base[1]
    kb.press('Control+y')
    page.reload()
    assert draft()['curves'][-2:]==[a,b] and not errors,errors
    print('Rear view, grid, FOV, constraint, arc, pin, mirror, undo and reload OK')
    ctx.close()
    # Fresh isolated profile for first-person keyboard and map controls.
    ctx = browser.new_context(viewport={'width':1280, 'height':820})
    ctx.route('**/*',serve)
    page=ctx.new_page()
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script('''window.writes=0
        const set=Storage.prototype.setItem
        Storage.prototype.setItem=function(...args){
            window.writes++
            return set.apply(this,args)
        }''')
    page.goto(url)
    for action in ['file','examples','demo','useDemo']:
        page.locator('[data-go="'+action+'"]').first.click()
    page.reload()
    click('confirm:space')
    click('studio')
    mouse,kb=page.mouse,page.keyboard
    b=page.locator('canvas').bounding_box()
    x,y=b['x']+b['width']/2,b['y']+b['height']/2
    click('freehand')
    for i,n in enumerate([100,300,200]):
        field=page.locator('[data-coordinate]').nth(i)
        field.fill(str(n))
        field.press('Enter')
    kb.press('Enter')
    base=state()
    click('flight')
    page.wait_for_function("()=>document.querySelector('[data-pointer]').getAttribute('aria-pressed')==='true'||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        page.keyboard.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    page.locator('[data-advanced]').click()
    page.locator('[data-tab=coil]').click()
    page.locator('[data-coil-axis]').select_option('Y')
    page.locator('[data-coil-add]').click()
    assert state()==base
    page.locator('[data-sweep]').click()
    form=page.locator('#sweep-form')
    form.locator('[data-key=a]').fill('120')
    form.locator('button').click()
    assert form.locator('[role=alert]').inner_text() and state()==base
    form.locator('select').select_option('rect')
    form.locator('[data-key=a]').fill('10')
    form.locator('button').click()
    assert not errors,errors
    assert not form.is_visible(), form.inner_text()
    generated=draft()
    assert len(generated['faces'][0]['sweep']['vertices'])==193*4
    assert len(generated['curves'][0]['samples'])==193
    assert state()[0]==base[0]+1
    kb.press('Control+z')
    assert state()[1]==base[1]
    kb.press('Control+y')
    assert draft()==generated
    with page.expect_download(timeout=15000) as glb:
        click('glb')
    check_glb(glb.value)
    click('saveModel')
    asset=data()['assets'][-1]
    click('place:'+asset['id'])
    mouse.move(x,y)
    mouse.click(x,y)
    assert data()['items'][-1]['asset']==asset['id']
    with page.expect_download() as saved:
        click('export')
    sweep_project=data()
    page.reload()
    assert data()==sweep_project
    click('studio')
    click('newDraft')
    page.locator('#import').set_input_files(saved.value.path())
    page.wait_for_function("JSON.parse(localStorage['roomdraft.v1']).draft.curves?.[0]?.type==='freehand'")
    assert data()==sweep_project

    assert draft()==generated and not errors,errors
    print('Helix, sweep rejection, solid, GLB, undo/redo and reload OK')
    ctx.close()
    for failure in ['read','backup','invalid_curve','invalid_stroke']:
        raw = '  {broken fixture  '
        if failure == 'invalid_stroke':
            damaged = json.loads(json.dumps(free_project))
            damaged['draft']['curves'][0]['pixelLengths'][0] = -1
            raw = json.dumps(damaged)
        if failure == 'invalid_curve':
            damaged = json.loads(json.dumps(stored))
            damaged['draft']['curves'][0]['end'] = 99999
            raw = json.dumps(damaged)
        ctx = browser.new_context()
        ctx.route('**/*',serve)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script("localStorage.setItem('roomdraft.v1',"+json.dumps(raw)+");"+"""
        const set=Storage.prototype.setItem
        Storage.prototype.setItem=function(k,v){
          if(k.includes('.recovery.'))throw new Error('quota')
          set.call(this,k,v)
        }
        """ + ("Storage.prototype.getItem=()=>{throw Error('denied')}" if failure=='read' else ''))
        page.goto(url)
        click('studio')
        assert page.evaluate("localStorage['roomdraft.v1']") == raw
        assert not errors, errors
        ctx.close()
    print('Original bytes preserved on read and recovery failures')
    browser.close()
