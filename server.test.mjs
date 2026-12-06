import assert from 'node:assert/strict'
import { once } from 'node:events'
import { after, test } from 'node:test'

process.env.PORT = '0'

const { server } = await import('./server.mjs')

if (!server.listening) {
	await once(server, 'listening')
}

const url = `http://127.0.0.1:${server.address().port}/api/triage`

after(() => new Promise(resolve => server.close(resolve)))

async function post(body) {
	return fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body
	})
}

test('Successful classification', async () => {
	const response = await post(JSON.stringify({ text: 'Какая цена?' }))

	assert.equal(response.status, 200)
	assert.deepEqual(await response.json(), {
		status: 'ready',
		topic: 'pricing',
		draft: 'Спасибо за обращение. Уточним детали заявки.'
	})
})

for (const body of [
	'{"text":',
	'{}',
	'null',
	'{"text":123}',
	'{"text":null}',
	'{"text":""}',
	'{"text":"   "}'
]) {
	test(`Invalid input: ${body}`, async () => {
		const response = await post(body)

		assert.equal(response.status, 400)
		assert.deepEqual(await response.json(), {
			status: 'invalid_input'
		})
	})
}

for (const marker of [
	'[error]',
	'[bad-json]',
	'[bad-topic]',
	'[empty-draft]',
	'[timeout]'
]) {
	test(`Manual review: ${marker}`, async () => {
		const response = await post(JSON.stringify({ text: marker }))

		assert.equal(response.status, 200)
		assert.deepEqual(await response.json(), {
			status: 'manual_review',
			topic: null,
			draft: null
		})
	})
}

test('Model timeout limits response time', async () => {
	const startedAt = performance.now()

	const response = await post(JSON.stringify({ text: '[timeout]' }))

	const data = await response.json()
	const elapsed = performance.now() - startedAt

	assert.equal(response.status, 200)
	assert.equal(data.status, 'manual_review')
	assert.ok(elapsed < 1000, `Response took ${elapsed} ms`)
})
