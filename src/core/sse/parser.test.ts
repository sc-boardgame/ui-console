import { describe, expect, it } from 'vitest'
import { SseParser } from './parser.js'
import type { SseFrame } from './parser.js'

const enc = new TextEncoder()

describe('SseParser', () => {
  it('parses a simple id/data frame terminated by a blank line', () => {
    const p = new SseParser()
    const frames = p.feed('id: 7\ndata: {"seq":7}\n\n')
    expect(frames).toEqual([{ id: '7', data: '{"seq":7}' }])
  })

  it('splits a frame across chunk boundaries mid-line', () => {
    const p = new SseParser()
    const text = 'id: 42\ndata: {"seq":42,"event":{"@kind":"Foo"}}\n\n'
    const mid = 10
    const f1 = p.feed(text.slice(0, mid))
    const f2 = p.feed(text.slice(mid))
    expect(f1).toEqual([])
    expect(f2).toEqual([{ id: '42', data: '{"seq":42,"event":{"@kind":"Foo"}}' }])
  })

  it('splits a frame across chunk boundaries mid multi-byte UTF-8 character', () => {
    const p = new SseParser()
    // é (U+00E9) and ☃ (U+2603) are both multi-byte in UTF-8.
    const text = 'data: café ☃\n\n'
    const bytes = enc.encode(text)
    const collected: SseFrame[] = []
    for (let i = 0; i < bytes.length; i++) {
      collected.push(...p.feed(bytes.slice(i, i + 1)))
    }
    expect(collected).toEqual([{ data: 'café ☃' }])
  })

  it('joins multiple data lines with \\n', () => {
    const p = new SseParser()
    const frames = p.feed('data: line one\ndata: line two\n\n')
    expect(frames).toEqual([{ data: 'line one\nline two' }])
  })

  it('captures id and event fields alongside data', () => {
    const p = new SseParser()
    const frames = p.feed('event: custom\nid: 3\ndata: payload\n\n')
    expect(frames).toEqual([{ id: '3', event: 'custom', data: 'payload' }])
  })

  it('strips exactly one leading space after the colon', () => {
    const p = new SseParser()
    const frames = p.feed('data:  two spaces\n\n')
    expect(frames).toEqual([{ data: ' two spaces' }])
  })

  it('tolerates CRLF line endings', () => {
    const p = new SseParser()
    const frames = p.feed('id: 1\r\ndata: hello\r\n\r\n')
    expect(frames).toEqual([{ id: '1', data: 'hello' }])
  })

  it('tolerates a CRLF split exactly between \\r and \\n across chunks', () => {
    const p = new SseParser()
    const f1 = p.feed('id: 1\r')
    const f2 = p.feed('\ndata: hello\r\n\r\n')
    expect(f1).toEqual([])
    expect(f2).toEqual([{ id: '1', data: 'hello' }])
  })

  it('tolerates lone CR line endings', () => {
    const p = new SseParser()
    const frames = p.feed('id: 1\rdata: hello\r\r')
    expect(frames).toEqual([{ id: '1', data: 'hello' }])
  })

  it('ignores comment lines', () => {
    const p = new SseParser()
    const frames = p.feed(': this is a comment\ndata: real\n\n')
    expect(frames).toEqual([{ data: 'real' }])
  })

  it('parses the bootstrap-required control frame shape', () => {
    const p = new SseParser()
    const frames = p.feed('event: bootstrap-required\ndata: {"apiVersion":1,"watermark":4021}\n\n')
    expect(frames).toEqual([
      { event: 'bootstrap-required', data: '{"apiVersion":1,"watermark":4021}' },
    ])
  })

  it('does not throw on garbage lines and ignores unknown fields', () => {
    const p = new SseParser()
    const frames = p.feed('retry: 3000\ngarbageNoColon\nfoo: bar\ndata: kept\n\n')
    expect(frames).toEqual([{ data: 'kept' }])
  })

  it('resets pending fields on a blank line where no data was seen', () => {
    const p = new SseParser()
    const frames = p.feed('id: 99\nevent: nothing\n\ndata: next\n\n')
    // First blank line: no data seen -> discard id/event, no dispatch. Second frame is data-only.
    expect(frames).toEqual([{ data: 'next' }])
  })

  it('treats an empty data field as data seen (dispatches with an empty string)', () => {
    const p = new SseParser()
    const frames = p.feed('data:\n\n')
    expect(frames).toEqual([{ data: '' }])
  })

  it('accumulates across many one-character chunks without losing frames', () => {
    const p = new SseParser()
    const full = 'id: 1\ndata: a\n\nid: 2\ndata: b\n\n'
    const collected: SseFrame[] = []
    for (const ch of full) collected.push(...p.feed(ch))
    expect(collected).toEqual([
      { id: '1', data: 'a' },
      { id: '2', data: 'b' },
    ])
  })
})
