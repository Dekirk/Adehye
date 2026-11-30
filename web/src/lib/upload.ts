import { api, ApiError } from './api.ts'

/** Shrinks photos on the device before upload, so pages stay light on slow connections. */
export async function uploadTo(path: string, file: File, max = 1000): Promise<string> {
  const bmp = await createImageBitmap(file).catch(() => { throw new ApiError(0, 'That file is not an image we can read. Use a JPEG, PNG or WebP.', 'image') })
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas')
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', .82))
  if (!blob) throw new ApiError(0, 'The photo could not be processed.', 'image')
  return (await api('POST', path, blob)).url
}
