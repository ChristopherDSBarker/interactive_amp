// The department is listed at Morken. The desks and dialogue are fictional.
// https://www.plu.edu/computer-science/department/faculty/
export const staff = {
  404537752: [
    [
      'Chair of Computer Science',
      'Planning your courses? Bring a list of prerequisites to your advising meeting.',
    ],
    [
      'Assistant Professor',
      'Try drawing a small example before writing your first test.',
    ],
    [
      'Associate Professor · Algorithms',
      'Trace the shortest path from the door to this desk. Which cells did you visit twice?',
    ],
    [
      'Associate Professor · Data',
      'A high score can hide mistakes. Compare results on examples you held back.',
    ],
    [
      'Professor',
      'Looking for a project team? Share your goal and meeting times on the Morken board.',
    ],
  ],
  407138664: [['Librarian', 'Use the Study board to find a reading group.']],
  1: [
    [
      'Student center host',
      'Looking for campus events? Check the local board.',
    ],
  ],
  618458594: [
    ['Observatory guide', 'Ask the board about the next observing night.'],
  ],
  102: [
    [
      'Facilities coordinator',
      'Compare the blue and orange door markers before planning a route.',
    ],
  ],
  404537753: [
    ['Music coordinator', 'Try the music board to find rehearsal partners.'],
  ],
  404537756: [
    [
      'Pool attendant',
      'The marked lanes are water. Follow the deck to walk around them.',
    ],
  ],
}
// Prefer visible lobby cells on the same walkable island as the entrance.
export function deskPositions(origin, roles, open, area, step) {
  const candidates = []
  for (let x = -16; x <= 16; x++)
    for (let y = -16; y <= 16; y++) {
      const p = [origin[0] + x, origin[1] + y],
        d = Math.hypot(x, y)
      if (
        d >= 8 &&
        (!step || Math.hypot(step[0] - p[0], step[1] - p[1]) >= 8) &&
        open(p) &&
        area(p) === area(origin)
      )
        candidates.push({ p, d })
    }
  candidates.sort((a, b) => a.d - b.d)
  const desks = []
  for (const [role, line] of roles) {
    const cell = candidates.find(({ p }) =>
      desks.every(
        ({ point }) => Math.hypot(point[0] - p[0], point[1] - p[1]) >= 6,
      ),
    )
    if (cell) desks.push({ role, line, point: cell.p })
  }
  return desks
}

// The numbered badge matches the keyboard-accessible Staff list.
export function drawStaff(ctx, index) {
  const coat = ['#197976', '#965331', '#415f9b', '#854778', '#446340'][index]
  const hair = ['#563723', '#2a2124', '#8b5740', '#35272c', '#b0aba0'][index]
  const skin = ['#e7ab77', '#8e513a', '#f4c18e', '#c28762', '#e2a17b'][index]
  const ink = '#172832'
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  for (const x of [-7, 1]) {
    rect(x, -18, 6, 18, ink)
    rect(x + 1, -16, 4, 12, '#405064')
    rect(x - 1, -3, 8, 3, '#101b20')
  }
  rect(-10, -30, 20, 17, ink)
  rect(-9, -29, 18, 14, coat)
  rect(-3, -29, 6, 9, '#fff2d4')
  rect(-1, -27, 2, 8, ink)
  for (const x of [-12, 7]) {
    rect(x, -27, 6, 15, ink)
    rect(x + 1, -26, 4, 9, coat)
    rect(x + 1, -16, 4, 3, skin)
  }
  rect(-9, -45, 18, 17, ink)
  rect(-8, -44, 16, 14, skin)
  rect(-10, -44, 20, 6, hair)
  rect(-7, -47, 14, 5, hair)
  rect(-10, -39, 4, index % 2 ? 12 : 5, hair)
  rect(6, -39, 4, 4, hair)
  for (const x of [-4, 3]) rect(x, -37, 2, 3, ink)
  rect(-1, -32, 4, 1, ink)
  rect(4, -24, 4, 5, '#ffe2a6')
  ctx.fillStyle = ink
  ctx.beginPath()
  ctx.arc(11, -49, 9, 0, Math.PI * 2)
  ctx.fill()
  ctx.font = 'bold 12px system-ui'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#ffdf84'
  ctx.fillText(String(index + 1), 11, -45)
}
