import {
  MousePointer2,
  PenLine,
  DoorOpen,
  DoorClosed,
  Grid2x2,
  Square,
  RectangleHorizontal,
  HousePlus,
  SquareDashed,
  Hand,
  Keyboard,
  Ruler,
  MoveHorizontal,
  Undo2,
  Redo2,
  Minus,
  Plus,
  Maximize,
  Magnet,
  Grid3x3,
  Scan,
  ChevronDown,
  ChevronUp,
  Circle,
  Globe,
  ChevronRight,
  ChevronLeft,
  CircleHelp,
  Search,
  CheckCheck,
  Download,
  Upload,
  Warehouse,
  Box,
  Boxes,
  PencilRuler,
  Sofa,
  BedDouble,
  BedSingle,
  ShowerHead,
  CookingPot,
  Flower2,
  X,
  Check,
  Eraser,
  Trash2,
  RotateCw,
  Copy,
  PaintBucket,
  FlipHorizontal,
  FlipVertical,
  Move3d,
  Cable,
  Pentagon,
  Cylinder,
  PersonStanding,
  Footprints,
  Eye,
  EyeOff,
  Layers,
  SquareStack,
  House,
  PackagePlus,
  FilePlus2,
  FolderOpen,
  FileJson,
  FileCode2,
  Monitor,
  Crosshair,
  Home,
  Triangle,
  Armchair,
  Save,
  Move,
  Axis3D,
  LayoutDashboard,
  DraftingCompass,
  PanelRight,
  SwatchBook,
  ArrowUpFromLine,
  PlusCircle,
  MoveDiagonal,
  Compass,
  BringToFront,
  SquarePen,
  ScanLine,
  DoorClosed as Door,
} from 'lucide'
const set = {
  MousePointer2,
  PenLine,
  DoorOpen,
  DoorClosed,
  Grid2x2,
  Square,
  RectangleHorizontal,
  HousePlus,
  SquareDashed,
  Hand,
  Keyboard,
  Ruler,
  MoveHorizontal,
  Undo2,
  Redo2,
  Minus,
  Plus,
  Maximize,
  Magnet,
  Grid3x3,
  Scan,
  ChevronDown,
  ChevronUp,
  Circle,
  Globe,
  ChevronRight,
  ChevronLeft,
  CircleHelp,
  Search,
  CheckCheck,
  Download,
  Upload,
  Warehouse,
  Box,
  Boxes,
  PencilRuler,
  Sofa,
  BedDouble,
  BedSingle,
  ShowerHead,
  CookingPot,
  Flower2,
  X,
  Check,
  Eraser,
  Trash2,
  RotateCw,
  Copy,
  PaintBucket,
  FlipHorizontal,
  FlipVertical,
  Move3d,
  Cable,
  Pentagon,
  Cylinder,
  PersonStanding,
  Footprints,
  Eye,
  EyeOff,
  Layers,
  SquareStack,
  House,
  PackagePlus,
  FilePlus2,
  FolderOpen,
  FileJson,
  FileCode2,
  Monitor,
  Crosshair,
  Home,
  Triangle,
  Armchair,
  Save,
  Move,
  Axis3D,
  LayoutDashboard,
  DraftingCompass,
  PanelRight,
  SwatchBook,
  ArrowUpFromLine,
  PlusCircle,
  MoveDiagonal,
  Compass,
  BringToFront,
  SquarePen,
  ScanLine,
  Door,
}
export const $ = (id) => document.querySelector(id)
export const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
export function icon(n, size = 18) {
  if (n === 'ThreePointArc')
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 18Q3 6 12 6T21 18"/><g fill="white"><circle cx="3" cy="18" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="21" cy="18" r="2"/></g></svg>`
  if (n === 'BezierHandles')
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 20Q2 5 20 5"/><path d="M2 20V5H20" stroke-dasharray="2 2"/><rect x="1" y="3" width="4" height="4" fill="white"/><circle cx="20" cy="5" r="2"/></svg>`
  return !n
    ? ''
    : `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(set[
        n
      ] || Box)[2]
        .map(
          ([t, attrs]) =>
            `<${t} ${Object.entries(attrs)
              .map(([k, v]) => `${k}="${v}"`)
              .join(' ')}/>`,
        )
        .join('')}</svg>`
}
export const B = (a, i, l = '', c = '', tip = l, off = false) =>
  `<button data-go="${a}" class="${c}" title="${tip}" aria-label="${tip}" ${off ? 'disabled' : ''}>${icon(i, c.includes('tool') ? 22 : 18)}${l ? `<span>${l}</span>` : ''}</button>`
