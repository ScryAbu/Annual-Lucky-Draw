import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { randomUUID } from 'node:crypto'

export function localAddresses() {
  return Object.values(networkInterfaces()).flatMap(entries => entries ?? [])
    .filter(n => n.family === 'IPv4' && !n.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))
    .map(n => n.address)
}

const shell = (body: string) => '<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>抽奖签到</title><style>body{font:18px system-ui;background:#13172b;color:white;max-width:24em;margin:12vh auto;padding:24px}input,button{box-sizing:border-box;width:100%;padding:14px;margin:10px 0 22px;border:0;border-radius:12px;font:inherit}button{background:#ffda88;color:#24182b}</style><h1>抽奖签到</h1>' + body + '</html>'

export function checkinSession(roster: [string, string][]) {
  const names = new Map(roster)
  const ids = new Set<string>()
  const path = '/' + randomUUID()
  let origin = ''
  let closed = false
  const server = createServer({ requestTimeout: 10000, headersTimeout: 8000 }, async (req, res) => {
    const reply = (code: number, body: string) => {
      res.writeHead(code, {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer', 'Connection': 'close',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      })
      res.end(shell(body))
    }
    if (closed || req.url !== path || 'http://' + req.headers.host !== origin) return reply(404, '签到链接无效')
    if (req.method === 'GET') return reply(200, '<form method="post" autocomplete="off">工号 / 号码<input name="id" required maxlength="128" placeholder="请保留开头的 0">姓名<input name="name" maxlength="128" placeholder="名单未填姓名时可留空"><button>确认签到</button></form>')
    if (req.method !== 'POST' || (req.headers.origin && req.headers.origin !== origin) ||
      req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded' ||
      !(Number(req.headers['content-length']) <= 4096)) return reply(400, '请求无效')
    const chunks: Buffer[] = []
    try {
      for await (const chunk of req) chunks.push(chunk)
    } catch { return }
    const data = new URLSearchParams(Buffer.concat(chunks).toString())
    const id = data.get('id')?.trim() ?? ''
    if (closed || !names.has(id) || names.get(id)?.trim() !== data.get('name')?.trim())
      return reply(400, '信息不匹配，请返回核对工号和姓名')
    const duplicate = ids.has(id)
    ids.add(id)
    reply(200, duplicate ? '已签到，无需重复提交。' : '签到成功，祝你好运！')
  })
  // Node 16 (Win7) lacks closeAllConnections. Close idle and active clients on both builds.
  const clients = new Set<import('node:net').Socket>()
  server.on('connection', socket => {
    clients.add(socket)
    socket.once('close', () => clients.delete(socket))
  })
  const stop = () => {
    closed = true
    server.close()
    for (const socket of clients) socket.destroy()
    return [...ids]
  }
  return {
    ids, stop,
    start: (address: string) => new Promise<string>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, address, () => {
        const endpoint = server.address()
        if (closed || !endpoint || typeof endpoint === 'string') {
          stop()
          reject(new Error('签到已关闭'))
          return
        }
        origin = 'http://' + address + ':' + endpoint.port
        resolve(origin + path)
      })
    }),
  }
}
