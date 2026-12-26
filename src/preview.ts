import { useEffect, useRef } from 'react'

// The sandboxed iframe has its own keyboard focus. Only the temporary preview
// forwards Escape to its parent. Downloads never contain this listener.
export function withPreviewKeys(html: string, kind: 'guide' | 'report') {
  let tag = '<script>'
  if (kind === 'report') {
    // The report normally disallows all scripts. In this isolated preview,
    // permit just our keyboard listener, including on file: in WebKit.
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
    html = html.replace("default-src 'none';", `default-src 'none'; script-src 'nonce-${nonce}';`)
    tag = `<script nonce="${nonce}">`
  }
  const keys = `${tag}
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
    event.preventDefault()
    parent.postMessage('framecrumb:close-preview', '*')
  }
})
</script>`
  return html.replace('</body>', keys + '</body>')
}

export function usePreviewFrame(close: () => void) {
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.data === 'framecrumb:close-preview' && frame.current?.contentWindow === event.source) close()
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [close])
  return frame
}