export const field = (
  k,
  label,
  v,
  min = 0,
  max = 50000,
  step = 10,
  unit = 'mm',
) =>
  `<label>${label}<div class="field"><input data-key="${k}" type="number" min="${min}" max="${max}" step="${step}" value="${step === 'any' ? v : Math.round(v)}"><small>${unit}</small></div></label>`
export const nameField = (v, k = 'name', label = '名称') =>
  `<label>${label}<input data-key="${k}" maxlength="26" value="${esc(v)}"></label>`
export const pair = (...vals) => `<div class="pair">${vals.join('')}</div>`
export const section = (label, more = '') => `<h3>${label}${more}</h3>`
export const palette = [
  '#f2e6d2',
  '#e1ebdf',
  '#dce7ef',
  '#f4e1cf',
  '#daeae9',
  '#e8e9d5',
  '#e8deee',
  '#f2dfdc',
]
export const swatches = (list, c) =>
  `<div class="swatches">${list.map((v, i) => `<button style="background:${v}" aria-label="颜色 ${i + 1}" data-go="color:${i}" class="${v === c ? 'current' : ''}"></button>`).join('')}</div>`
export const kind = (name) =>
  /主卧|卧室/.test(name)
    ? 'BedDouble'
    : /卧/.test(name)
      ? 'BedSingle'
      : /卫|浴/.test(name)
        ? 'ShowerHead'
        : /厨房/.test(name)
          ? 'CookingPot'
          : /阳台|花园/.test(name)
            ? 'Flower2'
            : /厅/.test(name)
              ? 'Sofa'
              : 'House'
export const rows = (rs, action = 'room', sel = -1) =>
  rs
    .map(
      (r, i) =>
        `<button data-go="${action}:${i}" class="row ${i === sel ? 'on' : ''}"><b style="background:${palette[r.meta.color]}">${icon(kind(r.meta.name), 17)}</b><span>${esc(r.meta.name)}</span><small>${r.area.toFixed(2)} m²</small>${icon('ChevronRight', 15)}</button>`,
    )
    .join('')
let timer
export function toast(t) {
  let el = $('#toast')
  el.textContent = t
  el.className = 'show'
  clearTimeout(timer)
  timer = setTimeout(() => (el.className = ''), 2800)
}
export function modal(title, html) {
  let e = $('dialog')
  e.innerHTML = `<div class="mhead"><h2>${title}</h2>${B('close', 'X', '', '', '关闭')}</div>${html}`
  if (!e.open) e.showModal()
}
export function download(name, data, mime = 'application/octet-stream') {
  let a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: mime }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export function panel(html, actions = '') {
  $('#details').innerHTML = html
  $('#action').innerHTML = actions
}
export const rail = (list, mode) =>
  list
    .map((x) =>
      x
        ? B(
            x[0],
            x[1],
            x[2],
            'tool ' + (x[0] === mode ? 'on' : ''),
            x[3] || x[2],
          )
        : '<hr>',
    )
    .join('')
export const controls = (extra = '') =>
  `<div class="float">${B('undo', 'Undo2', '', '', '撤销 Ctrl+Z')}${B('redo', 'Redo2', '', '', '重做 Ctrl+Y')}</div>${extra}`
export const bottom = (zoom = '') =>
  `<div class="float">${B('out', 'Minus', '', '', '缩小')}${zoom ? `<strong>${zoom}</strong>` : ''}${B('in', 'Plus', '', '', '放大')}<i></i>${B('fit', 'Maximize', '', '', '适应画布')}</div>`
