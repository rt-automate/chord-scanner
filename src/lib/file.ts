export const fileName = (title: string, ending: string) => `${title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim() || 'song'}.${ending}`

export function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** On a phone, hand the file to another app if possible. Otherwise save it. */
export async function giveFile(blob: Blob, name: string) {
  const files = [new File([blob], name, { type: blob.type })]
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files })) {
    try {
      return await navigator.share({ files })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  save(blob, name)
}
