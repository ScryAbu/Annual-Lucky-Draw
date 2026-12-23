import type { Employee } from '../types'

export function matchedFiles(files: string[], people: Employee[]) {
  if (!people.length) return files
  const keys = new Set(people.flatMap(e => [e.photoFile, e.photoFile.replace(/\.[^.]+$/, ''), e.id, e.name])
    .filter(Boolean).map(key => key.toLowerCase()))
  return files.filter(file => keys.has(file.toLowerCase()) || keys.has(file.replace(/\.[^.]+$/, '').toLowerCase()))
}

export async function thumbnail(bytes: Uint8Array<ArrayBuffer>) {
  const bitmap = await createImageBitmap(new Blob([bytes]))
  try {
    const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const result = canvas.toDataURL('image/jpeg', 0.86)
    canvas.width = canvas.height = 0
    return result
  } finally {
    bitmap.close()
  }
}
