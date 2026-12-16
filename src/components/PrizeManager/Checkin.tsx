import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Employee } from '../../types'

export default function Checkin({ employees, finish }: { employees: Employee[], finish: (ids?: string[]) => void }) {
  const [addresses, setAddresses] = useState<string[]>([])
  const [address, setAddress] = useState('')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [count, setCount] = useState(0)
  const api = window.electronAPI
  useEffect(() => {
    api.checkinAddresses().then(list => { setAddresses(list); setAddress(list[0] ?? '') })
    return () => { void api.stopCheckin() }
  }, [api])
  useEffect(() => {
    if (!url) return
    const timer = window.setInterval(() => api.checkinCount().then(setCount), 800)
    return () => window.clearInterval(timer)
  }, [api, url])
  async function start() {
    setBusy(true)
    try {
      setUrl(await api.startCheckin(address, employees.map(e => [e.id, e.name])))
    } catch { alert('无法开启签到，请检查网络或更换网卡') }
    finally { setBusy(false) }
  }
  return (
    <div className="text-center space-y-4">
      <h3 className="font-bold text-xl">扫码签到</h3>
      {url ? <>
        <QRCodeSVG value={url} size={300} marginSize={4} className="mx-auto rounded-xl" />
        <p>手机连接同一局域网，扫码填写工号和姓名</p>
        <p className="text-2xl font-bold tabular">已签到 {count} 人</p>
        <button className="ui-btn ui-btn-primary" onClick={async () => {
          const ids = await api.stopCheckin()
          finish(ids.length ? ids : undefined)
        }}>结束签到{count > 0 && '并加入指定名单'}</button>
      </> : <>
        <p className="text-sm ui-muted">仅限已导入人员。请选择手机能访问的本机地址。签到使用明文 HTTP，仅在可信局域网开启，结束后关闭服务。</p>
        {addresses.length ? <select className="ui-input" value={address} onChange={e => setAddress(e.target.value)}>
          {addresses.map(a => <option key={a}>{a}</option>)}
        </select> : <p>未检测到局域网，请连接 Wi-Fi 或有线网络。</p>}
        <div className="flex gap-3 justify-center">
          <button className="ui-btn" disabled={busy} onClick={() => finish()}>返回</button>
          <button className="ui-btn ui-btn-primary" disabled={busy || !address} onClick={start}>开启签到</button>
        </div>
      </>}
    </div>
  )
}
