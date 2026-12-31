import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatHtml } from './formatHtml.ts'

describe('formatHtml', () => {
  it('formats nested elements and void tags with indentation', () => {
    assert.equal(
      formatHtml('<div><img src="a.png"><span>hi</span></div>'),
      '<div>\n  <img src="a.png">\n  <span>\n    hi\n  </span>\n</div>',
    )
  })

  it('handles > inside quoted attributes and preserves raw-text elements', () => {
    assert.equal(
      formatHtml('<div title="a > b"><pre>  keep   spaces\nline2</pre><script>if (a < b) {}</script></div>'),
      '<div title="a > b">\n  <pre>\n  keep   spaces\nline2\n  </pre>\n  <script>\nif (a < b) {}\n  </script>\n</div>',
    )
  })
})
