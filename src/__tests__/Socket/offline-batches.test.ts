import { jest } from '@jest/globals'
import { EventEmitter } from 'events'
import P from 'pino'
import type { BinaryNode } from '../../WABinary'

const send = jest.fn((_data: unknown, cb?: (err?: Error) => void) => {
	cb?.()
	return true
})

class MockWebSocketClient extends EventEmitter {
	isOpen = true
	isClosed = false
	isClosing = false
	isConnecting = false
	connect() {}
	async close() {}
	send = send
}

jest.unstable_mockModule('../../Socket/Client/websocket', () => ({ WebSocketClient: MockWebSocketClient }))

const { DEFAULT_CONNECTION_CONFIG } = await import('../../Defaults')
const { default: makeWASocket } = await import('../../Socket')
const { makeSession } = await import('../TestUtils/session')

describe('offline batch catch-up', () => {
	it('requests batches every 100 offline stanzas and periodically until catch-up ends', async () => {
		const { state, clear } = await makeSession()
		const sock = makeWASocket({ ...DEFAULT_CONNECTION_CONFIG, auth: state, logger: P({ level: 'silent' }) })
		send.mockClear()
		jest.useFakeTimers()

		try {
			sock.ws.emit('CB:ib,,offline_preview', { tag: 'ib', attrs: {}, content: [] } satisfies BinaryNode)
			await jest.advanceTimersByTimeAsync(0)
			expect(send).toHaveBeenCalledTimes(1)

			await jest.advanceTimersByTimeAsync(10_000)
			expect(send).toHaveBeenCalledTimes(2)

			for (let i = 0; i < 99; i++) {
				sock.ws.emit('frame', { tag: 'message', attrs: { offline: '' } } satisfies BinaryNode)
			}

			sock.ws.emit('frame', { tag: 'message', attrs: {} } satisfies BinaryNode)
			await jest.advanceTimersByTimeAsync(0)
			expect(send).toHaveBeenCalledTimes(2)

			sock.ws.emit('frame', { tag: 'message', attrs: { offline: '' } } satisfies BinaryNode)
			await jest.advanceTimersByTimeAsync(0)
			expect(send).toHaveBeenCalledTimes(3)

			sock.ws.emit('CB:ib,,offline', {
				tag: 'ib',
				attrs: {},
				content: [{ tag: 'offline', attrs: { count: '100' } }]
			} satisfies BinaryNode)
			await jest.advanceTimersByTimeAsync(10_000)
			expect(send).toHaveBeenCalledTimes(3)
		} finally {
			await sock.end(new Error('test finished'))
			await clear()
			jest.useRealTimers()
		}
	})
})
