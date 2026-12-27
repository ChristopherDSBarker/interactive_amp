// A versioned trailer follows the JPEG. Older cameras send just the JPEG.
// Use the image sequence number for both views, even when a decoder skips frames.
const marker = [70, 85, 1]
export function attachPose(jpeg, pose) {
  if (!pose) return jpeg
  const bytes = new Uint8Array(jpeg.length + 14)
  bytes.set(jpeg)
  bytes.set(
    [...marker, pose.row, pose.frame, pose.direction === -1 ? 0 : 1],
    jpeg.length,
  )
  const view = new DataView(bytes.buffer, jpeg.length + 6)
  view.setFloat32(0, pose.rise)
  view.setFloat32(4, pose.lunge)
  return bytes
}

export function extractPose(bytes) {
  const n = bytes.length - 14
  if (
    n < 2 ||
    bytes[n - 2] !== 255 ||
    bytes[n - 1] !== 217 ||
    !marker.every((v, i) => bytes[n + i] === v)
  )
    return { jpeg: bytes }
  const jpeg = bytes.subarray(0, n)
  const data = new DataView(bytes.buffer, bytes.byteOffset + n)
  const row = data.getUint8(3),
    frame = data.getUint8(4)
  const direction = data.getUint8(5) ? 1 : -1
  const rise = data.getFloat32(6),
    lunge = data.getFloat32(10)
  if (
    row > 4 ||
    frame > 3 ||
    !(rise >= 0 && rise <= 112 && Math.abs(lunge) <= 22)
  )
    return { jpeg }
  return { jpeg, pose: { row, frame, direction, rise, lunge } }
}
