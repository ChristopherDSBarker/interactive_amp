import React, { useEffect, useRef } from 'react'

const names = ['Idle', 'Walking', 'Attacking', 'Jumping', 'Running']

// Only draw poses received from the active game. A stale or hidden feed
// cannot build up an animation queue or inflate the performance reading.
export function useSprite(frame, origin) {
  const canvas = useRef(null)
  const output = useRef(null)
  useEffect(() => {
    const image = new Image()
    const surface = canvas.current
    const ctx = surface.getContext('2d')
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let last = 0,
      count = 0,
      start = 0,
      gap = 0,
      delay = 0,
      timestamp = 0
    function draw({ row, frame: column, direction, rise, lunge }) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, 200, 200)
      ctx.imageSmoothingEnabled = false
      ctx.translate(
        100 + (reduced.matches ? 0 : lunge * 0.8),
        196 - (reduced.matches ? 0 : rise * 0.42),
      )
      ctx.scale(direction * 0.84, 0.84)
      ctx.drawImage(
        image,
        column * 256,
        row * 176,
        256,
        176,
        -128,
        -176,
        256,
        176,
      )
      surface.dataset.pose = names[row]
      surface.dataset.direction = direction
      surface.dataset.column = column
    }
    function reset() {
      last = count = gap = delay = 0
      delete surface.dataset.frame
      if (output.current)
        output.current.textContent = 'Forum sprite · Waiting for game'
      if (image.naturalWidth)
        draw({ row: 0, frame: 0, direction: 1, rise: 0, lunge: 0 })
    }
    image.onload = reset
    image.src = './player.png'
    function receive(e) {
      if (
        e.origin !== origin ||
        e.source !== frame.current?.contentWindow ||
        e.data?.type !== 'sprite-frame' ||
        document.hidden ||
        !image.naturalWidth
      )
        return
      const { at, pose, number } = e.data
      const now = performance.now()
      const age = Math.max(0, performance.timeOrigin + now - at)
      if (age > 250 || timestamp >= at) return
      timestamp = at
      draw(pose)
      surface.dataset.frame = number
      if (!last && output.current)
        output.current.textContent = 'Forum sprite · Measuring…'
      if (!count) start = now
      if (last) gap = Math.max(gap, now - last)
      last = now
      count++
      delay += age
      if (now - start >= 3000) {
        const fps = Math.round((1000 * (count - 1)) / (now - start))
        if (output.current)
          output.current.textContent =
            'Forum sprite · ' +
            fps +
            ' fps · ' +
            Math.round(delay / count) +
            (e.data.network ? ' ms after decode · ' : ' ms mean delay · ') +
            Math.round(gap) +
            ' ms max gap'
        count = gap = delay = 0
      }
    }
    const timer = setInterval(() => {
      if (last && performance.now() - last > 1500) reset()
    }, 500)
    window.addEventListener('message', receive)
    document.addEventListener('visibilitychange', reset)
    return () => {
      clearInterval(timer)
      image.onload = null
      window.removeEventListener('message', receive)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [frame, origin])
  return { canvas, output }
}

// This compact forum route uses the exact renderer and bridge of the profile.
export function SpriteInspector({ origin }) {
  const frame = useRef(null)
  const { canvas, output } = useSprite(frame, origin)
  return (
    <div className="spriteInspector">
      <iframe
        hidden
        title="Character activity connection"
        ref={frame}
        src={origin + '/profile-bridge.html'}
      />
      <canvas
        width="200"
        height="200"
        ref={canvas}
        aria-label="Forum character"
      />
      <div>
        <a href="./#profile" target="_blank" rel="noopener">
          My profile ↗
        </a>
        <output ref={output}>Forum sprite · Waiting for game</output>
      </div>
    </div>
  )
}
