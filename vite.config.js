import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { zipSync } from 'three/addons/libs/fflate.module.js'
const sources = [
  'index.html',
  'style.css',
  'package.json',
  'package-lock.json',
  'main.js',
  'library.js',
  'versions.js',
  'studio/precision.js',
  'studio/handles.js',
  'tests/precision.test.mjs',
  'tests/precision_browser.py',
  'tests/asset_browser.py',
  'help.js',
  'topics.js',
  'tests/help_browser.py',
  'tests/entry_browser.py',
  'tests/pan_browser.py',
  'tests/grip_browser.py',
  'tests/help.test.mjs',
  'ui.js',
  'plan.js',
  'ruler.js',
  'tests/assist.test.mjs',
  'tests/framing.test.mjs',
  'geometry.js',
  'project.js',
  'tests/compatibility.test.mjs',
  'tests/shapes.test.mjs',
  'tests/stress.mjs',
  'tests/check-glb.mjs',
  'studio.js',
  'studio/views.js',
  'studio/form.js',
  'tests/form.test.mjs',
  'tests/form_browser.py',
  'studio/parts.js',
  'studio/part-panel.js',
  'tests/parts.test.mjs',
  'tests/parts_browser.py',
  'tests/views.test.mjs',
  'tests/views_browser.py',
  'studio/erase.js',
  'studio/marquee.js',
  'tests/erase_browser.py',
  'tests/erase.test.mjs',
  'tests/erase-stress.mjs',
  'studio/anchor.js',
  'studio/snap.js',
  'studio/curves.js',
  'studio/brushes/freehand.js',
  'studio/rewind.js',
  'studio/sweep.js',
  'tests/sweep.test.mjs',
  'studio/flight.js',
  'tests/follow.test.mjs',
  'tests/follow_browser.py',
  'studio/crossings.js',
  'tests/crossings.test.mjs',
  'tests/crossings-stress.mjs',
  'tests/crossings_browser.py',
  'studio/look.js',
  'tests/look_browser.py',
  'tests/look.test.mjs',
  'studio/flight-nav.js',
  'studio/flight-tools.js',
  'studio/flight-path.js',
  'tests/flight-nav.test.mjs',
  'studio/nearest.js',
  'studio/flight-view.js',
  'tests/flight.test.mjs',
  'tests/rewind.test.mjs',
  'tests/freehand.test.mjs',
  'tests/curves.test.mjs',
  'studio/topology.js',
  'tests/topology.test.mjs',
  'tests/studio_browser.py',
  'tests/assist_browser.py',
  'tests/layout_browser.py',
  'tests/safety_browser.py',
  'studio/input.js',
  'studio/bindings.js',
  'tests/bindings.test.mjs',
  'tests/keys_browser.py',
  'studio/overlay.js',
  'tests/anchor.test.mjs',
  'scene.js',
  'presentation.js',
  'tests/presentation.test.mjs',
  'tests/presentation_browser.py',
  'tests/bedroom.mjs',
  'space.js',
  'model.js',
  'vite.config.js',
  '.gitignore',
  'README.md',
  'THIRD_PARTY.txt',
  'tests/layout.test.mjs',
]
function bundle() {
  return zipSync(
    Object.fromEntries(
      sources.map((file) => ['roomdraft/' + file, readFileSync(file)]),
    ),
  )
}
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/build/')) return 'three'
        },
      },
    },
  },
  plugins: [
    {
      name: 'source-download',
      configureServer(server) {
        server.middlewares.use('/roomdraft-source.zip', (req, res) => {
          res.setHeader('Content-Type', 'application/zip')
          res.end(Buffer.from(bundle()))
        })
      },
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'roomdraft-source.zip',
          source: bundle(),
        })
        this.emitFile({
          type: 'asset',
          fileName: 'THIRD_PARTY.txt',
          source: readFileSync('THIRD_PARTY.txt'),
        })
      },
    },
  ],
})
