"""Run after npm run build with Python Playwright and Chromium. No live profile."""
import shutil
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'dist'
url = 'https://studio.invalid/'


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
    ctx = browser.new_context(viewport={"width": 1366, "height": 768},device_scale_factor=0.5)
    ctx.route('**/*', serve)
    page = ctx.new_page()
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    for action in ['file','examples','demo','useDemo']:
        page.locator('[data-go="'+action+'"]').first.click()
    page.reload()

    def click(action):
        page.locator(f'[data-go="{action}"]').first.click()

    def resize(w,h):
        page.set_viewport_size(dict(width=w,height=h))
        page.wait_for_timeout(450)

    def separate(a,b):
        p,q = [page.locator(k).first.bounding_box() for k in (a,b)]
        if p and q:
            assert any(p[k]+p[size]<=q[k] or q[k]+q[size]<=p[k]
                       for k,size in [('x','width'),('y','height')]), (a,b,p,q)

    sizes = [(1366,768),(1024,768),(800,600),(390,844),(1280,720)]
    resize(390,844)
    labels = page.locator('#stage text').all_text_contents()
    assert '阳台' in labels and 'm²' not in labels[labels.index('阳台')+1]
    resize(1024,768)
    click('space')
    page.locator('dialog [data-go="confirm:space"]').click()
    click('fit')
    click('studio')
    click('file')
    click('examples')
    click('table')
    for w,h in sizes:
        resize(w,h)
        print('Tool rail and overlays', w, h)
        assert page.locator("#top").evaluate("e=>e.scrollWidth<=e.clientWidth+1"),w
        assert page.locator('#tools').evaluate('e=>e.scrollHeight<=e.clientHeight+1')
        separate('.axis','#hint .float')
        separate('.spatial-anchor','#hint .float')
        separate('#foot .float','#hint .float')
        separate('.anchor-panel','#hint .float')
        if w <= 1024:
            assert not page.locator('.anchor-panel').evaluate('e=>e.open')
        click('fit')
    click('freehand')
    page.locator('canvas').first.click()
    resize(800,600)
    assert page.locator('.xyz').is_visible()
    assert all(k in page.locator('.xyz').inner_text() for k in 'XYZ')
    page.keyboard.press('Enter')
    click('flight')
    page.wait_for_function("()=>document.querySelector('[data-pointer]').getAttribute('aria-pressed')==='true'||document.querySelector('#toast').textContent.includes('无法锁定')")
    if page.evaluate('!!document.pointerLockElement'):
        page.keyboard.press('Control')
        page.wait_for_function('()=>!document.pointerLockElement')
    page.locator('[data-advanced]').click()
    page.locator('[data-tab=assist]').click()
    for w,h in sizes:
        resize(w,h)
        separate('.fp-controls','.fp-aim')
        separate('.fp-controls','.fp-predict')
        page.locator('.fp-controls').evaluate('e=>e.scrollTop=e.scrollHeight')
        for key in ['exit','finish']:
            assert page.locator(f'[data-{key}]').evaluate("""e=>{
              const b=e.getBoundingClientRect()
              return document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===e
            }"""), (w,key)
    page.locator('.fp [data-go=help]').click()
    assert page.locator('.manual-list summary').first.inner_text()=='锚点驾驶'
    page.keyboard.press('Escape')
    assert page.locator('.fp-position').is_visible()
    assert not errors,errors
    print('Layout checks passed')
    browser.close()
