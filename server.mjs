import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { classify } from './mock-ai.mjs'

const allowedTopics = ['delivery', 'pricing', 'other']
const MODEL_TIMEOUT_MS = 300

const html = await readFile(new URL('./index.html', import.meta.url))

function json(response, status, body) {
	response.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8'
	})
	response.end(JSON.stringify(body))
}

function returnInvalidInput(response) {
	return json(response, 400, { status: 'invalid_input' })
}

function returnManualReview(response) {
	return json(response, 200, {
		status: 'manual_review',
		topic: null,
		draft: null
	})
}

function isNonEmptyString(value) {
	return typeof value === 'string' && value.trim() !== ''
}

async function readRequestText(request) {
	const chunks = []

	for await (const chunk of request) {
		chunks.push(chunk)
	}

	try {
		const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))

		return isNonEmptyString(body?.text) ? body.text : null
	} catch {
		return null
	}
}

async function classifyWithTimeout(text) {
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS)

	try {
		const output = await classify(text, { signal: controller.signal })

		return JSON.parse(output)
	} finally {
		clearTimeout(timer)
	}
}

function isValidClassification(result) {
	return (
		allowedTopics.includes(result?.topic) && isNonEmptyString(result?.draft)
	)
}

async function handleTriage(request, response) {
	const text = await readRequestText(request)

	if (text === null) {
		return returnInvalidInput(response)
	}

	let result

	try {
		result = await classifyWithTimeout(text)
	} catch {
		return returnManualReview(response)
	}

	if (!isValidClassification(result)) {
		return returnManualReview(response)
	}

	return json(response, 200, {
		status: 'ready',
		topic: result.topic,
		draft: result.draft
	})
}

export const server = createServer(async (request, response) => {
	if (request.method === 'GET' && request.url === '/') {
		response.writeHead(200, {
			'Content-Type': 'text/html; charset=utf-8'
		})
		response.end(html)
		return
	}

	if (request.method !== 'POST' || request.url !== '/api/triage') {
		return json(response, 404, { status: 'not_found' })
	}

	try {
		await handleTriage(request, response)
	} catch {
		json(response, 500, { status: 'server_error' })
	}
}).listen(Number(process.env.PORT || 3000), '127.0.0.1')
