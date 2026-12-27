// One worker per game stream. Connect tabs once, then transfer frames directly
// between them. No game state, frames or character keys live in this worker.
let game
const waiting = []
onconnect = ({ ports: [client] }) => {
  client.onmessage = ({ data, ports }) => {
    if (data === 'game') {
      game = client
      for (const viewer of waiting.splice(0))
        game.postMessage('viewer', [viewer])
    } else if (data === 'viewer' && ports[0]) {
      if (game) game.postMessage('viewer', [ports[0]])
      else waiting.push(ports[0])
    }
  }
}
