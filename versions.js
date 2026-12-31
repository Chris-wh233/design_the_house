import { read, fitsBackup } from './project.js'
import { uid, roomsFor } from './geometry.js'

// The active project keeps its original storage key. Only explicit, immutable
// checkpoints go here. Listing names never deserializes every saved model.
async function transaction(mode, run) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('zhujian.versions', 1)
    req.onupgradeneeded = () => {
      for (const k of ['index', 'data']) req.result.createObjectStore(k)
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['index', 'data'], mode)
      tx.onabort = () => reject(tx.error)
      const request = run(tx.objectStore('index'), tx.objectStore('data'))
      tx.oncomplete = () => resolve(request.result)
    })
  } finally {
    db.close()
  }
}
export const versions = () => transaction('readonly', (index) => index.getAll())
export const removeVersion = (id) =>
  transaction('readwrite', (index, data) => {
    index.delete(id)
    return data.delete(id)
  })
const rawVersion = (id) => transaction('readonly', (_, data) => data.get(id))
export async function loadVersion(id) {
  const d = read(JSON.parse(await rawVersion(id)))
  roomsFor(d)
  return d
}
export async function checkpoint(d, label) {
  const raw = JSON.stringify(d)
  if (!fitsBackup(raw)) throw Error('项目过大')
  roomsFor(read(JSON.parse(raw)))
  const id = uid(),
    time = Date.now()
  await transaction('readwrite', (index, data) => {
    index.add({ id, label, time }, id)
    return data.add(raw, id)
  })
  if ((await rawVersion(id)) !== raw) throw Error('版本校验失败')
  return id
}
export function copyAsset(d, a) {
  const copy = structuredClone(a)
  copy.id = uid()
  delete copy.trashed
  if (d.assets.some((b) => b.name === a.name))
    copy.name = a.name.slice(0, 55) + ' 副本'
  d.assets.push(copy)
  return copy
}
